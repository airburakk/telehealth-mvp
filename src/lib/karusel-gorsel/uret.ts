// Karusel TEK görsel: üret (Higgsfield) → PNG'ye çevir → denetle (Claude görü) → en çok 3 deneme. YAYINLAMAZ, DB'ye YAZMAZ.
// KAYNAK: Atölye gorsel.py `main` döngüsü. Vercel yanıt sınırı (4,5 MB) yüzünden uç günü değil TEK görseli üretir;
// n8n 6 haberi sırayla, kapağı EN SON çağırır ve geçen görsellerin `kahramanNesne`'sini sonraki çağrıya `kullanilan`
// olarak verir (v4.3 tekrar engeli). Satır (`satir`) = gorsel.py QA-gorsel.json `gorseller[]` öğesi BİREBİR şema —
// kart'taki kalite_kapisi.py `_kabul_edilen_gorsel` bunu okur: GEÇTİ için TAM BİR geçen deneme + sha256 = dönen PNG.
// İnsan onayı YOK (👤 15.11): 3 denemede geçmezse `sonuc: KALDI`, `png: null`, `yedekGerekli: true` → n8n yuvayı kart
// `POST /karusel/yedek` ile onaylı kütüphaneden doldurur (2026-12-04; denetimsiz AI görseli ASLA yedek olmaz).
// `hataTuru` (03.12): KALDI'nın NEDENİ. `icerik` = görsel üretildi ama denetimden geçmedi (normal sonuç); diğerleri altyapı
// sorunudur (kimlik/kredi/model/sağlayıcı/denetim/süre) ve n8n'de koşuyu KIRMIZIYA çevirir — yoksa 200+KALDI sessiz kalır.
import { createHash } from "node:crypto";
import sharp from "sharp";
import { denetimGecti, denetle, type Denetim, type Olustur } from "./denetim";
import { HfHata, hfUret, type HfAyar, type HfSonuc } from "./higgsfield";
import { istemKur, STYLE_VERSION, type GorselOgesi } from "./istem";

export const DENEME_SAYISI = 3;
export const GORSEL_ADLARI = ["kapak", "haber-1", "haber-2", "haber-3", "haber-4", "haber-5", "haber-6"] as const;
export type GorselAdi = (typeof GORSEL_ADLARI)[number];
export const HATA_TURLERI = ["icerik", "kimlik", "kredi", "model", "saglayici", "denetim", "sure", "diger"] as const;
export type HataTuru = (typeof HATA_TURLERI)[number];
/** Altyapı hatası mı? (`icerik` dışındaki her tür) — n8n bunu koşuyu kırmızıya çevirmek için kullanır. */
export const altyapiHatasi = (t: HataTuru | null): boolean => t !== null && t !== "icerik";
// USD / MTok (giriş, çıkış) — karusel-editoryal ile aynı tablo (claude-api fiyat önbelleği). Tahminîdir; Console esastır.
const PRICES: Record<string, [number, number]> = {
  "claude-haiku-5-5": [0.1, 0.5], "claude-haiku-4-5": [1.0, 5.0], "claude-sonnet-5-5": [2.0, 10.0],
};

export type DenemeKaydi =
  | { deneme: number; hata: string }
  | { deneme: number; denetim: Denetim; gecti: boolean; usage: HfSonuc; sha256: string };
export type GorselSatiri = {
  gorsel: GorselAdi; sourceUrl: string | null; sonuc: "GECTI" | "KALDI"; yedekGerekli: boolean;
  boyut: [number, number] | null; denemeler: DenemeKaydi[];
};
export type GorselYaniti = {
  gorsel: GorselAdi; sonuc: "GECTI" | "KALDI"; png: string | null; pngSha256: string | null; kahramanNesne: string | null;
  satir: GorselSatiri; styleVersion: string; imageModel: string; checkModel: string;
  gorselUsd: number | null; denetimUsd: number; sureSn: number;
  /** GEÇTİ'de null. KALDI'da neden; `satir` şeması (kart kalite kapısı sözleşmesi) DEĞİŞMEZ, alan yalnız üst düzeyde. */
  hataTuru: HataTuru | null;
};
export type GorselSecenek = {
  hf: HfAyar; olustur: Olustur; checkModel: string; sonZaman: number; simdi?: () => number;
  /** Testte sahte; varsayılan sharp (RGB PNG — gorsel.py `Image.convert('RGB').save(PNG)` karşılığı). */
  pngYap?: (raw: Buffer) => Promise<{ png: Buffer; boyut: [number, number] }>;
};

export class GirdiHatasi extends Error {}

// Vercel yanıt sınırı 4,5 MB; base64 ≈ ×1,37 → PNG en çok 3 MB. Kart görsel kutusu ≈936 px geniş → 1600 px fazlasıyla yeter
// (Higgsfield "1k" bugün 1344×752 veriyor; büyütülmez, yalnız daha büyük gelirse küçültülür).
export const PNG_AZAMI_BAYT = 3 * 1024 * 1024;
export const PNG_AZAMI_GENISLIK = 1600;

async function sharpPng(raw: Buffer): Promise<{ png: Buffer; boyut: [number, number] }> {
  const { data, info } = await sharp(raw).removeAlpha().resize({ width: PNG_AZAMI_GENISLIK, withoutEnlargement: true })
    .png({ compressionLevel: 9 }).toBuffer({ resolveWithObject: true });
  return { png: data, boyut: [info.width, info.height] };
}

const kisa = (x: unknown, n: number) => (x instanceof Error ? x.message : String(x)).slice(0, n);

type Asama = "uretim" | "png" | "denetim";
const KREDI_DESENI = /credit|balance|insufficient|quota|payment|billing/i;

/** Bir denemenin hatasını, düştüğü aşamaya göre türe ayırır. Metin desenleri yalnız Higgsfield yanıtına uygulanır. */
export function hataTuruBul(exc: unknown, asama: Asama): HataTuru {
  const m = kisa(exc, 600);
  if (/süre doldu|zaman aşımı/i.test(m) && !(exc instanceof HfHata && exc.durum != null)) return "sure";
  if (asama === "denetim") return "denetim";
  if (asama === "png") return "diger";
  if (!(exc instanceof HfHata)) return "saglayici";   // ağ hatası, AbortSignal zaman aşımı vb.
  if (exc.durum === 401) return "kimlik";
  if (exc.durum === 402 || (exc.durum != null && KREDI_DESENI.test(m))) return "kredi";
  if (exc.durum === 404) return "model";
  if (/sonuç=nsfw/.test(m)) return "icerik";   // sağlayıcının kendi içerik denetimi: görsel konusu sorunu, altyapı değil
  return "saglayici";
}

/** Gövdeyi denetler: `gorsel` adı, öğe metni (editorial.items[i] AYNEN), `kullanilan` (≤ 6 kısa ad). */
export function girdiOku(g: unknown): { gorsel: GorselAdi; item: GorselOgesi; kullanilan: string[] } {
  const o = (g ?? {}) as { gorsel?: unknown; item?: unknown; kullanilan?: unknown };
  if (typeof o.gorsel !== "string" || !(GORSEL_ADLARI as readonly string[]).includes(o.gorsel)) throw new GirdiHatasi("gorsel adı geçersiz");
  const it = (o.item ?? {}) as Record<string, unknown>;
  if (typeof it.detailTitle !== "string" || !it.detailTitle.trim() || typeof it.detailSummary !== "string") throw new GirdiHatasi("item.detailTitle/detailSummary eksik");
  if (it.detailTitle.length > 300 || it.detailSummary.length > 1000) throw new GirdiHatasi("item metni çok uzun");
  for (const k of ["detailCategory", "sourceUrl"] as const) {
    if (it[k] != null && typeof it[k] !== "string") throw new GirdiHatasi(`item.${k} metin değil`);
  }
  const kul = o.kullanilan ?? [];
  if (!Array.isArray(kul) || kul.length > 6 || !kul.every((k) => typeof k === "string" && k.trim() && k.length <= 80)) {
    throw new GirdiHatasi("kullanilan en çok 6 kısa metin olmalı");
  }
  return {
    gorsel: o.gorsel as GorselAdi,
    item: { detailTitle: it.detailTitle, detailSummary: it.detailSummary, detailCategory: (it.detailCategory as string | undefined) ?? null, sourceUrl: (it.sourceUrl as string | undefined) ?? null },
    kullanilan: kul as string[],
  };
}

export async function gorselUret(girdi: unknown, o: GorselSecenek): Promise<GorselYaniti> {
  const { gorsel, item, kullanilan } = girdiOku(girdi);   // ücretli çağrıdan ÖNCE girdi denetimi
  const simdi = o.simdi ?? Date.now;
  const pngYap = o.pngYap ?? sharpPng;
  const lead = gorsel === "kapak";
  const slot = lead ? 0 : Number(gorsel.split("-")[1]);   // renk + açı sıraya bağlı (gorsel.py ile aynı)
  const istem = istemKur(item, lead, slot, kullanilan);
  const t0 = simdi();
  const log: DenemeKaydi[] = [];
  let inp = 0, out = 0, hfUsd = 0, hfSayili = false;
  let kabul: { png: Buffer; sha: string; boyut: [number, number]; nesne: string } | null = null;
  let sonTur: HataTuru | null = null;
  let denetimeUlasti = false;

  for (let deneme = 1; deneme <= DENEME_SAYISI && !kabul; deneme++) {
    if (simdi() > o.sonZaman) { log.push({ deneme, hata: "süre doldu (uç tavanı)" }); sonTur = "sure"; break; }
    let asama: Asama = "uretim";
    try {
      const { raw, bilgi } = await hfUret(o.hf, istem, "16:9", deneme, o.sonZaman);
      asama = "png";
      if (bilgi.usd != null) { hfUsd += bilgi.usd; hfSayili = true; }
      const { png, boyut } = await pngYap(raw);
      // Denetimden ÖNCE: yanıta sığmayacak görsel için model ücreti harcanmaz.
      if (png.length > PNG_AZAMI_BAYT) throw new Error(`PNG çok büyük (${png.length} bayt > ${PNG_AZAMI_BAYT})`);
      asama = "denetim";
      const { denetim, usage } = await denetle(o.olustur, o.checkModel, png, item, kullanilan);
      inp += usage.input_tokens;
      out += usage.output_tokens;
      const sha = createHash("sha256").update(png).digest("hex");
      const gecti = denetimGecti(denetim);
      log.push({ deneme, denetim, gecti, usage: bilgi, sha256: sha });
      denetimeUlasti = true;
      if (gecti) kabul = { png, sha, boyut, nesne: denetim.kahraman_nesne };
    } catch (exc) {   // bir deneme düşer, görsel devam eder
      log.push({ deneme, hata: kisa(exc, 400) });
      sonTur = hataTuruBul(exc, asama);
      // Kalıcı hata (401 kimlik / 404): yeniden denemek aynı sonucu verir → kalan denemeler harcanmaz.
      if (exc instanceof HfHata && exc.kalici) break;
    }
  }

  const [pi, po] = PRICES[o.checkModel] ?? [0, 0];
  const satir: GorselSatiri = {
    gorsel, sourceUrl: item.sourceUrl ?? null, sonuc: kabul ? "GECTI" : "KALDI", yedekGerekli: !kabul,
    boyut: kabul ? kabul.boyut : null, denemeler: log,
  };
  return {
    gorsel, sonuc: satir.sonuc, png: kabul ? kabul.png.toString("base64") : null, pngSha256: kabul?.sha ?? null,
    kahramanNesne: kabul?.nesne ?? null, satir, styleVersion: STYLE_VERSION, imageModel: o.hf.model, checkModel: o.checkModel,
    // Higgsfield bazı modellerde dolar tahmini vermiyor → null = "sağlayıcı sayı vermedi" (Console'dan okunur).
    gorselUsd: hfSayili ? Math.round(hfUsd * 1e4) / 1e4 : null,
    denetimUsd: Math.round((inp / 1e6 * pi + out / 1e6 * po) * 1e5) / 1e5,
    sureSn: Math.round((simdi() - t0) / 100) / 10,
    // En az bir görsel denetimden döndüyse sorun içeriktir (sağlayıcı ve denetim o koşuda çalıştı); hiç dönmediyse
    // son denemenin altyapı nedeni. Kredi bir haberin ortasında biterse sonraki haberler tam altyapı hatası verir.
    hataTuru: kabul ? null : denetimeUlasti ? "icerik" : (sonTur ?? "diger"),
  };
}
