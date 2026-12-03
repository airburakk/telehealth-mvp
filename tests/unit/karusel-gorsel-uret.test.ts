// Karusel tek görsel akışı — sahte Higgsfield (fetch) + sahte denetim (olustur) + sahte PNG çevirici. Ağ/model/ücret YOK.
import { createHash } from "node:crypto";
import type Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it } from "vitest";
import { denetimDogrula, type Denetim } from "@/lib/karusel-gorsel/denetim";
import { istekSuresi } from "@/lib/karusel-gorsel/higgsfield";
import { HfHata } from "@/lib/karusel-gorsel/higgsfield";
import {
  altyapiHatasi, GirdiHatasi, girdiOku, gorselUret, hataTuruBul, PNG_AZAMI_BAYT, PNG_AZAMI_GENISLIK, type GorselSecenek,
} from "@/lib/karusel-gorsel/uret";

const ITEM = { detailTitle: "Hepatit B'de yeni hücre modeli", detailSummary: "Laboratuvar çalışması.", detailCategory: "Akademik", sourceUrl: "https://ornek.org/a" };
const temiz = (nesne: string, ek: Partial<Denetim> = {}): Denetim => ({
  yazi_veya_harf: false, logo_veya_marka: false, insan_yuzu_veya_vucut: false, kan_yara_cerrahi: false, grafik_veya_bayrak: false,
  konuyla_ilgili: true, kahraman_nesne: nesne, tekrar: false, aciklama: "temiz", ...ek,
});

type Cagri = { url: string; method: string; headers: Record<string, string>; body?: string };

function sahteHf(o: { durumlar?: string[]; resimUrl?: string; post401?: boolean; postHata?: { durum: number; metin: string } } = {}) {
  const cagrilar: Cagri[] = [];
  let n = 0;
  const f = (async (url: string, init?: RequestInit) => {
    cagrilar.push({ url, method: init?.method ?? "GET", headers: (init?.headers ?? {}) as Record<string, string>, body: init?.body as string | undefined });
    const js = (x: unknown, status = 200) => new Response(JSON.stringify(x), { status });
    if (url.includes("/estimate/")) return js({ usd: 0.02 });
    if (url.endsWith("/marketing-studio/image") && init?.method === "POST") {
      if (o.post401) return new Response("nope", { status: 401 });
      if (o.postHata) return new Response(o.postHata.metin, { status: o.postHata.durum });
      n += 1;
      return js({ request_id: `r${n}`, status: "queued", status_url: `https://api.higgsfield.ai/requests/r${n}/status` });
    }
    if (url.includes("/status")) {
      const s = o.durumlar?.shift() ?? "completed";
      return js({ status: s, images: [{ url: o.resimUrl ?? `https://cdn.ornek/${n}.png` }] });
    }
    if (url.startsWith("https://cdn.ornek/")) return new Response(Buffer.from(`ham-${url}`));
    return new Response("?", { status: 500 });
  }) as unknown as typeof fetch;
  return { f, cagrilar };
}

function secenek(denetimler: Denetim[], hf = sahteHf(), mesajlar: Anthropic.MessageCreateParamsNonStreaming[] = []): GorselSecenek {
  return {
    hf: { cred: "kimlik:gizli", model: "marketing-studio/image", resolution: "1k", quality: "medium", fetch: hf.f, sleep: async () => {} },
    olustur: async (params) => {
      mesajlar.push(params);
      const d = denetimler.shift();
      return { stop_reason: "tool_use", usage: { input_tokens: 1000, output_tokens: 100 },
        content: [{ type: "tool_use", id: "t", name: "submit_denetim", input: d }] } as unknown as Anthropic.Message;
    },
    checkModel: "claude-haiku-5-5",
    sonZaman: Date.now() + 60_000,
    pngYap: async (raw) => ({ png: Buffer.concat([Buffer.from("PNG:"), raw]), boyut: [1344, 752] }),
  };
}

describe("gorselUret", () => {
  it("ilk denemede geçer: PNG + satır kalite kapısının beklediği biçimde", async () => {
    const y = await gorselUret({ gorsel: "haber-3", item: ITEM }, secenek([temiz("96-well plate")]));
    expect(y.sonuc).toBe("GECTI");
    expect(y.kahramanNesne).toBe("96-well plate");
    const png = Buffer.from(y.png!, "base64");
    const sha = createHash("sha256").update(png).digest("hex");
    expect(y.pngSha256).toBe(sha);
    // kalite_kapisi._kabul_edilen_gorsel: sonuc GECTI + TAM BİR geçen deneme + sha256 = dosya
    const gecen = y.satir.denemeler.filter((d) => "gecti" in d && d.gecti);
    expect(gecen).toHaveLength(1);
    expect((gecen[0] as { sha256: string }).sha256).toBe(sha);
    expect(y.satir).toMatchObject({ gorsel: "haber-3", sourceUrl: ITEM.sourceUrl, sonuc: "GECTI", yedekGerekli: false, boyut: [1344, 752] });
    expect(y.gorselUsd).toBe(0.02);
    expect(y.denetimUsd).toBe(0.00015);
    expect(y.styleVersion).toBe("v4.3-2026-11-30");
  });

  it("tekrar reddedilir, ikinci deneme geçer; önceki nesneler denetime ve isteme gider", async () => {
    const hf = sahteHf();
    const mesajlar: Anthropic.MessageCreateParamsNonStreaming[] = [];
    const y = await gorselUret({ gorsel: "kapak", item: ITEM, kullanilan: ["glass syringe"] },
      secenek([temiz("glass syringe", { tekrar: true }), temiz("clinic room")], hf, mesajlar));
    expect(y.sonuc).toBe("GECTI");
    expect(y.satir.denemeler.map((d) => ("gecti" in d ? d.gecti : "hata"))).toEqual([false, true]);
    const metin = JSON.stringify(mesajlar[0].messages);
    expect(metin).toContain("Önceki kahraman nesneler: glass syringe");
    const gonderim = hf.cagrilar.filter((c) => c.method === "POST" && c.url.endsWith("/marketing-studio/image"));
    expect(JSON.parse(gonderim[0].body!).prompt).toContain("This is the edition cover");
    expect(JSON.parse(gonderim[0].body!).prompt).toContain("do NOT use these or close variants");
    // her deneme kendi idempotency anahtarıyla (ikinci deneme yeni üretim, ilkinin tekrarı değil)
    expect(gonderim[0].headers["Idempotency-Key"]).not.toBe(gonderim[1].headers["Idempotency-Key"]);
    expect(gonderim[0].headers.Authorization).toBe("Key kimlik:gizli");
  });

  it("3 denemede geçmezse KALDI, PNG dönmez (fail-closed)", async () => {
    const kotu = () => temiz("toy", { konuyla_ilgili: false });
    const y = await gorselUret({ gorsel: "haber-5", item: ITEM }, secenek([kotu(), kotu(), kotu()]));
    expect(y).toMatchObject({ sonuc: "KALDI", png: null, pngSha256: null, kahramanNesne: null });
    expect(y.satir).toMatchObject({ sonuc: "KALDI", yedekGerekli: true, boyut: null });
    expect(y.satir.denemeler).toHaveLength(3);
    expect(y.hataTuru).toBe("icerik");
    expect(altyapiHatasi(y.hataTuru)).toBe(false);
  });

  it("Higgsfield hatası denemeyi düşürür, kimlik değeri kayda sızmaz", async () => {
    const y = await gorselUret({ gorsel: "haber-1", item: ITEM }, secenek([], sahteHf({ post401: true })));
    expect(y.sonuc).toBe("KALDI");
    // kalıcı hata: tek deneme, kalan ikisi harcanmaz
    expect(y.satir.denemeler).toHaveLength(1);
    expect(y.satir.denemeler[0]).toMatchObject({ deneme: 1 });
    expect((y.satir.denemeler[0] as { hata: string }).hata).toContain("HTTP 401");
    expect(JSON.stringify(y)).not.toContain("gizli");
    expect(y.hataTuru).toBe("kimlik");
  });

  it("failed durumu ve https olmayan görsel adresi reddedilir", async () => {
    const y1 = await gorselUret({ gorsel: "haber-1", item: ITEM }, secenek([temiz("x")], sahteHf({ durumlar: ["failed", "failed", "failed"] })));
    expect(y1.sonuc).toBe("KALDI");
    const y2 = await gorselUret({ gorsel: "haber-1", item: ITEM }, secenek([temiz("x")], sahteHf({ resimUrl: "http://cdn.ornek/1.png" })));
    expect(y2.satir.denemeler[0]).toMatchObject({ hata: "görsel adresi https değil" });
  });

  it("süre dolmuşsa ücretli çağrı yapılmaz", async () => {
    const hf = sahteHf();
    const o = { ...secenek([temiz("x")], hf), sonZaman: Date.now() - 1 };
    const y = await gorselUret({ gorsel: "haber-1", item: ITEM }, o);
    expect(y.sonuc).toBe("KALDI");
    expect(hf.cagrilar).toHaveLength(0);
  });
});

describe("hata türü (sessiz 200+KALDI'yı görünür kılar)", () => {
  it("GEÇTİ'de hataTuru null", async () => {
    const y = await gorselUret({ gorsel: "haber-1", item: ITEM }, secenek([temiz("x")]));
    expect(y.hataTuru).toBeNull();
    expect(altyapiHatasi(y.hataTuru)).toBe(false);
  });

  it.each([
    [402, "Payment Required", "kredi", 1],
    [403, '{"detail":"Insufficient credits"}', "kredi", 3],
    [404, "Not Found", "model", 1],
    [500, "Internal Server Error", "saglayici", 3],
  ])("Higgsfield HTTP %i → %s (kalıcıysa tek deneme)", async (durum, metin, tur, deneme) => {
    const y = await gorselUret({ gorsel: "haber-2", item: ITEM }, secenek([], sahteHf({ postHata: { durum, metin } })));
    expect(y.sonuc).toBe("KALDI");
    expect(y.hataTuru).toBe(tur);
    expect(altyapiHatasi(y.hataTuru)).toBe(true);
    expect(y.satir.denemeler).toHaveLength(deneme);
  });

  it("sağlayıcı 'failed' → saglayici; 'nsfw' → icerik", async () => {
    const f = await gorselUret({ gorsel: "haber-1", item: ITEM }, secenek([], sahteHf({ durumlar: ["failed", "failed", "failed"] })));
    expect(f.hataTuru).toBe("saglayici");
    const n = await gorselUret({ gorsel: "haber-1", item: ITEM }, secenek([], sahteHf({ durumlar: ["nsfw", "nsfw", "nsfw"] })));
    expect(n.hataTuru).toBe("icerik");
  });

  it("denetim (Anthropic) çalışmazsa → denetim", async () => {
    const o = { ...secenek([]), olustur: async () => { throw new Error("overloaded_error"); } };
    const y = await gorselUret({ gorsel: "haber-4", item: ITEM }, o);
    expect(y.sonuc).toBe("KALDI");
    expect(y.hataTuru).toBe("denetim");
  });

  it("süre dolmuşsa → sure", async () => {
    const y = await gorselUret({ gorsel: "haber-1", item: ITEM }, { ...secenek([temiz("x")]), sonZaman: Date.now() - 1 });
    expect(y.hataTuru).toBe("sure");
  });

  it("bir deneme denetimden döndüyse sonraki altyapı hatası içeriği örtmez", async () => {
    // 1. deneme konu dışı (içerik), 2. ve 3. denemede denetim çöker → en az bir gerçek denetim var → icerik
    let n = 0;
    const base = secenek([]);
    const o: GorselSecenek = { ...base, olustur: async () => {
      n += 1;
      if (n > 1) throw new Error("overloaded_error");
      return { stop_reason: "tool_use", usage: { input_tokens: 1, output_tokens: 1 },
        content: [{ type: "tool_use", id: "t", name: "submit_denetim", input: temiz("toy", { konuyla_ilgili: false }) }] } as unknown as Anthropic.Message;
    } };
    const y = await gorselUret({ gorsel: "haber-1", item: ITEM }, o);
    expect(y.hataTuru).toBe("icerik");
  });

  it("hataTuruBul: aşama ve durum sınıflandırması", () => {
    expect(hataTuruBul(new HfHata("Higgsfield HTTP 401: x", true, 401), "uretim")).toBe("kimlik");
    expect(hataTuruBul(new TypeError("fetch failed"), "uretim")).toBe("saglayici");
    expect(hataTuruBul(new Error("sharp bozuk"), "png")).toBe("diger");
    expect(hataTuruBul(new HfHata("Higgsfield zaman aşımı istek=r1"), "uretim")).toBe("sure");
    // kredi deseni yalnız Higgsfield HTTP yanıtına uygulanır (denetim metnindeki "credit" sözcüğü kredi sayılmaz)
    expect(hataTuruBul(new Error("credit balance is too low"), "denetim")).toBe("denetim");
  });
});

describe("gerçek PNG çevirici (sharp)", () => {
  it("saydam kanallı girdi RGB PNG'ye çevrilir, boyut kayda yazılır", async () => {
    const sharp = (await import("sharp")).default;
    const rgba = await sharp({ create: { width: 16, height: 9, channels: 4, background: { r: 10, g: 120, b: 80, alpha: 0.5 } } }).png().toBuffer();
    const hf = sahteHf();
    const f = hf.f;
    const o = secenek([temiz("x")], { ...hf, f: (async (u: string, i?: RequestInit) => (u.startsWith("https://cdn.ornek/") ? new Response(rgba) : f(u, i))) as typeof fetch });
    delete o.pngYap;
    const y = await gorselUret({ gorsel: "haber-2", item: ITEM }, o);
    const meta = await sharp(Buffer.from(y.png!, "base64")).metadata();
    expect([meta.format, meta.channels, meta.hasAlpha]).toEqual(["png", 3, false]);
    expect(y.satir.boyut).toEqual([16, 9]);
  });

  it("geniş görsel 1600 px'e indirilir, küçük görsel büyütülmez", async () => {
    const sharp = (await import("sharp")).default;
    const genis = await sharp({ create: { width: 2400, height: 1350, channels: 3, background: "#ffffff" } }).png().toBuffer();
    const hf = sahteHf();
    const f = hf.f;
    const o = secenek([temiz("x")], { ...hf, f: (async (u: string, i?: RequestInit) => (u.startsWith("https://cdn.ornek/") ? new Response(genis) : f(u, i))) as typeof fetch });
    delete o.pngYap;
    const y = await gorselUret({ gorsel: "haber-2", item: ITEM }, o);
    expect(y.satir.boyut).toEqual([PNG_AZAMI_GENISLIK, 900]);
  });
});

describe("boyut ve süre güvenceleri", () => {
  it("3 MB'ı aşan PNG denetime gitmeden düşer (model ücreti yok)", async () => {
    const mesajlar: Anthropic.MessageCreateParamsNonStreaming[] = [];
    const o = { ...secenek([temiz("x"), temiz("x"), temiz("x")], sahteHf(), mesajlar),
      pngYap: async () => ({ png: Buffer.alloc(PNG_AZAMI_BAYT + 1), boyut: [1, 1] as [number, number] }) };
    const y = await gorselUret({ gorsel: "haber-1", item: ITEM }, o);
    expect(y.sonuc).toBe("KALDI");
    expect((y.satir.denemeler[0] as { hata: string }).hata).toContain("PNG çok büyük");
    expect(mesajlar).toHaveLength(0);
  });
  it("istek süresi kalan zamanla sınırlanır, en az 1 sn", () => {
    expect(istekSuresi(120_000, 1_000_000, 0)).toBe(120_000);
    expect(istekSuresi(120_000, 50_000, 0)).toBe(50_000);
    expect(istekSuresi(120_000, 0, 10_000)).toBe(1000);
  });
});

describe("girdi ve denetim şekli", () => {
  it.each([
    [{ gorsel: "haber-7", item: ITEM }],
    [{ gorsel: "kapak", item: { detailSummary: "x" } }],
    [{ gorsel: "kapak", item: ITEM, kullanilan: "x" }],
    [{ gorsel: "kapak", item: ITEM, kullanilan: ["a", "b", "c", "d", "e", "f", "g"] }],
    [{ gorsel: "kapak", item: { ...ITEM, sourceUrl: 5 } }],
  ])("geçersiz girdi → GirdiHatasi %#", (g) => {
    expect(() => girdiOku(g)).toThrow(GirdiHatasi);
  });
  it("denetim yanıtı alan sırası Python modeliyle aynı; eksik alan hata", () => {
    const d = denetimDogrula({ aciklama: "a", tekrar: false, kahraman_nesne: "n", konuyla_ilgili: true, grafik_veya_bayrak: false,
      kan_yara_cerrahi: false, insan_yuzu_veya_vucut: false, logo_veya_marka: false, yazi_veya_harf: false });
    expect(Object.keys(d)).toEqual(["yazi_veya_harf", "logo_veya_marka", "insan_yuzu_veya_vucut", "kan_yara_cerrahi",
      "grafik_veya_bayrak", "konuyla_ilgili", "kahraman_nesne", "tekrar", "aciklama"]);
    expect(() => denetimDogrula({ ...d, tekrar: "hayır" })).toThrow();
  });
});
