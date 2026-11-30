// AI kullanım sayacı (v6.298, 2026-09-21 — kontrol raporu K6, 👤 "günlük toplam tablosu").
//
// NE: her Anthropic çağrısı (ve Gemini Live token üretimi) gün (UTC) × özellik × model satırına çağrı/hata/token
// sayıları olarak eklenir (AiUsageDaily). İÇERİK YOK — prompt, yanıt, hasta verisi, kullanıcı kimliği yazılmaz
// (asla-loglama kuralı: lib/alerts.ts). Amaç: aylık Console faturasını özelliğe bölmek (/admin/ai-kullanim).
//
// NASIL: `trackedCreate(client, feature, params)` = `client.messages.create(params)` + sayaç. Sayaç FAIL-OPEN —
// DB/ağ hatası AI yolunu ASLA bozmaz (yalnız console.warn). Prisma upsert yarışı (aynı gün×özellik×model satırını iki
// eşzamanlı istek ilk kez yazarken P2002) bir kez yeniden denenir; ikinci deneme update yoluna düşer.
//
// 🪤 Gün UTC'dir (Console da UTC) — TR günü değil. Tahminî USD (estimateUsd) bilgi amaçlıdır: fiyat tablosu elle güncellenir
// (AI_PRICES_USD_PER_MTOK, tarih aşağıda); Console faturası esastır.
import type Anthropic from "@anthropic-ai/sdk";
import { db } from "./db";

export type AiFeature =
  | "triage"                 // lib/triage-llm — hasta triyajı (branş + aciliyet)
  | "soap"                   // ai-clinical.summarizeSOAP
  | "suggest-procedures"     // ai-clinical.suggestProcedures
  | "translate-text"         // ai-clinical.translateText (çeviri düğmesi · konsültasyon · liste başlığı)
  | "redact-names"           // ai-clinical.redactPersonNames (havuz özeti)
  | "legal-i18n"             // ai-clinical.translateLegalBatch (hukuki belgeler)
  | "batch-translate"        // ai-clinical.translateBatch (arayüz sözlüğü + klinik serbest metin)
  | "discharge"              // ai-clinical.generateDischarge
  | "postop-note"            // ai-clinical.assessPostopNote
  | "postop-photo"           // ai-clinical.assessPostopPhoto
  | "doc-analysis"           // ai-clinical.assessDocument
  | "news-summary"           // ai-clinical.summarizeArticleForClinician — YALNIZ akademik modül (ensureClinicalSummary; cron + tembel yol)
  | "regulation-summary"     // ai-clinical.summarizeRegulationForClinician — mevzuat + ilaç + SEKTÖREL (ensureRegulationSummary; cron + tembel yol)
  | "news-title-translate"   // lib/translate-news (ingest)
  | "news-summary-translate" // lib/translate-news (cron translate-news)
  | "karusel-editoryal"      // lib/karusel-editoryal (Instagram karuseli metni + ikinci model doğrulaması; n8n → /api/karusel/editoryal)
  | "karusel-gorsel"         // lib/karusel-gorsel (Instagram karuseli görsel denetimi — Claude görü; n8n → /api/karusel/gorsel)
  | "live-token";            // api/realtime/token — Gemini Live oturumu (token adedi; dakika ücreti Google'da)

export const AI_FEATURE_LABEL: Record<AiFeature, string> = {
  "triage": "Triyaj (branş + aciliyet)",
  "soap": "SOAP görüşme özeti",
  "suggest-procedures": "KSHFT işlem önerisi",
  "translate-text": "Metin çevirisi (düğme / konsültasyon)",
  "redact-names": "Kişi adı redaksiyonu (havuz)",
  "legal-i18n": "Hukuki belge çevirisi",
  "batch-translate": "Arayüz + klinik toplu çeviri",
  "discharge": "Epikriz / taburcu",
  "postop-note": "Post-op not değerlendirmesi",
  "postop-photo": "Post-op fotoğraf değerlendirmesi",
  "doc-analysis": "Belge analizi",
  // 🪤 v6.313 (2026-10-02): etiketler YÖNLENDİRMEYİ söylemeli. Eski etiketler ("AI özeti (akademik/ilaç/sektörel)" · "mevzuat özeti")
  // yanlıştı: lib/doctorium generatePendingAiSummaries + [id]/page.tsx yalnız AKADEMİK modülü ensureClinicalSummary'ye, kalan her şeyi
  // (mevzuat · ilaç · sektörel) ensureRegulationSummary'ye yollar. 30 Eylül'de çiftlenen dernek haberlerinin özetleri bu yüzden
  // "mevzuat" satırında birikmiş, analiz yanlış satıra bakmıştı. Yönlendirme değişirse bu iki etiket de değişir (test kilitli).
  "news-summary": "Doctorium akademik yayın özeti",
  "regulation-summary": "Doctorium mevzuat · ilaç · sektörel özeti",
  "news-title-translate": "Haber başlığı çevirisi (gece)",
  "news-summary-translate": "Haber özet girişi çevirisi (gece)",
  "karusel-editoryal": "Instagram karuseli metni (sabah)",
  "karusel-gorsel": "Instagram karuseli görsel denetimi (sabah)",
  "live-token": "Canlı tercüman oturumu (Gemini)",
};

/** Fiyat listesi USD / 1M token — claude-api referansı, 2026-06-24 (elle güncellenir). Önbellek: okuma ×0,1 · yazma ×1,25 (standart). */
export const AI_PRICES_USD_PER_MTOK: Record<string, { input: number; output: number }> = {
  "claude-opus-5": { input: 5, output: 25 },
  "claude-opus-4-8": { input: 5, output: 25 },
  "claude-sonnet-5": { input: 2, output: 10 },
  "claude-sonnet-4-6": { input: 3, output: 15 },
  "claude-haiku-4-5": { input: 1, output: 5 },
};
export const AI_PRICES_ASOF = "2026-06-24";

export type UsageLike = {
  input_tokens?: number | null;
  output_tokens?: number | null;
  cache_read_input_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
};

export interface AiUsageRow {
  day: string;
  feature: string;
  model: string;
  calls: number;
  errors: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
}

/** UTC gün anahtarı "YYYY-MM-DD" (Console ile aynı takvim). */
export function utcDay(d: Date = new Date()): string {
  return d.toISOString().slice(0, 10);
}

/** Tahminî maliyet (USD). Model fiyat tablosunda yoksa null (ör. Gemini token sayımı). */
export function estimateUsd(row: Pick<AiUsageRow, "model" | "inputTokens" | "outputTokens" | "cacheReadTokens" | "cacheWriteTokens">): number | null {
  const key = Object.keys(AI_PRICES_USD_PER_MTOK).find((k) => row.model === k || row.model.startsWith(k + "-"));
  if (!key) return null;
  const p = AI_PRICES_USD_PER_MTOK[key];
  const usd = (row.inputTokens * p.input + row.outputTokens * p.output + row.cacheReadTokens * p.input * 0.1 + row.cacheWriteTokens * p.input * 1.25) / 1_000_000;
  return Math.round(usd * 10_000) / 10_000;
}

export interface DayFeatureMatrix {
  /** Sütun sırası: dönem toplamı tahminî maliyete göre büyükten küçüğe (eşitlikte çağrı sayısı, sonra ad). */
  features: string[];
  /** Satırlar yeniden eskiye. `cells[özellik]` yoksa o gün o özellikten çağrı yok. */
  days: { day: string; calls: number; usd: number; cells: Record<string, { calls: number; usd: number }> }[];
}

/**
 * Gün × özellik kırılımı (v6.312, 2026-10-02). NEDEN: sayfada "özelliğe göre" ve "güne göre" iki AYRI toplamdı — tek günlük
 * bir tepe (30 Eylül: 245 çağrı) hangi özellikten geldiği sayfadan okunamıyor, nedeni koddan ve üretim verisinden
 * çıkarmak gerekiyordu (RSS çift kayıt dalgası öyle bulundu). Saf fonksiyon: modeller özellik altında toplanır, fiyatı
 * bilinmeyen model (ör. Gemini oturumu) tutara 0 katar ama çağrısı sayılır.
 */
export function usageByDayFeature(rows: AiUsageRow[]): DayFeatureMatrix {
  const totals = new Map<string, { calls: number; usd: number }>();
  const byDay = new Map<string, DayFeatureMatrix["days"][number]>();
  for (const r of rows) {
    const usd = estimateUsd(r) ?? 0;
    const t = totals.get(r.feature) ?? { calls: 0, usd: 0 };
    t.calls += r.calls;
    t.usd += usd;
    totals.set(r.feature, t);
    const d = byDay.get(r.day) ?? { day: r.day, calls: 0, usd: 0, cells: {} };
    d.calls += r.calls;
    d.usd += usd;
    const c = d.cells[r.feature] ?? { calls: 0, usd: 0 };
    c.calls += r.calls;
    c.usd += usd;
    d.cells[r.feature] = c;
    byDay.set(r.day, d);
  }
  const features = [...totals.entries()]
    .sort(([fa, a], [fb, b]) => b.usd - a.usd || b.calls - a.calls || (fa < fb ? -1 : fa > fb ? 1 : 0))
    .map(([f]) => f);
  const days = [...byDay.values()].sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : 0));
  return { features, days };
}

const n = (v: number | null | undefined): number => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.round(v) : 0);

/** Sayaç yazımı — FAIL-OPEN: hiçbir koşulda fırlatmaz. */
export async function recordAiUsage(e: { feature: AiFeature; model: string; usage: UsageLike | null | undefined; ok: boolean }): Promise<void> {
  const day = utcDay();
  const u = e.usage ?? {};
  const inc = {
    errors: e.ok ? 0 : 1,
    inputTokens: n(u.input_tokens),
    outputTokens: n(u.output_tokens),
    cacheReadTokens: n(u.cache_read_input_tokens),
    cacheWriteTokens: n(u.cache_creation_input_tokens),
  };
  const model = e.model || "unknown";
  const upsert = () =>
    db.aiUsageDaily.upsert({
      where: { day_feature_model: { day, feature: e.feature, model } },
      create: { day, feature: e.feature, model, calls: 1, ...inc },
      update: {
        calls: { increment: 1 },
        errors: { increment: inc.errors },
        inputTokens: { increment: inc.inputTokens },
        outputTokens: { increment: inc.outputTokens },
        cacheReadTokens: { increment: inc.cacheReadTokens },
        cacheWriteTokens: { increment: inc.cacheWriteTokens },
      },
    });
  try {
    try {
      await upsert();
    } catch (err) {
      // Yarış: iki eşzamanlı ilk yazım → P2002; satır artık var, ikinci deneme update yoluna düşer.
      if ((err as { code?: string }).code === "P2002") await upsert();
      else throw err;
    }
  } catch (err) {
    console.warn("[ai-usage] sayaç yazılamadı (AI yolu etkilenmedi):", err instanceof Error ? err.message : err);
  }
}

/** `client.messages.create` + sayaç. Hata sayılır ve AYNEN yeniden fırlatılır (çağıranın fallback mantığı değişmez). */
export async function trackedCreate(
  client: Anthropic,
  feature: AiFeature,
  params: Anthropic.MessageCreateParamsNonStreaming,
): Promise<Anthropic.Message> {
  let res: Anthropic.Message;
  try {
    res = await client.messages.create(params);
  } catch (e) {
    await recordAiUsage({ feature, model: params.model, usage: null, ok: false });
    throw e;
  }
  await recordAiUsage({ feature, model: res.model || params.model, usage: res.usage, ok: true });
  return res;
}

/** Son N günün satırları (admin görünümü). */
export async function listAiUsage(days = 30): Promise<AiUsageRow[]> {
  const since = utcDay(new Date(Date.now() - (days - 1) * 86_400_000));
  return db.aiUsageDaily.findMany({
    where: { day: { gte: since } },
    orderBy: [{ day: "desc" }, { feature: "asc" }, { model: "asc" }],
    select: { day: true, feature: true, model: true, calls: true, errors: true, inputTokens: true, outputTokens: true, cacheReadTokens: true, cacheWriteTokens: true },
  });
}
