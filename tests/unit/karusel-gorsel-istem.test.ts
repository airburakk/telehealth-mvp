// Karusel görsel istemi — Python ↔ TypeScript EŞLİK kilidi (Vercel'e taşıma, 2026-11-30).
// Fikstür Atölye `sources/karusel/eslik_gorsel_uret.py` ile gorsel.py'den üretildi; TS her vakada BİREBİR aynı istemi vermeli.
// `kilit14` = Atölye test_gorsel_istem.py'deki onaylı v4.3 stil kilidi (14 Kasım öğeleri, 7 istem).
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import eslik from "./karusel-gorsel-istem-eslik.json";
import { ANGLES, GREEN_ACCENTS, istemKur, sahneIpucu, STYLE_VERSION, type GorselOgesi } from "@/lib/karusel-gorsel/istem";
import { CHECK_SYSTEM } from "@/lib/karusel-gorsel/denetim";

type Vaka = { ad: string; item: GorselOgesi; lead: boolean; slot: number; kullanilan: string[]; istem: string; sahne: string };
const vakalar = eslik.vakalar as Vaka[];

describe("görsel istemi — Python eşliği", () => {
  it("fikstür v4.3 ve dolu", () => {
    expect(eslik.styleVersion).toBe(STYLE_VERSION);
    expect(vakalar.length).toBeGreaterThanOrEqual(20);
  });
  it.each(vakalar.map((v) => [v.ad, v] as const))("%s", (_ad, v) => {
    expect(sahneIpucu(v.item)).toBe(v.sahne);
    expect(istemKur(v.item, v.lead, v.slot, v.kullanilan)).toBe(v.istem);
  });
  it("onaylı v4.3 stil kilidi (14 Kasım, 7 istem)", () => {
    const blob = vakalar.slice(0, 7).map((v) => istemKur(v.item, v.lead, v.slot, v.kullanilan)).join("\n====\n");
    expect(createHash("sha256").update(blob).digest("hex")).toBe(eslik.kilit14);
    expect(eslik.kilit14).toBe("d9984b2cbf87fa4d6adf23b3cc64aa9ec7a622e3563d6a502fbe2b563cc5a428");
  });
  it("denetim istemi gorsel.py CHECK_SYSTEM ile aynı", () => {
    expect(CHECK_SYSTEM).toBe(eslik.checkSystem);
  });
});

describe("çeşitlilik", () => {
  it("7 kartta 7 farklı yeşil kaynağı ve kamera açısı", () => {
    const ps = vakalar.slice(0, 7).map((v) => istemKur(v.item, v.lead, v.slot));
    ps.forEach((p, k) => {
      expect(p).toContain(GREEN_ACCENTS[k]);
      expect(p).toContain(ANGLES[k]);
    });
  });
  it("kullanılmış nesne listesi yalnız doluyken eklenir", () => {
    const e = vakalar[1].item;
    expect(istemKur(e, false, 1)).not.toContain("do NOT use these");
    expect(istemKur(e, false, 1, ["glass syringe"])).toContain("do NOT use these or close variants (the same organ model, the same instrument type): glass syringe.");
  });
});
