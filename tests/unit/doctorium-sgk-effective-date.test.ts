import { describe, expect, it } from "vitest";
import { sgk202647EffectiveCorrection } from "@/lib/doctorium-sgk-effective-date";

const item = {
  source: "sgk",
  title: "Bedeli Ödenecek İlaçlar Listesinde Yapılan Düzenlemeler Hakkında Duyuru 2026/47",
  url: "https://www.sgk.gov.tr/duyuru/detay/Bedeli-Odenecek-Ilaclar-Listesinde-Yapilan-Duzenlemeler-Hakkinda-Duyuru-202647-2026-12-02-05-00-18",
  publishedAt: new Date("2026-12-02T00:00:00Z"),
  id: "cmx6wsjq2000hl807uoj6kjhg",
};

describe("SGK 2026/47 display-only correction", () => {
  it("shows the verified effective date and attachment without modifying the article", () => {
    const original = structuredClone(item);
    expect(sgk202647EffectiveCorrection(item, "2 Aralık 2026")).toEqual({
      label: "4 Aralık 2026",
      evidenceUrl: "https://www.sgk.gov.tr/Download/DownloadFile?d=580bed54-dd68-4b16-a48e-1d4abc76a9a0&f=a574008b-132b-4a7b-ae47-ce5fcfa0ac6a.pdf#page=1",
    });
    expect(item).toEqual(original);
  });
  it("leaves any other notice, source and existing effective text alone", () => {
    expect(sgk202647EffectiveCorrection({ ...item, title: item.title.replace("2026/47", "2026/46") }, "2 Aralık 2026")).toBeNull();
    expect(sgk202647EffectiveCorrection({ ...item, source: "other" }, "2 Aralık 2026")).toBeNull();
    expect(sgk202647EffectiveCorrection({ ...item, url: item.url.replace("sgk.gov.tr", "other.example") }, "2 Aralık 2026")).toBeNull();
    expect(sgk202647EffectiveCorrection({ ...item, url: item.url + "-different" }, "2 Aralık 2026")).toBeNull();
    expect(sgk202647EffectiveCorrection(item, "4 Aralık 2026")).toBeNull();
    expect(sgk202647EffectiveCorrection(item, undefined)).toBeNull();
  });
});
