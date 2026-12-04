/**
 * Editorial correction for one verified SGK notice. Its announcement date
 * remains 2 Dec 2026; the official attachment explicitly gives 4 Dec 2026
 * as the effective date. Do not modify the stored article or its AI summary.
 */
const SGK_2026_47_PATH = "/duyuru/detay/Bedeli-Odenecek-Ilaclar-Listesinde-Yapilan-Duzenlemeler-Hakkinda-Duyuru-202647-2026-12-02-05-00-18";
const SGK_2026_47_PDF = "https://www.sgk.gov.tr/Download/DownloadFile?d=580bed54-dd68-4b16-a48e-1d4abc76a9a0&f=a574008b-132b-4a7b-ae47-ce5fcfa0ac6a.pdf#page=1";

type SgkNotice = { source: string; title: string; url: string | null };

export function sgk202647EffectiveCorrection(notice: SgkNotice, displayedEffective: string | undefined) {
  if (notice.source !== "sgk" || !/\b2026\/47\b/.test(notice.title) ||
      displayedEffective?.normalize("NFC").trim() !== "2 Aralık 2026" || !notice.url) return null;
  try {
    const url = new URL(notice.url);
    if (url.protocol !== "https:" || url.username || url.password || url.port ||
        (url.hostname !== "www.sgk.gov.tr" && url.hostname !== "sgk.gov.tr") ||
        url.pathname.replace(/\/$/, "") !== SGK_2026_47_PATH) return null;
    return { label: "4 Aralık 2026", evidenceUrl: SGK_2026_47_PDF };
  } catch {
    return null;
  }
}
