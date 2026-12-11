// Small, local effects. Each effect paints into its own little canvas, sized to the effect and moved with a
// compositor transform, so an effect costs only its own few hundred pixels and the rest of your screen is
// never repainted. There is no full-screen layer in the default experience.
import { Character, Player } from '../sprites.js'
import { world, rnd, pick, clamp, easeOut } from './core.js'

const layer = document.getElementById('fx')
const pool = []
const live = []
let FXC = null // MUGEN common hit sparks
Character.load({ air: 'made_in_mugen/data/fightfx_air.json', sff: 'made_in_mugen/data/fightfx_sff' })
  .then((c) => { FXC = c; for (const a of [0, 1, 2, 3]) c.preload(a) }).catch(() => {})

/**
 * Add an effect. box: half-size of its canvas around (x, y). draw(g, k, f) paints in screen coordinates
 * with k = 0..1 through its life. follow: an actor (or fn) whose position the effect tracks.
 */
export function addFx({ x, y, r = 80, rx = r, ry = r, life = 600, draw, follow = null, step = null, data = {} }) {
  if (live.length >= 40) return null
  const cv = pool.pop() || Object.assign(document.createElement('canvas'), { className: 'fx' })
  const w = Math.ceil(rx * 2), h = Math.ceil(ry * 2)
  const DPR = world.DPR
  if (cv.width !== Math.round(w * DPR) || cv.height !== Math.round(h * DPR)) {
    cv.width = Math.round(w * DPR); cv.height = Math.round(h * DPR)
    cv.style.width = w + 'px'; cv.style.height = h + 'px'
  }
  if (!cv.isConnected) layer.appendChild(cv)
  cv.style.display = ''
  const f = { x, y, rx, ry, life, t: 0, draw, follow, step, cv, g: cv.getContext('2d'), ...data }
  live.push(f)
  world.kick()
  return f
}
export const fxCount = () => live.length

export function stepFx(dt) {
  for (let k = live.length - 1; k >= 0; k--) {
    const f = live[k]
    f.t += dt * 1000
    if (f.step) f.step(f, dt)
    if (f.t >= f.life) { live.splice(k, 1); f.cv.style.display = 'none'; pool.push(f.cv) }
  }
}
export function renderFx() {
  const DPR = world.DPR
  for (const f of live) {
    let x = f.x, y = f.y
    if (f.follow) { const p = typeof f.follow === 'function' ? f.follow() : { x: f.follow.rx, y: f.follow.ry - f.follow.headY * 0.5 }; x = p.x; y = p.y; f.x = x; f.y = y }
    const ox = Math.round(x - f.rx), oy = Math.round(y - f.ry)
    f.cv.style.transform = `translate3d(${ox}px,${oy}px,0)`
    const g = f.g
    g.setTransform(DPR, 0, 0, DPR, -ox * DPR, -oy * DPR)
    g.clearRect(ox, oy, f.rx * 2, f.ry * 2)
    g.imageSmoothingEnabled = false
    f.draw(g, clamp(f.t / f.life, 0, 1), f)
  }
}
export function clearFx() { for (const f of live) { f.cv.style.display = 'none'; pool.push(f.cv) } live.length = 0 }

// ---------------------------------------------------------------- building blocks
export function spark(x, y, anim = 2, s = 1) {
  if (!FXC || !FXC.has(anim)) return
  const p = new Player(FXC, anim, { loop: false })
  addFx({ x, y, r: 90 * s, life: Math.min(900, p.length + 30), step: (f, dt) => p.step(dt * 1000), draw: (g) => p.draw(g, x, y, 1, s) })
}
export function ring(x, y, { r0 = 6, r1 = 120, life = 600, color = '#fff', width = 3, alpha = 0.8, follow = null } = {}) {
  addFx({ x, y, r: r1 + width + 2, life, follow, draw: (g, k, f) => {
    g.globalAlpha = alpha * (1 - k); g.strokeStyle = color; g.lineWidth = width
    g.beginPath(); g.arc(f.x, f.y, r0 + (r1 - r0) * easeOut(k), 0, Math.PI * 2); g.stroke(); g.globalAlpha = 1
  } })
}
export function particles(x, y, { n = 10, life = 900, spread = 60, up = 120, colors = ['#fff'], size = 3, gravity = 260, shape = 'sq', r = 140 } = {}) {
  const ps = Array.from({ length: n }, () => ({ x: rnd(-spread, spread) * 0.3, y: 0, vx: rnd(-spread, spread), vy: -rnd(up * 0.4, up), c: pick(colors), s: size * rnd(0.7, 1.3), r: rnd(0, 6) }))
  addFx({ x, y, r, life, step: (f, dt) => { for (const p of ps) { p.vy += gravity * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.r += dt * 4 } }, draw: (g, k) => {
    g.globalAlpha = 1 - k * k
    for (const p of ps) {
      g.fillStyle = p.c
      if (shape === 'diamond') { g.save(); g.translate(x + p.x, y + p.y); g.rotate(Math.PI / 4); g.fillRect(-p.s / 2, -p.s / 2, p.s, p.s); g.restore() }
      else if (shape === 'petal') { g.beginPath(); g.ellipse(x + p.x, y + p.y, p.s, p.s * 0.55, p.r, 0, Math.PI * 2); g.fill() }
      else g.fillRect(Math.round(x + p.x), Math.round(y + p.y), p.s, p.s)
    }
    g.globalAlpha = 1
  } })
}
export function lines(x, y, { n = 14, r0 = 20, r1 = 70, life = 260, color = '#141014', width = 2 } = {}) {
  const angs = Array.from({ length: n }, () => rnd(0, Math.PI * 2))
  addFx({ x, y, r: r1 + 30, life, draw: (g, k) => {
    g.globalAlpha = 1 - k; g.strokeStyle = color; g.lineWidth = width
    for (const an of angs) {
      const a0 = r0 + k * 30, a1 = r1 + k * 30
      g.beginPath(); g.moveTo(x + Math.cos(an) * a0, y + Math.sin(an) * a0); g.lineTo(x + Math.cos(an) * a1, y + Math.sin(an) * a1); g.stroke()
    }
    g.globalAlpha = 1
  } })
}
export function explosion(x, y, s = 1) {
  addFx({ x, y, r: 90 * s, life: 650, draw: (g, k) => {
    const r = (18 + 52 * easeOut(k * 1.6)) * s
    g.globalAlpha = 1 - k
    g.fillStyle = k < 0.25 ? '#fff6c8' : '#ffb13b'; g.beginPath(); g.arc(x, y, r * (1 - k * 0.5), 0, Math.PI * 2); g.fill()
    g.strokeStyle = '#d7261e'; g.lineWidth = 4 * s; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.stroke()
    g.globalAlpha = 1
  } })
  particles(x, y, { n: 14, colors: ['#3a3236', '#6d6266', '#ffb13b'], spread: 140 * s, up: 260 * s, size: 4, life: 800, r: 170 * s })
  spark(x, y - 6, 3, s)
}
/** A projectile line or beam from a to b drawn over its life. */
export function streak(x1, y1, x2, y2, { life = 300, color = '#fff', width = 2, len = 0.35, alpha = 1 } = {}) {
  const cx = (x1 + x2) / 2, cy = (y1 + y2) / 2
  addFx({ x: cx, y: cy, rx: Math.abs(x2 - x1) / 2 + 20, ry: Math.abs(y2 - y1) / 2 + 20, life, draw: (g, k) => {
    const h = clamp(k * (1 + len), 0, 1), t = clamp(k * (1 + len) - len, 0, 1)
    g.globalAlpha = alpha; g.strokeStyle = color; g.lineWidth = width; g.lineCap = 'round'
    g.beginPath(); g.moveTo(x1 + (x2 - x1) * t, y1 + (y2 - y1) * t); g.lineTo(x1 + (x2 - x1) * h, y1 + (y2 - y1) * h); g.stroke(); g.globalAlpha = 1
  } })
}

// ---------------------------------------------------------------- speech bubbles
const bubbles = new Map() // actor -> { el, until }
const bubbleLayer = document.getElementById('bubbles')
export function say(a, text, ms = 2600) {
  const s = world.settings
  if (!s.bubbles || s.dnd || !text || a.removed) return
  let b = bubbles.get(a)
  if (!b) {
    const el = document.createElement('div'); el.className = 'bubble'
    bubbleLayer.appendChild(el)
    b = { el, until: 0, w: 0 }
    bubbles.set(a, b)
  }
  b.el.textContent = text
  b.w = 0
  b.until = world.t + ms
  b.el.classList.add('on')
  world.kick()
}
export function hush(a) { const b = bubbles.get(a); if (b) { b.el.remove(); bubbles.delete(a) } }
export function bubbleCount() { return bubbles.size }
export function nextBubbleEnd() { let m = Infinity; for (const b of bubbles.values()) m = Math.min(m, b.until - world.t); return m }
const placed = []
export function renderBubbles() {
  placed.length = 0
  for (const [a, b] of bubbles) {
    if (world.t > b.until || a.removed) { b.el.remove(); bubbles.delete(a); continue }
    if (!b.w) { b.w = b.el.offsetWidth; b.h = b.el.offsetHeight || 24 }
    const x = clamp(Math.round(a.rx - b.w / 2), 4, world.W - b.w - 4)
    let y = Math.round(a.ry - a.headY - 30)
    // two people talking side by side: the newer bubble steps up so neither covers the other
    for (let k = 0; k < placed.length; k++) {
      const p = placed[k]
      if (x < p.x + p.w + 4 && p.x < x + b.w + 4 && y < p.y + p.h + 3 && p.y < y + b.h + 3) { y = p.y - b.h - 4; k = -1 }
    }
    placed.push({ x, y, w: b.w, h: b.h })
    if (b.x !== x || b.y !== y) { b.el.style.transform = `translate3d(${x}px,${y}px,0)`; b.x = x; b.y = y }
  }
}
