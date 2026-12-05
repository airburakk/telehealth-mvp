// Doctorium Instagram karuseli — YEDEK GÖRSEL ucu (2026-12-04, kütüphane bağlama planı adım 1). YAYINLAMAZ, ÜCRETLİ ÇAĞRI YAPMAZ.
// AI görseli (Vercel /api/karusel/gorsel) bir yuvada KALDI ya da altyapı hatası verdiğinde n8n bu uca sorar; uç onaylı 50 görsellik
// kütüphaneden (👤 04.12 göz onayı) TEK görsel seçer. Zincir (risk belgesi §3): AI → [arşiv: Faz 2] → kütüphane. 👤 03.12: "karuselin
// çıkmaması gibi bir senaryo olmamalı" — denetimsiz AI görseli ASLA yedek olmaz; yedek yalnız manifestteki hash'tir.
//
//   POST /karusel/yedek   Bearer SOCIAL_DIGEST_TOKEN (karusel uçlarıyla aynı kapı)
//        gövde: { gun: "YYYY-MM-DD", gorsel: "kapak"|"haber-1".."haber-6", kategori?: string (editorial.items[i].detailCategory),
//                 kullanilan?: string[] (bu karuselde zaten seçilen kütüphane id'leri, ≤ 6),
//                 gecmis?: {id, gun, kuru?}[] (n8n'in tuttuğu kullanım geçmişi, ≤ 500) }
//        → 200 { gorsel, png (base64), pngSha256, boyut, yedek: {kaynak:"kutuphane", id, sha256, onayli:true, manifestSurum, kural} }
//          400 girdi · 401 · 413 · 503 jeton yok · 503 uygun dosya yok (sunucuda kütüphane eksik/bozuk — KIRMIZI olmalı)
//   GET  /karusel/yedek/durum  (aynı jeton) → { manifestSurum, toplam, hazir, eksik:[id], bozuk:[id] }  — dağıtım doğrulaması
//
// Durumsuz: kullanım geçmişini n8n tutar ve her çağrıda verir. Seçim deterministiktir (gün + yuva tohumlu) → aynı gün yeniden
// koşulursa aynı görsel çıkar (mükerrer/kayan seçim yok). Aynı günün geçmiş kayıtları tazelik hesabına GİRMEZ (yeniden koşu güvenli).
// PNG'ler repoda DEĞİL: <kutuphaneDir>/<id>.png (konteynerde /varlik/kutuphane, salt okunur volume). Seçilen dosyanın sha256'sı
// HER çağrıda manifestle karşılaştırılır; tutmayan dosya atlanır ve günlüğe yazılır. Kalite kapısı aynı manifesti ayrıca denetler.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gunGecerli } from "./karusel-v3.mjs";
import { yetkili } from "./social-rubrik.mjs";

/** @typedef {{id:string, grup:string, kategoriler:string[], kapagaUygun:boolean, sha256:string}} KutuphaneOgesi */
/** @typedef {{kind:string, surum:string, ogeler:KutuphaneOgesi[]}} KutuphaneManifesti */
/** @typedef {{id:string, gun:string, kuru?:boolean}} GecmisKaydi */
/** @typedef {{gun:string, gorsel:string, kategori?:string|null, kullanilan?:string[], gecmis?:GecmisKaydi[]}} SecimGirdisi */

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const VARSAYILAN_MANIFEST = path.join(HERE, "..", "karusel", "kutuphane", "manifest.json");
export const GORSEL_ADLARI = ["kapak", "haber-1", "haber-2", "haber-3", "haber-4", "haber-5", "haber-6"];
export const TAZELIK_GUN = 14;
export const YEDEK_SINIR = { govdeBayt: 64 * 1024, gecmis: 500, kullanilan: 6 };
const GENEL = "*";
const ID_RE = /^kut-[a-z]+-\d{2}$/;
const ARSIV_ONEKI = /^Arşivden\s+/u;

const json = (res, kod, nesne) => {
  const g = Buffer.from(JSON.stringify(nesne), "utf8");
  res.writeHead(kod, { "Content-Type": "application/json; charset=utf-8", "Content-Length": g.length, "Cache-Control": "no-store" });
  res.end(g);
};

function okuGovde(req, limit) {
  return new Promise((resolve, reject) => {
    const parcalar = [];
    let n = 0;
    req.on("data", (c) => {
      n += c.length;
      if (n > limit) { reject(Object.assign(new Error("gövde çok büyük"), { kod: 413 })); req.resume(); return; }
      parcalar.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(parcalar).toString("utf8")));
    req.on("error", reject);
  });
}

/** Manifesti okur ve şekil denetler — bozuk manifestle uç hiç seçim yapmaz (fail-closed).
 * @param {string} [yol] @returns {KutuphaneManifesti} */
export function manifestOku(yol = VARSAYILAN_MANIFEST) {
  const m = JSON.parse(fs.readFileSync(yol, "utf8"));
  if (m?.kind !== "karusel-yedek-kutuphane" || !Array.isArray(m.ogeler) || !m.ogeler.length) throw new Error("manifest şekli geçersiz");
  const idler = new Set();
  for (const o of m.ogeler) {
    if (!ID_RE.test(o?.id ?? "") || idler.has(o.id)) throw new Error(`manifest: geçersiz ya da yinelenen id ${o?.id}`);
    if (!/^[0-9a-f]{64}$/.test(o.sha256 ?? "") || !Array.isArray(o.kategoriler) || typeof o.kapagaUygun !== "boolean") {
      throw new Error(`manifest: ${o.id} alanları eksik`);
    }
    idler.add(o.id);
  }
  return m;
}

export function yedekGovdeDogrula(g) {
  if (!g || typeof g !== "object" || Array.isArray(g)) return { ok: false, hata: "gövde nesne olmalı" };
  if (!gunGecerli(g.gun)) return { ok: false, hata: "gun geçersiz" };
  if (!GORSEL_ADLARI.includes(g.gorsel)) return { ok: false, hata: "gorsel adı geçersiz" };
  if (g.kategori != null && (typeof g.kategori !== "string" || g.kategori.length > 80)) return { ok: false, hata: "kategori metin olmalı" };
  const kul = g.kullanilan ?? [];
  if (!Array.isArray(kul) || kul.length > YEDEK_SINIR.kullanilan || !kul.every((k) => typeof k === "string" && k.length <= 40)) {
    return { ok: false, hata: `kullanilan en çok ${YEDEK_SINIR.kullanilan} id olmalı` };
  }
  const gec = g.gecmis ?? [];
  if (!Array.isArray(gec) || gec.length > YEDEK_SINIR.gecmis
      || !gec.every((x) => x && typeof x.id === "string" && x.id.length <= 40 && gunGecerli(x.gun) && (x.kuru == null || typeof x.kuru === "boolean"))) {
    return { ok: false, hata: `gecmis en çok ${YEDEK_SINIR.gecmis} {id, gun, kuru?} kaydı olmalı` };
  }
  return { ok: true, gun: g.gun, gorsel: g.gorsel, kategori: g.kategori ?? null, kullanilan: kul, gecmis: gec };
}

const gunFarki = (a, b) => Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000);
const tohum = (gun, gorsel, id) => crypto.createHash("sha256").update(`${gun}|${gorsel}|${id}`).digest("hex");

/** Haber akış etiketi ("Akademik", "Arşivden İçtihat" …) → kütüphane kategori anahtarı. */
/** @param {unknown} k @returns {string} */
export const kategoriAnahtari = (k) => (typeof k === "string" ? k.replace(ARSIV_ONEKI, "").trim() : "");

/**
 * SAF sıralama: seçim sırasına dizilmiş adaylar (ilk = seçilecek). Dosya okumaz.
 * Katmanlar: (1) kategori eşleşmesi · (2) genel sağlık ("*") · (3) kütüphanenin geri kalanı. Kapak yuvası yalnız kapağa uygun görsel.
 * Bu karuselde kullanılan id ASLA dönmez. Önce son 14 günde (bugün hariç, KURU kayıtlar hariç) yayınlanmamış olanlar, katman sırasıyla;
 * onlar tükenirse tazeler de aynı sırayla (karusel görsel yüzünden düşmez — K1). Katman içinde: en eski kullanılan/hiç kullanılmamış
 * önce, sonra gün+yuva tohumu (deterministik).
 * @param {KutuphaneManifesti} manifest @param {SecimGirdisi} girdi
 * @returns {(KutuphaneOgesi & {kural:string})[]}
 */
export function adaylariSirala(manifest, { gun, gorsel, kategori, kullanilan = [], gecmis = [] }) {
  const anahtar = kategoriAnahtari(kategori);
  const yasak = new Set(kullanilan);
  const sonKullanim = new Map();
  for (const x of gecmis) {
    if (x.kuru) continue;
    const fark = gunFarki(gun, x.gun);
    if (fark <= 0) continue;                       // bugün (yeniden koşu) ve gelecek kayıtlar sayılmaz
    if (!sonKullanim.has(x.id) || x.gun > sonKullanim.get(x.id)) sonKullanim.set(x.id, x.gun);
  }
  const katman = (o) => (anahtar && o.kategoriler.includes(anahtar) ? 0 : o.kategoriler.includes(GENEL) ? 1 : 2);
  const adaylar = manifest.ogeler
    .filter((o) => !yasak.has(o.id) && (gorsel !== "kapak" || o.kapagaUygun))
    .map((o) => {
      const son = sonKullanim.get(o.id) ?? null;
      const taze = son != null && gunFarki(gun, son) < TAZELIK_GUN;
      return { o, katman: katman(o), taze, son: son ?? "", tohum: tohum(gun, gorsel, o.id) };
    });
  adaylar.sort((a, b) => (a.taze - b.taze) || (a.katman - b.katman) || a.son.localeCompare(b.son) || a.tohum.localeCompare(b.tohum));
  return adaylar.map((a) => ({ ...a.o, kural: `${["kategori", "genel", "kutuphane"][a.katman]}${a.taze ? "+taze" : ""}` }));
}

const pngBoyut = (b) => (b.length >= 24 && b.readUInt32BE(12) === 0x49484452 ? [b.readUInt32BE(16), b.readUInt32BE(20)] : null);

/**
 * @param {object} o
 * @param {string} o.token  SOCIAL_DIGEST_TOKEN — boşsa 503
 * @param {string} o.kutuphaneDir  PNG klasörü (konteynerde /varlik/kutuphane)
 * @param {string} [o.manifestYol]
 * @param {(m:string)=>void} [o.log]
 */
export function createKaruselYedek({ token, kutuphaneDir, manifestYol = VARSAYILAN_MANIFEST, log = () => {} }) {
  let manifest = null;
  const yukle = () => (manifest ??= manifestOku(manifestYol));

  /** Dosyayı oku + hash'i manifestle karşılaştır. null = eksik/bozuk. */
  function dosya(o) {
    let b;
    try { b = fs.readFileSync(path.join(kutuphaneDir, `${o.id}.png`)); } catch { return { durum: "eksik" }; }
    const sha = crypto.createHash("sha256").update(b).digest("hex");
    return sha === o.sha256 ? { durum: "hazir", b, sha } : { durum: "bozuk" };
  }

  async function sec(req, res) {
    let raw;
    try { raw = await okuGovde(req, YEDEK_SINIR.govdeBayt); } catch (e) {
      return json(res, e?.kod === 413 ? 413 : 400, { hata: e?.kod === 413 ? "gövde çok büyük" : "gövde okunamadı" });
    }
    let parsed;
    try { parsed = JSON.parse(raw); } catch { return json(res, 400, { hata: "gövde JSON değil" }); }
    const g = yedekGovdeDogrula(parsed);
    if (!g.ok) return json(res, 400, { hata: g.hata });
    const m = yukle();
    for (const aday of adaylariSirala(m, g)) {
      const d = dosya(aday);
      if (d.durum !== "hazir") { log(`karusel-yedek: ${aday.id} ${d.durum} — atlandı`); continue; }
      log(`karusel-yedek ${g.gun} ${g.gorsel}: ${aday.id} (${aday.kural})`);
      return json(res, 200, {
        gorsel: g.gorsel, png: d.b.toString("base64"), pngSha256: d.sha, boyut: pngBoyut(d.b),
        yedek: { kaynak: "kutuphane", id: aday.id, sha256: d.sha, onayli: true, manifestSurum: m.surum, kural: aday.kural },
      });
    }
    log(`karusel-yedek ${g.gun} ${g.gorsel}: UYGUN DOSYA YOK (kütüphane klasörü eksik/bozuk?)`);
    return json(res, 503, { hata: "kütüphanede uygun dosya yok — sunucudaki kütüphane klasörünü denetleyin" });
  }

  function durum(res) {
    const m = yukle();
    const eksik = [], bozuk = [];
    for (const o of m.ogeler) {
      const d = dosya(o).durum;
      if (d === "eksik") eksik.push(o.id); else if (d === "bozuk") bozuk.push(o.id);
    }
    return json(res, 200, { manifestSurum: m.surum, toplam: m.ogeler.length, hazir: m.ogeler.length - eksik.length - bozuk.length, eksik, bozuk });
  }

  async function handle(req, res) {
    let url;
    try { url = new URL(req.url ?? "/", "http://kart.local"); } catch { return false; }
    const yol = url.pathname;
    if (yol !== "/karusel/yedek" && yol !== "/karusel/yedek/durum") return false;
    const yontem = yol === "/karusel/yedek" ? "POST" : "GET";
    if (req.method !== yontem) { req.resume(); res.setHeader("Allow", yontem); json(res, 405, { hata: "yöntem desteklenmiyor" }); return true; }
    if (!token) { req.resume(); json(res, 503, { hata: "SOCIAL_DIGEST_TOKEN tanımlı değil — uç kapalı" }); return true; }
    if (!yetkili(req.headers.authorization, token)) { req.resume(); json(res, 401, { hata: "yetkisiz" }); return true; }
    try {
      if (yontem === "POST") await sec(req, res); else { req.resume(); durum(res); }
    } catch (e) {
      log(`karusel-yedek: beklenmeyen hata — ${e?.message ?? e}`);
      if (!res.headersSent) json(res, 500, { hata: "yedek seçimi tamamlanamadı (kart günlüğüne bakın)" });
    }
    return true;
  }

  return { handle };
}
