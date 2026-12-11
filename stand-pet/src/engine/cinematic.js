// Optional cinematics (Settings → "Cinematic moments", off by default): a manga VS band when a spar
// starts and a cut-in band when someone uses their ability. The full-width canvas exists only while a
// band is on screen and is removed right after, so with cinematics off this module costs nothing.
import { world, clamp, easeOut, floorUnder } from './core.js'
import { lib } from '../sprites.js'

let cv = null, g = null, band = null, raf = 0
const portraits = new Map()
function portrait(a) {
  let im = portraits.get(a.entry.id)
  if (!im) {
    const vs = a.char.sprites.get('9000_2'), big = a.char.sprites.get('9000_1')
    const s = vs && vs.h >= 120 ? vs : big
    im = new Image(); im.crossOrigin = 'anonymous'
    im.src = s ? lib(`${a.entry.sff}/${s.file}`) : a.entry.portrait ? lib(a.entry.portrait) : ''
    portraits.set(a.entry.id, im)
  }
  return im
}
let tone = null
function tonePattern() {
  if (tone) return tone
  const c = new OffscreenCanvas(6, 6), x = c.getContext('2d')
  x.fillStyle = '#f4efe4'; x.fillRect(0, 0, 6, 6)
  x.fillStyle = 'rgba(20,16,20,0.28)'; x.beginPath(); x.arc(3, 3, 1.1, 0, Math.PI * 2); x.fill()
  return (tone = g.createPattern(c, 'repeat'))
}
function open(b) {
  const f = floorUnder(b.x)
  b.x1 = f.x1; b.x2 = f.x2; b.cy = f.top + (f.y - f.top) * 0.4; b.h = Math.min(200, (f.x2 - f.x1) * 0.15)
  b.start = performance.now()
  // only as tall as the band itself, not the whole screen
  const H = Math.ceil(b.h * (b.kind === 'vs' ? 2.6 : 1.5) + 60)
  if (!cv) { cv = document.createElement('canvas'); cv.className = 'cine'; document.body.appendChild(cv) }
  const DPR = world.DPR, W = b.x2 - b.x1 + 0
  cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR)
  cv.style.width = W + 'px'; cv.style.height = H + 'px'
  b.top = Math.round(b.cy - H / 2)
  cv.style.transform = `translate3d(${b.x1}px,${b.top}px,0)`
  g = cv.getContext('2d'); tone = null
  band = b
  cancelAnimationFrame(raf); raf = requestAnimationFrame(tick)
}
function close() { band = null; if (cv) { cv.remove(); cv = null; g = null } }
function tick() {
  if (!band) return
  const t = performance.now() - band.start
  if (t > band.life) { close(); return }
  g.setTransform(world.DPR, 0, 0, world.DPR, -band.x1 * world.DPR, -band.top * world.DPR)
  g.clearRect(band.x1, band.top, band.x2 - band.x1, 4000)
  if (band.kind === 'vs') drawVs(band, t); else drawCut(band, t)
  raf = requestAnimationFrame(tick)
}
function shape(x1, x2, cy, h, skew, op) {
  const hh = (h / 2) * op
  g.beginPath(); g.moveTo(x1 - 40, cy - hh + skew); g.lineTo(x2 + 40, cy - hh - skew); g.lineTo(x2 + 40, cy + hh - skew); g.lineTo(x1 - 40, cy + hh + skew); g.closePath()
}
function drawVs(b, t) {
  const op = t < 180 ? easeOut(t / 180) : t > b.life - 240 ? easeOut((b.life - t) / 240) : 1
  const w = b.x2 - b.x1, h = b.h
  const rows = [[b.A, b.iA, b.cy - h * 0.58, 1, '#f4efe4'], [b.B, b.iB, b.cy + h * 0.58, -1, '#e8ddc6']]
  for (const [a, img, cy, dir, paper] of rows) {
    g.save()
    shape(b.x1, b.x2, cy, h + 12, 14 * dir, op); g.fillStyle = '#141014'; g.fill()
    shape(b.x1, b.x2, cy, h, 14 * dir, op); g.fillStyle = tonePattern(); g.fill(); g.clip()
    if (img.complete && img.naturalWidth) {
      const ph = h * 1.5, pw = img.naturalWidth * (ph / img.naturalHeight), s = easeOut((t - 60) / 420)
      const px = dir > 0 ? b.x1 + w * 0.12 - (1 - s) * 600 : b.x2 - w * 0.12 - pw + (1 - s) * 600
      g.imageSmoothingEnabled = false
      g.save(); if (dir < 0) { g.translate(px * 2 + pw, 0); g.scale(-1, 1) }
      g.drawImage(img, px, cy - ph * 0.4, pw, ph); g.restore()
    }
    g.font = `700 ${Math.round(h * 0.24)}px Bahnschrift, "Segoe UI", sans-serif`; g.textAlign = dir > 0 ? 'right' : 'left'
    const tx = dir > 0 ? b.x2 - w * 0.1 : b.x1 + w * 0.1
    g.lineWidth = 8; g.lineJoin = 'round'; g.strokeStyle = '#141014'; g.strokeText(a.entry.name.toUpperCase(), tx, cy + h * 0.08)
    g.fillStyle = paper; g.fillText(a.entry.name.toUpperCase(), tx, cy + h * 0.08)
    g.restore()
  }
  const s = t < 300 ? 0 : t < 420 ? 1.6 - easeOut((t - 300) / 120) * 0.6 : 1
  if (s) {
    g.save(); g.translate((b.x1 + b.x2) / 2, b.cy); g.rotate(-0.12); g.scale(s * op, s * op)
    g.font = `900 ${Math.round(h * 0.7)}px Bahnschrift, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'
    g.lineWidth = 14; g.strokeStyle = '#141014'; g.strokeText('VS', 0, 0); g.fillStyle = '#d7261e'; g.fillText('VS', 0, 0)
    g.restore()
  }
}
function drawCut(b, t) {
  const op = t < 160 ? easeOut(t / 160) : t > b.life - 220 ? easeOut((b.life - t) / 220) : 1
  const h = b.h
  g.save()
  shape(b.x1, b.x2, b.cy, h + 14, 20, op); g.fillStyle = '#141014'; g.fill()
  shape(b.x1, b.x2, b.cy, h, 20, op); g.fillStyle = tonePattern(); g.fill(); g.clip()
  const img = b.img
  if (img.complete && img.naturalWidth) {
    const ph = h * 1.35, pw = img.naturalWidth * (ph / img.naturalHeight), s = easeOut((t - 80) / 380)
    g.imageSmoothingEnabled = false
    g.drawImage(img, b.x1 + (b.x2 - b.x1) * 0.08 - (1 - s) * 500, b.cy - ph * 0.42, pw, ph)
  }
  const nx = b.x1 + (b.x2 - b.x1) * 0.52, slam = t < 240 ? 0 : easeOut((t - 240) / 160)
  g.globalAlpha = slam; g.textAlign = 'left'
  g.font = `700 ${Math.round(h * 0.28)}px Bahnschrift, sans-serif`
  const title = b.title.toUpperCase()
  g.lineWidth = 8; g.lineJoin = 'round'; g.strokeStyle = '#141014'; g.strokeText(title, nx, b.cy + h * 0.06)
  g.fillStyle = '#f4efe4'; g.fillText(title, nx, b.cy + h * 0.06)
  g.font = `700 ${Math.round(h * 0.11)}px Bahnschrift, sans-serif`; g.fillStyle = '#141014'
  g.fillText(b.sub.toUpperCase(), nx + 2, b.cy + h * 0.28)
  g.restore()
}

export function cinematicVs(A, B) { if (world.settings.cinematic) open({ kind: 'vs', A, B, iA: portrait(A), iB: portrait(B), life: 1600, x: (A.x + B.x) / 2 }) }
export function cinematicCutin(a, label) {
  if (!world.settings.cinematic) return
  const sn = (a.entry.stand && a.entry.stand.name) || a.entry.standName || ''
  open({ kind: 'cut', a, img: portrait(a), title: sn || label || a.entry.name, sub: label || a.entry.name, life: 1300, x: a.x })
}
export const cinematicOn = () => !!band
