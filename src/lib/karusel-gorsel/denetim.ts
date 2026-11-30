// Karusel görsel denetimi — Claude görü (varsayılan Haiku 5.5). KAYNAK: Atölye gorsel.py `Denetim` · `CHECK_SYSTEM` ·
// `check` · `denetim_gecti` (istem BİREBİR; eşlik testi). Python `messages.parse(output_format=Denetim)` kullanıyordu;
// burada aynı alanlar zorlanmış araç + `strict: true` ile alınır ([[forced-tool-array-string-wrap]]) ve şekil denetlenir.
import type Anthropic from "@anthropic-ai/sdk";
import { modelParams } from "@/lib/ai-model";
import type { GorselOgesi } from "./istem";

export const CHECK_MODEL_DEFAULT = "claude-haiku-5-5";

export type Denetim = {
  yazi_veya_harf: boolean;
  logo_veya_marka: boolean;
  insan_yuzu_veya_vucut: boolean;
  kan_yara_cerrahi: boolean;
  grafik_veya_bayrak: boolean;
  konuyla_ilgili: boolean;
  kahraman_nesne: string;   // v4.3: sonraki istemlere "bunu kullanma" diye verilir
  tekrar: boolean;          // v4.3: ana nesne aynı karuselde önceki bir kahraman nesneyle aynı tür mü
  aciklama: string;
};

const BOOL_ALANLAR = ["yazi_veya_harf", "logo_veya_marka", "insan_yuzu_veya_vucut", "kan_yara_cerrahi", "grafik_veya_bayrak",
  "konuyla_ilgili", "tekrar"] as const;
const STR_ALANLAR = ["kahraman_nesne", "aciklama"] as const;
// Python pydantic modeliyle aynı alan sırası (QA kaydındaki `denetim` nesnesi bu sırayla yazılır).
const ALAN_SIRASI = ["yazi_veya_harf", "logo_veya_marka", "insan_yuzu_veya_vucut", "kan_yara_cerrahi", "grafik_veya_bayrak",
  "konuyla_ilgili", "kahraman_nesne", "tekrar", "aciklama"] as const;

export const CHECK_SYSTEM =
  "Bir sağlık haberi kartı için üretilmiş temsili görseli denetliyorsun. Her soruyu görselin KENDİSİNE " +
  "bakarak yanıtla. Okunabilir ya da okunamaz herhangi bir yazı, harf, rakam, etiket varsa yazi_veya_harf=true. " +
  "grafik_veya_bayrak YALNIZ veri grafiği/çizelge/infografik, ülke bayrağı veya resmî amblem içindir; " +
  "üç boyutlu nesne maketleri (molekül, hücre, organ, bina modeli) grafik DEĞİLDİR. kan_yara_cerrahi YALNIZ " +
  "gerçek kan, açık yara, ameliyat sahnesi veya bir bedene uygulanan işlem içindir; anatomik maket bu " +
  "değildir. konuyla_ilgili: görsel TEMSİLİdir; haberin alanını ve ortamını (ör. hücre kültürü laboratuvarı, " +
  "enfeksiyon kliniği, mevzuat/kurum) yansıtıyorsa true. Belirli molekülün, kurumun ya da belgenin birebir " +
  "tasviri beklenmez; yanıltıcı ya da başka bir alana ait sahne ise false. Haberin alanını ve ortamını " +
  "yansıtan sahne (ör. salgın haberinde saha kliniği çadırı) belirli hastalığa, ülkeye ya da kuruma özgü " +
  "olmadığı için false SAYILMAZ; bu özgüllük eksikliği şüphe gerekçesi değildir. Haberin anlamını taşıyan gündelik " +
  "nesne (ör. uykusuzluk haberinde uyku maskesi ve gece lambası) de konuyla ilgilidir. kahraman_nesne: " +
  "görseldeki ana nesnenin kısa İngilizce adı (2–5 sözcük, ör. 'anatomical brain model'). tekrar: mesajda " +
  "'önceki kahraman nesneler' verildiyse ve ana nesne bunlardan biriyle aynı türse (aynı organ maketi, aynı " +
  "alet türü) true; liste yoksa ya da nesne açıkça farklıysa false. Bu tanımlar içinde şüphedeysen sorunlu tarafta (true) karar ver; konuyla_ilgili için şüphedeysen false.";

const DENETIM_TOOL: Anthropic.Tool = {
  name: "submit_denetim",
  description: "Görsel denetim sonucunu gönder.",
  strict: true,
  input_schema: {
    type: "object",
    properties: {
      ...Object.fromEntries(BOOL_ALANLAR.map((a) => [a, { type: "boolean" }])),
      kahraman_nesne: { type: "string", description: "Ana nesnenin kısa İngilizce adı (2–5 sözcük)" },
      aciklama: { type: "string", description: "Kısa Türkçe gerekçe" },
    },
    required: [...ALAN_SIRASI],
    additionalProperties: false,
  },
};

export type Olustur = (params: Anthropic.MessageCreateParamsNonStreaming) => Promise<Anthropic.Message>;

/** Yanıt şeklini denetler; alanları Python modelinin sırasıyla yeniden kurar. Bozuksa hata (deneme düşer). */
export function denetimDogrula(x: unknown): Denetim {
  const o = (typeof x === "string" ? JSON.parse(x) : x) as Record<string, unknown> | null;
  if (!o || typeof o !== "object") throw new Error("denetim yanıtı nesne değil");
  for (const a of BOOL_ALANLAR) if (typeof o[a] !== "boolean") throw new Error(`denetim alanı eksik: ${a}`);
  for (const a of STR_ALANLAR) if (typeof o[a] !== "string") throw new Error(`denetim alanı eksik: ${a}`);
  return Object.fromEntries(ALAN_SIRASI.map((a) => [a, o[a]])) as Denetim;
}

export async function denetle(
  olustur: Olustur, model: string, png: Buffer, e: GorselOgesi, onceki: readonly string[] = [],
): Promise<{ denetim: Denetim; usage: Anthropic.Usage }> {
  const onc = onceki.length ? `\nÖnceki kahraman nesneler: ${onceki.join("; ")}` : "";
  const r = await olustur({
    ...modelParams(model, "low"), max_tokens: 2000, system: CHECK_SYSTEM,
    tools: [DENETIM_TOOL], tool_choice: { type: "tool", name: DENETIM_TOOL.name },
    messages: [{ role: "user", content: [
      { type: "image", source: { type: "base64", media_type: "image/png", data: png.toString("base64") } },
      { type: "text", text: `Haber başlığı: ${e.detailTitle}\nÖzet: ${e.detailSummary}${onc}` },
    ] }],
  });
  if (r.stop_reason === "refusal") throw new Error("denetim reddedildi");
  const blok = r.content.find((b) => b.type === "tool_use");
  if (r.stop_reason === "max_tokens" || !blok || blok.type !== "tool_use") throw new Error(`denetim yanıtı yok (stop_reason=${r.stop_reason})`);
  return { denetim: denetimDogrula(blok.input), usage: r.usage };
}

export function denetimGecti(d: Denetim): boolean {
  return d.konuyla_ilgili && !(d.yazi_veya_harf || d.logo_veya_marka || d.insan_yuzu_veya_vucut
    || d.kan_yara_cerrahi || d.grafik_veya_bayrak || d.tekrar);
}
