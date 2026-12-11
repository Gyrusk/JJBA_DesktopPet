"""Minimal MUGEN asset extractor (SFF v1/v2 sprites, AIR animations, ACT palettes, SND sounds).

Pure standard library: writes PNGs itself, no Pillow needed.

Usage:
  python -I tools/mugen_extract.py <char_or_stage_dir_or_def> <out_dir> [--groups 9000,0] [--all]
"""
import os, re, struct, sys, zlib, json

# ---------------------------------------------------------------- PNG writer
def _chunk(tag, data):
    return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

def write_png_rgba(path, w, h, rgba):
    raw = b"".join(b"\x00" + rgba[y * w * 4:(y + 1) * w * 4] for y in range(h))
    data = (b"\x89PNG\r\n\x1a\n" + _chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0))
            + _chunk(b"IDAT", zlib.compress(raw, 6)) + _chunk(b"IEND", b""))
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "wb") as f:
        f.write(data)

def indexed_to_rgba(pix, pal, transparent0=True):
    """pix: bytes of palette indices; pal: list of (r,g,b[,a])."""
    lut = []
    for i in range(256):
        c = pal[i] if i < len(pal) else (0, 0, 0)
        a = c[3] if len(c) > 3 else 255
        if i == 0 and transparent0:
            a = 0
        lut.append(bytes((c[0], c[1], c[2], a)))
    return b"".join(lut[p] for p in pix)

# ---------------------------------------------------------------- palettes
def read_act(path):
    d = open(path, "rb").read()[:768]
    # ACT files are stored reversed (index 255 first) in MUGEN convention
    cols = [tuple(d[i * 3:i * 3 + 3]) for i in range(256)]
    return cols[::-1]

# ---------------------------------------------------------------- PCX (SFF v1)
def decode_pcx(d):
    xmin, ymin, xmax, ymax = struct.unpack_from("<HHHH", d, 4)
    bpl = struct.unpack_from("<H", d, 66)[0]
    planes = d[65]
    w, h = xmax - xmin + 1, ymax - ymin + 1
    out = bytearray()
    i = 128
    total = bpl * planes * h
    buf = bytearray()
    while len(buf) < total and i < len(d):
        b = d[i]; i += 1
        if b & 0xC0 == 0xC0:
            n = b & 0x3F
            v = d[i] if i < len(d) else 0; i += 1
            buf += bytes([v]) * n
        else:
            buf.append(b)
    for y in range(h):
        out += buf[y * bpl:y * bpl + w]
    pal = None
    if len(d) >= 769 and d[-769] == 12:
        p = d[-768:]
        pal = [tuple(p[k * 3:k * 3 + 3]) for k in range(256)]
    return w, h, bytes(out), pal

# ---------------------------------------------------------------- SFF v2 decoders
def dec_rle8(src, size):
    out = bytearray(); i = 0
    while len(out) < size and i < len(src):
        b = src[i]; i += 1
        if b & 0xC0 == 0x40:
            out += bytes([src[i]]) * (b & 0x3F); i += 1
        else:
            out.append(b)
    return bytes(out[:size])

def dec_rle5(src, size):
    out = bytearray(); i = 0
    while len(out) < size and i + 1 < len(src):
        rl = src[i]; dl = src[i + 1]; i += 2
        if dl & 0x80:
            color = src[i]; i += 1
        else:
            color = 0
        dl &= 0x7F
        out += bytes([color]) * (rl + 1)
        for _ in range(dl):
            b = src[i]; i += 1
            color = b & 0x1F
            out += bytes([color]) * ((b >> 5) + 1)
    return bytes(out[:size])

def dec_lz5_proper(src, size):
    """LZ5 as implemented by Ikemen GO (reference implementation)."""
    out = bytearray(size)
    srcpos = 0; dstpos = 0
    rbyte = 0; rbit = 0
    while srcpos < len(src) and dstpos < size:
        flags = src[srcpos]; srcpos += 1
        for bit in range(8):
            if srcpos >= len(src) or dstpos >= size:
                break
            if flags & (1 << bit) == 0:  # RLE packet
                c = src[srcpos]; srcpos += 1
                n = c >> 5
                if n == 0:
                    n = src[srcpos] + 8; srcpos += 1
                c &= 0x1F
                for _ in range(n):
                    if dstpos >= size: break
                    out[dstpos] = c; dstpos += 1
            else:  # LZ packet
                n = src[srcpos] & 0x3F
                if n == 0:
                    off = ((src[srcpos] & 0xC0) << 2) | src[srcpos + 1]
                    off += 1
                    n = src[srcpos + 2] + 3
                    srcpos += 3
                else:
                    rbyte |= (src[srcpos] & 0xC0) >> rbit
                    rbit += 2
                    srcpos += 1
                    if rbit < 8:
                        off = src[srcpos] + 1
                        srcpos += 1
                    else:
                        off = rbyte + 1
                        rbyte = 0; rbit = 0
                    n += 1
                for _ in range(n):
                    if dstpos >= size: break
                    out[dstpos] = out[dstpos - off] if dstpos - off >= 0 else 0
                    dstpos += 1
    return bytes(out)

def decode_png_bytes(d):
    """Decode an (indexed or truecolor) PNG embedded in SFF v2. Returns w,h,rgba."""
    pos = 8; ihdr = None; idat = b""; plte = None; trns = None
    while pos < len(d):
        ln = struct.unpack_from(">I", d, pos)[0]; tag = d[pos + 4:pos + 8]
        body = d[pos + 8:pos + 8 + ln]; pos += 12 + ln
        if tag == b"IHDR": ihdr = struct.unpack(">IIBBBBB", body)
        elif tag == b"PLTE": plte = body
        elif tag == b"tRNS": trns = body
        elif tag == b"IDAT": idat += body
        elif tag == b"IEND": break
    w, h, bd, ct, _, _, il = ihdr
    if il or bd not in (8,) and ct != 3:
        return None
    ch = {0: 1, 2: 3, 3: 1, 4: 2, 6: 4}[ct]
    bpp_bits = bd * ch
    stride = (w * bpp_bits + 7) // 8
    bpp = max(1, bpp_bits // 8)
    raw = zlib.decompress(idat)
    rows = []; prev = bytearray(stride); p = 0
    for _ in range(h):
        ft = raw[p]; line = bytearray(raw[p + 1:p + 1 + stride]); p += 1 + stride
        for x in range(stride):
            a = line[x - bpp] if x >= bpp else 0; b = prev[x]; c = prev[x - bpp] if x >= bpp else 0
            if ft == 1: line[x] = (line[x] + a) & 255
            elif ft == 2: line[x] = (line[x] + b) & 255
            elif ft == 3: line[x] = (line[x] + ((a + b) >> 1)) & 255
            elif ft == 4:
                pa, pb, pc = abs(b - c), abs(a - c), abs(a + b - 2 * c)
                pr = a if pa <= pb and pa <= pc else (b if pb <= pc else c)
                line[x] = (line[x] + pr) & 255
        rows.append(bytes(line)); prev = line
    if ct == 3:
        if bd < 8:
            idx = bytearray()
            per = 8 // bd; mask = (1 << bd) - 1
            for r in rows:
                for x in range(w):
                    idx.append((r[x // per] >> ((per - 1 - x % per) * bd)) & mask)
            return ("indexed", w, h, bytes(idx))
        return ("indexed", w, h, b"".join(rows))
    out = bytearray()
    for r in rows:
        if ct == 6: out += r
        elif ct == 2:
            for x in range(w): out += r[x * 3:x * 3 + 3] + b"\xff"
        elif ct == 0:
            for x in range(w): out += bytes((r[x], r[x], r[x], 255))
        elif ct == 4:
            for x in range(w): out += bytes((r[x * 2],) * 3 + (r[x * 2 + 1],))
    return ("rgba", w, h, bytes(out))

# ---------------------------------------------------------------- SFF reader
class Sprite:
    __slots__ = ("group", "index", "w", "h", "ax", "ay", "kind", "pix", "pal", "samepal")

    def __init__(self):
        self.samepal = True

def read_sff(path):
    d = open(path, "rb").read()
    ver = (d[15], d[14])
    sprites = {}
    if ver[0] == 1:
        nspr = struct.unpack_from("<I", d, 20)[0]
        off = struct.unpack_from("<I", d, 24)[0]
        shared = d[32]
        prev_pal = None; prev_by_idx = []
        for n in range(nspr):
            if off <= 0 or off + 32 > len(d): break
            nxt, ln, ax, ay, grp, idx, link, samepal = struct.unpack_from("<IIhhHHHB", d, off)
            s = Sprite(); s.group, s.index, s.ax, s.ay = grp, idx, ax, ay
            s.samepal = bool(samepal)
            if ln == 0:
                src = prev_by_idx[link] if link < len(prev_by_idx) else None
                if src is not None:
                    s.w, s.h, s.kind, s.pix, s.pal = src.w, src.h, src.kind, src.pix, src.pal
            else:
                pcx = d[off + 32:off + 32 + ln]
                try:
                    w, h, pix, pal = decode_pcx(pcx)
                except Exception:
                    w = h = 0; pix = b""; pal = None
                if samepal and prev_pal is not None:
                    pal = prev_pal
                if pal is not None:
                    prev_pal = pal
                s.w, s.h, s.kind, s.pix, s.pal = w, h, "indexed", pix, pal
            prev_by_idx.append(s)
            sprites.setdefault((grp, idx), s)
            off = nxt
        return sprites, ver, None
    # ---- v2
    spr_off, nspr, pal_off, npal, ldata_off, ldata_len, tdata_off, tdata_len = struct.unpack_from("<IIIIIIII", d, 36)
    pals = []
    for n in range(npal):
        g, i, ncol, link, doff, dlen = struct.unpack_from("<hhHHII", d, pal_off + n * 16)
        if dlen == 0:
            pals.append(pals[link] if link < len(pals) else None); continue
        raw = d[ldata_off + doff:ldata_off + doff + dlen]
        pals.append([tuple(raw[k * 4:k * 4 + 3]) for k in range(len(raw) // 4)])
    lst = []
    for n in range(nspr):
        grp, idx, w, h, ax, ay, link, fmt, depth, doff, dlen, palidx, flags = struct.unpack_from("<HHHHhhHBBIIHH", d, spr_off + n * 28)
        s = Sprite(); s.group, s.index, s.w, s.h, s.ax, s.ay = grp, idx, w, h, ax, ay
        s.pal = pals[palidx] if palidx < len(pals) else None
        if dlen == 0:
            src = lst[link] if link < len(lst) else None
            if src is not None:
                s.w, s.h, s.kind, s.pix = src.w, src.h, src.kind, src.pix
                s.pal = src.pal
            else:
                s.kind, s.pix = "indexed", b""
        else:
            base = tdata_off if flags & 1 else ldata_off
            blob = d[base + doff:base + doff + dlen]
            size = w * h
            try:
                if fmt == 0:
                    s.kind, s.pix = "indexed", blob[:size]
                elif fmt == 2:
                    s.kind, s.pix = "indexed", dec_rle8(blob[4:], size)
                elif fmt == 3:
                    s.kind, s.pix = "indexed", dec_rle5(blob[4:], size)
                elif fmt == 4:
                    s.kind, s.pix = "indexed", dec_lz5_proper(blob[4:], size)
                elif fmt in (10, 11, 12):
                    r = decode_png_bytes(blob[4:])
                    if r is None:
                        s.kind, s.pix = "indexed", b""
                    else:
                        s.kind = r[0]; s.pix = r[3]
                else:
                    s.kind, s.pix = "indexed", b""
            except Exception:
                s.kind, s.pix = "indexed", b""
        lst.append(s)
        sprites.setdefault((grp, idx), s)
    return sprites, ver, pals

def sprite_rgba(s, override_pal=None):
    if not s.pix or s.w == 0 or s.h == 0:
        return None
    if s.kind == "rgba":
        return s.pix
    pal = override_pal or s.pal
    if pal is None:
        pal = [(i, i, i) for i in range(256)]
    pix = s.pix
    if len(pix) < s.w * s.h:
        pix = pix + bytes(s.w * s.h - len(pix))
    return indexed_to_rgba(pix[:s.w * s.h], pal)

# ---------------------------------------------------------------- AIR reader
def read_air(path):
    txt = open(path, "rb").read().decode("latin-1")
    actions = {}; cur = None
    for line in txt.splitlines():
        line = line.split(";", 1)[0].strip()
        if not line: continue
        m = re.match(r"\[\s*begin\s+action\s+(-?\d+)\s*\]", line, re.I)
        if m:
            cur = int(m.group(1)); actions.setdefault(cur, []); continue
        if cur is None or ":" in line.split(",")[0] or line.lower().startswith("loopstart"):
            continue
        parts = [p.strip() for p in line.split(",")]
        if len(parts) >= 5:
            try:
                g, i, x, y, t = (int(float(p)) for p in parts[:5])
                actions[cur].append({"g": g, "i": i, "x": x, "y": y, "t": t,
                                     "flip": parts[5] if len(parts) > 5 else ""})
            except ValueError:
                pass
    return actions

# ---------------------------------------------------------------- DEF reader
def read_def(path):
    info = {}; files = {}; sec = None
    for line in open(path, "rb").read().decode("latin-1").splitlines():
        line = line.split(";", 1)[0].strip()
        if not line: continue
        if line.startswith("["):
            sec = line.strip("[]").strip().lower(); continue
        if "=" in line:
            k, v = line.split("=", 1)
            k = k.strip().lower(); v = v.strip().strip('"')
            (files if sec == "files" else info if sec == "info" else {}).__setitem__(k, v)
    return info, files

# ---------------------------------------------------------------- SND reader
def read_snd(path):
    d = open(path, "rb").read()
    if not d.startswith(b"ElecbyteSnd"):
        return []
    n, off = struct.unpack_from("<II", d, 16)
    out = []
    for _ in range(n):
        if off <= 0 or off + 16 > len(d): break
        nxt, ln, g, i = struct.unpack_from("<IIII", d, off)
        out.append((g, i, d[off + 16:off + 16 + ln]))
        off = nxt
    return out

# ---------------------------------------------------------------- driver
def slug(s):
    return re.sub(r"[^a-z0-9]+", "_", s.lower()).strip("_")

def pick_def(char_dir):
    defs = [f for f in os.listdir(char_dir) if f.lower().endswith(".def")]
    if not defs: return None
    base = os.path.basename(char_dir).lower().replace(" ", "")
    defs.sort(key=lambda f: (f.lower().replace(" ", "")[:-4] != base, len(f)))
    return os.path.join(char_dir, defs[0])

def resolve(base_dir, rel, extra_dirs=()):
    if not rel: return None
    rel = rel.replace("\\", os.sep).replace("/", os.sep)
    for b in (base_dir,) + tuple(extra_dirs):
        p = os.path.join(b, rel)
        if os.path.isfile(p): return p
    # case-insensitive fallback
    tgt = os.path.basename(rel).lower()
    for f in os.listdir(base_dir):
        if f.lower() == tgt: return os.path.join(base_dir, f)
    return None

def save_sprite(s, path, pal=None):
    rgba = sprite_rgba(s, pal)
    if rgba is None: return False
    write_png_rgba(path, s.w, s.h, rgba)
    return True

def extract_char(char_dir, out_root, want_sounds=False, idle_actions=(0,)):
    d = pick_def(char_dir)
    if not d: return None
    info, files = read_def(d)
    cdir = os.path.dirname(d)
    sff = resolve(cdir, files.get("sprite"))
    if not sff: return None
    sprites, ver, _ = read_sff(sff)
    pal = None
    if ver[0] == 1:
        pp = resolve(cdir, files.get("pal1"))
        if pp:
            try: pal = read_act(pp)
            except Exception: pal = None
    name = info.get("displayname") or info.get("name") or os.path.basename(char_dir)
    out = os.path.join(out_root, slug(os.path.basename(char_dir)))
    man = {"name": name, "author": info.get("author", ""), "source": os.path.relpath(char_dir),
           "sff_version": "%d.%d" % ver, "portraits": {}, "animations": {}}
    for key, (g, i) in {"small": (9000, 0), "large": (9000, 1), "versus": (9000, 2)}.items():
        s = sprites.get((g, i))
        # portraits keep their own embedded PCX palette in SFF v1
        if s and save_sprite(s, os.path.join(out, "portrait_%s.png" % key), None):
            man["portraits"][key] = "portrait_%s.png" % key
    air = resolve(cdir, files.get("anim"))
    if air:
        acts = read_air(air)
        for a in idle_actions:
            frames = []
            for k, fr in enumerate(acts.get(a, [])):
                s = sprites.get((fr["g"], fr["i"]))
                fn = "anim%d_%02d.png" % (a, k)
                if s and save_sprite(s, os.path.join(out, fn), pal):
                    frames.append({"file": fn, "ticks": fr["t"], "ox": fr["x"] - s.ax, "oy": fr["y"] - s.ay,
                                   "w": s.w, "h": s.h, "flip": fr["flip"]})
            if frames:
                man["animations"][str(a)] = frames
    if want_sounds:
        snd = resolve(cdir, files.get("sound"))
        if snd:
            for g, i, wav in read_snd(snd):
                p = os.path.join(out, "sounds", "%d_%d.wav" % (g, i))
                os.makedirs(os.path.dirname(p), exist_ok=True)
                open(p, "wb").write(wav)
    os.makedirs(out, exist_ok=True)
    json.dump(man, open(os.path.join(out, "manifest.json"), "w", encoding="utf-8"), indent=1)
    return man

def extract_stage(def_path, out_root, max_sprites=40):
    info, _ = read_def(def_path)
    txt = open(def_path, "rb").read().decode("latin-1")
    m = re.search(r"^\s*spr\s*=\s*(.+?)\s*(;|$)", txt, re.I | re.M)
    if not m: return None
    sdir = os.path.dirname(def_path)
    sff = resolve(sdir, m.group(1).strip().strip('"'), (os.path.dirname(sdir),))
    if not sff: return None
    sprites, ver, _ = read_sff(sff)
    out = os.path.join(out_root, slug(os.path.splitext(os.path.basename(def_path))[0]))
    big = sorted(sprites.values(), key=lambda s: -(s.w * s.h))[:max_sprites]
    saved = []
    for s in big:
        fn = "%d_%d.png" % (s.group, s.index)
        if save_sprite(s, os.path.join(out, fn)):
            saved.append({"file": fn, "w": s.w, "h": s.h})
    man = {"name": info.get("name", os.path.basename(def_path)), "author": info.get("author", ""),
           "source": os.path.relpath(def_path), "sprites": saved}
    json.dump(man, open(os.path.join(out, "manifest.json"), "w", encoding="utf-8"), indent=1)
    return man

if __name__ == "__main__":
    import argparse, traceback
    ap = argparse.ArgumentParser()
    ap.add_argument("kind", choices=["chars", "stages", "char"])
    ap.add_argument("src"); ap.add_argument("out")
    ap.add_argument("--sounds", action="store_true")
    a = ap.parse_args()
    if a.kind == "char":
        print(json.dumps(extract_char(a.src, a.out, a.sounds), indent=1)[:2000])
    elif a.kind == "chars":
        ok = 0
        for n in sorted(os.listdir(a.src)):
            p = os.path.join(a.src, n)
            if not os.path.isdir(p): continue
            try:
                m = extract_char(p, a.out, a.sounds)
                if m:
                    ok += 1
                    print("OK  %-28s portraits=%s idle=%d" % (n, ",".join(m["portraits"]), len(m["animations"].get("0", []))))
                else:
                    print("--  %s (no def/sff)" % n)
            except Exception as e:
                print("ERR %s: %s" % (n, e))
        print("done:", ok)
    else:
        ok = 0
        for n in sorted(os.listdir(a.src)):
            if not n.lower().endswith(".def"): continue
            try:
                m = extract_stage(os.path.join(a.src, n), a.out)
                if m: ok += 1; print("OK  %-30s %d sprites" % (n, len(m["sprites"])))
                else: print("--  %s" % n)
            except Exception as e:
                print("ERR %s: %s" % (n, e))
        print("done:", ok)
