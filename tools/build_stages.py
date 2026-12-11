"""Writes stand-pet/stages.json: every extracted stage with its best full image (recombined RGB-split stages
get a combined.png beside their sprites). Used by the panel's Stages tab (backdrops + wallpaper)."""
import os, json, sys
sys.path.insert(0, os.path.dirname(__file__))
from build_gallery import recombine

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
LIB = os.path.join(ROOT, "assets", "library")

def main():
    idx = json.load(open(os.path.join(LIB, "index.json"), encoding="utf-8"))
    out = []
    for s in idx["made_in_mugen"]["stages"]:
        d = os.path.join(LIB, s["path"])
        spr = json.load(open(os.path.join(d, "sprites.json")))["sprites"]
        if not spr: continue
        if not os.path.exists(os.path.join(d, "combined.png")):
            recombine(d)
        if os.path.exists(os.path.join(d, "combined.png")):
            first = next(x for x in spr if (x["g"], x["i"]) == (0, 0)) if any((x["g"], x["i"]) == (0, 0) for x in spr) else spr[0]
            img, w, h = "combined.png", first["w"], first["h"]
        else:
            # the real backdrop carries the most picture: the biggest PNG among wide layers
            # (glow and sparkle layers are mostly transparent and compress to almost nothing)
            wide = [x for x in spr if x["w"] >= 480] or spr
            big = max(wide, key=lambda x: os.path.getsize(os.path.join(d, x["file"])))
            img, w, h = big["file"], big["w"], big["h"]
        if w < 480: continue
        out.append({"name": s["name"].replace("_", " "), "image": s["path"] + "/" + img, "w": w, "h": h, "hd": w >= 1600})
    out.sort(key=lambda x: (not x["hd"], x["name"].lower()))
    json.dump(out, open(os.path.join(ROOT, "stand-pet", "stages.json"), "w", encoding="utf-8"), indent=1)
    print(len(out), "stages,", sum(x["hd"] for x in out), "HD")

if __name__ == "__main__":
    main()
