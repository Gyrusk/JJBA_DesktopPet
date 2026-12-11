// Frame pacing.
//
// Moving (someone walks, falls, is dragged, an effect plays): requestAnimationFrame, painting whenever
// the compositor asks for a frame, up to the display's refresh rate (or 60 / 30 if you cap it, 60 on
// battery). Positions are interpolated to each frame's real timestamp, so motion stays correct even when
// Windows varies the frame cadence (dynamic refresh rate, VRR): measured on a 200 Hz laptop, even a bare
// rAF loop in an empty Chromium window gets intervals anywhere from 5 to 21 ms. Nothing here waits on
// I/O, captures the screen or allocates per frame, so the loop itself adds no hitches.
// Still (everyone idle, sitting, asleep): no frame loop at all. The loop sleeps on a timer until the next
// moment something changes on its own (the next animation frame, the next decision, a bubble expiring)
// and paints just that. Input and events wake it at once.
import { world, SIM, runTimers, nextTimer } from './core.js'

export function createLoop({ step, render, lively, nextChange }) {
  let period = 1000 / Math.max(30, world.geometry.hz || 60)
  let base = 0, last = -1, acc = 0, rafOn = false, sleepTimer = 0, running = true
  const deltas = new Float32Array(64); let dk = 0, dn = 0
  const perf = { frames: new Float64Array(4096), work: new Float32Array(4096), n: 0, paints: 0, steps: 0, maxWork: 0 }

  function capFps() {
    const cap = world.settings.fpsCap
    return cap === '30' ? 30 : cap === '60' || world.batterySaving ? 60 : 1000
  }
  let lastPresent = -1e9
  function learnPeriod(d) {
    if (d < 3 || d > 40) return
    deltas[dk] = d; dk = (dk + 1) & 63; dn = Math.min(64, dn + 1)
    if (dn >= 16 && (dk & 15) === 0) {
      const s = Array.from(deltas.subarray(0, dn)).sort((a, b) => a - b)
      const m = s[dn >> 2] // lower quartile: the true vsync interval, not the skipped ones
      if (m > 3) period = m
    }
  }
  function advance(now) {
    if (last < 0) last = now
    let dt = Math.min(1, (now - last) / 1000)
    last = now
    acc += dt
    let n = 0
    while (acc >= SIM && n < 240) { world.t += SIM * 1000; runTimers(); step(SIM); acc -= SIM; n++ }
    if (n === 240) acc = 0
    perf.steps += n
  }
  function present(now) {
    const p = render(acc / SIM)
    perf.paints += p
    perf.frames[perf.n & 4095] = performance.timeOrigin + now; perf.n++
  }
  function frame(now) {
    rafOn = false
    if (!running) return
    if (last >= 0) learnPeriod(now - prevRaf)
    prevRaf = now
    // capped: skip a frame only if painting it would exceed the cap (with half a vsync of slack)
    if (now - lastPresent < 1000 / capFps() - period / 2 && lively()) { rafOn = true; requestAnimationFrame(frame); return }
    lastPresent = now
    const t0 = performance.now()
    advance(now)
    present(now)
    const work = performance.now() - t0
    perf.work[perf.n & 4095] = work
    if (work > perf.maxWork) perf.maxWork = work
    schedule()
  }
  let prevRaf = 0
  function schedule() {
    if (!running) return
    if (lively()) { if (!rafOn) { rafOn = true; requestAnimationFrame(frame) } return }
    // nothing moves: sleep until the next change (at most 2 s, so time keeps moving)
    const wait = Math.max(0, Math.min(2000, nextChange(), nextTimer()))
    clearTimeout(sleepTimer)
    if (wait <= period * 1.5) { if (!rafOn) { rafOn = true; requestAnimationFrame(frame) } return }
    sleepTimer = setTimeout(() => { if (!rafOn) { rafOn = true; requestAnimationFrame(frame) } }, wait - period)
  }
  function kick() { clearTimeout(sleepTimer); if (running && !rafOn) { rafOn = true; requestAnimationFrame(frame) } }
  world.kick = kick
  return {
    start() { running = true; last = -1; acc = 0; base = performance.now(); kick() },
    stop() { running = false; clearTimeout(sleepTimer) },
    kick,
    perf,
    get hz() { return 1000 / period },
    get cap() { return Math.min(capFps(), Math.round(1000 / period)) },
    /** Our own JS time per painted frame (simulation + painting), ms: p50 / p99 / max. */
    workStats() { const n = Math.min(perf.n, 4096), a = Array.from(perf.work.subarray(0, n)).sort((x, y) => x - y); return n ? { p50: +a[n >> 1].toFixed(2), p99: +a[Math.floor(n * 0.99)].toFixed(2), max: +a[n - 1].toFixed(2) } : null },
    /** For tests: run the simulation fast without painting. */
    simulate(seconds) {
      const n = Math.round(seconds / SIM)
      for (let k = 0; k < n; k++) { world.t += SIM * 1000; runTimers(); step(SIM) }
    },
    take() { const n = Math.min(perf.n, 4096), out = []; for (let k = perf.n - n; k < perf.n; k++) out.push(Math.round(perf.frames[k & 4095] * 10) / 10); return out },
  }
}
