// Görsel ucu ↔ kart kalite kapısı SÖZLEŞMESİ (2026-11-30). Uç (TS, Vercel) satırı üretir; kapı (Python, kart konteyneri)
// okur. Bu test sahte Higgsfield + sahte denetimle DETERMİNİSTİK yanıtlar üretir ve kayıtlı fikstürle karşılaştırır;
// AYNI fikstürü infra/kart/karusel/editoryal/test_gorsel_satir.py gerçek `kalite_kapisi._kabul_edilen_gorsel` ile denetler
// (CI: kart-karusel.yml, imajın içinde). Satır şekli değişirse iki taraftan biri kırılır.
// Fikstürü bilinçli yenilemek: KARUSEL_GORSEL_FIKSTUR_YAZ=1 npx vitest run tests/unit/karusel-gorsel-kapi-sozlesme.test.ts
import fs from "node:fs";
import path from "node:path";
import type Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it } from "vitest";
import type { Denetim } from "@/lib/karusel-gorsel/denetim";
import { gorselUret, type GorselYaniti } from "@/lib/karusel-gorsel/uret";

const FIKSTUR = path.resolve(__dirname, "../../infra/kart/karusel/editoryal/gorsel-satir-ornek.json");
const SABIT_AN = Date.parse("2026-11-30T05:00:00Z");
const ITEM = { detailTitle: "Örnek haber", detailSummary: "Örnek özet.", detailCategory: "Akademik", sourceUrl: "https://ornek.org/1" };
const d = (nesne: string, ek: Partial<Denetim> = {}): Denetim => ({
  yazi_veya_harf: false, logo_veya_marka: false, insan_yuzu_veya_vucut: false, kan_yara_cerrahi: false, grafik_veya_bayrak: false,
  konuyla_ilgili: true, kahraman_nesne: nesne, tekrar: false, aciklama: "sabit", ...ek,
});

async function uret(gorsel: string, denetimler: Denetim[], kullanilan: string[] = []): Promise<GorselYaniti> {
  let n = 0;
  const f = (async (url: string, init?: RequestInit) => {
    const js = (x: unknown) => new Response(JSON.stringify(x));
    if (url.includes("/estimate/")) return js({ usd: 0.01 });
    if (init?.method === "POST") { n += 1; return js({ request_id: `r${n}`, status: "completed", images: [{ url: `https://cdn.ornek/${gorsel}-${n}.png` }] }); }
    return new Response(Buffer.from(`ham:${url}`));
  }) as unknown as typeof fetch;
  return gorselUret({ gorsel, item: ITEM, kullanilan }, {
    hf: { cred: "k:g", model: "marketing-studio/image", resolution: "1k", quality: "medium", fetch: f, sleep: async () => {}, simdi: () => SABIT_AN },
    olustur: async () => ({ stop_reason: "tool_use", usage: { input_tokens: 1200, output_tokens: 90 },
      content: [{ type: "tool_use", id: "t", name: "submit_denetim", input: denetimler.shift() }] } as unknown as Anthropic.Message),
    checkModel: "claude-haiku-5-5", sonZaman: SABIT_AN + 600_000, simdi: () => SABIT_AN,
    // Gerçek PNG imzası + IHDR (kapının png_boyut okuyucusuyla uyumlu), içerik ham bayttan türer.
    pngYap: async (raw) => {
      const ihdr = Buffer.alloc(8);
      ihdr.writeUInt32BE(1344, 0);
      ihdr.writeUInt32BE(752, 4);
      return { png: Buffer.concat([Buffer.from("\x89PNG\r\n\x1a\n\x00\x00\x00\x0dIHDR", "latin1"), ihdr, raw]), boyut: [1344, 752] };
    },
  });
}

describe("görsel satırı ↔ kalite kapısı sözleşmesi", () => {
  it("deterministik yanıtlar kayıtlı fikstürle aynı", async () => {
    const vakalar = {
      "ilk-denemede-gecer": await uret("haber-1", [d("glass syringe")]),
      "tekrar-sonra-gecer": await uret("kapak", [d("glass syringe", { tekrar: true }), d("clinic room")], ["glass syringe"]),
      "uc-denemede-kalir": await uret("haber-5", [d("toy", { konuyla_ilgili: false }), d("toy", { konuyla_ilgili: false }), d("cube", { konuyla_ilgili: false })]),
    };
    const metin = `${JSON.stringify({ not: "ÜRETİLMİŞ — tests/unit/karusel-gorsel-kapi-sozlesme.test.ts; elle düzenleme", vakalar }, null, 1)}\n`;
    if (process.env.KARUSEL_GORSEL_FIKSTUR_YAZ) fs.writeFileSync(FIKSTUR, metin);
    expect(JSON.parse(fs.readFileSync(FIKSTUR, "utf8"))).toEqual(JSON.parse(metin));
    expect(vakalar["tekrar-sonra-gecer"].satir.denemeler).toHaveLength(2);
    expect(vakalar["uc-denemede-kalir"].png).toBeNull();
  });
});
