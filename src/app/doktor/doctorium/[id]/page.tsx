import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { currentDoctoriumAudience } from "@/lib/doctorium-audience";
import { SaveButton } from "../SaveButton";
import {
  articleById, ensureClinicalSummary, ensureRegulationSummary,
  KIND_LABEL, branchLabel, categoryLabel, todayModuleCounts,
} from "@/lib/doctorium";
import { DoctoriumShell, type SidebarActive } from "../DoctoriumSidebar";
import { branchColor } from "@/lib/branch-visuals";
import { extractKeywords, extractLawRefs } from "@/lib/hukuk-keywords";
import { CoverArt } from "../CoverArt";
import { AcademicSummaryBlock } from "../AcademicSummaryBlock";
import { sgk202647EffectiveCorrection } from "@/lib/doctorium-sgk-effective-date";
import {
  ArrowLeft, ExternalLink, AlertTriangle, ListChecks,
  ScrollText, Users, CalendarCheck, FileText,
} from "lucide-react";

export const dynamic = "force-dynamic";

// Doctorium yayın detayı — 2 dakikalık Türkçe klinik özet burada TEMBEL üretilir (ilk açılışta bir kez,
// sonra DB'den). Okunmayan yayınlar için AI parası ödenmez.
export default async function DoctoriumArticlePage({ params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user || !["DOCTOR", "COORDINATOR", "ADMIN"].includes(user.role)) redirect("/");

  const { id } = await params;
  const item = await articleById(id);
  if (!item) notFound();
  // Use the same session-owned doctor identity as the feed/saved list. Staff have no save control.
  const doctorId = user.role === "DOCTOR" ? (await currentDoctoriumAudience())?.doctorId : null;
  const initialSaved = doctorId
    ? !!(await db.savedArticle.findUnique({ where: { doctorId_articleId: { doctorId, articleId: id } }, select: { id: true } }))
    : null;

  // Akademik yayın → 2 dk klinik özet · mevzuat/sektörel/ilaç → doktor özeti + aksiyon maddeleri.
  // İkisi de TEMBEL: ilk açılışta bir kez üretilir, sonra DB'den okunur.
  // İçtihat (v6.86) ve Doktrin (v6.91) İKİSİNE DE GİRMEZ: mevzuat özet şablonu ("yürürlük/aksiyon
  // maddeleri") yargı kararına da akademik makaleye de uymaz; İçtihat'ta tam metin zaten var,
  // Doktrin'de yalnız dizin özeti gösterilir (telif — tam metin yayıncıda).
  const isAcademic = item.module === "akademik";
  const isIctihat = item.category === "ictihat";
  const isDoktrin = item.category === "doktrin";
  const summary = isAcademic ? await ensureClinicalSummary(id) : null;
  const reg = isAcademic || isIctihat || isDoktrin ? null : await ensureRegulationSummary(id);
  const sgkEffective = sgk202647EffectiveCorrection(item, reg?.state === "ok" ? reg.data.effective : undefined);

  // Üst raf detayda da SABİT (kullanıcı isteği 2026-08-18): içeriğe girince raf kaybolup
  // bağlam kopuyordu. Aktif sekme = içeriğin modülü (yol işareti). (Eski puan rozeti hesabı
  // 2026-09-05'te kalktı — Shell'in balance/isDoctor prop'ları söküldü.)
  const shelfActive = (
    ["akademik", "sektorel", "ilac", "etkinlik", "kariyer", "mevzuat"].includes(item.module)
      ? item.module
      : null
  ) as SidebarActive;

  return (
    <DoctoriumShell active={shelfActive} counts={await todayModuleCounts()}>
    <div className="mx-auto max-w-2xl px-5 py-8">
      <Link href="/doktor/doctorium" className="inline-flex items-center gap-1.5 text-sm text-[var(--c-ink-2)] hover:text-[var(--c-ink)]">
        <ArrowLeft size={15} /> Doctorium
      </Link>

      {/* v6.99.2: haber detayında KAYNAĞIN KENDİ görseli (og:image/RSS media — allowlist'li
          hotlink, barındırılmaz; kaynak atfı kaldırılamaz). Görseli olmayan içerik CoverArt
          bandına düşer. v6.99.5 (kullanıcı kararı 2026-08-16): ULUSLARARASI kaynakların og/RSS
          görselleri düşük kaliteydi (küçük thumbnail + Getty) → o kaynaklarda foto GÖSTERİLMEZ,
          CoverArt kaynak-bandı devralır (SOURCE_BANDS). Ulusal kaynaklarda (İTO/OHSAD/TTB)
          gerçek etkinlik fotoğrafları kalitelidir — foto sürer. */}
      {item.imageUrl && !["medscape", "medicalxpress", "who"].includes(item.source) ? (
        <figure className="mt-4 overflow-hidden rounded-2xl border border-[var(--c-hairline)]">
          {/* eslint-disable-next-line @next/next/no-img-element -- dış hotlink: next/image
              optimizasyonu görseli SUNUCUMUZDAN geçirir (kopya = telif); ham img bilinçli. */}
          <img src={item.imageUrl} alt={`${item.sourceName} haber görseli`} className="block max-h-[320px] w-full object-cover" />
          <figcaption className="aura-mono border-t border-[var(--c-hairline)] bg-[var(--c-surface)] px-4 py-1.5 text-[10px] tracking-[0.12em] text-[var(--c-ink-3)]">
            {/* Kaynak adı BÜYÜTÜLMEZ (2026-08-20): `toUpperCase()` Türkçe'de i→I yapıyor
                ("İstanbul Tabip Odası" → "TABIP"), `toLocaleUpperCase("tr")` ise İngilizce
                dergi adlarını bozuyor ("Dentistry" → "DENTİSTRY"). İki dilli korpusta doğru
                dönüşüm yok — özel isim doğal yazımıyla kalır. Bkz. CoverArt stampOf notu. */}
            GÖRSEL: {item.sourceName} — KAYNAĞA AİTTİR
          </figcaption>
        </figure>
      ) : (
        <CoverArt item={item} size="band" />
      )}

      <div className="mt-4 flex flex-wrap items-center gap-x-2 gap-y-1">
        {item.branchSlugs.map((s) => (
          <span key={s} className="doctorium-branch-badge aura-mono rounded-full px-2 py-0.5 text-[10px] font-semibold"
            style={{ color: branchColor(branchLabel(s)), background: `${branchColor(branchLabel(s))}1f` }}>
            {branchLabel(s)}
          </span>
        ))}
        {categoryLabel(item.category) && (
          <span className="aura-mono rounded-full bg-[var(--c-surface-2)] px-2 py-0.5 text-[10px] text-[var(--c-ink-2)]">
            {categoryLabel(item.category)}
          </span>
        )}
        <span className="text-[11px] text-[var(--c-ink-3)]">
          {KIND_LABEL[item.kind] ?? item.kind} · {item.sourceName} ·{" "}
          {item.publishedAt.toLocaleDateString("tr-TR", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })}
        </span>
      </div>

      <div className="mt-2 flex items-start justify-between gap-3">
        <h1 className="aura-display min-w-0 flex-1 [overflow-wrap:anywhere] text-2xl font-medium leading-snug tracking-tight text-[var(--c-ink)]">{item.title}</h1>
        {initialSaved !== null && <SaveButton articleId={id} initialSaved={initialSaved} />}
      </div>
      {item.titleOriginal && <p className="mt-1 text-sm italic text-[var(--c-ink-3)]">{item.titleOriginal}</p>}
      {item.authors && <p className="mt-2 text-xs text-[var(--c-ink-2)]">{item.authors}</p>}

      {/* AI klinik özet — varsa. Bileşen ../AcademicSummaryBlock.tsx (2026-08-23; landing V2 de
          kullanır). Uyarı bandı KALDIRILAMAZ: bileşenin içinde, çağıran kapatamaz. */}
      {summary && <AcademicSummaryBlock summary={summary} />}

      {/* Mevzuat / sektörel / ilaç → doktor özeti. Kaynak metni çekilip AI ile yapılandırılır. */}
      {reg?.state === "ok" && (
        <section className="mt-6 rounded-2xl border border-amber-400/25 bg-amber-500/[0.07] p-5">
          {/* Çekiç kaldırıldı (2026-08-14 sembol kararı: çekiç yalnız içtihat/hüküm bağlamının) —
              bu bölüm mevzuat/sektörel/ilaç ORTAK özeti; ScrollText = belge özeti. */}
          <h2 className="flex items-center gap-2 text-sm font-semibold text-amber-300">
            <ScrollText size={16} /> YZ özeti
          </h2>
          <p className="mt-3 text-sm leading-relaxed text-[var(--c-ink)]">{reg.data.summary}</p>

          {reg.data.actions.length > 0 && (
            <div className="mt-4">
              <h3 className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--c-ink-3)]">
                <ListChecks size={13} /> Aksiyon maddeleri
              </h3>
              <ul className="mt-1.5 grid gap-1.5">
                {reg.data.actions.map((a, i) => (
                  <li key={i} className="flex gap-2 text-sm leading-relaxed text-[var(--c-ink)]">
                    <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-amber-400" />
                    {a}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <div>
              <h3 className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--c-ink-3)]">
                <Users size={13} /> Kimi etkiliyor
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-[var(--c-ink-2)]">{reg.data.affected}</p>
            </div>
            <div>
              <h3 className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--c-ink-3)]">
                <CalendarCheck size={13} /> Yürürlük
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-[var(--c-ink-2)]">
                {sgkEffective?.label ?? reg.data.effective}
                {sgkEffective?.evidenceUrl && (
                  <> · <a href={sgkEffective.evidenceUrl} target="_blank" rel="noreferrer" className="underline">Resmî PDF</a></>
                )}
              </p>
            </div>
          </div>

          {/* ⚠️ flex + gap içinde ikon DIŞINDAKİ metin TEK span'e sarılı olmalı — sarılmazsa serbest
              metin + <strong> karışımı ayrı flex item sayılır ve `gap` aralarına da girer, metin
              "parçalı" görünür (AcademicSummaryBlock.tsx'teki aynı tuzak, 2026-09-04 dersi). */}
          {/* Uyarı metni module'e göre değişir (kullanıcı kararı 2026-09-04): mevzuat "hukuki
              görüş", sektörel nötr (ne hukuki ne klinik), ilaç "klinik karar aracı". Her dal TEK
              span — flex item sayısı hep 2 (ikon + aktif span) kalır, gap tuzağı oluşmaz. */}
          <p className="mt-4 flex items-start gap-2 border-t border-amber-400/20 pt-3 text-[11px] leading-relaxed text-amber-200/90">
            <AlertTriangle size={13} className="mt-px shrink-0" />
            {item.module === "mevzuat" && (
              <span>
                Bu özet yapay zeka ile üretilmiştir. <strong>HUKUKİ GÖRÜŞ DEĞİLDİR.</strong> Aşağıdaki
                link üzerinden orijinal metne ulaşabilirsiniz. Bağlayıcı olan resmi metindir; gerekli
                akademik ve mesleki incelemenizi orijinal metin üzerinden yapabilirsiniz.
              </span>
            )}
            {item.module === "sektorel" && (
              <span>
                Bu özet yapay zeka ile üretilmiştir. Aşağıdaki link üzerinden orijinal metne
                ulaşabilirsiniz. Bağlayıcı olan orijinal metindir. Gerekli akademik ve mesleki
                incelemenizi orijinal metin üzerinden yapabilirsiniz.
              </span>
            )}
            {item.module === "ilac" && (
              <span>
                Bu özet yapay zeka ile üretilmiştir ve <strong>KLİNİK KARAR ARACI DEĞİLDİR</strong>.
                Aşağıdaki link üzerinden orijinal metne ulaşabilirsiniz; gerekli akademik ve mesleki
                incelemelerinizi gerçekleştirebilirsiniz.
              </span>
            )}
          </p>
        </section>
      )}

      {reg?.state === "source-only" && (
        <p className="mt-6 flex items-start gap-2 rounded-2xl border border-[var(--c-hairline)] bg-[var(--c-surface)] px-4 py-3.5 text-xs leading-relaxed text-[var(--c-ink-2)]">
          <FileText size={15} className="mt-px shrink-0" />
          <span>
            Bu kayıt TİTCK geri çekme/blokaj duyurusunun başlık, tarih ve kaynak bağlantısını içerir.
            Otomatik YZ özeti veya tedavi/uygulama talimatı üretilmez. Ürün, seri/parti ve işlemin
            kapsamını doğrulamak için aşağıdaki bağlantıdan resmî duyuruyu açın.
          </span>
        </p>
      )}

      {reg?.state === "pdf" && (
        // ⚠️ flex-gap tuzağı (2026-09-04 dersi): ikon dışı içerik TEK span'e sarılı olmalı.
        <p className="mt-6 flex items-start gap-2 rounded-2xl border border-[var(--c-hairline)] bg-[var(--c-surface)] px-4 py-3.5 text-xs leading-relaxed text-[var(--c-ink-2)]">
          <FileText size={15} className="mt-px shrink-0" />
          <span>
            Bu kalemin resmî metni <strong>PDF</strong> olarak yayımlanmış; otomatik özet
            çıkarılmıyor. Aşağıdaki bağlantıdan resmî metne ulaşabilirsiniz.
          </span>
        </p>
      )}

      {reg?.state === "no-text" && (
        // v6.319 (👤 metin onayı 2026-10-03): sayfa OKUNDU ama makale gövdesi yok (KLİMİK "Yeni Sayı İçin Tıklayınız" tipi) —
        // hata değil yapısal durum: uyarı üçgeni yok, "sonra yenileyin" vaadi yok. Tek span (flex-gap tuzağı).
        <p className="mt-6 flex items-start gap-2 rounded-2xl border border-[var(--c-hairline)] bg-[var(--c-surface)] px-4 py-3.5 text-xs leading-relaxed text-[var(--c-ink-2)]">
          <FileText size={15} className="mt-px shrink-0" />
          <span>
            Bu kalemde özetlenecek metin yok: kaynak sayfa yalnız bağlantı, duyuru listesi ya da menü
            içeriyor. Asıl içerik aşağıdaki kaynak bağlantısındadır.
          </span>
        </p>
      )}

      {reg?.state === "unavailable" && (
        <p className="mt-6 flex items-start gap-2 rounded-2xl border border-[var(--c-hairline)] bg-[var(--c-surface)] px-4 py-3.5 text-xs leading-relaxed text-[var(--c-ink-2)]">
          <AlertTriangle size={15} className="mt-px shrink-0" />
          Özet şu anda üretilemedi (kaynak metne ulaşılamadı). Aşağıdaki bağlantıdan resmî metni
          açabilirsiniz; sayfayı sonra yenilediğinizde özet oluşmuş olabilir.
        </p>
      )}

      {/* İçtihat etiketleri (v6.87): metinde GEÇEN kanun maddeleri + sözlük terimleri —
          kartla aynı deterministik çıkarım; terim çipi arşivin süzülmüş listesine götürür. */}
      {isIctihat && item.summary && (
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          {extractLawRefs(item.summary).map((l) => (
            <span key={l} className="aura-mono rounded-full bg-[var(--c-surface-2)] px-2 py-0.5 text-[10px] text-[var(--c-ink-2)]">
              {l}
            </span>
          ))}
          {extractKeywords(item.summary).map((k) => (
            <Link
              key={k.key}
              href={`/doktor/doctorium?m=mevzuat&h=ictihat&k=${k.key}`}
              className="aura-mono rounded-full bg-rose-500/[0.08] px-2 py-0.5 text-[10px] font-semibold text-rose-300/90 hover:bg-rose-500/15"
            >
              {k.label}
            </Link>
          ))}
        </div>
      )}

      {/* İçtihat (v6.86): SPA kaynakta karara kalıcı derin link yok → dış buton yerine E./K.
          numarasıyla resmî sistemde doğrulama yönergesi. Uyarı bandı kaldırılamaz. */}
      {isIctihat && (
        <p className="mt-6 flex items-start gap-2 rounded-2xl border border-rose-400/25 bg-rose-500/[0.06] px-4 py-3.5 text-[11px] leading-relaxed text-[var(--c-ink-2)]">
          <AlertTriangle size={14} className="mt-px shrink-0 text-rose-300" />
          <span>
            Bu metin <strong className="text-[var(--c-ink)]">Yargıtay Karar Arama</strong>{" "}
            (karararama.yargitay.gov.tr) kaydından alınmıştır ve <strong className="text-[var(--c-ink)]">hukuki
            mütalaa değildir</strong>. Karara dayanmadan önce aslını, başlıktaki esas/karar
            numarasıyla resmî sistemden doğrulayın.
          </span>
        </p>
      )}

      {/* Doktrin (v6.91): telif hatırlatması — özet dizinden, tam metin yayıncıda. */}
      {isDoktrin && (
        <p className="mt-6 flex items-start gap-2 rounded-2xl border border-indigo-400/25 bg-indigo-500/[0.06] px-4 py-3.5 text-[11px] leading-relaxed text-[var(--c-ink-2)]">
          <FileText size={14} className="mt-px shrink-0 text-indigo-300" />
          <span>
            Aşağıdaki özet <strong className="text-[var(--c-ink)]">TR-Dizin</strong> kaydından
            alınmıştır; makalenin tam metni telif gereği burada barındırılmaz — alttaki bağlantıdan
            yayıncıya ulaşabilirsiniz.
          </span>
        </p>
      )}

      {/* Ham metin dökümü YALNIZ esas içeriğin kendisi olduğu türlerde (v6.99.3, kullanıcı
          kararı 2026-08-16): İçtihat'ta karar metni, Doktrin'de dizin özeti başka yerde YOK —
          kalırlar. Akademikteki "Özgün abstract" ve mevzuat/sektörel/ilaçtaki "Resmî metinden"
          KALDIRILDI: AI özet (klinik özet / doktor özeti) + kaynak linki yeterli; ham döküm
          sayfayı kalabalıklaştırıyordu. Abstract/resmî metin isteyen "Kaynağa git" ile gider. */}
      {item.summary && (isIctihat || isDoktrin) && (
        <section className="mt-6">
          <h2 className="text-[11px] font-semibold uppercase tracking-wide text-[var(--c-ink-3)]">
            {isIctihat ? "Karar metni" : "Özet (TR-Dizin)"}
          </h2>
          <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-[var(--c-ink-2)]">
            {/* İçtihat: hukuki metin kesilmez (karar bütünlüğü); Doktrin özeti zaten kısa. */}
            {item.summary}
          </p>
        </section>
      )}

      {item.url && (
        <a href={item.url} target="_blank" rel="noopener noreferrer nofollow"
          className="mt-7 inline-flex items-center gap-2 rounded-xl border border-[var(--c-hairline)] px-4 py-2.5 text-sm font-semibold text-[var(--c-accent-stronger)] hover:bg-[var(--c-surface)]">
          <ExternalLink size={15} />
          {item.doi ? "Yayının tam metnine git (DOI)" : "Kaynağa git"}
        </a>
      )}
    </div>
    </DoctoriumShell>
  );
}
