// Karusel editoryal — deterministik kalite kapıları (Vercel'e taşıma, 2026-11-17 · 👤 "vercelde çalıştır").
// Model ne derse desin, bu kurallar geçmezse öğe DÜŞER. Her kapı [ad, geçti, ayrıntı] döndürür.
//
// KAYNAK: infra/kart/karusel/editoryal/kapilar.py (13–16 Kasım ölçümü + 16.11 düzeltmeleri) — BİREBİR çeviri.
// Eşlik testi tests/unit/karusel-editoryal-kapilar.test.ts, Python'un ürettiği beklenen kararlarla karşılaştırır
// (tests/fixtures/karusel-kapilar-eslik.json). Kuralı burada değiştiren Python'da da değiştirir (kart ucu kapanana dek).
//
// 🪤 Python ↔ JS düzenli ifade farkları (eşlik bunlara dayanır):
//   · Python `\b`/`\w`/`\d` Unicode'dur; JS'de `\b` `u` bayrağıyla bile ASCII'dir ("Fırat"ta ı sözcük harfi sayılmaz →
//     "rat" sözcük başı bulunur = 16.11 hatası geri gelir). Bu yüzden W = [\p{L}\p{N}_] bakışları kullanılır.
//   · Python `len()` kod noktası sayar; JS `.length` UTF-16 birimi → `[...s].length`.

import { kapakYerlesimKontrolu } from "./kapak-sigma";

export type Taslak = { coverTitle: string; coverDeck: string; detailTitle: string; detailSummary: string };
export type KapiItem = { streamLabel?: string; url?: string | null };
export type KapiSonucu = [ad: string, gecti: boolean, ayrinti: string];

export const ALANLAR = ["coverTitle", "coverDeck", "detailTitle", "detailSummary"] as const;
// coverTitle 44 → 52 (27.11, kapilar.py ile aynı): kapak_sigma başlığın kutusuna sığmasını gerçek ölçümle denetliyor; 44 dar
// bir vekildi (23.11 öğe 6: 45 karakterlik başlık dört denemede de kısalmadı, gün KALDI).
export const LIMITS: Record<keyof Taslak, number> = { coverTitle: 52, coverDeck: 125, detailTitle: 72, detailSummary: 270 };
export const MIN_LEN: Record<keyof Taslak, number> = { coverTitle: 12, coverDeck: 30, detailTitle: 20, detailSummary: 90 };

// Doctorium'un kendi iddiası olarak YASAK; kaynak metinde geçiyorsa haber cümlesinde serbest (👤 15.11 Karar 3).
const SOURCE_EXEMPT: [string, string[]][] = [
  ["akredit", ["akredit", "accredit"]],
  ["garanti", ["garanti", "guarantee"]],
  ["kesin tedavi", ["kesin tedavi", "cure"]],
];
// 🔴 "hekim" burada VERİDİR (yayın metninde yasak sözcük) — terim kuralının arama sözlüğü istisnası.
const ALWAYS_BANNED = ["hekim", "uçtan uca", "mucize", "devrim", "çığır", "müjde", "umut ışığı", "kanıtlandı"];

// Klinik öncesi / kayıt bulgusu işaretleri → temkin cümlesi zorunlu. Sonu boşluklu terim = sözcük sonu da aranır.
// 12.12 (kapilar.py ile aynı): iki sınıf. PRECLINICAL = çalışma türünü açıkça söyleyen işaretler → kaynağın HER yerinde.
// PRECLINICAL_ZAYIF = insan çalışmalarında da sık geçen sözcükler → YALNIZ edisyon metninde (başlık + özet), çekilen sayfada
// DEĞİL (30.11–11.12: dört insan çalışması sayfa gövdesi/menüsü/yazar adresindeki "cells"/"hücre"/"animal" yüzünden KALDI).
const PRECLINICAL = ["in vitro", "hücre kültür", "cell line", "cell culture", "mice", "mouse", "murine", "fare", "rat ",
  "sıçan", "drosophila", "zebrafish", "docking", "in silico", "animal model", "hayvan model"];
const PRECLINICAL_ZAYIF = ["cells", "hücre", "animal", "flies", "sinek"];
/** kaynak.ts sourceText'in edisyon metnini çekilen sayfadan ayıran işareti. */
export const SAYFA_AYRACI = "--- KAYNAKTAN OKUNAN METİN ---";
export const CAUTION = ["gösterilmedi", "gösterilmiş değil", "göstermez", "kanıtlanmadı", "henüz", "araştırma duyurusu",
  "tedavi sonucu değil", "klinik yarar", "insanlarda"];
const TRIAL_STREAMS = ["İlaç & Cihaz"];
const INNER_VOICE = ["kaynakta", "kaynak metin", "bilgi bulunma", "belirtilmemiş", "belirtilmemektedir"];
// Sözcük başında aranır; özel adların içindekiler önce çıkarılır (11.12: "Büyükşehir" künyesi "büyük" sanıldı).
const MEVZUAT_EVAL = ["önemli", "kritik", "büyük", "köklü", "yeni dönem", "beklenen", "olumlu", "olumsuz"];
const MEVZUAT_OZEL_AD = ["büyükşehir", "büyük millet meclisi", "büyükelçi"];

const W = "[\\p{L}\\p{N}_]";
const NOT_BEFORE = `(?<!${W})`;
const NOT_AFTER = `(?!${W})`;
// 14.12: “hekim” yasağı sürer; yalnız kaynakta da bulunan tam fakülte adı maskelenir.
const DENTAL_FACULTY = new RegExp(`${NOT_BEFORE}diş\\s+hekimliği\\s+fakültesi${NOT_AFTER}`, "gu");
const OFFICIAL_GAZETTE = /^https:\/\/(?:www\.)?resmigazete\.gov\.tr\//;

const NUM_RE = /\p{Nd}+(?:[.,]\p{Nd}+)?/gu;
const BIN_RE = new RegExp(`${NOT_BEFORE}(\\p{Nd}{1,3})\\s+bin(?:den|de|e|i|in|ler${W}*)?${NOT_AFTER}`, "gu");
const PERSON_RE = new RegExp(`${NOT_BEFORE}(?:Prof|Doç|Dr|Uzm|Op)\\.\\s*(?:Dr\\.\\s*)?[A-ZÇĞİÖŞÜ][a-zçğıöşü]+`, "gu");

/** Kod noktası uzunluğu (Python len). */
export const cpLen = (s: string): number => [...s].length;

/** Türkçe büyük/küçük katlama (Python _fold): İ→i, I→ı, küçült, NFC. */
export function fold(s: string): string {
  return s.replace(/İ/g, "i").replace(/I/g, "ı").toLowerCase().normalize("NFC");
}

function numbers(s: string): string[] {
  return s.match(NUM_RE) ?? [];
}

const numForms = (n: string) => [n, n.replace(/,/g, "."), n.replace(/\./g, ",")];
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const IVF_RE = new RegExp(`in vitro fertili${W}*`, "gu");
/** Sözcük başında arama deseni; sonu boşluklu terim sözcük sonu da ister (kapilar.py _terim). */
const terim = (p: string) => NOT_BEFORE + escapeRe(p.trim()) + (p.endsWith(" ") ? NOT_AFTER : "");
const PRECLINICAL_RE: [string, RegExp][] = PRECLINICAL.map((p) => [p.trim(), new RegExp(terim(p), "u")]);
const ZAYIF_RE: [string, RegExp][] = PRECLINICAL_ZAYIF.map((p) => [p.trim(), new RegExp(terim(p), "u")]);
const MEVZUAT_EVAL_RE: [string, RegExp][] = MEVZUAT_EVAL.map((w) => [w, new RegExp(terim(w), "u")]);
const MEVZUAT_OZEL_AD_RE = MEVZUAT_OZEL_AD.map((a) => new RegExp(terim(a) + `${W}*`, "gu"));

/** Temkin kapısını tetikleyen ilk işaret ve bağlamı; yoksa null (kapilar.py klinik_oncesi_tetik ile birebir). */
export function klinikOncesiTetik(src: string): string | null {
  const fs = fold(src).replace(IVF_RE, " ");
  const ayrac = fs.indexOf(fold(SAYFA_AYRACI));
  const edisyon = ayrac < 0 ? fs : fs.slice(0, ayrac);
  for (const [metin, desenler] of [[fs, PRECLINICAL_RE], [edisyon, ZAYIF_RE]] as const) {
    for (const [p, re] of desenler) {
      const m = re.exec(metin);
      if (m) {
        // Bağlam kod noktası cinsinden ±40 (Python dilimiyle aynı), boşluklar tekleştirilir.
        const cp = [...metin];
        const bas = [...metin.slice(0, m.index)].length;
        const son = bas + [...m[0]].length;
        const baglam = cp.slice(Math.max(0, bas - 40), son + 40).join("").split(/\s+/).filter(Boolean).join(" ");
        return `"${p}" — kaynakta: …${baglam}…`;
      }
    }
  }
  return null;
}

/** A too-long optional cover deck is absent in the published draft; the detail stays byte-identical. */
export function kapakAciklamasiniUyarla(e: Taslak, konum: number): Taslak {
  if (cpLen(e.coverDeck) <= LIMITS.coverDeck) return e;
  const yalniz = { ...e, coverDeck: "" };
  return kapakYerlesimKontrolu(yalniz, konum)[0] ? yalniz : e;
}

export function check(e: Taslak, item: KapiItem, src: string, konum?: number): KapiSonucu[] {
  const out: KapiSonucu[] = [];
  const text = ALANLAR.map((k) => e[k]).join(" ");
  const ft = fold(text);
  const fs = fold(src);

  // 1) uzunluk
  const bad = ALANLAR.filter((k) => !(k === "coverDeck" && e[k] === "" && konum !== undefined) && !(MIN_LEN[k] <= cpLen(e[k]) && cpLen(e[k]) <= LIMITS[k])).map((k) => `${k}=${cpLen(e[k])}`);
  out.push(["uzunluk", bad.length === 0, bad.join(", ")]);

  // 2) sayı kapısı — metindeki her sayı kaynakta (aynı biçimde ya da nokta/virgül eşdeğeriyle) geçmeli.
  // "11 bin" = kaynaktaki "11,000"/"11.000" (YALNIZ "bin" sözcüğüyle; "milyon" bilinçli olarak sıkı kalır).
  // 12.12: çevrim KAYNAĞA da uygulanır — Türkçe kaynak "570 bin" yazınca metindeki aynı "570 bin" reddediliyordu (30.11).
  const srcNums = new Set([...numbers(src), ...numbers(src.replace(BIN_RE, "$1.000"))]);
  const textNum = text.replace(BIN_RE, "$1.000");
  const missing = [...new Set(numbers(textNum).filter((n) => !numForms(n).some((f) => srcNums.has(f))))].sort();
  out.push(["sayilar", missing.length === 0, missing.length ? "kaynakta yok: " + missing.join(", ") : ""]);

  // 3) temkin kapısı — terim SÖZCÜK BAŞINDA aranır ("Fırat" ≠ "rat ").
  // 27.11 (kapilar.py ile aynı): "in vitro fertilization" (tüp bebek) klinik tedavinin adıdır, laboratuvar bulgusu değil.
  // 12.12: ayrıntı tetikleyen işareti + bağlamını söyler (model neden istendiğini bilmeden dört kez aynı yerde kalıyordu).
  const tetik = klinikOncesiTetik(src);
  const trial = TRIAL_STREAMS.includes(item.streamLabel ?? "");
  const need = tetik !== null || trial;
  const has = CAUTION.some((c) => fold(e.detailSummary).includes(c));
  out.push(["temkin", !need || has,
    !need || has ? "" : (tetik !== null ? `klinik öncesi bulgu (${tetik})` : "klinik araştırma kaydı bulgu") + "; temkin cümlesi yok"]);

  // 4) yasak sözcükler
  const officialFaculty = item.streamLabel === "Mevzuat" && OFFICIAL_GAZETTE.test(item.url ?? "") &&
    fs.search(DENTAL_FACULTY) !== -1;
  const hekimText = officialFaculty
    ? ALANLAR.map((key) => fold(e[key]).replace(DENTAL_FACULTY, " ")).join(" ")
    : ft;
  const hits = ALWAYS_BANNED.filter((w) => (w === "hekim" ? hekimText : ft).includes(w));
  hits.push(...SOURCE_EXEMPT.filter(([w, keys]) => ft.includes(w) && !keys.some((k) => fs.includes(k))).map(([w]) => w));
  out.push(["yasak_sozcuk", hits.length === 0, hits.join(", ")]);

  // 5) kaynak adı / URL metne sızmamalı
  const leak = ft.includes("http") || ft.includes("www.");
  out.push(["baglanti_yok", !leak, leak ? "metinde bağlantı var" : ""]);

  // 5b) model iç sesi yayına sızmamalı
  const meta = INNER_VOICE.filter((w) => ft.includes(w));
  out.push(["ic_ses_yok", meta.length === 0, meta.join(", ")]);

  // 5c) kişi adı yok (unvanla anılan kişi)
  const person = [...text.matchAll(PERSON_RE)].map((m) => m[0]);
  out.push(["kisi_adi_yok", person.length === 0, person.join(", ")]);

  // 6) mevzuat: yalnız künye — yorum/değerlendirme sözcüğü yok
  if (item.streamLabel === "Mevzuat") {
    const fm = MEVZUAT_OZEL_AD_RE.reduce((s, re) => s.replace(re, " "), ft);
    const evalw = MEVZUAT_EVAL_RE.filter(([, re]) => re.test(fm)).map(([w]) => w);
    out.push(["mevzuat_kunye", evalw.length === 0, evalw.join(", ")]);
  }

  // 7) kapak sığması (2026-11-26) — kapaktaki KONUMUNUN kutusuna sığıyor mu (kapak-sigma.ts). Konum verilmezse koşmaz.
  if (konum !== undefined) out.push(["kapak_sigma", ...kapakYerlesimKontrolu(e, konum)]);
  return out;
}

export const passed = (r: KapiSonucu[]) => r.every(([, ok]) => ok);
