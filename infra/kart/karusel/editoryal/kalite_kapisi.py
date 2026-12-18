"""Karusel [D] otomatik kalite kapısı + mühür (plan adım 5 — insan onayı YOK, 👤 15.11).

Kendisi model ÇAĞIRMAZ. Önceki üç aşamanın kayıtlarını okur, aralarındaki hash bağlarını doğrular ve tek karar verir:
  [A] QA-editoryal.json  — deterministik kapılar + ikinci model doğrulaması (uretici.py)
  [B] QA-gorsel.json     — görsel denetimi (gorsel.py)  · gorseller/{kapak,haber-1..6}.png
  [C] <kartlar>/QA.json  — v3 çizici (kart konteyneri /karusel/uret ya da render.py) · 01..08.png
Karar GEÇTİ için HEPSİ gerekir (plan §2 [D]); tek bir eksik ya da uyuşmazlık = KALDI (fail-closed → 07:50 tek kart).

Mühür = sha256( editorial.json baytları ‖ "\\n" ‖ 01..08 PNG sha256'ları (sıralı, "\\n" ile) ‖ "\\n" ‖ edisyon rawBodySha256 ).
Yayın adımı `muhur_dogrula()` ile dosyaları YENİDEN hash'ler; tutmazsa yayın YOK.

Kullanım: python -X utf8 kalite_kapisi.py <gün_klasörü> <kartlar_klasörü> <edition.json>  → <gün_klasörü>/QA.json
Çıkış kodu: 0 = GEÇTİ · 1 = KALDI (karar dosyası her durumda yazılır).
"""
from __future__ import annotations

import hashlib
import json
import struct
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from kapak_sigma import KAPAK_YALNIZ_BASLIK, kapak_yerlesim_kontrolu  # noqa: E402
import ictihat  # noqa: E402  (içtihat şablonu — model yok; metin burada yeniden üretilip karşılaştırılır)

GORSEL_ADLARI = ['kapak'] + [f'haber-{i}' for i in range(1, 7)]
KART_ADLARI = [f'{i:02d}.png' for i in range(1, 9)]
KART_BOYUT = (1080, 1350)
KAPANIS_TAMAM = "ana kopya piksel hash'i birebir tuttu"
SURUM = 'kalite-kapisi-v2'
# Yedek görsel (2026-12-04): yalnız onaylı kütüphanenin hash'i kabul edilir. Kayıttaki `onayli: true` BEYANI yetmez — v1 bunu
# denetlemiyordu. Manifest kart servisiyle ORTAK dosya (lib/karusel-yedek.mjs). Arşiv kaynağı (Faz 2) henüz yok → reddedilir.
KUTUPHANE_MANIFEST = Path(__file__).resolve().parent.parent / 'kutuphane' / 'manifest.json'


def sha(b: bytes) -> str:
    return hashlib.sha256(b).hexdigest()


def png_boyut(b: bytes) -> tuple[int, int] | None:
    """PNG başlığından genişlik × yükseklik (Pillow'suz; IHDR ilk parça olmalı)."""
    if len(b) < 24 or b[:8] != b'\x89PNG\r\n\x1a\n' or b[12:16] != b'IHDR':
        return None
    return struct.unpack('>II', b[16:24])


def muhur_hesapla(editorial_bayt: bytes, kart_hashleri: list[str], edisyon_sha: str) -> str:
    return sha(editorial_bayt + b'\n' + '\n'.join(kart_hashleri).encode() + b'\n' + edisyon_sha.encode())


def _oku(p: Path):
    try:
        return json.loads(p.read_text(encoding='utf-8'))
    except (OSError, ValueError):
        return None


def kutuphane_shalari(yol: Path = KUTUPHANE_MANIFEST) -> frozenset[str]:
    """Onaylı kütüphanenin sha256 kümesi. Manifest okunamazsa BOŞ küme → hiçbir yedek geçmez (fail-closed)."""
    m = _oku(yol) or {}
    if m.get('kind') != 'karusel-yedek-kutuphane':
        return frozenset()
    return frozenset(o['sha256'] for o in m.get('ogeler', []) if isinstance(o, dict) and isinstance(o.get('sha256'), str))


def _kabul_edilen_gorsel(g: dict, kutuphane: frozenset[str] | None = None) -> tuple[bool, str | None, bool]:
    """(geçti mi, kabul edilen sha256, yedek mi). Üretim biçimi (gorsel.py) + MCP denemelerinin düz biçimi.
    Yedek yalnız `kaynak: kutuphane` + onaylı + hash manifestte ise geçer."""
    if 'sonuc' in g:
        if g.get('yedekGerekli'):
            y = g.get('yedek') or {}
            havuz = kutuphane_shalari() if kutuphane is None else kutuphane
            s = y.get('sha256')
            return bool(y.get('onayli') and y.get('kaynak') == 'kutuphane' and s and s in havuz), s, True
        gecen = [d for d in g.get('denemeler', []) if d.get('gecti')]
        return g['sonuc'] == 'GECTI' and len(gecen) == 1, (gecen[0].get('sha256') if gecen else None), False
    return bool(g.get('gecti')), g.get('sha256'), False


def degerlendir(gun_dir: Path, kart_dir: Path, edition_path: Path, kutuphane: frozenset[str] | None = None) -> dict:
    sorunlar: list[str] = []
    k = lambda kosul, mesaj: kosul or sorunlar.append(mesaj)  # noqa: E731

    # --- edisyon (tek doğruluk kaynağı) ---
    ed = _oku(edition_path) or {}
    ed_sha = ed.get('rawBodySha256', '')
    k(isinstance(ed.get('rawBodyUtf8'), str) and sha(ed['rawBodyUtf8'].encode('utf-8')) == ed_sha, 'edisyon gövdesi hash\'iyle uyuşmuyor')
    k(not ed.get('testOnly'), 'edisyon testOnly işaretli')
    gun = ed.get('day')
    try:
        ed_items = json.loads(ed['rawBodyUtf8'])['items']
        ed_urls = [i['url'] for i in ed_items]
    except (KeyError, TypeError, ValueError):
        ed_items, ed_urls = [], []
    k(len(ed_urls) == 6, f'edisyonda 6 öğe yok ({len(ed_urls)})')

    # --- [A] editoryal ---
    ed_bayt = (gun_dir / 'editorial.json').read_bytes() if (gun_dir / 'editorial.json').is_file() else b''
    edit = _oku(gun_dir / 'editorial.json') or {}
    qa_a = _oku(gun_dir / 'QA-editoryal.json') or {}
    k(bool(ed_bayt), 'editorial.json yok')
    k(edit.get('day') == gun and qa_a.get('day') == gun, 'editoryal gün edisyonla uyuşmuyor')
    k(qa_a.get('gun') == 'GECTI', f"editoryal kapı: {qa_a.get('gun', 'kayıt yok')}")
    k(qa_a.get('editionRawSha256') == ed_sha and (edit.get('edition') or {}).get('rawBodySha256') == ed_sha,
      'editoryal başka bir edisyona bağlı')
    items, ogeler = edit.get('items') or [], qa_a.get('ogeler') or []
    k(len(items) == 6 and len(ogeler) == 6, f'editoryal 6/6 değil ({len(items)} metin, {len(ogeler)} kayıt)')
    k([i.get('sourceUrl') for i in items] == ed_urls, 'editoryal sıra/URL edisyonla uyuşmuyor')
    alanlar = ('coverTitle', 'coverDeck', 'detailTitle', 'detailSummary')
    izinli_kapak_atlamalari = []
    for n, (it, og) in enumerate(zip(items, ogeler), 1):
        son = (og.get('denemeler') or [{}])[-1]
        k(og.get('sonuc') == 'GECTI' and son.get('sonuc') == 'GECTI', f'öğe {n}: editoryal kapıdan geçmedi')
        k(all(x.get('gecti') for x in son.get('kapilar', [])) and bool(son.get('kapilar')), f'öğe {n}: deterministik kapı kaydı eksik/kırık')
        if any(x.get('ad') == 'kapak_sigma' and x.get('ayrinti') == KAPAK_YALNIZ_BASLIK
               for x in son.get('kapilar', [])):
            if n <= 6 and all(isinstance(it.get(a), str) for a in ('coverDeck', 'coverTitle')):
                k(kapak_yerlesim_kontrolu(it, n) == (True, KAPAK_YALNIZ_BASLIK),
                  f'öğe {n}: yalnız başlık kararı ölçümle uyuşmuyor')
                izinli_kapak_atlamalari.append(n)
            else:
                sorunlar.append(f'öğe {n}: yalnız başlık kaydı geçersiz')
        ed_item = ed_items[n - 1] if n <= len(ed_items) else {}
        k('itemId' not in it or it['itemId'] == ed_item.get('id'), f'öğe {n}: editoryal kimlik edisyonla uyuşmuyor')
        if not ed_item.get('url'):   # bağlantısız öğe yalnız kimlikle eşleşir (render.py eslestir ile aynı kural)
            k(bool(ed_item.get('id')) and it.get('itemId') == ed_item.get('id'), f'öğe {n}: bağlantısız öğe kimlikle eşleşmeli')
        if ictihat.ictihat_mi(ed_item):
            # İçtihat şablonu (model yok): ikinci model doğrulaması yerine metin aynı kuralla YENİDEN üretilip karşılaştırılır.
            k(son.get('sablon') == 'ictihat' and son.get('taslak') == ictihat.ictihat_taslagi(ed_item),
              f'öğe {n}: içtihat metni şablonla uyuşmuyor')
        else:
            k(son.get('sablon') is None and bool(ed_item.get('url')), f'öğe {n}: şablon/bağlantı yalnız içtihatta')
            etiketler = [d.get('etiket') for d in son.get('dogrulama', [])]
            k(bool(etiketler) and all(e == 'desteklenir' for e in etiketler), f'öğe {n}: ikinci model doğrulaması temiz değil')
        k({a: it.get(a) for a in alanlar} == {a: (og.get('taslak') or {}).get(a) for a in alanlar},
          f'öğe {n}: metin kapıdan SONRA değişmiş')

    # --- [B] görseller ---
    qa_b = _oku(gun_dir / 'QA-gorsel.json') or {}
    gkayit = {g.get('gorsel'): g for g in qa_b.get('gorseller', [])}
    k(sorted(gkayit) == sorted(GORSEL_ADLARI), f'görsel kaydı 7/7 değil ({len(gkayit)})')
    kabul_sha: dict[str, str | None] = {}
    yedekler = []
    havuz = kutuphane_shalari() if kutuphane is None else kutuphane
    for ad in GORSEL_ADLARI:
        g = gkayit.get(ad) or {}
        gecti, s, yedek = _kabul_edilen_gorsel(g, havuz)
        kabul_sha[ad] = s
        if yedek:
            yedekler.append(ad)
        k(gecti and bool(s), f'{ad}: görsel denetimden geçmedi')
        p = gun_dir / 'gorseller' / f'{ad}.png'
        k(p.is_file() and sha(p.read_bytes()) == s, f'{ad}: dosya denetlenen görsel değil')

    # --- [C] çizim ---
    qa_c = _oku(kart_dir / 'QA.json') or {}
    k(qa_c.get('day') == gun and qa_c.get('editionRawSha256') == ed_sha, 'çizim başka bir gün/edisyona ait')
    k(qa_c.get('editorialSha256') == sha(ed_bayt), 'çizim bu editorial.json ile yapılmamış')
    k(qa_c.get('closing') == KAPANIS_TAMAM, f"kapanış kilidi: {qa_c.get('closing', 'kayıt yok')}")
    k(qa_c.get('kapakAciklamasiAtlanan', []) == izinli_kapak_atlamalari,
      'kapak açıklaması atlama kaydı editoryal kararla uyuşmuyor')
    kart_img = {c.get('card'): c.get('imageSha256') for c in qa_c.get('cards', [])}
    for n, ad in enumerate(GORSEL_ADLARI[1:], 2):
        k(kart_img.get(n) == kabul_sha.get(ad), f'kart {n:02d}: çizimdeki görsel denetlenen görsel değil')
    qa_dosya = {f.get('name'): f.get('sha256') for f in qa_c.get('files', [])}
    kart_hash = []
    for ad in KART_ADLARI:
        p = kart_dir / ad
        b = p.read_bytes() if p.is_file() else b''
        h = sha(b)
        kart_hash.append(h)
        k(bool(b) and qa_dosya.get(ad) == h, f'{ad}: yok ya da çizici kaydıyla uyuşmuyor')
        k(png_boyut(b) == KART_BOYUT, f'{ad}: {png_boyut(b)} ≠ 1080×1350')

    karar = 'GECTI' if not sorunlar else 'KALDI'
    return {
        'kind': 'karusel-kalite-kapisi', 'surum': SURUM, 'day': gun, 'karar': karar, 'sorunlar': sorunlar,
        'insanOnayi': False, 'yedekGorseller': yedekler,
        'baglar': {'editionRawSha256': ed_sha, 'editorialSha256': sha(ed_bayt), 'kartlar': dict(zip(KART_ADLARI, kart_hash)),
                   'gorseller': kabul_sha},
        'muhur': muhur_hesapla(ed_bayt, kart_hash, ed_sha) if karar == 'GECTI' else None,
        'maliyet': {'editoryalUsd': qa_a.get('tahminiUsd'), 'gorselUsd': qa_b.get('gorselUsd'), 'denetimUsd': qa_b.get('denetimUsd')},
    }


def muhur_dogrula(karar: dict, editorial_bayt: bytes, kart_baytlari: list[bytes]) -> bool:
    """Yayın adımı çağırır: karar GEÇTİ mi ve dosyalar mühürlendikleri gibi mi? Aksi = yayın YOK."""
    if karar.get('karar') != 'GECTI' or not karar.get('muhur') or len(kart_baytlari) != 8:
        return False
    return muhur_hesapla(editorial_bayt, [sha(b) for b in kart_baytlari], karar['baglar']['editionRawSha256']) == karar['muhur']


def main():
    gun_dir, kart_dir, edition = (Path(p) for p in sys.argv[1:4])
    r = degerlendir(gun_dir, kart_dir, edition)
    (gun_dir / 'QA.json').write_text(json.dumps(r, ensure_ascii=False, indent=2), encoding='utf-8')
    print(f"KAPI {r['karar']} · {r['day']}" + ''.join(f'\n  - {s}' for s in r['sorunlar']))
    sys.exit(0 if r['karar'] == 'GECTI' else 1)


if __name__ == '__main__':
    main()
