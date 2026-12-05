// Higgsfield görsel API bağdaştırıcısı — KAYNAK: Atölye gorsel.py `_hf` · `generate_hf` (30.11 ölçüldü).
// Asenkron: POST /<model> → durum sorgula → ilk görseli indir. Kimlik tek değer `kimlik:gizli` (`HF_CREDENTIALS`);
// başlık `Authorization: Key <kimlik:gizli>`. Değer ASLA günlüğe/yanıta yazılmaz.
import { createHash } from "node:crypto";

export const HF_API = "https://api.higgsfield.ai";
export const IMAGE_MODEL_DEFAULT = "marketing-studio/image";

export type HfAyar = {
  cred: string; model: string; resolution: string; quality: string;
  fetch?: typeof fetch; sleep?: (ms: number) => Promise<void>; simdi?: () => number;
};
export type HfSonuc = { usd: number | null; requestId: string | null; sureSn: number; model: string; resolution: string; quality: string };

const BITTI = new Set(["completed", "failed", "nsfw", "canceled"]);

export class HfHata extends Error {
  /** `durum`: Higgsfield HTTP kodu (yalnız HTTP yanıtından doğan hatada); hata türü sınıflandırması bunu okur. */
  constructor(message: string, readonly kalici = false, readonly durum: number | null = null) { super(message); }
}

/** Yeniden denemenin aynı sonucu vereceği HTTP kodları: 401 kimlik · 402 kredi/ödeme · 404 model ya da istek kimliği. */
export const HF_KALICI_DURUMLAR: ReadonlySet<number> = new Set([401, 402, 404]);

/** İstek süresi: kendi üst sınırı ile `sonZaman`'a kalan sürenin küçüğü (en az 1 sn) — uç Vercel tavanını aşmasın. */
export function istekSuresi(ustSinirMs: number, sonZaman: number, simdi: number): number {
  return Math.max(1000, Math.min(ustSinirMs, sonZaman - simdi));
}

async function hf(a: HfAyar, sonZaman: number, method: string, url: string, body?: unknown, extra?: Record<string, string>): Promise<Record<string, unknown>> {
  const f = a.fetch ?? fetch;
  const res = await f(url.startsWith("http") ? url : HF_API + url, {
    method, body: body === undefined ? undefined : JSON.stringify(body),
    headers: { Authorization: `Key ${a.cred}`, "Content-Type": "application/json", ...(extra ?? {}) },
    signal: AbortSignal.timeout(istekSuresi(60_000, sonZaman, (a.simdi ?? Date.now)())),
  });
  const metin = await res.text();
  // 401/402/404: kimlik, kredi ya da model/istek kimliği — yeniden denemek anlamsız.
  if (!res.ok) throw new HfHata(`Higgsfield HTTP ${res.status}: ${metin.slice(0, 300)}`, HF_KALICI_DURUMLAR.has(res.status), res.status);
  return metin ? (JSON.parse(metin) as Record<string, unknown>) : {};
}

/** Gönder → 2 sn'den 10 sn'ye artan aralıkla durum sorgula → ilk görseli indir. `sonZaman`: mutlak son an (ms). */
export async function hfUret(a: HfAyar, prompt: string, aspect: string, deneme: number, sonZaman: number): Promise<{ raw: Buffer; bilgi: HfSonuc }> {
  const simdi = a.simdi ?? Date.now;
  const sleep = a.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const body = { prompt, resolution: a.resolution, aspect_ratio: aspect, quality: a.quality, enhance_prompt: false };
  const yol = `/${a.model}`;
  let usd: number | null = null;
  try {   // tahmin yalnız kayıt içindir; üretimi durdurmaz
    usd = Number((await hf(a, sonZaman, "POST", `/estimate${yol}`, body)).usd) || null;
  } catch { usd = null; }
  // Aynı istem + deneme + gün = aynı anahtar → belirsiz zaman aşımında yeniden gönderim ikinci kez ÜCRETLENMEZ.
  const gun = new Date(simdi()).toISOString().slice(0, 10);
  const anahtar = createHash("sha256").update(`${a.model}|${JSON.stringify(body)}|${deneme}|${gun}`).digest("hex").slice(0, 40);
  const t0 = simdi();
  if (simdi() > sonZaman) throw new HfHata("süre doldu (gönderim öncesi)");
  const sub = await hf(a, sonZaman, "POST", yol, body, { "Idempotency-Key": anahtar });
  const requestId = typeof sub.request_id === "string" ? sub.request_id : null;
  const durumUrl = typeof sub.status_url === "string" ? sub.status_url : `/requests/${requestId}/status`;
  let st = sub;
  let bekle = 2000;
  while (!BITTI.has(String(st.status))) {
    if (simdi() > sonZaman) throw new HfHata(`Higgsfield zaman aşımı istek=${requestId}`);
    await sleep(bekle);
    bekle = Math.min(bekle * 1.5, 10_000);
    try {
      st = await hf(a, sonZaman, "GET", durumUrl);
    } catch (exc) {
      if (exc instanceof HfHata && exc.kalici) throw exc;   // geçici ağ hatası: sorgulamaya devam
    }
  }
  const images = st.images as { url?: string }[] | undefined;
  if (st.status !== "completed" || !images?.[0]?.url) {
    throw new HfHata(`Higgsfield sonuç=${String(st.status)} istek=${requestId} hata=${String(st.error ?? "").slice(0, 200)}`);
  }
  if (!/^https:\/\//.test(images[0].url)) throw new HfHata("görsel adresi https değil");
  const res = await (a.fetch ?? fetch)(images[0].url, { signal: AbortSignal.timeout(istekSuresi(120_000, sonZaman, simdi())) });
  if (!res.ok) throw new HfHata(`görsel indirilemedi HTTP ${res.status}`);
  return {
    raw: Buffer.from(await res.arrayBuffer()),
    bilgi: { usd, requestId, sureSn: Math.round((simdi() - t0) / 100) / 10, model: a.model, resolution: a.resolution, quality: a.quality },
  };
}
