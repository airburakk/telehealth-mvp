// Doctorium Instagram karuseli — kart servisi YEDEK görsel ucu (kütüphane bağlama planı adım 1, 2026-12-04).
// Sahte küçük kütüphane (geçici klasör + kendi manifesti) ile saf sıralama + HTTP uç kapıları; gerçek manifestin şekli ayrıca denetlenir.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import {
  adaylariSirala, createKaruselYedek, kategoriAnahtari, manifestOku, VARSAYILAN_MANIFEST, yedekGovdeDogrula,
} from "../../infra/kart/lib/karusel-yedek.mjs";

const JETON = "test-jetonu";
const GUN = "2026-12-05";
type Oge = { id: string; grup: string; kategoriler: string[]; kapagaUygun: boolean; sha256: string };
type Manifest = { kind: string; surum: string; ogeler: Oge[] };

// Gerçek PNG imzası + IHDR (boyut okunabilsin); içerik id'ye göre farklı → farklı hash.
const png = (id: string) => {
  const b = Buffer.alloc(40);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0);
  b.writeUInt32BE(13, 8); b.write("IHDR", 12, "ascii"); b.writeUInt32BE(1376, 16); b.writeUInt32BE(768, 20);
  b.write(id, 24, "ascii");
  return b;
};
const sha = (b: Buffer) => crypto.createHash("sha256").update(b).digest("hex");
const oge = (id: string, kategoriler: string[], kapagaUygun = false): Oge => ({ id, grup: id.split("-")[1], kategoriler, kapagaUygun, sha256: sha(png(id)) });
const OGELER: Oge[] = [
  oge("kut-genel-01", ["*"], true), oge("kut-genel-02", ["*"]),
  oge("kut-arastirma-01", ["Akademik"], true), oge("kut-arastirma-02", ["Akademik"]), oge("kut-arastirma-03", ["Akademik"]),
  oge("kut-hukuk-01", ["İçtihat", "Doktrin"]), oge("kut-kongre-01", ["Kongre"]),
];
const MANIFEST: Manifest = { kind: "karusel-yedek-kutuphane", surum: "test-v1", ogeler: OGELER };

let kok: string;
let pngDir: string;
let manifestYol: string;
let sunucu: http.Server | undefined;
let taban: string;

async function kur(o: { token?: string } = {}) {
  const k = createKaruselYedek({ token: o.token ?? JETON, kutuphaneDir: pngDir, manifestYol });
  sunucu = http.createServer(async (req, res) => { if (!(await k.handle(req, res))) { res.writeHead(418); res.end(); } });
  await new Promise<void>((r) => sunucu!.listen(0, "127.0.0.1", r));
  taban = `http://127.0.0.1:${(sunucu.address() as AddressInfo).port}`;
}
const iste = (g: unknown, jeton: string | null = JETON) =>
  fetch(`${taban}/karusel/yedek`, { method: "POST", headers: jeton ? { authorization: `Bearer ${jeton}` } : {}, body: JSON.stringify(g) });

beforeEach(() => {
  kok = fs.mkdtempSync(path.join(os.tmpdir(), "karusel-yedek-test-"));
  pngDir = path.join(kok, "kutuphane");
  fs.mkdirSync(pngDir);
  for (const o of OGELER) fs.writeFileSync(path.join(pngDir, `${o.id}.png`), png(o.id));
  manifestYol = path.join(kok, "manifest.json");
  fs.writeFileSync(manifestYol, JSON.stringify(MANIFEST));
});
afterEach(async () => {
  await new Promise<void>((r) => (sunucu ? sunucu.close(() => r()) : r()));
  sunucu = undefined;
  fs.rmSync(kok, { recursive: true, force: true });
});

describe("gerçek manifest", () => {
  it("50 onaylı öğe, şekil geçerli, her kategori ya da genel havuz kapak adayı taşır", () => {
    const m = manifestOku(VARSAYILAN_MANIFEST) as Manifest & { onay: string };
    expect(m.ogeler).toHaveLength(50);
    expect(m.onay).toBe("2026-12-04");
    expect(m.ogeler.some((o) => o.kategoriler.includes("*") && o.kapagaUygun)).toBe(true);
    // Seçki akış etiketlerinin her biri en az bir kütüphane görseliyle eşleşir (social-digest STREAMS).
    for (const k of ["Akademik", "İlaç & Cihaz", "Sektörel", "Mevzuat", "İçtihat", "Doktrin"]) {
      expect(m.ogeler.some((o) => o.kategoriler.includes(k)), k).toBe(true);
    }
  });
  it("bozuk manifest reddedilir (fail-closed)", () => {
    fs.writeFileSync(manifestYol, JSON.stringify({ ...MANIFEST, ogeler: [{ ...OGELER[0], sha256: "x" }] }));
    expect(() => manifestOku(manifestYol)).toThrow();
    fs.writeFileSync(manifestYol, JSON.stringify({ ...MANIFEST, ogeler: [OGELER[0], OGELER[0]] }));
    expect(() => manifestOku(manifestYol)).toThrow(/yinelenen/);
  });
});

describe("gövde doğrulama", () => {
  it("gün, yuva, sınırlar", () => {
    expect(yedekGovdeDogrula({ gun: GUN, gorsel: "haber-3" }).ok).toBe(true);
    expect(yedekGovdeDogrula({ gun: "2026-02-30", gorsel: "kapak" }).ok).toBe(false);
    expect(yedekGovdeDogrula({ gun: GUN, gorsel: "haber-7" }).ok).toBe(false);
    expect(yedekGovdeDogrula({ gun: GUN, gorsel: "kapak", kullanilan: Array(7).fill("x") }).ok).toBe(false);
    expect(yedekGovdeDogrula({ gun: GUN, gorsel: "kapak", gecmis: [{ id: "x", gun: "dün" }] }).ok).toBe(false);
  });
  it("arşiv öneki kategori anahtarından düşer", () => {
    expect(kategoriAnahtari("Arşivden İçtihat")).toBe("İçtihat");
    expect(kategoriAnahtari(null)).toBe("");
  });
});

describe("saf sıralama", () => {
  const ilk = (g: Omit<Parameters<typeof adaylariSirala>[1], "gun" | "gorsel">) =>
    adaylariSirala(MANIFEST, { gun: GUN, gorsel: "haber-1", kategori: null, ...g })[0];

  it("kategori eşleşmesi önce; eşleşme yoksa genel; arşiv öneki tanınır", () => {
    expect(ilk({ kategori: "Akademik" }).id).toMatch(/^kut-arastirma-/);
    expect(ilk({ kategori: "Arşivden Doktrin" }).id).toBe("kut-hukuk-01");
    expect(ilk({ kategori: "Bilinmeyen" }).id).toMatch(/^kut-genel-/);
    expect(ilk({ kategori: "Akademik" }).kural).toBe("kategori");
  });

  it("kapak yuvası yalnız kapağa uygun görsel alır", () => {
    const s = adaylariSirala(MANIFEST, { gun: GUN, gorsel: "kapak", kategori: "Akademik" });
    expect(s.every((o) => o.kapagaUygun)).toBe(true);
    expect(s[0].id).toBe("kut-arastirma-01");
    expect(adaylariSirala(MANIFEST, { gun: GUN, gorsel: "kapak", kategori: "İçtihat" })[0].id).toBe("kut-genel-01");
  });

  it("bu karuselde kullanılan id hiç dönmez", () => {
    const s = adaylariSirala(MANIFEST, { gun: GUN, gorsel: "haber-2", kategori: "Doktrin", kullanilan: ["kut-hukuk-01"] });
    expect(s.map((o) => o.id)).not.toContain("kut-hukuk-01");
    expect(s[0].kural).toBe("genel");
  });

  it("son 14 günde yayınlanan sona iter; KURU kayıt, bugün ve 14 gün öncesi sayılmaz", () => {
    const kat = { kategori: "Doktrin" };
    expect(ilk({ ...kat, gecmis: [{ id: "kut-hukuk-01", gun: "2026-12-01" }] }).id).toMatch(/^kut-genel-/);
    expect(ilk({ ...kat, gecmis: [{ id: "kut-hukuk-01", gun: "2026-12-01", kuru: true }] }).id).toBe("kut-hukuk-01");
    expect(ilk({ ...kat, gecmis: [{ id: "kut-hukuk-01", gun: GUN }] }).id).toBe("kut-hukuk-01");      // yeniden koşu
    expect(ilk({ ...kat, gecmis: [{ id: "kut-hukuk-01", gun: "2026-11-21" }] }).id).toBe("kut-hukuk-01"); // 14 gün önce
  });

  it("her şey tazeyse yine seçer (karusel görsel yüzünden düşmez) ve en eski kullanılanı tercih eder", () => {
    const gecmis = OGELER.map((o, i) => ({ id: o.id, gun: `2026-12-0${(i % 4) + 1}` }));
    const s = adaylariSirala(MANIFEST, { gun: GUN, gorsel: "haber-1", kategori: "Akademik", gecmis });
    expect(s).toHaveLength(OGELER.length);
    expect(s[0].kural).toBe("kategori+taze");
    const akademik = s.filter((o) => o.kategoriler.includes("Akademik")).map((o) => o.id);
    expect(s[0].id).toBe(akademik[0]);
  });

  it("deterministik: aynı gün+yuva aynı sırayı verir, farklı gün sırayı değiştirebilir", () => {
    const a = adaylariSirala(MANIFEST, { gun: GUN, gorsel: "haber-4", kategori: "Akademik" }).map((o) => o.id);
    expect(adaylariSirala(MANIFEST, { gun: GUN, gorsel: "haber-4", kategori: "Akademik" }).map((o) => o.id)).toEqual(a);
    const gunler = ["2026-12-06", "2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10"]
      .map((gun) => adaylariSirala(MANIFEST, { gun, gorsel: "haber-4", kategori: "Akademik" })[0].id);
    expect(new Set([a[0], ...gunler]).size).toBeGreaterThan(1);
  });
});

describe("POST /karusel/yedek", () => {
  it("jeton yoksa 503 · jetonsuz/yanlış 401 · yanlış yöntem 405 · bozuk gövde 400", async () => {
    await kur({ token: "" });
    expect((await iste({ gun: GUN, gorsel: "kapak" })).status).toBe(503);
    await new Promise<void>((r) => sunucu!.close(() => r()));
    await kur();
    expect((await iste({ gun: GUN, gorsel: "kapak" }, null)).status).toBe(401);
    expect((await iste({ gun: GUN, gorsel: "kapak" }, "yanlis")).status).toBe(401);
    expect((await fetch(`${taban}/karusel/yedek`, { headers: { authorization: `Bearer ${JETON}` } })).status).toBe(405);
    expect((await iste({ gun: GUN, gorsel: "haber-9" })).status).toBe(400);
  });

  it("PNG + yedek satırı döner; hash manifestle aynı", async () => {
    await kur();
    const r = await iste({ gun: GUN, gorsel: "haber-2", kategori: "Akademik" });
    expect(r.status).toBe(200);
    const y = await r.json();
    const b = Buffer.from(y.png, "base64");
    expect(sha(b)).toBe(y.pngSha256);
    expect(y.yedek).toMatchObject({ kaynak: "kutuphane", onayli: true, manifestSurum: "test-v1", sha256: y.pngSha256, kural: "kategori" });
    expect(OGELER.find((o) => o.id === y.yedek.id)!.sha256).toBe(y.pngSha256);
    expect(y.boyut).toEqual([1376, 768]);
  });

  it("değiştirilmiş ya da eksik dosya atlanır; hiç uygun dosya yoksa 503", async () => {
    await kur();
    const ilkId = adaylariSirala(MANIFEST, { gun: GUN, gorsel: "haber-1", kategori: "Doktrin" })[0].id;
    fs.writeFileSync(path.join(pngDir, `${ilkId}.png`), png("degisti"));
    const y = await (await iste({ gun: GUN, gorsel: "haber-1", kategori: "Doktrin" })).json();
    expect(y.yedek.id).not.toBe(ilkId);
    for (const f of fs.readdirSync(pngDir)) fs.rmSync(path.join(pngDir, f));
    expect((await iste({ gun: GUN, gorsel: "haber-1" })).status).toBe(503);
  });

  it("GET /karusel/yedek/durum hazır/eksik/bozuk sayar", async () => {
    fs.rmSync(path.join(pngDir, "kut-kongre-01.png"));
    fs.writeFileSync(path.join(pngDir, "kut-genel-02.png"), png("baska"));
    await kur();
    const d = await (await fetch(`${taban}/karusel/yedek/durum`, { headers: { authorization: `Bearer ${JETON}` } })).json();
    expect(d).toEqual({ manifestSurum: "test-v1", toplam: 7, hazir: 5, eksik: ["kut-kongre-01"], bozuk: ["kut-genel-02"] });
  });

  it("başka yollar dokunulmadan geçer", async () => {
    await kur();
    expect((await fetch(`${taban}/karusel/editoryal`, { method: "POST" })).status).toBe(418);
  });
});
