import { NextResponse } from "next/server";
import { errText } from "@/lib/cron-guard";
import { recordAccess } from "@/lib/audit";
import { sendAlert } from "@/lib/alerts";
import { describeFetchError, ingestOfficialNotices } from "@/lib/doctorium-sources";
import { OFFICIAL_NOTICE_SOURCES, type OfficialNoticeSource } from "@/lib/doctorium-official-notices";

export async function runOfficialNoticeCron(label: string) {
  const sources = Object.keys(OFFICIAL_NOTICE_SOURCES) as OfficialNoticeSource[];
  const results = await Promise.allSettled(sources.map(source => ingestOfficialNotices(source)));
  const stats = results.map((result, i) => result.status === "fulfilled"
    ? { source: sources[i], scanned: result.value[0], created: result.value[1] }
    : { source: sources[i], error: describeFetchError(result.reason).slice(0, 140) });
  const allFailed = results.every(result => result.status === "rejected");
  try {
    await recordAccess({
      actor: null, action: "CRON_MAINTENANCE", resourceType: "SYSTEM",
      resourceId: label, subjectUserId: null,
      detail: stats.map(stat => "error" in stat ? stat.source + "=failed" : stat.source + "=" + stat.created + "/" + stat.scanned).join(" "),
    });
  } catch (e) {
    void sendAlert(label, "Resmî duyuru taraması koşu izi yazılamadı", errText(e, "bilinmeyen hata"));
    return NextResponse.json({ error: "Koşu izi yazılamadı.", sources: stats }, { status: 500 });
  }
  if (allFailed) void sendAlert(label, "Resmî duyuru taramasında tüm kaynaklar başarısız", stats.map(s => s.source).join(", "));
  return NextResponse.json({ ok: !allFailed, sources: stats }, { status: allFailed ? 502 : 200 });
}
