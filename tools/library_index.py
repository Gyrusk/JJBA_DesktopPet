"""Writes assets/library/index.json + INDEX.md: per-character sprite/sound/animation counts and
stages ranked by their largest background layer (to spot the HD ones)."""
import os, json

LIB = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "assets", "library")

def scan_pack(pack):
    root = os.path.join(LIB, pack)
    chars, stages, other = [], [], []
    for dp, dirs, files in os.walk(root):
        if "sprites.json" not in files: continue
        m = json.load(open(os.path.join(dp, "sprites.json")))
        rel = os.path.relpath(dp, root).replace("\\", "/")
        sp = m["sprites"]
        big = max(sp, key=lambda s: s["w"] * s["h"]) if sp else {"w": 0, "h": 0}
        snd_dir = dp[:-4] + "_snd"
        if not os.path.isdir(snd_dir):  # sound bank may be named differently; take any _snd sibling
            sib = [d for d in os.listdir(os.path.dirname(dp)) if d.endswith("_snd")]
            snd_dir = os.path.join(os.path.dirname(dp), sib[0]) if sib else None
        sounds = len(os.listdir(snd_dir)) if snd_dir and os.path.isdir(snd_dir) else 0
        airs = [f for f in os.listdir(os.path.dirname(dp)) if f.endswith("_air.json")]
        anims = len(json.load(open(os.path.join(os.path.dirname(dp), airs[0])))) if airs else 0
        e = {"path": f"{pack}/{rel}", "sprites": len(sp), "largest": f'{big["w"]}x{big["h"]}', "px": big["w"] * big["h"],
             "sounds": sounds, "animations": anims, "sff": m["sff_version"]}
        e["name"] = rel.split("/")[-1][:-4] if rel.endswith("_sff") else rel
        if rel.startswith("stages/"): stages.append(e)
        elif rel.split("/")[0] in ("data", "font", "JJBA Lifebars", "docs"): other.append(e)
        else: chars.append(e)
    return chars, stages, other

def main():
    out = {}
    md = ["# Asset library", ""]
    for pack in sorted(os.listdir(LIB)):
        if not os.path.isdir(os.path.join(LIB, pack)): continue
        chars, stages, other = scan_pack(pack)
        stages.sort(key=lambda s: -s["px"])
        out[pack] = {"characters": chars, "stages": stages, "other": other}
        md += [f"## {pack}", "",
               f"{len(chars)} character sprite sets · {sum(c['sprites'] for c in chars)} sprites · "
               f"{sum(c['sounds'] for c in chars)} sounds · {len(stages)} stages", ""]
        if stages:
            md += ["### Stages by resolution (largest layer)", "", "| Stage | Largest layer | HD? |", "|---|---|---|"]
            for s in stages:
                w, h = map(int, s["largest"].split("x"))
                md.append(f"| {s['name']} | {s['largest']} | {'yes' if w >= 1280 or h >= 720 else ''} |")
            md.append("")
        if other:
            md += ["### System / lifebars / fonts", ""] + [f"- {o['path']}: {o['sprites']} sprites, largest {o['largest']}" for o in other] + [""]
    json.dump(out, open(os.path.join(LIB, "index.json"), "w"), indent=1)
    open(os.path.join(LIB, "INDEX.md"), "w", encoding="utf-8").write("\n".join(md))
    for pack, v in out.items():
        hd = [s for s in v["stages"] if s["px"] >= 1280 * 720 or int(s["largest"].split("x")[0]) >= 1280]
        print(pack, len(v["characters"]), "char sets,", len(v["stages"]), "stages,", len(hd), "HD stages")

if __name__ == "__main__":
    main()
