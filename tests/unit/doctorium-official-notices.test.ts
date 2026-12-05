import assert from "node:assert/strict";
import { it } from "vitest";
import { parseOfficialNotices as p, fetchOfficialNotices } from "@/lib/doctorium-official-notices";

// Reduced markup from the official listings retrieved 3 Dec 2026, alongside synthetic negative cases.
it("parses three official sources with source-specific filters and stable deduplication", () => {
  const now=new Date('2026-12-03T17:30:00+03:00');
  const os=(href: string,title: string,day="3",month="Aral&#x131;k 2026")=>'<a class="duyuru-list-item" href="'+href+'"><div class="duyuru-list-date"><span class="duyuru-list-day">'+day+'</span><span class="duyuru-list-my">'+month+'</span></div><span class="duyuru-list-title">'+title+'</span></a>';
  const tu=(href: string,title: string,s="2026-12-02T20:59:00Z",e="2026-12-09T20:59:00Z")=>'<tr><td class="views-field views-field-title"><a href="'+href+'">'+title+'</a></td><td class="views-field views-field-field-kgcbasvurutarihi"><time datetime="'+s+'">02/12/2026 - 23:59</time> - <time datetime="'+e+'">09/12/2026 - 23:59</time></td></tr>';
  const ti=(href: string,title: string,context: string,id: string,date="01.12.2026")=>'<a href="'+href+'" class="announcement-v2-card" id="'+id+'"><div><span class="anno-badge anno-badge-date"><i></i> '+date+'</span><span class="anno-badge anno-badge-unit">'+context+'</span></div><h2 class="announcement-v2-title">'+title+'</h2><div class="announcement-v2-desc">Hakkında Duyuru</div></a>';
  const oTitle="2026-TUS 2. D&#xF6;nem: Ek Yerle&#x15F;tirme Sonu&#xE7;lar&#x131; A&#xE7;&#x131;kland&#x131;", oHref="/2026-tus-2-donem-ek-yerlestirme-sonuclari-aciklandi";
  const o=p("osym",os(oHref+"-20261203111544549",oTitle)+os(oHref,oTitle)+os(oHref+"?utm_source=foo",oTitle)+os("/sayisal","2026-TUS 2. Dönem: Sonuçlarına İlişkin Sayısal Bilgiler")+os("/icra","2026-İcra Sınavı Başvuruları")+os("https://other.example/false",oTitle)+os("/old",oTitle,"1","Kasım 2026")+os("/impossible",oTitle,"31","Kasım 2026")+os("/eid",oTitle,"4"),now);
  assert.deepEqual(o.map(x=>[x.id,x.title,x.publishedAt.toISOString()]),[[oHref.slice(1),"2026-TUS 2. Dönem: Ek Yerleştirme Sonuçları Açıklandı","2026-12-03T00:00:00.000Z"]]);
  assert.equal(o[0].url, "https://www.osym.gov.tr" + oHref);
  const du=p("osym",os("/dus","2026-DUS 2. Dönem Sınavı: Başvuruların Alınması")+os("/sts","2026-STS Diş Hekimliği 2. Dönem: Sınav Sonuçları Açıklandı")+os("/stsv","STS Veterinerlik Başvuruları"),now);assert.deepEqual(du.map(x=>x.id),["dus","sts"]);
  const gTitle="2026-2027 GAP Takımı Takım Üyeliği Başvuru Formu",gHref="/basvurular/2026-2027-gap-takimi-takim-uyeligi-basvuru-formu";
  const g=p("turkmsic",tu(gHref,gTitle)+tu("/index.php"+gHref,gTitle)+tu("/basvurular/kapali",gTitle,"2026-12-01T20:59:00Z","2026-12-02T20:59:00Z")+tu("/basvurular/gelecek",gTitle,"2026-12-04T20:59:00Z","2026-12-09T20:59:00Z")+tu("/basvurular/stratejik","[2027-2030] Stratejik Plan Çalışma Grubu Başvuru Formu"),now);
  assert.equal(g.length,1);assert.equal(g[0].title,gTitle);assert.match(g[0].summary,/9 Aralık 2026.*23:59/);
  const k=p("titck-duyuru",ti("https://titck.gov.tr/duyuru/avrupa-farmakopesi-paedform-anketi","Avrupa Farmakopesi PaedForm Anketi","Analiz ve Kontrol Laboratuvarı Dairesi Başkanlığı","5417")+ti("/duyuru/musteri","Kamuoyunun Dikkatine","Blokaj ve İlaç Geri Çekme","5416")+ti("/duyuru/kozmetik","Kozmetik Ürün Güvenlilik Değerlendiricisi Eğitimi ve Belgelendirmesi Hakkında","Kozmetik Ürünler","5415"),now);
  assert.deepEqual(k.map(x=>[x.id,x.url]),[["5417","https://www.titck.gov.tr/duyuru/avrupa-farmakopesi-paedform-anketi"]]);
  for(const source of ["osym","turkmsic","titck-duyuru"] as const) assert.throws(()=>p(source,"<html>Access denied</html>",now));
  assert.deepEqual(p("osym",os("/icra","İcra Sınavı Başvuruları"),now),[]);

});
it("rejects redirects and non-HTML responses before parsing", async () => {
  await assert.rejects(fetchOfficialNotices("osym", async () => Response.redirect("https://outside.example")));
  await assert.rejects(fetchOfficialNotices("osym", async () => new Response("{}", {
    headers: { "content-type": "application/json" },
  })));
});
