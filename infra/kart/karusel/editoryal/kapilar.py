"""Deterministik kalite kapıları — model ne derse desin, bu kurallar geçmezse öğe DÜŞER.

Her kapı (ad, geçti, ayrıntı) döndürür. Kapılar yalnız editoryal metni ve o öğenin kaynak metnini görür.
Sınırlar 14 Kasım onaylı kartlarının ölçülerinden türetildi (tests: onaylı metin kapılardan geçmeli).
"""
from __future__ import annotations

import re
import unicodedata

from kapak_sigma import kapak_yerlesim_kontrolu

# coverTitle 44 → 52 (27.11): kapak_sigma (26.11) başlığın kapaktaki kutusuna sığmasını gerçek ölçümle denetliyor; 44 dar
# bir vekildi (23.11 öğe 6: 45 karakterlik altı kelimelik başlık dört denemede de kısalmadı, gün KALDI).
LIMITS = {'coverTitle': 52, 'coverDeck': 125, 'detailTitle': 72, 'detailSummary': 270}
MIN_LEN = {'coverTitle': 12, 'coverDeck': 30, 'detailTitle': 20, 'detailSummary': 90}

# Doctorium'un kendi iddiası olarak YASAK; kaynak metinde geçiyorsa haber cümlesinde serbest (👤 15.11 Karar 3).
# Anahtar = metinde aranan kök, değer = kaynakta aranan kökler (TR + EN).
SOURCE_EXEMPT = {
    'akredit': ('akredit', 'accredit'),
    'garanti': ('garanti', 'guarantee'),
    'kesin tedavi': ('kesin tedavi', 'cure'),
}
ALWAYS_BANNED = ('hekim', 'uçtan uca', 'mucize', 'devrim', 'çığır', 'müjde', 'umut ışığı', 'kanıtlandı')
# 14.12: “hekim” yasağı sürer; yalnız kaynakta da bulunan tam fakülte adı maskelenir.
DENTAL_FACULTY = re.compile(r'(?<!\w)diş\s+hekimliği\s+fakültesi(?!\w)')
OFFICIAL_GAZETTE = re.compile(r'^https://(?:www\.)?resmigazete\.gov\.tr/')


# Klinik öncesi / kayıt bulgusu işaretleri → temkin cümlesi zorunlu.
# 12.12: iki sınıf. PRECLINICAL = çalışma türünü açıkça söyleyen işaretler → kaynağın HER yerinde aranır.
# PRECLINICAL_ZAYIF = insan çalışmalarında da sık geçen sözcükler → YALNIZ edisyon metninde (başlık + özet) aranır, çekilen
# sayfada DEĞİL. 30.11–11.12'de dört insan çalışması sayfa gövdesi/menüsü/yazar adresi yüzünden "klinik öncesi" sayılıp dört
# denemede de KALDI: "IgG'nin hücre içinden taşınması" (aşı rehberi), dergi menüsünde "dendritic cells" + adreste "animal
# health" (nakil kohortu), "tubular epithelial cells" (insan biyopsisi olgusu), "smooth muscle cells" (derleme).
PRECLINICAL = ('in vitro', 'hücre kültür', 'cell line', 'cell culture', 'mice', 'mouse', 'murine', 'fare', 'rat ',
               'sıçan', 'drosophila', 'zebrafish', 'docking', 'in silico', 'animal model', 'hayvan model')
PRECLINICAL_ZAYIF = ('cells', 'hücre', 'animal', 'flies', 'sinek')
# kaynak.source_text'in edisyon metnini çekilen sayfadan ayıran işareti (kaynak.ts sourceText ile aynı).
SAYFA_AYRACI = '--- KAYNAKTAN OKUNAN METİN ---'
CAUTION = ('gösterilmedi', 'gösterilmiş değil', 'göstermez', 'kanıtlanmadı', 'henüz', 'araştırma duyurusu',
           'tedavi sonucu değil', 'klinik yarar', 'insanlarda')
TRIAL_STREAMS = ('İlaç & Cihaz',)


def _fold(s: str) -> str:
    s = s.replace('İ', 'i').replace('I', 'ı').lower()
    return unicodedata.normalize('NFC', s)


def _numbers(s: str) -> list[str]:
    # 19,66 · 44.66 · 33430 · 2026 · 034 (LITESPARK-034 gibi) — tam sayı/ondalık dizileri
    return re.findall(r'\d+(?:[.,]\d+)?', s)


def _num_forms(n: str) -> set[str]:
    return {n, n.replace(',', '.'), n.replace('.', ',')}


BIN_RE = r'(?<!\w)(\d{1,3})\s+bin(?:den|de|e|i|in|ler\w*)?(?!\w)'
# Mevzuat değerlendirme sözcükleri SÖZCÜK BAŞINDA aranır; özel adların içindekiler önce çıkarılır (11.12: "Şanlıurfa
# Büyükşehir Belediye Başkanlığı" künyesi "büyük" sanıldı, dört denemede KALDI). TBMM ve büyükelçilik RG'de sık geçer.
MEVZUAT_EVAL = ('önemli', 'kritik', 'büyük', 'köklü', 'yeni dönem', 'beklenen', 'olumlu', 'olumsuz')
MEVZUAT_OZEL_AD = ('büyükşehir', 'büyük millet meclisi', 'büyükelçi')


def _terim(p: str) -> str:
    """Sözcük başında arama deseni; sonu boşluklu terim sözcük sonu da ister ('rat ' ≠ 'ratio')."""
    return r'(?<!\w)' + re.escape(p.strip()) + (r'(?!\w)' if p.endswith(' ') else '')


def klinik_oncesi_tetik(src: str) -> str | None:
    """Temkin kapısını tetikleyen ilk işaret ve bağlamı ('"cells" — …bağlam…'); yoksa None."""
    fs = re.sub(r'in vitro fertili\w*', ' ', _fold(src))
    edisyon = fs.split(_fold(SAYFA_AYRACI), 1)[0]
    for metin, terimler in ((fs, PRECLINICAL), (edisyon, PRECLINICAL_ZAYIF)):
        for p in terimler:
            m = re.search(_terim(p), metin)
            if m:
                baglam = ' '.join(metin[max(0, m.start() - 40):m.end() + 40].split())
                return f'"{p.strip()}" — kaynakta: …{baglam}…'
    return None


def check(e: dict, item: dict, src: str, konum: int | None = None) -> list[tuple[str, bool, str]]:
    out: list[tuple[str, bool, str]] = []
    text = ' '.join(e[k] for k in LIMITS)
    ft, fs = _fold(text), _fold(src)

    # 1) uzunluk
    bad = [f'{k}={len(e[k])}' for k in LIMITS if not (k == 'coverDeck' and e[k] == '' and konum is not None) and not (MIN_LEN[k] <= len(e[k]) <= LIMITS[k])]
    out.append(('uzunluk', not bad, ', '.join(bad)))

    # 2) sayı kapısı — metindeki her sayı kaynakta (aynı biçimde ya da nokta/virgül eşdeğeriyle) geçmeli
    # "11 bin" = kaynaktaki "11,000"/"11.000" (16.11 Ebola: doğru metin reddediliyordu). YALNIZ "bin" sözcüğüyle;
    # çıplak "11" hâlâ "11,000"ü karşılamaz. "milyon" bilinçli olarak dışarıda (sıkı kalır).
    # 12.12: çevrim KAYNAĞA da uygulanır — Türkçe kaynak "570 bin" yazınca metindeki aynı "570 bin" reddediliyordu (30.11).
    src_nums = set(_numbers(src)) | set(_numbers(re.sub(BIN_RE, r'\1.000', src)))
    text_num = re.sub(BIN_RE, r'\1.000', text)
    missing = sorted({n for n in _numbers(text_num) if not (_num_forms(n) & src_nums)})
    out.append(('sayilar', not missing, 'kaynakta yok: ' + ', '.join(missing) if missing else ''))

    # 3) temkin kapısı
    # Terim SÖZCÜK BAŞINDA aranır (sonu açık: "farelerde", "hücrelerde" yakalanır). Düz alt dize araması
    # 16.11'de doktrin kaynakçasındaki "Fırat Üniversitesi"ni 'rat ' (sıçan) sanıp temkin cümlesi istemişti.
    # 27.11: "in vitro fertilization" (tüp bebek) bir klinik tedavinin adıdır, laboratuvar bulgusu değil → aramadan önce
    # çıkarılır (27.11 öğe 4: IVF protokol makalesi "klinik öncesi" sanıldı, dört denemede temkin istendi, gün KALDI).
    # 12.12: ayrıntı tetikleyen işareti + bağlamını söyler (model neden istendiğini bilmeden dört kez aynı yerde kalıyordu).
    tetik = klinik_oncesi_tetik(src)
    trial = item.get('streamLabel') in TRIAL_STREAMS
    need = bool(tetik) or trial
    has = any(c in _fold(e['detailSummary']) for c in CAUTION)
    out.append(('temkin', (not need) or has,
                '' if (not need) or has else
                (f'klinik öncesi bulgu ({tetik})' if tetik else 'klinik araştırma kaydı bulgu') + '; temkin cümlesi yok'))

    # 4) yasak sözcükler
    official_faculty = (item.get('streamLabel') == 'Mevzuat' and OFFICIAL_GAZETTE.match(item.get('url') or '')
                        and DENTAL_FACULTY.search(fs))
    hekim_text = (' '.join(DENTAL_FACULTY.sub(' ', _fold(e[k])) for k in LIMITS) if official_faculty else ft)
    hits = [w for w in ALWAYS_BANNED if w in (hekim_text if w == 'hekim' else ft)]
    hits += [w for w, src_keys in SOURCE_EXEMPT.items() if w in ft and not any(k in fs for k in src_keys)]
    out.append(('yasak_sozcuk', not hits, ', '.join(hits)))

    # 5) kaynak adı / URL metne sızmamalı (künye kartın altında ayrıca yazılır)
    leak = 'http' in ft or 'www.' in ft
    out.append(('baglanti_yok', not leak, 'metinde bağlantı var' if leak else ''))

    # 5b) model iç sesi yayına sızmamalı ("kaynakta … bilgi yok" gibi)
    meta = [w for w in ('kaynakta', 'kaynak metin', 'bilgi bulunma', 'belirtilmemiş', 'belirtilmemektedir') if w in ft]
    out.append(('ic_ses_yok', not meta, ', '.join(meta)))

    # 5c) kişi adı yok (unvanla anılan kişi) — kamuya açık kartta bireyi öne çıkarmayız
    person = re.findall(r'\b(?:Prof|Doç|Dr|Uzm|Op)\.\s*(?:Dr\.\s*)?[A-ZÇĞİÖŞÜ][a-zçğıöşü]+', text)
    out.append(('kisi_adi_yok', not person, ', '.join(person)))

    # 6) mevzuat: yalnız künye — yorum/değerlendirme sözcüğü yok
    if item.get('streamLabel') == 'Mevzuat':
        fm = ft
        for ad in MEVZUAT_OZEL_AD:
            fm = re.sub(_terim(ad) + r'\w*', ' ', fm)
        evalw = [w for w in MEVZUAT_EVAL if re.search(_terim(w), fm)]
        out.append(('mevzuat_kunye', not evalw, ', '.join(evalw)))

    # 7) kapak sığması (2026-11-26) — kapaktaki KONUMUNUN kutusuna sığıyor mu (kapak_sigma.py). Konum verilmezse koşmaz
    #    (eşlik fikstürü + kalite kapısının yeniden üretim karşılaştırması konumsuz çağırır).
    if konum is not None:
        out.append(('kapak_sigma', *kapak_yerlesim_kontrolu(e, konum)))
    return out


def passed(results: list[tuple[str, bool, str]]) -> bool:
    return all(ok for _, ok, _ in results)
