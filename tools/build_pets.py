"""Builds stand-pet/pets.json: one entry per MUGEN character with the animations and voice lines the
desktop pet needs, inferred from the character's own state code. Hand-tuned overrides live in
stand-pet/overrides/<id>.json and win over everything inferred here.

Standard MUGEN conventions used: anim 0 idle, 20 walk fwd, 21 walk back, 190+ intro, 181 win, 195 taunt.
"""
import os, json, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import mugen_extract as mx
import char_semantics as cs

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
LIB = os.path.join(ROOT, "assets", "library")
PACKS = [("made_in_mugen", os.path.join(ROOT, "Made In Mugen", "Made In Mugen (publicar)", "chars"), "made_in_mugen/chars"),
         ("amarimono", os.path.join(ROOT, "products-main"), "amarimono")]

def sounds_of(states, ids):
    out = []
    for s in ids:
        for g, i in states.get(s, {}).get("sounds", []):
            if g >= 100 and (g, i) not in out:  # groups < 100 are hit/swing SFX by convention
                out.append((g, i))
    return out

def build_one(pack, src_dir, lib_prefix):
    d = mx.pick_def(src_dir)
    if not d: return None
    info, files = mx.read_def(d)
    rel_dir = os.path.relpath(os.path.dirname(d), os.path.join(ROOT, "Made In Mugen", "Made In Mugen (publicar)", "chars") if pack == "made_in_mugen" else os.path.join(ROOT, "products-main")).replace("\\", "/")
    def lib_path(key, suffix):
        v = files.get(key)
        if not v: return None
        v = v.replace("\\", "/")
        stem = os.path.splitext(v)[0]
        return f"{lib_prefix}/{rel_dir}/{stem}{suffix}".replace("/./", "/")
    sff = lib_path("sprite", "_sff"); air = lib_path("anim", "_air.json"); snd = lib_path("sound", "_snd")
    if not sff or not air or not os.path.isdir(os.path.join(LIB, sff)) or not os.path.isfile(os.path.join(LIB, air)):
        return None
    actions = json.load(open(os.path.join(LIB, air)))
    has = lambda a: str(a) in actions and len(actions[str(a)]) > 0
    states = {int(k): {"sounds": [tuple(x) for x in v["sounds"]]} for k, v in cs_scan(src_dir).items()}
    sprites = {f"{s['g']}_{s['i']}" for s in json.load(open(os.path.join(LIB, sff, "sprites.json")))["sprites"]}
    pid = f"{pack}/{rel_dir}".lower().replace(" ", "_")
    entry = {
        "id": pid,
        "name": info.get("displayname") or info.get("name") or os.path.basename(src_dir),
        "author": info.get("author", "").replace("�", "").replace("ï¿½", "").strip(" \"'"),
        "sff": sff, "air": air, "snd": snd if snd and os.path.isdir(os.path.join(LIB, snd)) else None,
        "portrait": f"{sff}/9000_1.png" if "9000_1" in sprites else (f"{sff}/9000_0.png" if "9000_0" in sprites else None),
        "icon": f"{sff}/9000_0.png" if "9000_0" in sprites else None,
        # standard MUGEN common animations: 5000 hit, 5030 air hit, 5050 fall, 5100 hit ground, 5110 lie, 5120 get up
        "anims": {k: a for k, a in {"idle": 0, "walk": 20, "walkBack": 21, "intro": 190, "win": 181, "taunt": 195, "crouch": 11,
                                    "jumpStart": 40, "jumpUp": 41, "land": 47, "hit": 5000, "airHit": 5030, "fall": 5050,
                                    "bounce": 5100, "lie": 5110, "getup": 5120}.items() if has(a)},
        "voices": {
            "intro": [list(x) for x in sounds_of(states, [190, 191, 192, 193, 194])],
            "win": [list(x) for x in sounds_of(states, [180, 181, 182, 183, 184])],
            "taunt": [list(x) for x in sounds_of(states, [195, 196])],
            "special": [list(x) for x in sounds_of(states, [s for s in states if 1000 <= s < 3000])][:12],
            "super": [list(x) for x in sounds_of(states, [s for s in states if 3000 <= s < 5000])][:12],
            "hurt": [list(x) for x in sounds_of(states, [s for s in states if 5000 <= s < 5200])][:8],
        },
        "stand": None,
    }
    return entry

_cache = {}
def cs_scan(src_dir):
    st = cs.scan(src_dir)
    return {k: {"sounds": sorted(set(v["sounds"]))} for k, v in st.items()}

def main():
    pets = []
    for pack, src_root, lib_prefix in PACKS:
        for n in sorted(os.listdir(src_root)):
            p = os.path.join(src_root, n)
            if not os.path.isdir(p): continue
            try:
                e = build_one(pack, p, lib_prefix)
            except Exception as ex:
                print("ERR", n, ex); continue
            if e: pets.append(e)
            else: print("skip", n)
    out_dir = os.path.join(ROOT, "stand-pet")
    auto_f = os.path.join(out_dir, "stands_auto.json")
    if os.path.exists(auto_f):
        auto = json.load(open(auto_f, encoding="utf-8"))
        for e in pets:
            a = auto.get(e["id"])
            if a and a.get("special") is not None:
                e["anims"]["special"] = a["special"]
            if a and a.get("auto"):
                e["stand"] = {k: v for k, v in a.items() if k != "auto"}
            elif a and a.get("name"):
                e["standName"] = a["name"]  # known Stand/ability name even without sprites wired
    ov_dir = os.path.join(out_dir, "overrides")
    if os.path.isdir(ov_dir):
        for e in pets:
            f = os.path.join(ov_dir, e["id"].replace("/", "__") + ".json")
            if os.path.exists(f):
                ov = json.load(open(f, encoding="utf-8"))
                for k, v in ov.items():
                    if isinstance(v, dict) and isinstance(e.get(k), dict): e[k].update(v)
                    else: e[k] = v
                print("override:", e["id"])
    # keep only voice lines whose sound really exists in the character's bank
    dropped = 0
    for e in pets:
        if not e.get("snd"): continue
        for k, clips in list(e.get("voices", {}).items()):
            ok = [c for c in clips if os.path.exists(os.path.join(LIB, e["snd"], f"{c[0]}_{c[1]}.wav"))]
            dropped += len(clips) - len(ok)
            e["voices"][k] = ok
    # a pet needs a visible body: skip packs whose idle is a placeholder (e.g. the invisible Limp Bizkit)
    def body_height(e):
        air = json.load(open(os.path.join(LIB, e["air"])))
        spr = {f"{s['g']}_{s['i']}": s for s in json.load(open(os.path.join(LIB, e["sff"], "sprites.json")))["sprites"]}
        return max((spr[f"{f['g']}_{f['i']}"]["h"] for f in air.get(str(e["anims"].get("idle", 0)), []) if f"{f['g']}_{f['i']}" in spr), default=0)
    before = len(pets)
    # Iggy, Harvest and the rat are genuinely tiny, so only near-empty bodies go
    pets = [e for e in pets if body_height(e) >= 12 and not e["id"].endswith("/limp_bizkit")]
    print(f"dropped {dropped} missing voice clips; {before - len(pets)} pets without a visible body")
    os.makedirs(out_dir, exist_ok=True)
    json.dump(pets, open(os.path.join(out_dir, "pets.json"), "w", encoding="utf-8"), indent=1)
    print(len(pets), "pets;", sum(1 for e in pets if e["voices"]["intro"] or e["voices"]["taunt"]), "with voice lines")

if __name__ == "__main__":
    main()
