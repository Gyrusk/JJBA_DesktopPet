"""Builds assets/gallery.html (browse every extracted character + stage) and recombines
RGB-split stage layers (e.g. Morioh) into a full-colour image."""
import os, json, sys, html
sys.path.insert(0, os.path.dirname(__file__))
from mugen_extract import decode_png_bytes, write_png_rgba

ROOT = os.path.join(os.path.dirname(__file__), "..", "assets")

def load(p):
    r = decode_png_bytes(open(p, "rb").read()[8 - 8:] if False else open(p, "rb").read())
    return r

def recombine(stage_dir):
    parts = [os.path.join(stage_dir, "0_%d.png" % i) for i in range(3)]
    if not all(os.path.exists(p) for p in parts): return False
    imgs = [load(p) for p in parts]
    if any(i is None or i[0] != "rgba" for i in imgs): return False
    w, h = imgs[0][1], imgs[0][2]
    if any((i[1], i[2]) != (w, h) for i in imgs): return False
    a, b, c = (i[3] for i in imgs)
    # only recombine when each layer is a single colour channel
    def dom(px):
        s = [sum(px[k::4][::997]) for k in range(3)]
        return s.index(max(s))
    if sorted(dom(x) for x in (a, b, c)) != [0, 1, 2]: return False
    out = bytearray(len(a))
    for k in range(0, len(a), 4):
        out[k] = min(255, a[k] + b[k] + c[k]); out[k + 1] = min(255, a[k + 1] + b[k + 1] + c[k + 1])
        out[k + 2] = min(255, a[k + 2] + b[k + 2] + c[k + 2]); out[k + 3] = 255
    write_png_rgba(os.path.join(stage_dir, "combined.png"), w, h, bytes(out))
    return True

def main():
    cards = []
    for group in ("characters", "characters_amarimono"):
        gdir = os.path.join(ROOT, group)
        if not os.path.isdir(gdir): continue
        for n in sorted(os.listdir(gdir)):
            mp = os.path.join(gdir, n, "manifest.json")
            if not os.path.exists(mp): continue
            m = json.load(open(mp, encoding="utf-8"))
            frames = [f"{group}/{n}/{f['file']}" for f in m["animations"].get("0", [])]
            ticks = [f["ticks"] if f["ticks"] > 0 else 60 for f in m["animations"].get("0", [])]
            por = m["portraits"].get("large") or m["portraits"].get("small")
            cards.append({"name": m["name"], "id": f"{group}/{n}", "author": m["author"],
                          "portrait": f"{group}/{n}/{por}" if por else "", "frames": frames, "ticks": ticks,
                          "set": "Made in MUGEN" if group == "characters" else "amarimono"})
    stages = []
    sdir = os.path.join(ROOT, "stages")
    for n in sorted(os.listdir(sdir)):
        mp = os.path.join(sdir, n, "manifest.json")
        if not os.path.exists(mp): continue
        m = json.load(open(mp, encoding="utf-8"))
        if recombine(os.path.join(sdir, n)):
            print("recombined RGB layers:", n)
            cover = "combined.png"
        else:
            cover = m["sprites"][0]["file"] if m["sprites"] else ""
        stages.append({"name": m["name"], "img": f"stages/{n}/{cover}" if cover else "", "n": len(m["sprites"])})
    data = json.dumps({"chars": cards, "stages": stages})
    page = TEMPLATE.replace("__DATA__", data)
    open(os.path.join(ROOT, "gallery.html"), "w", encoding="utf-8").write(page)
    print("gallery:", len(cards), "characters,", len(stages), "stages")

TEMPLATE = r"""<!DOCTYPE html><html><head><meta charset="utf-8"><title>Stand Arrow — asset gallery</title>
<style>
body{margin:0;background:#120b1f;color:#f3e9ff;font:14px system-ui,sans-serif}
h1{margin:0;padding:18px 24px;font:900 28px Impact,sans-serif;letter-spacing:1px;background:linear-gradient(100deg,#6b2bd9,#e8358a);transform:skewY(-1deg)}
h2{padding:0 24px;font:900 22px Impact,sans-serif;color:#ffd447}
input{margin:16px 24px;padding:8px 12px;width:280px;border-radius:6px;border:2px solid #6b2bd9;background:#1d1230;color:#fff}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:14px;padding:0 24px 24px}
.c{background:#1d1230;border:2px solid #3a2560;border-radius:10px;overflow:hidden;position:relative}
.c:hover{border-color:#ffd447}
.p{height:200px;background:#2a1a45 center top/cover no-repeat}
.idle{position:absolute;right:6px;bottom:44px;image-rendering:pixelated;height:90px;filter:drop-shadow(0 0 4px #000)}
.n{padding:8px 10px;font-weight:700}.a{font-size:11px;opacity:.6;padding:0 10px 8px}
.s{background:#1d1230;border-radius:10px;overflow:hidden}.s img{width:100%;height:110px;object-fit:cover;display:block}
</style></head><body>
<h1>STAND ARROW — ASSET GALLERY</h1>
<input id="q" placeholder="Search characters…">
<h2>Characters</h2><div class="grid" id="g"></div>
<h2>Stages</h2><div class="grid" id="st"></div>
<script>
const D=__DATA__;const g=document.getElementById('g');
function draw(f){g.innerHTML='';D.chars.filter(c=>c.name.toLowerCase().includes(f)).forEach(c=>{
 const d=document.createElement('div');d.className='c';
 d.innerHTML=`<div class="p" style="background-image:url('${c.portrait}')"></div>${c.frames.length?`<img class="idle" src="${c.frames[0]}">`:''}<div class="n">${c.name}</div><div class="a">${c.set} · ${c.author||'?'}</div>`;
 g.appendChild(d);
 if(c.frames.length>1){const im=d.querySelector('.idle');let i=0;const step=()=>{i=(i+1)%c.frames.length;im.src=c.frames[i];setTimeout(step,c.ticks[i]*1000/60)};setTimeout(step,c.ticks[0]*1000/60)}
})}
draw('');document.getElementById('q').oninput=e=>draw(e.target.value.toLowerCase());
const st=document.getElementById('st');D.stages.forEach(s=>{st.innerHTML+=`<div class="s"><img loading="lazy" src="${s.img}"><div class="n">${s.name}</div></div>`});
</script></body></html>"""

if __name__ == "__main__":
    main()
