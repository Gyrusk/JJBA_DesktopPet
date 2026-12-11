"""Full extraction of MUGEN packs into a browsable asset library.

Mirrors each source pack's folder tree under the output folder and:
  *.sff -> <name>_sff/<group>_<index>.png for EVERY sprite, plus sprites.json (size + axis per sprite)
  *.snd -> <name>_snd/<group>_<index>.wav for every sound
  *.air -> <name>_air.json (every animation action, frame list with timings/offsets)
  media/docs (png gif bmp pcx jpg mp3 ogg wav mid fnt act def txt html md) -> copied as-is
Skipped: engine code and binaries (exe dll cns cmd st lua ai BAK rar ...).

Character SFF v1 sprites get the character's first palette (pal1 in the .def) unless they
carry their own palette (portraits etc.), matching how MUGEN draws them.

Usage: python -I tools/extract_all.py <src_pack_dir> <out_dir> [--jobs N]
"""
import os, sys, json, shutil, re, time
from multiprocessing import Pool, cpu_count
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import mugen_extract as mx

COPY_EXT = {".png", ".gif", ".bmp", ".pcx", ".jpg", ".jpeg", ".mp3", ".ogg", ".wav", ".mid", ".midi", ".flac",
            ".fnt", ".act", ".def", ".txt", ".html", ".htm", ".md", ".doc", ".ico", ".xcf"}

def char_palette_for(sff_path):
    """Find a .def next to this SFF that references it and return its pal1 palette (or None)."""
    d = os.path.dirname(sff_path)
    base = os.path.basename(sff_path).lower()
    for f in os.listdir(d):
        if not f.lower().endswith(".def"): continue
        try:
            info, files = mx.read_def(os.path.join(d, f))
        except Exception:
            continue
        spr = (files.get("sprite") or "").replace("\\", "/").split("/")[-1].lower()
        if spr == base and files.get("pal1"):
            p = mx.resolve(d, files["pal1"])
            if p:
                try: return mx.read_act(p)
                except Exception: return None
    return None

def do_sff(args):
    src, out = args
    t0 = time.time()
    try:
        sprites, ver, _ = mx.read_sff(src)
    except Exception as e:
        return (src, 0, f"read error: {e}")
    pal = char_palette_for(src) if ver[0] == 1 else None
    os.makedirs(out, exist_ok=True)
    meta = []; n = 0
    for (g, i), s in sorted(sprites.items()):
        use = pal if (pal is not None and s.samepal) or (pal is not None and (g, i) == (0, 0)) else None
        fn = f"{g}_{i}.png"
        try:
            if mx.save_sprite(s, os.path.join(out, fn), use):
                meta.append({"g": g, "i": i, "file": fn, "w": s.w, "h": s.h, "ax": s.ax, "ay": s.ay}); n += 1
        except Exception:
            pass
    json.dump({"source": src, "sff_version": "%d.%d" % ver, "sprites": meta}, open(os.path.join(out, "sprites.json"), "w"))
    return (src, n, f"{time.time() - t0:.0f}s")

def do_snd(args):
    src, out = args
    try:
        items = mx.read_snd(src)
    except Exception as e:
        return (src, 0, f"read error: {e}")
    os.makedirs(out, exist_ok=True)
    for g, i, data in items:
        ext = ".wav" if data[:4] == b"RIFF" else (".ogg" if data[:4] == b"OggS" else ".mp3" if data[:3] == b"ID3" else ".bin")
        open(os.path.join(out, f"{g}_{i}{ext}"), "wb").write(data)
    return (src, len(items), "")

def main():
    src_root, out_root = os.path.abspath(sys.argv[1]), os.path.abspath(sys.argv[2])
    jobs = int(sys.argv[sys.argv.index("--jobs") + 1]) if "--jobs" in sys.argv else max(1, cpu_count() - 1)
    sff, snd, copied, airs = [], [], 0, 0
    for dp, _, files in os.walk(src_root):
        rel = os.path.relpath(dp, src_root)
        odir = os.path.join(out_root, rel)
        for f in files:
            p = os.path.join(dp, f)
            stem, ext = os.path.splitext(f); ext = ext.lower()
            if ext == ".sff":
                sff.append((p, os.path.join(odir, stem + "_sff")))
            elif ext == ".snd":
                snd.append((p, os.path.join(odir, stem + "_snd")))
            elif ext == ".air":
                os.makedirs(odir, exist_ok=True)
                try:
                    json.dump(mx.read_air(p), open(os.path.join(odir, stem + "_air.json"), "w")); airs += 1
                except Exception as e:
                    print("AIR ERR", p, e)
            elif ext in COPY_EXT:
                os.makedirs(odir, exist_ok=True)
                shutil.copy2(p, os.path.join(odir, f)); copied += 1
    print(f"[{src_root}] {len(sff)} sff, {len(snd)} snd, {airs} air converted, {copied} files copied; jobs={jobs}", flush=True)
    # biggest files first so the pool stays busy
    sff.sort(key=lambda a: -os.path.getsize(a[0])); snd.sort(key=lambda a: -os.path.getsize(a[0]))
    total = 0
    with Pool(jobs) as pool:
        for k, (src, n, note) in enumerate(pool.imap_unordered(do_snd, snd), 1):
            print(f"snd {k}/{len(snd)} {n:5d} sounds  {os.path.relpath(src, src_root)} {note}", flush=True)
        for k, (src, n, note) in enumerate(pool.imap_unordered(do_sff, sff), 1):
            total += n
            print(f"sff {k}/{len(sff)} {n:5d} sprites {os.path.relpath(src, src_root)} {note}", flush=True)
    print(f"DONE {src_root}: {total} sprites", flush=True)

if __name__ == "__main__":
    main()
