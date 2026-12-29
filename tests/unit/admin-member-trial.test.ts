import { describe, expect, it } from "vitest";
import { branchIssue, memberTrialRow, type MemberTrialInput } from "@/lib/admin-member-trial";

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date("2026-10-06T09:00:00Z");
const base: MemberTrialInput = {
  diplomaVerifiedAt: null,
  studentVerifiedAt: null,
  doctoriumOptOutAt: null,
  trialEndsAt: null,
  trialAlertsSent: null,
  branch: "Kardiyoloji",
};

describe("memberTrialRow — Üye Analitiği e-Devlet + deneme + uyarı hücreleri", () => {
  it("diploma doğrulanmışsa e-Devlet 'Onaylı', deneme 'Süre durdu', dikkat kutusuna girmez", () => {
    const r = memberTrialRow(
      { ...base, diplomaVerifiedAt: new Date(NOW.getTime() - DAY), trialEndsAt: new Date(NOW.getTime() + 2 * DAY) },
      NOW,
    );
    expect(r.diploma.text).toBe("e-Devlet belgesi onaylı");
    expect(r.diploma.tone).toBe("ok");
    expect(r.trial.text).toBe("Süre durdu");
    expect(r.alert.text).toBe("—");
    expect(r.reasons).toEqual([]);
  });

  it("deneme yolu dışındaki hesap: 'Deneme yok', belge paylaşılmadıysa kırmızı", () => {
    const r = memberTrialRow(base, NOW);
    expect(r.diploma).toMatchObject({ text: "e-Devlet belgesi paylaşılmadı", tone: "danger" });
    expect(r.trial.text).toBe("Deneme yok");
    expect(r.reasons).toEqual([]);
  });

  it("işleyen deneme HER ZAMAN dikkat kutusuna girer (canlıdaki 20+ gün kalan hesaplar görünmüyordu)", () => {
    const far = memberTrialRow({ ...base, trialEndsAt: new Date(NOW.getTime() + 21 * DAY) }, NOW);
    expect(far.trial).toMatchObject({ text: "21 gün kaldı", tone: "info" });
    expect(far.reasons).toEqual(["trial"]);
    expect(far.daysLeft).toBe(21);
    expect(far.alert.text).toBe("Henüz uyarı gitmedi");
    expect(far.alert.sub).toMatch(/^sıradaki: 7 gün kala uyarısı · /);

    const near = memberTrialRow({ ...base, trialEndsAt: new Date(NOW.getTime() + 2.5 * DAY) }, NOW);
    expect(near.trial).toMatchObject({ text: "3 gün kaldı", tone: "warning" });
    expect(near.reasons).toEqual(["ending"]);
  });

  it("son uyarı = kümedeki EN İLERİ anahtar (geç işaretlenen eşikler sayılmaz) + sıradaki eşik", () => {
    const r = memberTrialRow(
      { ...base, trialEndsAt: new Date(NOW.getTime() + 2 * DAY), trialAlertsSent: JSON.stringify(["3", "7"]) },
      NOW,
    );
    expect(r.alert.text).toBe("3 gün kala uyarısı gitti");
    expect(r.alert.sub).toMatch(/^sıradaki: 1 gün kala uyarısı/);
  });

  it("süresi dolan hesap: silme durduruldu, tarihsel silinme bildirimi saklı", () => {
    const r = memberTrialRow(
      {
        ...base,
        trialEndsAt: new Date(NOW.getTime() - 70 * DAY),
        trialAlertsSent: JSON.stringify(["1", "3", "7", "ended", "purge-notice", "purge-notice@2026-10-05"]),
      },
      NOW,
    );
    expect(r.trial.text).toBe("Süre doldu · portal kapalı");
    expect(r.trial.sub).toBe("Otomatik silme durduruldu");
    expect(r.alert.text).toBe("Silinme bildirimi gitti");
    expect(r.alert.sub).toBe("5 Eki 2026");
    expect(r.reasons).toEqual(["locked"]);
  });

  it("üyeliğini kapatan hesap deneme uyarısına girmez", () => {
    const r = memberTrialRow({ ...base, doctoriumOptOutAt: NOW, trialEndsAt: new Date(NOW.getTime() - DAY) }, NOW);
    expect(r.trial.text).toBe("Üyelik kapatıldı");
    expect(r.reasons).toEqual([]);
  });

  it("deneme + sınıflandırılmamış branş: iki gerekçe birden", () => {
    const r = memberTrialRow(
      { ...base, branch: "Diğer (Sınıflandırılmamış)", trialEndsAt: new Date(NOW.getTime() + 21 * DAY) },
      NOW,
    );
    expect(r.reasons).toEqual(["trial", "branch"]);
    expect(r.branch?.text).toBe("Branş sınıflandırılmamış");
  });
});

describe("doğrulama hücresi — doktor e-Devlet, öğrenci .edu e-postası (ayrı yollar)", () => {
  it("doğrulanmış öğrenci: .edu e-postası, e-Devlet uyarısı YOK", () => {
    const r = memberTrialRow({ ...base, studentTrack: true, studentVerifiedAt: new Date(NOW.getTime() - DAY) }, NOW);
    expect(r.diploma).toMatchObject({ text: ".edu e-postasıyla doğrulandı", tone: "ok" });
    expect(r.diploma.text).not.toMatch(/e-Devlet/);
  });
  it("e-postasını doğrulamamış öğrenci: kehribar, e-Devlet istenmez", () => {
    const r = memberTrialRow({ ...base, studentTrack: true }, NOW);
    expect(r.diploma).toMatchObject({ text: ".edu e-postası doğrulanmadı", tone: "warning", sub: "öğrenci — e-Devlet gerekmez" });
  });
  it("mezun olup diplomasını doğrulayan öğrenci: e-Devlet satırı", () => {
    const r = memberTrialRow({ ...base, studentTrack: true, diplomaVerifiedAt: NOW }, NOW);
    expect(r.diploma.text).toBe("e-Devlet belgesi onaylı");
  });
});

describe("branchIssue — branş sınıflandırması (canlıda görülen değerler)", () => {
  it("geçerli branş → işaret yok", () => {
    expect(branchIssue("Kardiyoloji")).toBeNull();
  });
  it("'Diğer (Sınıflandırılmamış)' → sınıflandırılmamış", () => {
    expect(branchIssue("Diğer (Sınıflandırılmamış)")).toMatchObject({ text: "Branş sınıflandırılmamış", tone: "warning" });
  });
  it("listede olmayan değer (eski öğrenci kaydı 'Tıp Fakültesi') → listede yok", () => {
    expect(branchIssue("Tıp Fakültesi")).toMatchObject({ text: "Branş listede yok", sub: "Tıp Fakültesi" });
  });
  it("boş → seçilmemiş", () => {
    expect(branchIssue("  ")?.text).toBe("Branş seçilmemiş");
    expect(branchIssue(null)?.text).toBe("Branş seçilmemiş");
  });
});

it("kilitli hesapta eski silinme bildirimi artık sıradaki tahmin değildir; olağan süre sonu korunur", () => {
  const ends = new Date(NOW.getTime() - 80 * DAY);
  const done = memberTrialRow({...base,trialEndsAt:ends,trialAlertsSent:JSON.stringify(["1","3","7","ended"])},NOW);
  expect(done.trial.sub).toBe("Otomatik silme durduruldu");
  expect(done.alert.text).toBe("Süre doldu bildirimi gitti");
  expect(done.alert.sub).toBeNull();
  const notEnded = memberTrialRow({...base,trialEndsAt:ends,trialAlertsSent:JSON.stringify(["1","3","7"])},NOW);
  expect(notEnded.alert.sub).toBe("sıradaki: süre doldu bildirimi · bugün");
});
