"""Regression tests for the original approved V2 wordmark and sphere. Offline."""
import hashlib
from pathlib import Path
import sys
import unittest
from PIL import Image, ImageChops
root = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(root))
import render, brand_header, package_social

class BrandHeader(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.original = {n: Image.new('RGB', (1080,1350), (10*n,20,30)) for n in range(1,8)}
        # The frozen native closing renderer, background, and PNG hash must remain valid.
        cls.original[8], _ = render.dr._closing_master()
        cls.branded = brand_header.apply(cls.original)

    def test_all_headers_and_closing_master(self):
        brand_header.verify_branded(self.branded)
        self.assertEqual(hashlib.sha256(self.branded[8].tobytes()).hexdigest(),brand_header.NEW_CLOSE_RGB)
        for n in range(1,9):
            box = (0,0,1080,145) if 2<=n<=7 else ((287,65,792,136) if n==1 else (287,115,792,186))
            diff = ImageChops.difference(self.original[n], self.branded[n])
            self.assertIsNotNone(diff.getbbox())
            diff.paste((0,0,0),box)
            self.assertIsNone(diff.getbbox())

    def test_changed_brand_rejected(self):
        bad = dict(self.branded); bad[2] = bad[2].copy(); bad[2].putpixel((0,0),(255,0,0))
        with self.assertRaises(ValueError): brand_header.verify_branded(bad)

    def test_changed_original_closing_rejected(self):
        bad = dict(self.original); bad[8] = bad[8].copy(); bad[8].putpixel((0,0),(255,0,0))
        with self.assertRaises(ValueError): brand_header.apply(bad)

    def test_branded_x_pair_preserves_entire_body(self):
        boxes = [[72,550,936,490],[72,550,936,490]]
        legacy = package_social.pack_pair(self.original[2],self.original[3],boxes)
        branded = package_social.pack_pair(self.branded[2],self.branded[3],boxes,branded=True)
        self.assertEqual(branded.crop((0,0,1080,90)).tobytes(),self.branded[2].crop((0,25,1080,115)).tobytes())
        self.assertEqual(branded.crop((0,90,1080,1920)).tobytes(),legacy.crop((0,90,1080,1920)).tobytes())

if __name__=='__main__': unittest.main()
