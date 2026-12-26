"""Build unpublished social derivatives of quality-gated Doctorium Post pages.
No text is typeset, no publication occurs. Requires only Pillow and stdlib.
"""
import argparse, hashlib, io, json, re, shutil, zlib
from pathlib import Path
from urllib.parse import urlsplit
from PIL import Image

NAMES = [f"{i:02d}.png" for i in range(1, 9)]
OUTPUTS = ["X-01.png", "X-02.png", "X-03.png", "X-04.png", "LinkedIn.pdf"]
MAX_PNG = 5_000_000
SIZE = (1080, 1350)
def sha(b): return hashlib.sha256(b).hexdigest()
def read_json(p): return json.loads(p.read_text(encoding="utf-8"))
def check(cond, msg):
    if not cond: raise ValueError(msg)

def pack_pair(a, b, boxes, *, branded=False):
    # Reuse one masthead and one dateline; preserve every article text pixel.
    # The only crop inside either article is centered on its illustration.
    out = Image.new("RGB", (1080, 1920))
    out.paste(a.crop((0,25,1080,115) if branded else (0,60,1080,150)), (0,0))
    y = 90
    for img, box in zip((a,b), boxes):
        x, top, width, h = box
        if (x, width) != (72, 936) or top+h != 1040 or not 175 <= top <= 710 or h < 330:
            raise ValueError("unexpected illustration box")
        # The article region is 175:1255. 198 rows removed exclusively from
        # the picture band, including the paper margins; remaining image >=132px.
        remove = 198
        # Instead of deleting the center, retain a continuous central crop.
        crop_top = top + remove//2
        crop_bottom = top+h-(remove-remove//2)
        for lo, hi in ((175,top),(crop_top,crop_bottom),(top+h,1255)):
            out.paste(img.crop((0,lo,1080,hi)),(0,y))
            y += hi-lo
    check(y==1854,"pair height")
    out.paste(b.crop((0,1255,1080,1321)), (0,y))
    return out

def pdf_bytes(images, urls):
    objs = [None]
    def add(b): objs.append(b); return len(objs)-1
    root = add(b"")
    pages = add(b"")
    kids=[]
    for i,img in enumerate(images):
        data=zlib.compress(img.tobytes(),6)
        pix=add(f"<< /Type /XObject /Subtype /Image /Width 1080 /Height 1350 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /Length {len(data)} >>\nstream\n".encode()+data+b"\nendstream")
        stream=b"q 1080 0 0 1350 0 0 cm /I Do Q"
        contents=add(f"<< /Length {len(stream)} >>\nstream\n".encode()+stream+b"\nendstream")
        annot=""
        url=urls.get(i)
        if url:
            try: parsed=urlsplit(url)
            except ValueError: parsed=None
            check(parsed and parsed.scheme in ("http","https") and parsed.netloc and not any(ord(c)<32 for c in url),"invalid source URL")
            rect="72 102 1008 172" if 1<=i<=6 else "0 0 1080 400"
            # PDF hex strings avoid URI escaping/injection.
            ref=add(f"<< /Type /Annot /Subtype /Link /Rect [{rect}] /Border [0 0 0] /A << /S /URI /URI <{url.encode('utf-8').hex()}> >> >>".encode())
            annot=f" /Annots [{ref} 0 R]"
        page=add(f"<< /Type /Page /Parent {pages} 0 R /MediaBox [0 0 1080 1350] /Resources << /XObject << /I {pix} 0 R >> >> /Contents {contents} 0 R{annot} >>".encode())
        kids.append(page)
    objs[pages]=f"<< /Type /Pages /Count {len(kids)} /Kids [{' '.join(f'{i} 0 R' for i in kids)}] >>".encode()
    objs[root]=f"<< /Type /Catalog /Pages {pages} 0 R >>".encode()
    f=io.BytesIO(); f.write(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
    offsets=[0]
    for i,body in enumerate(objs[1:],1):
        offsets.append(f.tell()); f.write(f"{i} 0 obj\n".encode()+body+b"\nendobj\n")
    xref=f.tell()
    f.write(f"xref\n0 {len(offsets)}\n0000000000 65535 f \n".encode())
    for off in offsets[1:]: f.write(f"{off:010d} 00000 n \n".encode())
    f.write(f"trailer\n<< /Size {len(offsets)} /Root {root} 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode())
    return f.getvalue()

def package(cards, editorial, day, output):
    gate=read_json(cards/"kapi.json"); qa=read_json(cards/"QA.json")
    check(re.fullmatch(r"\d{4}-\d{2}-\d{2}",day),"day format")
    check(gate["day"]==qa["day"]==day and gate["karar"]=="GECTI","quality gate")
    binds=gate["baglar"]; edit_bytes=editorial.read_bytes()
    check(sha(edit_bytes)==binds["editorialSha256"]==qa["editorialSha256"],"editorial mismatch")
    ed=binds["editionRawSha256"]
    check(ed==qa["editionRawSha256"] and re.fullmatch(r"[a-f0-9]{64}",ed),"edition hash")
    hashes={n:sha((cards/n).read_bytes()) for n in NAMES}
    check(hashes==binds["kartlar"]=={i["name"]:i["sha256"] for i in qa["files"]},"source hash mismatch")
    seal=sha(edit_bytes+b"\n"+("\n".join(hashes.values())+"\n"+ed).encode())
    check(seal==gate["muhur"],"quality seal mismatch")
    entries=qa["cards"]
    check([i["card"] for i in entries]==list(range(2,8)),"card order")
    edits=json.loads(edit_bytes)["items"]
    check(len(edits)==6 and [i.get("sourceUrl") for i in edits]==[i.get("sourceUrl") for i in entries],"source mismatch")
    images=[]
    for n in NAMES:
        with Image.open(cards/n) as im:
            check(im.size==SIZE,"source size"); images.append(im.convert("RGB"))
    branded = qa.get("brandHeaderVersion") == "approved-24dec-v2"
    if branded:
        import brand_header
        brand_header.verify_branded(dict(enumerate(images, 1)))
    output.mkdir(exist_ok=False)
    try:
        shutil.copyfile(cards/"01.png",output/"X-01.png")
        for i in range(3):
            n=2+i; j=i*2
            pack_pair(images[j+1],images[j+2],[entries[j]["imageBox"],entries[j+1]["imageBox"]], branded=branded).save(output/f"X-{n:02d}.png",optimize=True)
        urls={i+1:entry["sourceUrl"] for i,entry in enumerate(entries) if entry.get("sourceUrl")}
        # Closing card directs readers to Doctorium selection.
        urls[7]="https://doctorium.tr/secki"
        (output/"LinkedIn.pdf").write_bytes(pdf_bytes(images,urls))
        files={n:{"sha256":sha((output/n).read_bytes()),"size":(output/n).stat().st_size} for n in OUTPUTS}
        check(all(0<files[n]["size"]<MAX_PNG for n in OUTPUTS[:4]),"X upload size")
        check(0<files["LinkedIn.pdf"]["size"]<20_000_000,"PDF size")
        manifest={"day":day,"family":"morning-selection","muhur":seal,"sourceHashes":hashes,"files":files,
                  "xCount":4,"pdfPages":8}
        (output/"manifest.json").write_text(json.dumps(manifest,ensure_ascii=False),encoding="utf-8")
    except BaseException:
        shutil.rmtree(output)
        raise

if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("cards",type=Path); parser.add_argument("editorial",type=Path)
    parser.add_argument("day"); parser.add_argument("output",type=Path)
    a=parser.parse_args(); package(a.cards,a.editorial,a.day,a.output)
