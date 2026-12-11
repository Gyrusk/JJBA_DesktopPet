"""Second sweep: converts loose PCX images and MUGEN v1 .fnt bitmap fonts to PNG in the library
(mirroring source paths), next to the files the first pass produced."""
import os, sys, struct
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import mugen_extract as mx

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
PACKS = [(os.environ.get("STANDPET_MUGEN") or os.path.join(ROOT, "Made In Mugen", "Made In Mugen (publicar)"), os.path.join(ROOT, "assets", "library", "made_in_mugen")),
         (os.environ.get("STANDPET_AMARIMONO") or os.path.join(ROOT, "products-main"), os.path.join(ROOT, "assets", "library", "amarimono"))]

def pcx_to_png(data, out):
    w, h, pix, pal = mx.decode_pcx(data)
    pal = pal or [(i, i, i) for i in range(256)]
    mx.write_png_rgba(out, w, h, mx.indexed_to_rgba(pix[:w * h].ljust(w * h, b"\0"), pal, transparent0=False))

n = 0
for src, dst in PACKS:
    for dp, _, files in os.walk(src):
        for f in files:
            p = os.path.join(dp, f); ext = os.path.splitext(f)[1].lower()
            out_dir = os.path.join(dst, os.path.relpath(dp, src))
            try:
                if ext == ".pcx":
                    pcx_to_png(open(p, "rb").read(), os.path.join(out_dir, f[:-4] + ".png")); n += 1
                elif ext == ".fnt":
                    d = open(p, "rb").read()
                    if d[:11] == b"ElecbyteFnt":
                        pcx_off, pcx_len = struct.unpack_from("<II", d, 16)
                        pcx_to_png(d[pcx_off:pcx_off + pcx_len], os.path.join(out_dir, f[:-4] + "_fnt.png")); n += 1
            except Exception as e:
                print("ERR", p, e)
print("converted", n)
