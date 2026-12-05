import Anthropic from "@anthropic-ai/sdk";
import { NextResponse } from "next/server";
import { trackedCreate } from "@/lib/ai-usage";
import { pickModel } from "@/lib/ai-model";
import { rateLimit } from "@/lib/rate-limit";
import { normalizeSocialToken, socialTokenMatches } from "@/lib/social-metrics-auth";
import { CHECK_MODEL_DEFAULT } from "@/lib/karusel-gorsel/denetim";
import { IMAGE_MODEL_DEFAULT } from "@/lib/karusel-gorsel/higgsfield";
import { GirdiHatasi, gorselUret } from "@/lib/karusel-gorsel/uret";

// POST /api/karusel/gorsel — Instagram karuselinin TEK temsili görseli (2026-11-30 · 👤 "Vercel'de"; görsel dili v4.3,
// 👤 30.11 "Onaylıyorum"). Higgsfield ile üretir, Claude görüyle denetler, en çok 3 deneme. YAYINLAMAZ, DB'ye YAZMAZ.
// Neden tek görsel: Vercel yanıt sınırı 4,5 MB, bir görsel ≈1–1,5 MB. Çağıran (n8n) önce haber-1..6'yı, EN SON kapağı ister;
// geçen yanıtların `kahramanNesne`'sini sonraki çağrının `kullanilan` listesine ekler (aynı karuselde tekrar engeli).
// `satir`lar sırayla `{ gorseller: [...] }` olarak QA-gorsel.json'a, `png` (base64) gorseller/<ad>.png'ye yazılır → kart
// POST /karusel/uret `kapi.qaGorsel` (kalite_kapisi.py PNG sha256'sını kayıtla eşler).
//
//   gövde: { gorsel: "kapak"|"haber-1".."haber-6", item: editorial.items[i] (detailTitle · detailSummary · detailCategory ·
//            sourceUrl), kullanilan?: string[] }
//   → 200 { gorsel, sonuc: "GECTI"|"KALDI", png|null, pngSha256, kahramanNesne, satir, styleVersion, imageModel,
//           checkModel, gorselUsd|null, denetimUsd, sureSn, hataTuru }  ·  400 girdi  ·  401  ·  413  ·  429  ·  500
//   · `hataTuru` (GEÇTİ'de null): `icerik` = denetimden geçmedi (normal) · `kimlik|kredi|model|saglayici|denetim|sure|diger`
//     = altyapı sorunu, HTTP yine 200 → n8n bu alana bakıp koşuyu KIRMIZIYA çevirir (sessiz KALDI olmasın).
//   · 503 KARUSEL_EDITORYAL_TOKEN · HF_CREDENTIALS · ANTHROPIC_API_KEY'den biri yok (uç UYKUDA)
//
// Self-auth ([[api-routes-need-self-auth]]): editoryal ucuyla AYNI jeton (aynı n8n akışı; ikisi de para harcar). Hız sınırı
// jetondan ÖNCE. `HF_CREDENTIALS` = `kimlik:gizli` tek değer (👤 Vercel'e koyar; günlüğe/yanıta yazılmaz). Modeller:
// CAROUSEL_IMAGE_MODEL (Higgsfield, vars. marketing-studio/image) · CAROUSEL_IMAGE_CHECK_MODEL (vars. Haiku 5.5;
// maliyet /admin/ai-kullanim "karusel-gorsel"). Süre: deneme başına Higgsfield ≈30–90 sn → 3 deneme 800 sn tavanında.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 800;

const MAX_BODY_BYTES = 64 * 1024;
// Uç tavanından pay: son deneme yarıda kesilmesin, yanıt yazılabilsin.
const ZAMAN_PAYI_MS = 90_000;

export async function POST(req: Request) {
  const t0 = Date.now();
  const secret = normalizeSocialToken(process.env.KARUSEL_EDITORYAL_TOKEN);
  if (!secret) return NextResponse.json({ hata: "KARUSEL_EDITORYAL_TOKEN tanımlı değil — uç kapalı." }, { status: 503 });
  // Günde 7 çağrı + elle tekrar payı; yanlış jetonla deneme yağmuru da sayılır.
  const limited = await rateLimit("karusel-gorsel", 30, 60 * 60_000);
  if (!limited.ok) {
    return NextResponse.json({ hata: "Çok fazla istek." }, { status: 429, headers: { "Retry-After": String(limited.retryAfter) } });
  }
  if (!socialTokenMatches(req.headers.get("authorization"), secret)) return NextResponse.json({ hata: "Yetkisiz." }, { status: 401 });
  const cred = process.env.HF_CREDENTIALS?.trim();
  if (!cred || !cred.includes(":")) return NextResponse.json({ hata: "HF_CREDENTIALS tanımlı değil — uç kapalı." }, { status: 503 });
  if (!process.env.ANTHROPIC_API_KEY?.trim()) {
    return NextResponse.json({ hata: "ANTHROPIC_API_KEY tanımlı değil — uç kapalı." }, { status: 503 });
  }

  const text = await req.text();
  if (Buffer.byteLength(text) > MAX_BODY_BYTES) return NextResponse.json({ hata: "Gövde çok büyük." }, { status: 413 });
  let govde: unknown;
  try {
    govde = JSON.parse(text);
  } catch {
    return NextResponse.json({ hata: "Gövde JSON değil." }, { status: 400 });
  }

  const client = new Anthropic({ maxRetries: 3 });
  const checkModel = pickModel(process.env, "CAROUSEL_IMAGE_CHECK_MODEL", CHECK_MODEL_DEFAULT);
  try {
    const y = await gorselUret(govde, {
      hf: {
        cred, model: pickModel(process.env, "CAROUSEL_IMAGE_MODEL", IMAGE_MODEL_DEFAULT),
        resolution: process.env.CAROUSEL_IMAGE_RESOLUTION?.trim() || "1k", quality: process.env.CAROUSEL_IMAGE_QUALITY?.trim() || "medium",
      },
      olustur: (params) => trackedCreate(client, "karusel-gorsel", params),
      checkModel,
      sonZaman: t0 + maxDuration * 1000 - ZAMAN_PAYI_MS,
    });
    // İçerik/istem günlüğe YAZILMAZ — yalnız karar + sayaçlar.
    console.log(`[karusel-gorsel] ${y.gorsel}: ${y.sonuc} · ${y.satir.denemeler.length} deneme · ≈${y.gorselUsd ?? "?"} $ + ${y.denetimUsd} $ · ${y.sureSn} sn`);
    return NextResponse.json(y, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    if (err instanceof GirdiHatasi) return NextResponse.json({ hata: err.message }, { status: 400 });
    console.error("[karusel-gorsel] beklenmeyen hata:", err instanceof Error ? err.name : "Error");
    return NextResponse.json({ hata: "Görsel işi tamamlanamadı." }, { status: 500 });
  }
}
