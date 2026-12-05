import { cronGate } from "@/lib/cron-guard";
import { runOfficialNoticeCron } from "@/lib/doctorium-official-notice-cron";

export const maxDuration = 120;
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const gate = cronGate(req, "refresh-official-notices");
  if (gate) return gate;
  return runOfficialNoticeCron("refresh-official-notices");
}
