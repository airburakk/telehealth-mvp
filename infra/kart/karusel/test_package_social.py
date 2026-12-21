import tempfile, unittest, json, hashlib
from pathlib import Path
from PIL import Image, ImageDraw
from package_social import package, sha, NAMES, pack_pair

class PackageTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory(); self.addCleanup(self.tmp.cleanup)
        self.dir=Path(self.tmp.name); self.cards=self.dir/"cards"; self.cards.mkdir()
        self.day="2026-12-22"
        entries=[]; hashes={}
        for i,n in enumerate(NAMES,1):
            im=Image.new("RGB",(1080,1350),(240,240,i))
            d=ImageDraw.Draw(im)
            d.rectangle((72,184,1008,225),fill=(20,60,i))
            d.rectangle((72,245,1008,709),fill=(30,60,i))
            d.rectangle((72,710,1007,1039),fill=(111,110,i))
            d.rectangle((72,1046,1008,1248),fill=(15,22,i))
            im.save(self.cards/n); hashes[n]=sha((self.cards/n).read_bytes())
            if 2<=i<=7: entries.append({"card":i,"imageBox":[72,710,936,330],"sourceUrl":f"https://example.org/{i}"})
        self.editorial=self.dir/"editorial.json"
        self.editorial.write_text(json.dumps({"day":self.day,"items":[{"sourceUrl":e["sourceUrl"]} for e in entries]}))
        b=self.editorial.read_bytes(); ehash=sha(b"synthetic")
        self.qa={"day":self.day,"editorialSha256":sha(b),"editionRawSha256":ehash,"cards":entries,"files":[{"name":n,"sha256":h} for n,h in hashes.items()]}
        self.gate={"day":self.day,"karar":"GECTI","muhur":sha(b+b"\n"+("\n".join(hashes.values())+"\n"+ehash).encode()),"baglar":{"editionRawSha256":ehash,"editorialSha256":sha(b),"kartlar":hashes}}
        self.write()
    def write(self):
        (self.cards/"kapi.json").write_text(json.dumps(self.gate))
        (self.cards/"QA.json").write_text(json.dumps(self.qa))
    def test_package(self):
        output=self.dir/"out"; package(self.cards,self.editorial,self.day,output)
        m=json.loads((output/"manifest.json").read_text())
        self.assertEqual(m["pdfPages"],8); self.assertEqual(m["xCount"],4)
        self.assertEqual((output/"X-01.png").read_bytes(),(self.cards/"01.png").read_bytes())
        for i in range(2,5):
            with Image.open(output/f"X-{i:02d}.png") as im:
                self.assertEqual(im.size,(1080,1920))
                self.assertEqual(im.getpixel((200,90+245-175)),(30,60,2+(i-2)*2))
                self.assertEqual(im.getpixel((200,90+1046-175-198)),(15,22,2+(i-2)*2))
                self.assertEqual(im.getpixel((200,90+882+245-175)),(30,60,3+(i-2)*2))
                self.assertEqual(im.getpixel((200,90+882+1046-175-198)),(15,22,3+(i-2)*2))
        pdf=(output/"LinkedIn.pdf").read_bytes()
        self.assertEqual(pdf.count(b"/Type /Page "),8)
        self.assertEqual(pdf.count(b"/Subtype /Link"),7)
    def test_wrong_seal(self):
        self.gate["muhur"]="0"*64; self.write()
        with self.assertRaises(ValueError): package(self.cards,self.editorial,self.day,self.dir/"out")
        self.assertFalse((self.dir/"out").exists())
    def test_wrong_day(self):
        with self.assertRaises(ValueError): package(self.cards,self.editorial,"2026-12-23",self.dir/"out")
    def test_tampered_file(self):
        with (self.cards/"08.png").open("ab") as f: f.write(b"x")
        with self.assertRaises(ValueError): package(self.cards,self.editorial,self.day,self.dir/"out")
    def test_gate_failed(self):
        self.gate["karar"]="KALDI"; self.write()
        with self.assertRaises(ValueError): package(self.cards,self.editorial,self.day,self.dir/"out")
if __name__=="__main__": unittest.main()
