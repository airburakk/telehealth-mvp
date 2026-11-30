"""Görsel ucu (Vercel, TS) ↔ kalite_kapisi.py sözleşmesi (2026-11-30). Ağ/model YOK.

gorsel-satir-ornek.json, uygulamadaki POST /api/karusel/gorsel akışının DETERMİNİSTİK çıktısıdır
(tests/unit/karusel-gorsel-kapi-sozlesme.test.ts üretir ve kendi tarafında kilitler). Bu test aynı satırları gerçek
`_kabul_edilen_gorsel` ile okur ve yanıttaki PNG'nin sha256'sının kabul edilen denemeyle eşleştiğini doğrular.

Çalıştır: python -X utf8 -m unittest test_gorsel_satir -v   (infra/kart/karusel/editoryal içinde)
"""
import base64
import hashlib
import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import kalite_kapisi as kk  # noqa: E402

VAKALAR = json.loads((Path(__file__).resolve().parent / 'gorsel-satir-ornek.json').read_text(encoding='utf-8'))['vakalar']


class GorselSatirSozlesmesi(unittest.TestCase):
    def test_gecen_satir_kapidan_gecer_ve_png_eslesir(self):
        for ad in ('ilk-denemede-gecer', 'tekrar-sonra-gecer'):
            y = VAKALAR[ad]
            gecti, s, yedek = kk._kabul_edilen_gorsel(y['satir'])
            png = base64.b64decode(y['png'])
            self.assertEqual((gecti, yedek), (True, False), ad)
            self.assertEqual(s, hashlib.sha256(png).hexdigest(), ad)
            self.assertEqual(s, y['pngSha256'], ad)
            self.assertEqual(kk.png_boyut(png), tuple(y['satir']['boyut']), ad)

    def test_kalan_satir_kapidan_gecmez(self):
        gecti, s, yedek = kk._kabul_edilen_gorsel(VAKALAR['uc-denemede-kalir']['satir'])
        self.assertFalse(gecti)
        self.assertIsNone(s)
        self.assertTrue(yedek)

    def test_tahrifat_iki_gecen_deneme_reddedilir(self):
        satir = json.loads(json.dumps(VAKALAR['tekrar-sonra-gecer']['satir']))
        satir['denemeler'][0]['gecti'] = True   # kapı TAM BİR geçen deneme ister
        self.assertFalse(kk._kabul_edilen_gorsel(satir)[0])

    def test_dosya_eslesmesi_kapida(self):
        """Satır + yanlış dosya → degerlendir'in dosya karşılaştırması aynı sha'yı kullanır (yalnız hash kuralı)."""
        y = VAKALAR['ilk-denemede-gecer']
        with tempfile.TemporaryDirectory() as t:
            p = Path(t) / 'haber-1.png'
            p.write_bytes(base64.b64decode(y['png']) + b'x')
            self.assertNotEqual(kk.sha(p.read_bytes()), kk._kabul_edilen_gorsel(y['satir'])[1])


if __name__ == '__main__':
    unittest.main()
