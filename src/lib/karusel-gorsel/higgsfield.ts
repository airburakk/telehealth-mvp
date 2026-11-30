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
  constructor(message: string, readonly kalici = false) { super(message); }
}

async function hf(a: HfAyar, method: string, url: string, body?: unknown, extra?: Record<string, string>): Promise<Record<string, unknown>> {
  const f = a.fetch ?? fetch;
  const res = await f(url.startsWith("http") ? url : HF_API + url, {
    method, body: body === undefined ? undefined : JSON.stringify(body),
    headers: { Authorization: `Key ${a.cred}`, "Content-Type": "application/json", ...(extra ?? {}) },
    signal: AbortSignal.timeout(60_000),
  });
  const metin = await res.text();
  // 401/404: kimlik ya da istek kimliği geçersiz — yeniden denemek anlamsız.
  if (!res.ok) throw new HfHata(`Higgsfield HTTP ${res.status}: ${metin.slice(0, 300)}`, res.status === 401 || res.status === 404);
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
    usd = Number((await hf(a, "POST", `/estimate${yol}`, body)).usd) || null;
  } catch { usd = null; }
  // Aynı istem + deneme + gün = aynı anahtar → belirsiz zaman aşımında yeniden gönderim ikinci kez ÜCRETLENMEZ.
  const gun = new Date(simdi()).toISOString().slice(0, 10);
  const anahtar = createHash("sha256").update(`${a.model}|${JSON.stringify(body)}|${deneme}|${gun}`).digest("hex").slice(0, 40);
  const t0 = simdi();
  const sub = await hf(a, "POST", yol, body, { "Idempotency-Key": anahtar });
  const requestId = typeof sub.request_id === "string" ? sub.request_id : null;
  const durumUrl = typeof sub.status_url === "string" ? sub.status_url : `/requests/${requestId}/status`;
  let st = sub;
  let bekle = 2000;
  while (!BITTI.has(String(st.status))) {
    if (simdi() > sonZaman) throw new HfHata(`Higgsfield zaman aşımı istek=${requestId}`);
    await sleep(bekle);
    bekle = Math.min(bekle * 1.5, 10_000);
    try {
      st = await hf(a, "GET", durumUrl);
    } catch (exc) {
      if (exc instanceof HfHata && exc.kalici) throw exc;   // geçici ağ hatası: sorgulamaya devam
    }
  }
  const images = st.images as { url?: string }[] | undefined;
  if (st.status !== "completed" || !images?.[0]?.url) {
    throw new HfHata(`Higgsfield sonuç=${String(st.status)} istek=${requestId} hata=${String(st.error ?? "").slice(0, 200)}`);
  }
  if (!/^https:\/\//.test(images[0].url)) throw new HfHata("görsel adresi https değil");
  const res = await (a.fetch ?? fetch)(images[0].url, { signal: AbortSignal.timeout(120_000) });
  if (!res.ok) throw new HfHata(`görsel indirilemedi HTTP ${res.status}`);
  return {
    raw: Buffer.from(await res.arrayBuffer()),
    bilgi: { usd, requestId, sureSn: Math.round((simdi() - t0) / 100) / 10, model: a.model, resolution: a.resolution, quality: a.quality },
  };
}
