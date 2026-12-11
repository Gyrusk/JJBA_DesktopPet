"""Makes stand-pet/build/icon.ico (and icon.png): a pixel-art app icon cut from a character's small portrait,
scaled with nearest-neighbour on a paper-and-ink tile. PNG-in-ICO, so pure stdlib is enough."""
import os, sys, json, struct
sys.path.insert(0, os.path.dirname(__file__))
from mugen_extract import decode_png_bytes, write_png_rgba

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
LIB = os.path.join(ROOT, "assets", "library")

def main(pet_id="made_in_mugen/jotaro", size=256):
    pets = json.load(open(os.path.join(ROOT, "stand-pet", "pets.json"), encoding="utf-8"))
    e = next(p for p in pets if p["id"] == pet_id)
    kind, w, h, px = decode_png_bytes(open(os.path.join(LIB, e["icon"]), "rb").read())[:4]
    inner = size - 40                       # 14px ink frame + paper margin
    k = max(1, min(inner // w, inner // h))
    ox, oy = (size - w * k) // 2, (size - h * k) // 2
    out = bytearray(size * size * 4)
    PAPER, INK, RED = (0xF4, 0xEF, 0xE4), (0x14, 0x10, 0x14), (0xD7, 0x26, 0x1E)
    for y in range(size):
        for x in range(size):
            o = (y * size + x) * 4
            edge = min(x, y, size - 1 - x, size - 1 - y)
            c = INK if edge < 12 else RED if (edge < 18 and x > size * 0.6 and y > size * 0.6) else PAPER
            out[o:o + 4] = bytes((*c, 255))
    for y in range(h * k):
        for x in range(w * k):
            s = ((y // k) * w + (x // k)) * 4
            a = px[s + 3]
            if a:
                o = ((oy + y) * size + ox + x) * 4
                out[o:o + 4] = bytes((px[s], px[s + 1], px[s + 2], 255))
    d = os.path.join(ROOT, "stand-pet", "build")
    os.makedirs(d, exist_ok=True)
    png = os.path.join(d, "icon.png")
    write_png_rgba(png, size, size, bytes(out))
    data = open(png, "rb").read()
    ico = struct.pack("<HHH", 0, 1, 1) + struct.pack("<BBBBHHII", 0, 0, 0, 0, 1, 32, len(data), 22) + data
    open(os.path.join(d, "icon.ico"), "wb").write(ico)
    print("icon:", png, f"{w}x{h} x{k}")

if __name__ == "__main__":
    main(*sys.argv[1:2])
