import { NextResponse } from "next/server";
import { cronGate, errText } from "@/lib/cron-guard";
import { recordAccess } from "@/lib/audit";
import { sendAlert } from "@/lib/alerts";
import { sweepTrials } from "@/lib/trial-sweep";
import { sweepBranchReminders, type BranchReminderResult } from "@/lib/branch-reminder";

// GET /api/cron/trial-sweep — Doctorium DENEME süpürmesi (üç katman Faz A4, kullanıcı kararı 2026-09-05).
// 07:20 UTC = 10:20 TR (lib/cron-guard CRON_SCHEDULES ↔ vercel.json sözleşmesi; insanca saat — e-posta gönderir).
//
// 29.12.2026: yalnız eski deneme imha bildirimi ve hesap imhası durduruldu. Hatırlatma,
// süre sonu uyarısı ve ayrı branş hatırlatması aynen çalışır.
// Erişim/onam/kayıt ve diğer saklama politikaları bu geçiş korumasıyla değişmez.
// Kapı ortak (cronGate: Doctorium deploy'unda no-op, CRON_SECRET Bearer). Koşu izi audit CRON_MAINTENANCE satırında
// (Vercel log saklama kısa — kalıcı iz burası); hata → alarm + 500 (sessiz düşmez).
//
// + Branş uyarısı (2026-10-06, 👤): deneme süpürmesinden SONRA, branşı sınıflandırılmamış üyelere bildirim + e-posta
// (lib/branch-reminder). Ayrı try: branş adımı düşerse deneme işleri yine tamamlanmış sayılır, ayrı alarm gider.
export const maxDuration = 60;
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const gate = cronGate(req, "trial-sweep");
  if (gate) return gate;

  try {
    const r = await sweepTrials();
    let br: BranchReminderResult | null = null;
    try {
      br = await sweepBranchReminders();
    } catch (e) {
      void sendAlert("cron-branch-reminder", "branş uyarısı süpürmesi BAŞARISIZ — deneme hatırlatma süpürmesi tamamlandı", errText(e, "bilinmeyen hata"));
    }
    await recordAccess({
      actor: null,
      action: "CRON_MAINTENANCE",
      resourceType: "SYSTEM",
      resourceId: "trial-sweep",
      subjectUserId: null,
      detail: `trial-purge-retired=${r.purgeRetired ? "1" : "0"} | bakilan=${r.checked} hatirlatma=${r.reminded} bitti=${r.ended} imha-bildirimi=${r.purgeNoticed} silinen=${r.purged} atlanan-bag=${r.skippedTies} atlanan-belge=${r.skippedDocs} hata=${r.failed} | brans: ${br ? `aday=${br.checked} gonderilen=${br.sent} hata=${br.failed}` : "BASARISIZ"}`,
    });
    return NextResponse.json({ ok: true, ...r, branchReminders: br });
  } catch (e) {
    void sendAlert("cron-trial-sweep", "trial-sweep cron BAŞARISIZ — deneme hatırlatma süpürmesi veya denetim", errText(e, "bilinmeyen hata"));
    return NextResponse.json({ error: "trial-sweep başarısız." }, { status: 500 });
  }
}
