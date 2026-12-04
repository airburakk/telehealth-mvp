/**
 * Official public announcement lists. Parse only publisher cards/rows, never arbitrary links.
 * Date and text come from the list; no guessed deadlines, clinical guidance or external detail fetch.
 */
export const OFFICIAL_NOTICE_SOURCES = {
  osym: { url: "https://www.osym.gov.tr/Duyurular/Index", name: "ÖSYM", category: "meslek" },
  turkmsic: { url: "https://www.turkmsic.org/basvurular", name: "Türk Tıp Öğrencileri Birliği", category: "meslek" },
  "titck-duyuru": { url: "https://www.titck.gov.tr/duyuru", name: "TİTCK", category: "ilac-cihaz" },
} as const;
export type OfficialNoticeSource = keyof typeof OFFICIAL_NOTICE_SOURCES;
export type OfficialNotice = { id: string; title: string; url: string; publishedAt: Date; summary: string };

const MONTHS = ["ocak", "şubat", "mart", "nisan", "mayıs", "haziran", "temmuz", "ağustos", "eylül", "ekim", "kasım", "aralık"];
const MAX_RESULTS = 16;
const MAX_BYTES = 4 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 55_000;
const DAY = 86_400_000;

function plain(html: string): string {
  return html.replace(/<[^>]*>/g, " ")
    .replace(/&#(x[0-9a-f]+|\d+);/gi, (_, raw: string) => {
      const cp = raw[0].toLowerCase() === "x" ? parseInt(raw.slice(1), 16) : Number(raw);
      return cp > 0 && cp <= 0x10ffff && !(cp >= 0xd800 && cp <= 0xdfff) ? String.fromCodePoint(cp) : " ";
    })
    .replace(/&(?:amp|nbsp|quot|apos|lt|gt);/gi, (key) =>
      ({ "&amp;": "&", "&nbsp;": " ", "&quot;": '"', "&apos;": "'", "&lt;": "<", "&gt;": ">" })[key.toLowerCase()] ?? " ")
    .replace(/\s+/g, " ").trim();
}

function attr(tag: string, name: string): string {
  return tag.match(new RegExp("(?:^|\\s)" + name + "\\s*=\\s*(?:\"([^\"]*)\"|'([^']*)')", "i"))?.slice(1).find(Boolean) ?? "";
}

function classMatch(tag: string, cls: string): boolean {
  return attr(tag, "class").split(/\s+/).includes(cls);
}

function field(block: string, tag: string, cls: string): string {
  for (const m of block.matchAll(new RegExp("<" + tag + "\\b([^>]*)>([\\s\\S]*?)<\\/" + tag + ">", "gi"))) {
    if (classMatch(m[1], cls)) return plain(m[2]);
  }
  return "";
}

function exactDay(year: number, month: number, day: number): Date | null {
  if (year < 2020 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const d = new Date(Date.UTC(year, month - 1, day));
  if (d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) return null;
  return d;
}

function announcementDay(value: string): Date | null {
  const numeric = /^(\d{1,2})\.(\d{2})\.(\d{4})$/.exec(value);
  if (numeric) return exactDay(+numeric[3], +numeric[2], +numeric[1]);
  const words = /^(\d{1,2}) (\p{L}+) (\d{4})$/u.exec(value);
  if (words) return exactDay(+words[3], MONTHS.indexOf(words[2].toLocaleLowerCase("tr-TR")) + 1, +words[1]);
  return null;
}

function canonical(source: OfficialNoticeSource, href: string): URL | null {
  const base = new URL(OFFICIAL_NOTICE_SOURCES[source].url);
  try {
    const url = new URL(href, base);
    if (url.protocol !== "https:" || url.port || url.username || url.password ||
      ![base.hostname, base.hostname.replace(/^www\./, "")].includes(url.hostname)) return null;
    url.hostname = base.hostname;
    url.pathname = url.pathname.replace(/\/+$/, "");
    url.search = "";
    url.hash = "";
    return url;
  } catch { return null; }
}

const EXAM = /(?:^|[^\p{L}\p{N}])(?:DUS|TUS|YDUS|STS\s+(?:Tıp Doktorluğu|Diş Hekimliği))(?![\p{L}\p{N}])/iu;
const EXAM_NOTICE = /başvuru|tercih|sınav(?:a)? giriş|sonu[cç]|yerle[şs]tirme|k[ıi]lavuz|takvim|ertelen|de[ğg]i[şs]iklik|düzeltme|iptal/iu;
const EXAM_SKIP = /say[ıi]sal bilgi|istatistik|temel soru kitap[çc][ıi][ğg][ıi]|aday cevaplar[ıi]|cevap anahtar[ıi]/iu;
const RECALL_OR_OUT_OF_SCOPE = /blokaj|geri\s+[çc]ek|kozmetik|biyosidal|veteriner/iu;
const MEDICAL_TITCK = /ilaç|t[ıi]bbi\s+(?:cihaz|ürün)|ruhsat|farmakope|p[aä]edform|klinik\s+ara[şs]t[ıi]rma|farmakovijilans|a[şs][ıi]/iu;
const STUDENT_APPLICATION = /başvuru|ba[şs]vur/iu;
const STUDENT_RELEVANCE = /tak[ıi]m|(?:[çc]al[ıi][şs]ma|kongre)\s+(?:grubu|kolu)|kongre|de[ğg]i[şs]im|staj|e[ğg]itim|burs|bilimsel|ara[şs]t[ıi]rma|görü[şs]\s+bildirisi|çalıştay|atölye/iu;
const STUDENT_SKIP = /stratejik plan|i[çc]\s+denetim|ihale|mali\s+rapor/iu;

export function parseOfficialNotices(source: OfficialNoticeSource, html: string, now = new Date()): OfficialNotice[] {
  const found = new Map<string, OfficialNotice>();
  let publisherRecords = 0;
  // Look back up to 21 days on first run, but not beyond the publisher list.
  const nextTrDay = Math.floor((Number(now) + 3 * 3_600_000) / DAY) * DAY + DAY;
  const add = (id: string, url: URL, title: string, publishedAt: Date | null, summary = "") => {
    if (!id || !title || title.length > 450 || !publishedAt ||
        +publishedAt >= nextTrDay || +publishedAt < nextTrDay - 22 * DAY) return;
    const prior = found.get(id);
    // ÖSYM can list both a short slug and a timestamped alias for the same notice.
    // Prefer the real short link when published by the list; never invent a URL.
    if (prior && !(source === "osym" && url.pathname === "/" + id && prior.url !== url.href)) return;
    found.set(id, { id, title, url: url.href, publishedAt, summary: summary.slice(0, 500) });
  };

  if (source === "turkmsic") {
    for (const row of html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
      const cells = [...row[1].matchAll(/<td\b([^>]*)>([\s\S]*?)<\/td>/gi)];
      const titleCell = cells.find(c => classMatch(c[1], "views-field-title"));
      const dateCell = cells.find(c => classMatch(c[1], "views-field-field-kgcbasvurutarihi"));
      const a = /<a\b([^>]*)>([\s\S]*?)<\/a>/i.exec(titleCell?.[2] ?? "");
      const url = a && canonical(source, attr(a[1], "href"));
      if (!url || !/^\/(?:index\.php\/)?basvurular\/[a-z0-9-]+$/i.test(url.pathname) || !dateCell) continue;
      url.pathname = url.pathname.replace(/^\/index\.php\//, "/");
      const times = [...dateCell[2].matchAll(/<time\b([^>]*)>([\s\S]*?)<\/time>/gi)];
      if (times.length !== 2) continue;
      const stamps = times.map(t => attr(t[1], "datetime"));
      if (stamps.some(stamp => !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(stamp))) continue;
      const [start, end] = stamps.map(stamp => new Date(stamp));
      if (!Number.isFinite(+start) || !Number.isFinite(+end) || end <= start ||
          [start, end].some((date, i) => date.toISOString().replace(".000Z", "Z") !== stamps[i])) continue;
      publisherRecords++;
      const title = plain(a[2]);
      if (start > now || end <= now || !STUDENT_APPLICATION.test(title) || !STUDENT_RELEVANCE.test(title) || STUDENT_SKIP.test(title)) continue;
      const deadline = new Intl.DateTimeFormat("tr-TR", { timeZone: "Europe/Istanbul", day: "2-digit", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(end);
      // Başlangıç zamanı listede yer alan resmî başvuru başlangıcıdır, yayın saati olduğu iddia edilmez.
      add(url.pathname.split("/").at(-1) ?? "", url, title, start, "Duyuruda belirtilen son başvuru: " + deadline + " (Türkiye saati). Başvuru koşulları resmî ilanda.");
    }
  } else {
    for (const a of html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
      const osym = source === "osym";
      if (!classMatch(a[1], osym ? "duyuru-list-item" : "announcement-v2-card")) continue;
      const url = canonical(source, attr(a[1], "href"));
      if (!url) continue;
      const slug = url.pathname.split("/").at(-1) ?? "";
      if (!(osym ? /^\/[a-z0-9-]+$/i : /^\/duyuru\/[a-z0-9-]+$/i).test(url.pathname)) continue;
      const title = osym ? field(a[2], "span", "duyuru-list-title") : field(a[2], "h2", "announcement-v2-title");
      const date = osym
        ? [field(a[2], "span", "duyuru-list-day"), field(a[2], "span", "duyuru-list-my")].join(" ")
        : field(a[2], "span", "anno-badge-date");
      const day = announcementDay(date.trim());
      if (!day || !title) continue;
      publisherRecords++;
      if (osym) {
        const topic = title.toLocaleLowerCase("tr-TR");
        if (EXAM.test(topic) && EXAM_NOTICE.test(topic) && !EXAM_SKIP.test(topic)) add(slug.replace(/-20\d{15}$/, ""), url, title, day);
      } else {
        const context = plain(a[2]).toLocaleLowerCase("tr-TR");
        if (!RECALL_OR_OUT_OF_SCOPE.test(context) && MEDICAL_TITCK.test(context)) {
          const id = attr(a[1], "id");
          add(/^\d+$/.test(id) ? id : slug, url, title, day, field(a[2], "div", "announcement-v2-desc"));
        }
      }
    }
  }
  if (!publisherRecords) throw new Error("beklenen duyuru liste yapısı veya tarihleri bulunamadı");
  return [...found.values()].sort((a, b) => +b.publishedAt - +a.publishedAt).slice(0, MAX_RESULTS);
}

/** Fixed public endpoints, bounded response time/bytes; no redirect or detail-page traversal. */
export async function fetchOfficialNotices(source: OfficialNoticeSource, fetcher: typeof fetch = fetch): Promise<OfficialNotice[]> {
  const response = await fetcher(OFFICIAL_NOTICE_SOURCES[source].url, {
    cache: "no-store", redirect: "manual", credentials: "omit", signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    headers: { Accept: "text/html", "User-Agent": "Doctorium-Source-Monitor/1.0" },
  });
  if (!response.ok || !response.headers.get("content-type")?.toLowerCase().includes("text/html")) {
    await response.body?.cancel();
    throw new Error("duyuru listesi HTTP " + response.status + " / beklenmeyen içerik türü");
  }
  const reader = response.body?.getReader();
  if (!reader) throw new Error("duyuru yanıtı boş");
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BYTES) throw new Error("duyuru listesi boyut sınırını aştı");
      chunks.push(value);
    }
  } finally {
    try { await reader.cancel(); } finally { reader.releaseLock(); }
  }
  const decoder = new TextDecoder("utf-8");
  const html = chunks.map(chunk => decoder.decode(chunk, { stream: true })).join("") + decoder.decode();
  return parseOfficialNotices(source, html);
}
