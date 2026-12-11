"""Assigns a Stand to every character that follows the ASB-port convention (Stand anims = body + 10000),
and names every Stand. Output: stand-pet/stands_auto.json {pet_id: stand}. build_pets.py merges it in;
hand-made files in stand-pet/overrides/ still win.

Convention: 10000 Stand idle, 10020 Stand walk, 11000-13999 Stand attacks (rush = the longest fast one).
"""
import os, json

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
LIB = os.path.join(ROOT, "assets", "library")

# Who owns which Stand (by display-name keyword, first match wins). Non-Stand fighters map to their art.
NAMES = [
    ("requiem giorno", "Gold Experience Requiem"), ("giorno", "Gold Experience"), ("jotaro", "Star Platinum"),
    ("early josuke", "Crazy Diamond"), ("josuke", "Crazy Diamond"), ("old joseph", "Hermit Purple"), ("joseph", "Hamon"),
    ("shadow dio", "The World"), ("dio p6", "The World"), ("dio brando", "Vampirism"), ("diego", "The World"), ("dio", "The World"),
    ("jonathan", "Hamon"), ("zeppeli", "Hamon"), ("caesar", "Bubble Launcher"), ("lisa lisa", "Hamon"),
    ("kakyoin", "Hierophant Green"), ("avdol", "Magician's Red"), ("polnareff p5", "Silver Chariot Requiem"),
    ("polnareff", "Silver Chariot"), ("iggy", "The Fool"), ("hol", "Emperor"), ("oingo", "Khnum & Tohth"),
    ("enya", "Justice"), ("steely", "Lovers"), ("death 13", "Death Thirteen"), ("judgement", "Judgement"),
    ("midler", "High Priestess"), ("mariah", "Bastet"), ("alessi", "Sethan"), ("vanilla", "Cream"),
    ("pet shop", "Horus"), ("chaka", "Anubis"), ("khan", "Anubis"), ("devo", "Ebony Devil"), ("nukesaku", "—"),
    ("koichi", "Echoes Act 3"), ("okuyasu", "The Hand"), ("rohan", "Heaven's Door"), ("yukako", "Love Deluxe"),
    ("shigechi", "Harvest"), ("kira", "Killer Queen"), ("kosaku", "Killer Queen"), ("mikitaka", "Earth Wind and Fire"),
    ("terunosuke", "Surface"), ("keicho", "Bad Company"), ("yuya", "Highway Star"), ("bug", "Killer Queen (Sheer Heart Attack)"),
    ("bruno", "Sticky Fingers"), ("abbacchio", "Moody Blues"), ("mista", "Sex Pistols"), ("narancia", "Aerosmith"),
    ("nero", "Aerosmith"), ("fugo", "Purple Haze"), ("trish", "Spice Girl"), ("prosciutto", "The Grateful Dead"),
    ("pesci", "Beach Boy"), ("ghiaccio", "White Album"), ("risotto", "Metallica"), ("diavolo", "King Crimson"),
    ("boss", "King Crimson"), ("cioccolata", "Green Day"), ("secco", "Oasis"), ("black sabbath", "Black Sabbath"),
    ("blackmore", "Catch the Rainbow"), ("jolyne", "Stone Free"), ("emporio", "Burning Down the House"),
    ("weather", "Weather Report"), ("anasui", "Diver Down"), ("pucci", "Whitesnake"), ("limp", "Limp Bizkit"),
    ("tennille", "Goo Goo Dolls"), ("gray fly", "Tower of Gray"), ("johnny act 4", "Tusk Act 4"), ("johnny", "Tusk"),
    ("gyro", "Ball Breaker"), ("valentine", "D4C"), ("ringo", "Mandom"), ("kenzo", "Dragon's Dream"),
    ("wang chan", "Vampirism"), ("santana", "Pillar Man"), ("ultimate kars", "Ultimate Life Form"), ("kars", "Pillar Man"),
    ("stroheim", "German Science"), ("notorious", "Notorious B.I.G"), ("rubber", "Yellow Temperance"),
    ("black polnareff", "Silver Chariot"),
]

def stand_name(display):
    d = display.lower()
    for k, v in NAMES:
        if k in d: return v
    return ""

def main():
    pets = json.load(open(os.path.join(ROOT, "stand-pet", "pets.json"), encoding="utf-8"))
    out = {}
    for e in pets:
        air = json.load(open(os.path.join(LIB, e["air"])))
        spr = {f"{s['g']}_{s['i']}": s for s in json.load(open(os.path.join(LIB, e["sff"], "sprites.json")))["sprites"]}
        name = stand_name(e["name"])
        # signature move for everyone: the body's richest special (1000-3999), mostly the character's own sprites
        sig, sig_n = None, 0
        for k, fr in air.items():
            k = int(k)
            if not (1000 <= k < 4000) or len(fr) < 6: continue
            own = sum(1 for f in fr if 0 <= f["g"] < 10000 and f"{f['g']}_{f['i']}" in spr)
            if own / len(fr) < 0.8: continue
            dur = sum(f["t"] for f in fr if f["t"] > 0)
            if 20 <= dur <= 240 and len(fr) > sig_n: sig, sig_n = k, len(fr)
        a = air.get("10000") or []
        conv = len(a) >= 1 and all(f["g"] >= 10000 for f in a) and all(f"{f['g']}_{f['i']}" in spr for f in a)
        # reviewed by eye: these "10000" animations are effects or the user himself, not a Stand
        if any(k in e["name"].lower() for k in ("jonathan", "zeppeli", "old joseph")): conv = False
        if not conv:
            out[e["id"]] = {"name": name, "auto": False, "special": sig}
            continue
        def ok(fr): return fr and all(f["g"] >= 10000 for f in fr)
        best, best_n = None, 0
        for k, fr in air.items():
            k = int(k)
            if not (11000 <= k < 14000) or not ok(fr): continue
            pos = [f["t"] for f in fr if f["t"] > 0]
            if not pos: continue
            avg = sum(pos) / len(pos)
            # a barrage: many frames, fast, and it cycles back through the same sprites
            uniq = len({(f["g"], f["i"]) for f in fr})
            score = len(fr) * (1.5 if uniq < len(fr) else 1) if avg <= 3.2 else 0
            if score > best_n: best, best_n = k, score
        if best is None:  # no fast barrage: take the Stand's longest attack instead
            atk = [(len(fr), int(k)) for k, fr in air.items() if 11000 <= int(k) < 14000 and ok(fr) and len(fr) >= 4]
            if atk: best = max(atk)[1]
        walk = 10020 if ok(air.get("10020")) else None
        out[e["id"]] = {"name": name, "auto": True, "special": sig, "idle": 10000, "summon": 10000, "walk": walk, "rush": best,
                        "offsetX": -38, "offsetY": -6}
    json.dump(out, open(os.path.join(ROOT, "stand-pet", "stands_auto.json"), "w", encoding="utf-8"), indent=1)
    print(sum(1 for v in out.values() if v.get("auto")), "auto Stands;", sum(1 for v in out.values() if v.get("auto") and v["rush"]), "with rush")

if __name__ == "__main__":
    main()
