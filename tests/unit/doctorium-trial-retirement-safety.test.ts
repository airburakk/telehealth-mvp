import { describe, it, expect, vi, beforeEach } from "vitest";

// Synthetic rows only. The mock DB implements only the legacy read and stamp update
// operations; any other access (including count or transaction) throws immediately.
const m = vi.hoisted(() => ({
  doctorFind: vi.fn(), userFind: vi.fn(), update: vi.fn(),
  dbUnexpected: vi.fn(), notify: vi.fn(), mail: vi.fn(), audit: vi.fn(),
  gate: vi.fn(), branch: vi.fn(), alert: vi.fn(),
}));
vi.mock("@/lib/db", () => ({ db: new Proxy({
  doctor: { findMany:m.doctorFind, update:m.update }, user:{findMany:m.userFind},
} as Record<string,unknown>, { get(t,key) {
  if (typeof key === "string" && key in t) return t[key];
  m.dbUnexpected(key); throw new Error("unexpected DB access");
}}) }));
vi.mock("@/lib/notify", () => ({ notifyUser: m.notify }));
vi.mock("@/lib/email", () => ({ sendEmail: m.mail }));
vi.mock("@/lib/audit", () => ({ recordAccess: m.audit }));
vi.mock("@/lib/cron-guard", () => ({ cronGate: m.gate, errText: (_e: unknown, fallback: string) => fallback }));
vi.mock("@/lib/branch-reminder", () => ({ sweepBranchReminders: m.branch }));
vi.mock("@/lib/alerts", () => ({ sendAlert: m.alert }));

import { sweepTrials } from "@/lib/trial-sweep";
import { purgeTrialAccount } from "@/lib/doctorium-membership";
import { GET } from "@/app/api/cron/trial-sweep/route";
import { doctoriumAudience } from "@/lib/doctorium-tiers";

const zero = { purgeRetired:true, checked:0, reminded:0, ended:0, purgeNoticed:0, purged:0, skippedTies:0, skippedDocs:0, failed:0 };
const req = () => new Request("https://example.test/api/cron/trial-sweep");
const now = new Date("2026-12-29T07:20:00Z");
const day = 86400_000;
const row = (endsAt:Date, stamps: string[] = []) => ({ id:"synthetic-doctor", name:"Fixture", trialEndsAt:endsAt, trialAlertsSent:JSON.stringify(stamps) });
function fixture(endsAt:Date, stamps:string[]=[]){
  m.doctorFind.mockResolvedValue([row(endsAt, stamps)]);
  m.userFind.mockResolvedValue([{ id:"synthetic-user",doctorId:"synthetic-doctor",name:"Fixture",email:"fixture@example.test",emailVerifiedAt:now,deletedAt:null }]);
}
beforeEach(() => {
  vi.resetAllMocks();
  m.gate.mockReturnValue(null);
  m.branch.mockResolvedValue({ checked:2, sent:1, failed:0 });
  m.audit.mockResolvedValue(undefined);
  m.doctorFind.mockResolvedValue([]);
  m.update.mockResolvedValue({});
  m.mail.mockResolvedValue(undefined);
  m.notify.mockResolvedValue(undefined);
});
describe("retire only legacy Doctorium trial deletion and deletion notices", () => {
  it.each([7,3,1])("keeps ordinary %s-day reminder and its historical marker",async n=>{
    fixture(new Date(now.getTime()+n*day));
    expect(await sweepTrials(now)).toMatchObject({purgeRetired:true,checked:1,reminded:1,purgeNoticed:0,purged:0,failed:0});
    expect(m.notify).toHaveBeenCalledWith("synthetic-user",expect.objectContaining({type:"TRIAL_REMINDER"}));
    expect(m.mail).toHaveBeenCalledTimes(1);
    expect(m.update).toHaveBeenCalledTimes(1);
    expect(m.update.mock.calls[0][0].data.trialAlertsSent).not.toContain("purge-notice");
    expect(m.dbUnexpected).not.toHaveBeenCalled();
  });
  it("keeps trial-ended warning and legacy lock, suppresses due deletion notice",async()=>{
    const expired = new Date(now.getTime()-80*day);
    fixture(expired,["7","3","1"]);
    const r = await sweepTrials(now);
    expect(r).toMatchObject({checked:1,ended:1,purgeNoticed:0,purged:0,failed:0});
    expect(m.notify).toHaveBeenCalledExactlyOnceWith("synthetic-user",expect.objectContaining({type:"TRIAL_ENDED"}));
    expect(m.mail).toHaveBeenCalledTimes(1);
    expect(m.update).toHaveBeenCalledTimes(1);
    expect(m.update.mock.calls[0][0].data.trialAlertsSent).toContain("ended");
    expect(m.update.mock.calls[0][0].data.trialAlertsSent).not.toContain("purge-notice");
    expect(doctoriumAudience({diplomaVerifiedAt:null,studentVerifiedAt:null,doctoriumOptOutAt:null,trialEndsAt:expired},now)).toBe("LOCKED");
    expect(m.dbUnexpected).not.toHaveBeenCalled();
  });
  it("eligible date without existing notice creates no deletion notice or stamp",async()=>{
    fixture(new Date(now.getTime()-90*day),["7","3","1","ended"]);
    expect(await sweepTrials(now)).toEqual({...zero,checked:1});
    expect(m.notify).not.toHaveBeenCalled();
    expect(m.mail).not.toHaveBeenCalled();
    expect(m.update).not.toHaveBeenCalled();
    expect(m.dbUnexpected).not.toHaveBeenCalled();
  });
  it("even a previously notified and purge-eligible account is retained",async()=>{
    fixture(new Date(now.getTime()-140*day),["7","3","1","ended","purge-notice","purge-notice@2026-10-01"]);
    expect(await sweepTrials(now)).toEqual({...zero,checked:1});
    expect(m.notify).not.toHaveBeenCalled();
    expect(m.mail).not.toHaveBeenCalled();
    expect(m.update).not.toHaveBeenCalled();
    expect(m.dbUnexpected).not.toHaveBeenCalled();
    expect(m.audit).not.toHaveBeenCalled();
  });
  it("direct purge throws before DB access or audit", async () => {
    await expect(purgeTrialAccount("synthetic-user","synthetic-doctor")).rejects.toThrow("Legacy Doctorium trial purge retired");
    expect(m.doctorFind).not.toHaveBeenCalled();
    expect(m.dbUnexpected).not.toHaveBeenCalled();
    expect(m.audit).not.toHaveBeenCalled();
  });
  it("authenticated cron retains branch step and produces separate purge-retired audit marker", async () => {
    const r=await GET(req());
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ok:true,...zero,branchReminders:{checked:2,sent:1,failed:0}});
    expect(m.branch).toHaveBeenCalledTimes(1);
    expect(m.audit).toHaveBeenCalledWith(expect.objectContaining({action:"CRON_MAINTENANCE",resourceId:"trial-sweep",detail:expect.stringContaining("trial-purge-retired=1 | bakilan=0")}));
  });
  it("branch reminder failure remains independent", async()=>{
    m.branch.mockRejectedValue(new Error("fixture"));
    const r=await GET(req());
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ok:true,...zero,branchReminders:null});
    expect(m.alert).toHaveBeenCalledWith("cron-branch-reminder",expect.any(String),expect.any(String));
    expect(m.audit).toHaveBeenCalledWith(expect.objectContaining({ detail:expect.stringContaining("trial-purge-retired=1") }));
  });
  it("cron gate denial precedes database, branch and audit", async()=>{
    m.gate.mockReturnValue(new Response(null,{status:401}));
    expect((await GET(req())).status).toBe(401);
    expect(m.doctorFind).not.toHaveBeenCalled();
    expect(m.branch).not.toHaveBeenCalled();
    expect(m.audit).not.toHaveBeenCalled();
  });
});
