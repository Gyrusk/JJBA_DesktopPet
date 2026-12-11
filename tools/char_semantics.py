"""Reads a MUGEN character's state code (.cns/.st/.cmd) and reports, per state, which animations it
switches to and which sounds it plays. Used to auto-label voice lines and Stand animations for the pet.

Usage: python -I tools/char_semantics.py <char_source_dir> [--json out.json]
"""
import os, re, sys, json

def read(p):
    return open(p, "rb").read().decode("latin-1", "replace")

def parse_states(text):
    states = {}; cur = None; ctrl = None
    for raw in text.splitlines():
        line = raw.split(";", 1)[0].strip()
        if not line: continue
        m = re.match(r"\[\s*statedef\s+(-?\d+)", line, re.I)
        if m:
            cur = int(m.group(1)); states.setdefault(cur, {"anims": set(), "sounds": [], "types": set(), "comment": raw.split(";", 1)[1].strip() if ";" in raw else ""}); ctrl = None
            continue
        if re.match(r"\[\s*state\s", line, re.I):
            ctrl = None; continue
        if cur is None or "=" not in line: continue
        k, v = [x.strip() for x in line.split("=", 1)]
        k = k.lower()
        if k == "type": ctrl = v.lower(); states[cur]["types"].add(ctrl)
        elif k == "anim" and re.fullmatch(r"-?\d+", v): states[cur]["anims"].add(int(v))
        elif k == "value" and ctrl == "changeanim" and re.fullmatch(r"-?\d+", v): states[cur]["anims"].add(int(v))
        elif k == "value" and ctrl == "playsnd":
            m2 = re.match(r"(s?)\s*(\d+)\s*,\s*(\d+)", v, re.I)
            if m2 and not m2.group(1):  # 's' prefix = common sounds, skip
                states[cur]["sounds"].append((int(m2.group(2)), int(m2.group(3))))
        elif k == "stateno" and ctrl == "helper" and re.fullmatch(r"-?\d+", v):
            states[cur].setdefault("helpers", set()).add(int(v))
    return states

def scan(char_dir):
    allst = {}
    for dp, _, files in os.walk(char_dir):
        if "backup" in dp.lower(): continue
        for f in files:
            if f.lower().endswith((".cns", ".st", ".cmd")):
                for k, v in parse_states(read(os.path.join(dp, f))).items():
                    if k in allst:
                        allst[k]["anims"] |= v["anims"]; allst[k]["sounds"] += v["sounds"]
                    else:
                        allst[k] = v
    return allst

if __name__ == "__main__":
    st = scan(sys.argv[1])
    out = {str(k): {"anims": sorted(v["anims"]), "sounds": sorted(set(v["sounds"])), "helpers": sorted(v.get("helpers", [])), "comment": v["comment"]}
           for k, v in sorted(st.items()) if v["sounds"] or v.get("helpers") or v["anims"]}
    if "--json" in sys.argv:
        json.dump(out, open(sys.argv[sys.argv.index("--json") + 1], "w"), indent=1)
    for k, v in out.items():
        if v["sounds"] or v["helpers"]:
            print(k, "anims", v["anims"][:6], "snd", v["sounds"][:6], "helpers", v["helpers"][:4], v["comment"][:40])
