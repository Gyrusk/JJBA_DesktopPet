"""Soundtrack for the showcase video, standard library only.

    python -I mix.py <events.json> <out.wav>

Two buses on one 120 BPM grid counted from frame 0:
  * sfx: every sound the engine actually played (voice lines, MUGEN hit sounds), at the time it played,
    plus UI sounds the director logged (clicks, keys, stamps, clock ticks) and a whoosh on every wipe;
  * score: kick / snare / hats / bass in E minor, generated here. It drops out for the time stop
    (musicCut → musicResume) and comes back with a hit.
"""
import sys, json, math, wave, struct, os, random
from array import array
from urllib.parse import unquote

SR = 48000
BPM = 120
BEAT = 60 / BPM
WIPES = [30.5, 47.0, 54.5, 58.5, 63.5, 69.5, 72.5, 86.5, 91.5]
rng = random.Random(7)

def zeros(n): return array('f', bytes(4 * n))

def add(dst, src, at, gain=1.0):
    i0 = int(at * SR)
    if i0 >= len(dst): return
    n = min(len(src), len(dst) - i0)
    if i0 < 0: return
    for k in range(n): dst[i0 + k] += src[k] * gain

def read_wav(path):
    with wave.open(path, 'rb') as w:
        ch, sw, rate, n = w.getnchannels(), w.getsampwidth(), w.getframerate(), w.getnframes()
        raw = w.readframes(n)
    if sw == 1: s = [(b - 128) / 128 for b in raw]
    elif sw == 2: s = [v / 32768 for v in struct.unpack('<%dh' % (len(raw) // 2), raw)]
    else: raise ValueError('sample width %d' % sw)
    if ch == 2: s = [(s[i] + s[i + 1]) / 2 for i in range(0, len(s) - 1, 2)]
    # linear resample to SR
    m = int(len(s) * SR / rate); out = array('f', bytes(4 * m)); step = rate / SR
    for i in range(m):
        x = i * step; j = int(x); f = x - j
        a = s[j] if j < len(s) else 0; b = s[j + 1] if j + 1 < len(s) else 0
        out[i] = a + (b - a) * f
    return out

# ---------------------------------------------------------------- instruments
def env_exp(n, tau): return [math.exp(-i / (tau * SR)) for i in range(n)]

def kick():
    n = int(0.42 * SR); out = array('f', bytes(4 * n)); ph = 0
    for i in range(n):
        t = i / SR; f = 45 + 110 * math.exp(-t / 0.035); ph += 2 * math.pi * f / SR
        out[i] = math.sin(ph) * math.exp(-t / 0.16) * 0.95 + (rng.uniform(-1, 1) * math.exp(-t / 0.003) * 0.25)
    return out

def snare():
    n = int(0.3 * SR); out = array('f', bytes(4 * n)); lp = 0; prev = 0
    for i in range(n):
        t = i / SR; x = rng.uniform(-1, 1); hp = x - prev; prev = x; lp += (hp - lp) * 0.45
        out[i] = lp * math.exp(-t / 0.09) * 0.8 + math.sin(2 * math.pi * 185 * t) * math.exp(-t / 0.05) * 0.45
    return out

def hat(open_=False):
    n = int((0.16 if open_ else 0.05) * SR); out = array('f', bytes(4 * n)); prev = 0
    for i in range(n):
        t = i / SR; x = rng.uniform(-1, 1); out[i] = (x - prev) * math.exp(-t / (0.05 if open_ else 0.012)) * 0.35; prev = x
    return out

def note_hz(name):
    names = {'C': -9, 'D': -7, 'E': -5, 'F': -4, 'G': -2, 'A': 0, 'B': 2}
    semi = names[name[0]] + (1 if '#' in name else 0); octv = int(name[-1])
    return 440 * 2 ** ((semi + (octv - 4) * 12) / 12)

_bass = {}
def bass(name, length=0.24):
    key = (name, length)
    if key in _bass: return _bass[key]
    f = note_hz(name); n = int(length * SR); out = array('f', bytes(4 * n)); lp = 0
    for i in range(n):
        t = i / SR
        x = sum(math.sin(2 * math.pi * f * h * t) / h for h in (1, 2, 3, 4, 5))
        lp += (x - lp) * 0.18
        a = min(1, t / 0.004) * math.exp(-t / 0.22) * (1 if t < length - 0.01 else max(0, (length - t) / 0.01))
        out[i] = lp * a * 0.5
    _bass[key] = out; return out

_stab = {}
def stab(root='E3', length=0.22):
    key = (root, length)
    if key in _stab: return _stab[key]
    f = note_hz(root); n = int(length * SR); out = array('f', bytes(4 * n)); lp = 0
    for i in range(n):
        t = i / SR
        x = 0
        for ff in (f, f * 1.4983, f * 2):
            x += sum(math.sin(2 * math.pi * ff * h * t) / h for h in (1, 3, 5))
        lp += (x - lp) * 0.3
        out[i] = lp * math.exp(-t / 0.09) * 0.16
    _stab[key] = out; return out

def drone(seconds, start_gain=0.0, end_gain=1.0):
    n = int(seconds * SR); out = array('f', bytes(4 * n))
    for i in range(n):
        t = i / SR; g = start_gain + (end_gain - start_gain) * t / seconds
        x = math.sin(2 * math.pi * note_hz('E2') * t) + 0.6 * math.sin(2 * math.pi * note_hz('B2') * t) + 0.35 * math.sin(2 * math.pi * note_hz('E3') * t * 1.003)
        out[i] = x * g * 0.16 * (0.85 + 0.15 * math.sin(2 * math.pi * 0.5 * t))
    return out

def noise_sweep(seconds, rising=True, gain=0.3):
    n = int(seconds * SR); out = array('f', bytes(4 * n)); lp = 0
    for i in range(n):
        u = i / n; k = (u if rising else 1 - u)
        lp += (rng.uniform(-1, 1) - lp) * (0.02 + 0.5 * k * k)
        out[i] = lp * gain * (k ** 1.5 if rising else math.sin(math.pi * u))
    return out

def boom():
    n = int(2.2 * SR); out = array('f', bytes(4 * n)); ph = 0
    for i in range(n):
        t = i / SR; f = 38 + 70 * math.exp(-t / 0.08); ph += 2 * math.pi * f / SR
        out[i] = math.sin(ph) * math.exp(-t / 0.7) * 0.9 + rng.uniform(-1, 1) * math.exp(-t / 0.05) * 0.2
    return out

def click(gain=0.25, tau=0.004, tone=2400):
    n = int(0.04 * SR); out = array('f', bytes(4 * n))
    for i in range(n):
        t = i / SR; out[i] = (math.sin(2 * math.pi * tone * t) * 0.6 + rng.uniform(-1, 1) * 0.4) * math.exp(-t / tau) * gain
    return out

def tick():
    a = click(0.5, 0.006, 3100); b = click(0.35, 0.006, 2300); out = zeros(int(0.12 * SR)); add(out, a, 0); add(out, b, 0.06); return out

# ---------------------------------------------------------------- score
def score(end, cut, resume):
    mus = zeros(int(end * SR) + SR)
    K, S, H, HO = kick(), snare(), hat(), hat(True)
    riff = ['E2', 'E2', 'E3', 'E2', 'G2', 'E2', 'A2', 'B2', 'E2', 'E2', 'E3', 'E2', 'D3', 'B2', 'G2', 'A2']
    riff_fight = ['E2', 'E3', 'E2', 'E3', 'G2', 'G3', 'A2', 'A3', 'C3', 'C3', 'B2', 'B2', 'A2', 'G2', 'F#2', 'D3']
    add(mus, drone(4.0, 0.0, 1.0), 0)
    add(mus, noise_sweep(1.5, True, 0.25), 0.0)
    add(mus, boom(), 1.5, 0.9)
    nb = int(end / BEAT)
    for b in range(8, nb):
        t = b * BEAT
        if t >= 92.0: break
        if cut <= t < resume: continue
        panel = 72.5 <= t < 86.5
        fight = 30.5 <= t < 47.0
        heaven = 64.0 <= t < 69.5
        numbers = 86.5 <= t < 91.5
        lvl = 0.7 if panel else 1.0
        add(mus, K, t, 0.9 * lvl)
        if b % 4 in (1, 3): add(mus, S, t, 0.7 * lvl)
        if b % 8 == 7: add(mus, S, t + BEAT * 0.5, 0.35 * lvl)
        for h in range(4 if (heaven or fight) else 2):
            add(mus, HO if (h == 2 and not heaven and b % 2) else H, t + h * BEAT / (4 if (heaven or fight) else 2), (0.6 if h % 2 else 0.9) * lvl)
        r = riff_fight if fight else riff
        for e in range(2):
            idx = ((b % 8) * 2 + e)
            add(mus, bass(r[idx], 0.24), t + e * BEAT / 2, 0.9 * lvl)
        if fight or numbers or (54.5 <= t < 72.5 and b % 2 == 1):
            add(mus, stab('E3' if (b // 4) % 2 == 0 else 'C3'), t + BEAT / 2, 0.8 * lvl)
    # the world starts moving again
    add(mus, boom(), resume, 0.8); add(mus, stab('E3', 0.5), resume, 1.0)
    # final hit and ring out
    add(mus, boom(), 92.0, 1.0); add(mus, stab('E3', 1.6), 92.0, 1.2)
    add(mus, drone(5.5, 0.9, 0.0), 92.0)
    return mus

# ---------------------------------------------------------------- main
def main(src, dst):
    d = json.load(open(src, encoding='utf-8'))
    end, LIB, events = d['end'], d['lib'], d['events']
    n = int(end * SR) + SR
    sfx = zeros(n)
    cut = next((e['t'] / 1000 for e in events if e.get('synth') == 'musicCut'), end)
    resume = next((e['t'] / 1000 for e in events if e.get('synth') == 'musicResume'), end)
    resume = round(resume / BEAT) * BEAT  # back on the grid
    cache = {}
    played = 0
    for e in events:
        t = e['t'] / 1000
        if e.get('synth'):
            k = e['synth']
            if k == 'click': add(sfx, click(0.35), t)
            elif k == 'key': add(sfx, click(0.12, 0.003, 3600), t)
            elif k == 'tick': add(sfx, tick(), t, 0.9)
            elif k == 'stamp': add(sfx, boom(), t, 0.55)
            continue
        url = e.get('url') or ''
        if not url.startswith('lib://'): continue
        rel = unquote(url.split('lib://a/', 1)[-1])
        path = os.path.join(LIB, *rel.split('/'))
        if path not in cache:
            try: cache[path] = read_wav(path)
            except Exception as ex: cache[path] = None; print('skip', rel, ex)
        clip = cache[path]
        if clip is None: continue
        is_hit = '/common_snd/' in rel
        add(sfx, clip, t, (0.55 if is_hit else 1.0) * min(1.0, e.get('vol', 1)))
        played += 1
    for b in WIPES: add(sfx, noise_sweep(0.5, False, 0.22), b - 0.3)
    print('sounds placed', played, 'clips', len(cache), 'music cut', cut, 'resume', resume)
    mus = score(end, cut, resume)
    # mix: score under the sfx; gentle tanh limiter; fade at the very end
    out = array('h', bytes(2 * 2 * int(end * SR)))
    peak = 0
    m = int(end * SR)
    mixed = zeros(m)
    for i in range(m):
        x = sfx[i] * 0.85 + mus[i] * 0.55
        mixed[i] = x; ax = abs(x)
        if ax > peak: peak = ax
    drive = 1.4 / max(peak, 1e-6) if peak > 1.0 else 1.1
    fade0 = int((end - 0.6) * SR)
    for i in range(m):
        y = math.tanh(mixed[i] * drive) * 0.89
        if i > fade0: y *= max(0.0, (m - i) / (m - fade0))
        v = int(y * 32767)
        out[2 * i] = v; out[2 * i + 1] = v
    with wave.open(dst, 'wb') as w:
        w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes(out.tobytes())
    print('peak before limiter %.2f, wrote %s (%.1fs)' % (peak, dst, m / SR))

if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
