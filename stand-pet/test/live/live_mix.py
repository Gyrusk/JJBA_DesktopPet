"""Soundtrack for the live desktop take, standard library only.

    python -I live_mix.py <take dir> <library dir> <out.wav>

Times are on the app's step clock (the final cut is trimmed so video t = app t):
  * every sound the app played, from the pet and panel windows' logs (Date.now() ms, minus the step clock's
    start in <take>/app/ready.txt);
  * the director's real clicks and keystrokes;
  * the score from test/video/mix.py, re-cut for this timeline: drops out for the time stop, quieter under
    the panel, stamps on the numbers card and the end card.
"""
import sys, os, json, math, wave, re
from array import array
from urllib.parse import unquote
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'video'))
import mix
from mix import SR, BEAT, zeros, add, read_wav, kick, snare, hat, bass, stab, drone, noise_sweep, boom, click

END = 110.4
WIPES = [57.0, 64.5, 72.0, 81.0, 100.4, 105.4]
STAMPS = [1.3, 100.9, 101.9, 102.9, 103.9]
FIGHT = (27.5, 44.5)
TIMESTOP = (49.4, 55.0)      # music out while the world is frozen
PANEL = (87.5, 100.4)
HEAVEN = (74.9, 80.5)
NUMBERS = (100.4, 105.4)
FINAL = 105.9

def score():
    mus = zeros(int(END * SR) + SR)
    K, S, H, HO = kick(), snare(), hat(), hat(True)
    riff = ['E2', 'E2', 'E3', 'E2', 'G2', 'E2', 'A2', 'B2', 'E2', 'E2', 'E3', 'E2', 'D3', 'B2', 'G2', 'A2']
    riff_fight = ['E2', 'E3', 'E2', 'E3', 'G2', 'G3', 'A2', 'A3', 'C3', 'C3', 'B2', 'B2', 'A2', 'G2', 'F#2', 'D3']
    add(mus, drone(4.0, 0.0, 1.0), 0)
    add(mus, noise_sweep(1.3, True, 0.25), 0.0)
    add(mus, boom(), 1.3, 0.9)
    within = lambda t, r: r[0] <= t < r[1]
    resume = round(TIMESTOP[1] / BEAT) * BEAT
    for b in range(8, int(END / BEAT)):
        t = b * BEAT
        if t >= FINAL: break
        if TIMESTOP[0] <= t < resume: continue
        fight, heaven, panel, numbers = within(t, FIGHT), within(t, HEAVEN), within(t, PANEL), within(t, NUMBERS)
        lvl = 0.6 if panel else 1.0
        add(mus, K, t, 0.9 * lvl)
        if b % 4 in (1, 3): add(mus, S, t, 0.7 * lvl)
        if b % 8 == 7: add(mus, S, t + BEAT * 0.5, 0.35 * lvl)
        dense = heaven or fight or numbers
        for h in range(4 if dense else 2):
            add(mus, HO if (h == 2 and not heaven and b % 2) else H, t + h * BEAT / (4 if dense else 2), (0.6 if h % 2 else 0.9) * lvl)
        r = riff_fight if fight else riff
        for e in range(2): add(mus, bass(r[(b % 8) * 2 + e], 0.24), t + e * BEAT / 2, 0.9 * lvl)
        if fight or numbers or (57.0 <= t < 87.5 and b % 2 == 1):
            add(mus, stab('E3' if (b // 4) % 2 == 0 else 'C3'), t + BEAT / 2, 0.8 * lvl)
    add(mus, boom(), resume, 0.8); add(mus, stab('E3', 0.5), resume, 1.0)
    add(mus, boom(), FINAL, 1.0); add(mus, stab('E3', 1.6), FINAL, 1.2)
    add(mus, drone(END - FINAL + 0.5, 0.9, 0.0), FINAL)
    return mus

def logs(take):
    """(t seconds, url, vol) for every sound the app played."""
    out = []
    for line in open(os.path.join(take, 'app.log'), encoding='utf-8', errors='replace'):
        m = re.match(r'\[js\] (".*")\s*$', line.strip())
        if not m: continue
        try: d = json.loads(json.loads(m.group(1)))
        except Exception: continue
        if not isinstance(d, dict): continue
        for k in ('petLog', 'panelLog'):
            for e in d.get(k) or []: out.append((e['t'], e['url'], e.get('vol', 1)))
    return out

def main(take, lib, dst):
    t0 = int(open(os.path.join(take, 'app', 'ready.txt')).read().strip())
    n = int(END * SR) + SR
    sfx = zeros(n)
    d = json.load(open(os.path.join(take, 'director.json'), encoding='utf-8-sig'))
    for e in d['events']:
        t = (e['t'] - t0) / 1000
        if e['synth'] == 'click': add(sfx, click(0.35), t)
        elif e['synth'] == 'key': add(sfx, click(0.12, 0.003, 3600), t)
    cache, placed = {}, 0
    for ms, url, vol in logs(take):
        t = (ms - t0) / 1000
        if not url.startswith('lib://') or t < 0 or t > END: continue
        rel = unquote(url.split('lib://a/', 1)[-1].split('?')[0])
        path = os.path.join(lib, *rel.split('/'))
        if path not in cache:
            try: cache[path] = read_wav(path)
            except Exception as ex: cache[path] = None; print('skip', rel, ex)
        if cache[path] is None: continue
        add(sfx, cache[path], t, (0.55 if '/common_snd/' in rel else 1.0) * min(1.0, vol)); placed += 1
    for b in WIPES: add(sfx, noise_sweep(0.5, False, 0.22), b - 0.3)
    for s in STAMPS[1:]: add(sfx, boom(), s, 0.55)
    print('sounds placed', placed, 'clips', len(cache))
    mus = score()
    m = int(END * SR); mixed = zeros(m); peak = 0
    for i in range(m):
        x = sfx[i] * 0.85 + mus[i] * 0.5; mixed[i] = x
        if abs(x) > peak: peak = abs(x)
    drive = 1.4 / peak if peak > 1.0 else 1.1
    fade0 = int((END - 0.6) * SR)
    pcm = array('h', bytes(4 * m))
    for i in range(m):
        y = math.tanh(mixed[i] * drive) * 0.89
        if i > fade0: y *= max(0.0, (m - i) / (m - fade0))
        v = int(y * 32767); pcm[2 * i] = v; pcm[2 * i + 1] = v
    with wave.open(dst, 'wb') as w:
        w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes(pcm.tobytes())
    print('peak before limiter %.2f, wrote %s (%.1fs)' % (peak, dst, m / SR))

if __name__ == '__main__':
    main(*sys.argv[1:4])
