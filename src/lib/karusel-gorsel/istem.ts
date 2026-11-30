// Karusel temsili görsel istemi — v4.3-2026-11-30 (👤 30.11 "Onaylıyorum"). Vercel'de (👤 30.11 "Vercel'de": görsel
// denetimi Anthropic anahtarı ister; 17.11 kararı gereği anahtar kart sunucusuna girmez).
// KAYNAK: Doctorium-Atolye/sources/karusel/gorsel.py — STYLE · FORBIDDEN · GREEN_ACCENTS · ANGLES · scene_hint ·
// prompt_for BİREBİR. Eşlik kilidi: tests/unit/karusel-gorsel-istem.test.ts (fikstür Atölye `eslik_gorsel_uret.py`).
// Onaylı referans seti: Atölye assets/stil-referans/v4.3-2026-11-30/. Metin bilinçsizce değişirse eşlik testi kırılır;
// bilinçli değişiklikte: Atölye'de yeni STYLE_VERSION + referans seti + kullanıcı onayı → fikstür yeniden üretilir.

export const STYLE_VERSION = "v4.3-2026-11-30";

export const STYLE =
  "High-end editorial photograph, as if shot on a full-frame camera in a bright, airy modern setting that belongs to " +
  "the topic's own field: a laboratory only for laboratory or animal research, a clinic or hospital room for clinical " +
  "care, and a real public-health, community, housing or institutional setting for population, social, policy or " +
  "legal topics. " +
  "Soft natural daylight from a large window, light and fresh, NOT dark or moody. Palette: plenty of clean white and " +
  "warm off-white (white benches, light walls, frosted glass, soft white light), with green used as the brand accent " +
  "rather than covering everything — a range of greens from deep emerald to fresh sage, mint and pale celadon, " +
  "never one flat green tone over the whole frame. Brushed brass or gold only as small subtle trims (a lamp base, a stand rim). ONE real, recognisable hero object in sharp focus, close-up, " +
  "shallow depth of field, with a softly blurred real setting of that field behind it — e.g. a clear multi-well plate " +
  "with a pipette tip for cell research, an anatomical model on a marble stand for a clinical specialty, a neatly made " +
  "bed in a simple shared dormitory room for housing or living conditions, a field-clinic supply crate for an outbreak, " +
  "an empty meeting room for policy. Never put laboratory objects into a non-laboratory topic. " +
  "Think like a magazine photo editor: pick the most telling, less obvious object or detail of the story rather " +
  "than the first cliché — do not default to a brain model, a generic vial or a stethoscope when the story offers " +
  "something more specific (e.g. a sleep mask beside a dimmed bedside lamp for insomnia, a weekly pill organiser " +
  "for medication adherence, a sunlit empty waiting-room bench for access to care, a child's small shoes by a " +
  "clinic door for paediatrics). Everyday objects that carry the story's meaning are welcome, as long as the scene " +
  "stays real, calm and immediately understandable — and the surroundings must still clearly read as a health-care, " +
  "research or public-health setting (clinic room, hospital, laboratory, health institution), so the object's medical " +
  "meaning is obvious; never a plain home office, study, playroom or living room. " +
  "Clean and calm, at most two supporting objects. NO floating or golden molecule sculptures, NO glowing fantasy " +
  "effects, NO grotesque or monster-like cells. Only if the topic is purely microscopic (bacteria on intestinal " +
  "lining, nanoparticles) use a realistic scientific macro render with soft light green and white bokeh.";

export const FORBIDDEN =
  "Strictly NO text, letters, numbers, words, captions, labels, signage, logos, brand marks or watermarks " +
  "anywhere in the image (books and papers must show no readable writing). NO people, faces, hands or body " +
  "parts of real persons. NO blood, wounds, surgery or medical procedures on a body. NO before/after " +
  "comparisons, NO charts or graphs, NO national flags or official emblems.";

// Kart sırasına (0 = kapak) bağlı TEK yeşil kaynağı — model öteki kartları görmediği için çeşitlilik koddan kurulur.
export const GREEN_ACCENTS = [
  "the only green is a soft emerald-to-sage daylight wash across the blurred background wall; the hero object comes from " +
    "the topic's own field, not generic labware; no plants, no green liquid, no marble",
  "the only green is soft out-of-focus foliage seen through the window behind; no green liquid, no marble stand",
  "the only green is a single deep emerald surface under the hero object — a marble stand, a tabletop or a tray, " +
    "whichever suits the setting; no plants, no green liquid",
  "the only green is sage-green painted cabinets in the soft background; no plants, no marble, no green liquid",
  "the only green is mint-tinted upholstery or a pale green glass partition; no plants, no marble, no green liquid",
  "the only green is a pale mint and celadon glow in the background bokeh; no plants, no marble, no bottles",
  "the only green is one small emerald glass bottle beside the hero object; no plants, no marble stand",
] as const;

// v4.3: kamera açısı da sıraya bağlı (15.11'de yedi kare aynı "masada yakın plan" kalıbındaydı).
export const ANGLES = [
  "Camera: eye-level wide shot that shows the setting, hero object in the foreground third.",
  "Camera: top-down flat lay on a clean light surface, the few objects neatly arranged.",
  "Camera: low-angle close-up, hero object large against a bright blurred background.",
  "Camera: shot through a glass partition or open doorway, soft foreground blur framing the hero object.",
  "Camera: macro detail of one telling part of the hero object, very shallow depth of field.",
  "Camera: three-quarter view at table height with long soft window shadows.",
  "Camera: calm symmetrical frontal composition, hero object centred on a clean surface.",
] as const;

export type GorselOgesi = { detailTitle: string; detailSummary: string; detailCategory?: string | null; sourceUrl?: string | null };

/** Konu türüne göre sahne ipucu. Küçük harfe çevirme Python `str.lower()` ile aynı (Unicode varsayılanı; İ → i̇). */
export function sahneIpucu(e: GorselOgesi): string {
  const text = `${e.detailTitle} ${e.detailSummary}`.toLowerCase();
  const var_ = (ks: string[]) => ks.some((k) => text.includes(k));
  if (e.detailCategory === "Mevzuat") {
    return "Scene: a bright boardroom inside a university hospital — a long white conference table with chairs and a " +
      "closed folder; through a glass wall a softly blurred, bright hospital corridor with a stethoscope or " +
      "patient bed hinting at a clinical setting; no laboratory objects, no readable documents.";
  }
  if (var_(["salgın", "ebola", "epidemi", "pandemi", "kolera", "outbreak"])) {
    return "Scene: inside a bright, clean field-clinic tent of an outbreak response — sealed supply crates, folded " +
      "protective gowns on a shelf and a hand-washing station, daylight through the tent fabric; no people, no " +
      "virus models, no bottles on display, no readable labels.";
  }
  if (var_(["psikiyatri", "ruh sağlığı", "anksiyete", "şizofreni", "bipolar", "yetersizlik", "otizm"])) {
    // Oyuncak yetişkin hastayı çocuklaştırır (onur ilkesi) — 15.11'de 6 denemenin 6'sı oyuncak/kulaklık çizmişti.
    return "Scene: a bright, calm psychiatric outpatient consultation room — two soft armchairs angled toward each " +
      "other, a low side table with a water carafe and a closed notebook, daylight through a large window; it " +
      "should feel respectful and adult. No toys, no fidget objects, no brain models, no people.";
  }
  if (var_(["bağırsak", "mikrobiyota", "mikrobiyom"])) {
    return "Scene: realistic scientific macro of rod-shaped bacteria resting on the soft folded villi of the intestinal " +
      "lining, in pale pink and white tones; no petri dish, no lab bench.";
  }
  return "";
}

/** `slot`: 0 = kapak, N = haber-N (renk + açı sıraya bağlı; üretim sırası kapağı sona alsa da kaymaz). */
export function istemKur(e: GorselOgesi, lead: boolean, slot = 0, kullanilan: readonly string[] = []): string {
  let topic = `Topic (Turkish news headline, for meaning only — do not write it): ${e.detailTitle}. Context: ${e.detailSummary}`;
  const accent = `Colour rule for this image: ${GREEN_ACCENTS[slot % GREEN_ACCENTS.length]}.`;
  const hint = sahneIpucu(e);
  if (hint) topic = `${topic}\n${hint}`;
  topic = `${topic}\n${accent}\n${ANGLES[slot % ANGLES.length]}`;
  if (lead) {
    topic += "\nThis is the edition cover: instead of a single close-up object, show the health-care setting where " +
      "this story lives in a wider, inviting shot (e.g. a bright outpatient clinic room, a hospital ward " +
      "corridor, a research laboratory), with one telling detail in the foreground.";
  }
  if (kullanilan.length) {
    topic += "\nAlready used as hero objects in other images of this same carousel — do NOT use these or close " +
      `variants (the same organ model, the same instrument type): ${kullanilan.join("; ")}. ` +
      "Choose a clearly different hero object.";
  }
  const frame = "Wide panoramic composition, main subject centered in the middle horizontal band with generous margins; " +
    "it will be cropped to a short wide strip, so keep nothing important near the top or bottom edges.";
  return `${STYLE}\n${topic}\n${frame}\n${FORBIDDEN}`;
}
