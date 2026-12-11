"""Copy only the library files Stand Pet actually loads into stand-pet/runtime-lib (bundled by the installer).

    python -I tools/collect_runtime.py

Per character: its AIR json, sprites.json, the sprites of every animation the app plays (body, Stand,
portraits 9000_*, and the common MUGEN actions the pets use for sitting, sleeping, turning, posing), its voice
lines and portrait/icon. Plus the shared hit sparks and hit sounds. Same relative paths as assets/library, so lib:// URLs don't change.
"""
import os, json, shutil

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
LIB = os.path.join(ROOT, "assets", "library")
APP = os.path.join(ROOT, "stand-pet")
OUT = os.path.join(APP, "runtime-lib")

need = set()
def want(rel):
    if rel: need.add(rel.replace("\\", "/"))

def sprites_for(sff, air, actions, extra_groups=(9000,)):
    spr = json.load(open(os.path.join(LIB, sff, "sprites.json"), encoding="utf-8"))
    by = {(s["g"], s["i"]): s for s in spr["sprites"]}
    want(sff + "/sprites.json"); want(air)
    anims = json.load(open(os.path.join(LIB, air), encoding="utf-8"))
    for a in actions:
        for f in anims.get(str(a), []):
            s = by.get((f["g"], f["i"]))
            if s: want(f"{sff}/{s['file']}")
    for (g, i), s in by.items():
        if g in extra_groups: want(f"{sff}/{s['file']}")

# MUGEN's conventional action numbers the engine falls back to (see src/engine/anims.js)
COMMON = [0, 5, 10, 11, 12, 20, 40, 41, 44, 47, 180, 181, 190, 191, 195, 5000, 5005, 5030, 5035, 5050, 5100, 5110, 5120, 5300]

def main():
    pets = json.load(open(os.path.join(APP, "pets.json"), encoding="utf-8"))
    for e in pets:
        acts = [v for v in e["anims"].values() if v is not None] + COMMON
        st = e.get("stand") or {}
        acts += [st[k] for k in ("idle", "summon", "walk", "rush", "special") if st.get(k) is not None]
        sprites_for(e["sff"], e["air"], acts)
        want(e.get("portrait")); want(e.get("icon"))
        for lines in (e.get("voices") or {}).values():
            for g, i in lines: want(f"{e['snd']}/{g}_{i}.wav")
    sprites_for("made_in_mugen/data/fightfx_sff", "made_in_mugen/data/fightfx_air.json", [0, 1, 2, 3, 12, 62], ())
    for i in range(5): want(f"made_in_mugen/data/common_snd/5_{i}.wav")

    if os.path.isdir(OUT): shutil.rmtree(OUT)
    size = missing = 0
    for rel in sorted(need):
        src = os.path.join(LIB, *rel.split("/"))
        if not os.path.isfile(src): missing += 1; continue
        dst = os.path.join(OUT, *rel.split("/"))
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        shutil.copyfile(src, dst); size += os.path.getsize(src)
    print(f"copied {len(need) - missing} files, {size / 2**20:.0f} MB, {missing} missing -> {OUT}")

if __name__ == "__main__":
    main()
