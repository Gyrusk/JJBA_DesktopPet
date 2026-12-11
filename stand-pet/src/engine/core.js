// Shared world state and small helpers for the desktop layer.
// Everything that moves runs on world.t, a simulation clock in milliseconds. It only advances while the
// layer is running, so pausing, fullscreen apps and the screen lock simply stop time for the pets, and
// tests can fast-forward hours of behaviour without waiting.
import { lib } from '../sprites.js'

export const SIM = 1 / 120                 // simulation step, seconds
export const G = 2600                      // gravity, px/s²
export const WALK = 46                     // walking speed, px/s per unit of scale

export const rnd = (a, b) => a + Math.random() * (b - a)
export const pick = (a) => a[Math.floor(Math.random() * a.length)]
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v)
export const chance = (p) => Math.random() < p
export const easeOut = (x) => 1 - Math.pow(1 - clamp(x, 0, 1), 3)
/** Weighted random choice from [[item, weight], ...]. */
export function weighted(list) {
  let sum = 0
  for (const [, w] of list) if (w > 0) sum += w
  if (sum <= 0) return null
  let r = Math.random() * sum
  for (const [it, w] of list) if (w > 0 && (r -= w) <= 0) return it
  return list[list.length - 1][0]
}

export const world = {
  settings: null,
  pets: [],
  byId: new Map(),
  geometry: null,
  platforms: [],
  actors: [],
  battery: false,
  paused: false,
  away: false,           // the user has been idle for a while
  t: 0,                  // simulation clock, ms
  cursor: { x: -1e5, y: -1e5, t: -1e9 },
  dragging: null,
  kick: () => {},        // wake the frame loop (set by the loop)
  W: 0, H: 0, DPR: 1,
}

// ---------------------------------------------------------------- surfaces
let surfCache = null
export function invalidateSurfaces() { surfCache = null }
/** Floors (each monitor's work area, so the taskbar is the ground) and window tops. */
export function surfaces() {
  if (surfCache) return surfCache
  const g = world.geometry
  const s = g.floors.map((f, k) => ({ id: 'floor' + k, x1: f.x1, x2: f.x2, y: f.y, floor: true }))
  surfCache = world.settings.windowPlatforms ? s.concat(world.platforms) : s
  return surfCache
}
export function surfaceAt(id, x, slack = 6) {
  for (const s of surfaces()) if (s.id === id && x >= s.x1 - slack && x <= s.x2 + slack) return s
  return null
}
export function floorUnder(x) {
  const fl = world.geometry.floors
  for (const f of fl) if (x >= f.x1 && x <= f.x2) return f
  let best = fl[0], bd = Infinity
  for (const f of fl) { const d = Math.abs((f.x1 + f.x2) / 2 - x); if (d < bd) { bd = d; best = f } }
  return best
}
export function groundBelow(x, y) {
  let best = null
  for (const s of surfaces()) if (x >= s.x1 && x <= s.x2 && s.y >= y - 1 && (best == null || s.y < best)) best = s.y
  return best
}
export const worldLeft = () => { let v = Infinity; for (const f of world.geometry.floors) v = Math.min(v, f.x1); return v }
export const worldRight = () => { let v = -Infinity; for (const f of world.geometry.floors) v = Math.max(v, f.x2); return v }

// ---------------------------------------------------------------- timers on the simulation clock
const timers = []
export function after(ms, fn) { timers.push({ at: world.t + ms, fn }); return timers[timers.length - 1] }
export function cancel(tm) { const k = timers.indexOf(tm); if (k >= 0) timers.splice(k, 1) }
export const wait = (ms) => new Promise((r) => after(ms, r))
export function runTimers() {
  for (let k = 0; k < timers.length; k++) {
    if (world.t >= timers[k].at) { const f = timers[k].fn; timers.splice(k--, 1); try { f() } catch (e) { console.warn('timer', e) } }
  }
}
export function nextTimer() { let m = Infinity; for (const tm of timers) m = Math.min(m, tm.at - world.t); return m }

// ---------------------------------------------------------------- sound
// Quiet by default: few voices at once, per-character volume and mute, nothing in do-not-disturb.
const playing = new Set()
export function play(url, vol = 1, who = null) {
  const s = world.settings
  if (!url || s.muted || s.dnd || world.silent) return null
  if (who && (who.cfg.muted || who.cfg.volume === 0)) return null
  if (playing.size >= 3) return null
  const a = new Audio(url)
  a.volume = clamp(s.volume * vol * (who ? who.cfg.volume ?? 1 : 1), 0, 1)
  a.play().catch(() => {})
  playing.add(a)
  a.onended = a.onerror = () => playing.delete(a)
  return a
}
const HIT = [0, 1, 2, 3, 4].map((i) => lib(`made_in_mugen/data/common_snd/5_${i}.wav`))
let lastHit = -1e9
export function hitSound(vol = 0.35) { if (world.t - lastHit > 70) { lastHit = world.t; play(pick(HIT), vol) } }
