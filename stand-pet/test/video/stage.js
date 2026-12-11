// The showcase video's director. Injected into pet.html?video by record.js: it draws a desktop behind the
// real engine (wallpaper, windows, taskbar), a cursor and manga captions in front of it, and drives the
// engine's own functions scene by scene. Every frame is a pure function of the frame number: the engine's
// clock only moves when tick() says so.
(() => {
const V = window.__video
const W = 1920, H = 1080, FPS = 30, FLOOR = 1032
const INK = '#141014', PAPER = '#f4efe4', PAPER2 = '#ebe4d4', RED = '#d7261e', GOLD = '#e9c86a'
const EN = (w, px) => `${w} ${px}px Bahnschrift, "Segoe UI", sans-serif`
const JP = (px) => `700 ${px}px "Yu Mincho", "YuMincho", serif`
const lib = (p) => 'lib://a/' + p.split('/').map(encodeURIComponent).join('/')
const loadImg = (src) => { const i = new Image(); i.crossOrigin = 'anonymous'; i.src = src; return i }
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x))
const ease = (x) => { x = clamp(x); return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2 }
const out3 = (x) => 1 - Math.pow(1 - clamp(x), 3)

// ---------------------------------------------------------------- layers
const mk = (id, z) => { const c = document.createElement('canvas'); c.id = id; c.width = W; c.height = H; Object.assign(c.style, { position: 'absolute', left: 0, top: 0, width: W + 'px', height: H + 'px', zIndex: z }); document.body.append(c); return c }
const desk = mk('desk', -1), cards = mk('cards', 50)
const dg = desk.getContext('2d'), cg = cards.getContext('2d')
V.desk = desk

const WALLS = {
  cairo: { img: loadImg(lib('made_in_mugen/stages/Cairo_sff/combined.png')), fx: 0.5 },
  coliseum: { img: loadImg(lib('made_in_mugen/stages/The Coliseum_sff/combined.png')), fx: 0.5 },
  morioh: { img: loadImg(lib('made_in_mugen/stages/Morioh_sff/combined.png')), fx: 0.45 },
  cape: { img: loadImg(lib('made_in_mugen/stages/Cape Canaveral_sff/combined.png')), fx: 0.5 },
}
let wall = 'cairo'
let panelImg = null

// ---------------------------------------------------------------- desktop: windows + taskbar
let wins = []
function win(o) { const w = { alpha: 1, lines: [], typed: '', ...o }; wins.push(w); return w }
function syncPlatforms() {
  V.setPlatforms(wins.filter((w) => w.alpha > 0.5 && w.solid !== false).map((w) => ({ id: 'win-' + w.id, x1: w.x, x2: w.x + w.w, y: w.y })))
}
function drawWall(t) {
  const { img, fx } = WALLS[wall]
  dg.fillStyle = INK; dg.fillRect(0, 0, W, H)
  if (img.complete && img.naturalWidth) {
    const s = Math.max(W / img.naturalWidth, H / img.naturalHeight), w = img.naturalWidth * s, h = img.naturalHeight * s
    dg.imageSmoothingEnabled = true
    dg.drawImage(img, (W - w) * fx, H - h, w, h)
  }
}
function drawWin(w, t) {
  if (w.alpha <= 0) return
  const g = dg
  g.save(); g.globalAlpha = w.alpha
  g.fillStyle = 'rgba(20,16,20,0.55)'; g.fillRect(w.x + 10, w.y + 10, w.w, w.h)           // hard offset shadow
  g.fillStyle = PAPER; g.fillRect(w.x, w.y, w.w, w.h)
  g.fillStyle = INK; g.fillRect(w.x, w.y, w.w, 36)
  g.lineWidth = 3; g.strokeStyle = INK; g.strokeRect(w.x + 1.5, w.y + 1.5, w.w - 3, w.h - 3)
  g.fillStyle = PAPER; g.font = EN(600, 17); g.fontStretch = 'condensed'; g.textBaseline = 'middle'
  g.fillText(w.title, w.x + 14, w.y + 18)
  // caption buttons
  const bx = w.x + w.w - 30
  g.strokeStyle = PAPER; g.lineWidth = 2
  g.beginPath(); g.moveTo(bx - 7, w.y + 11); g.lineTo(bx + 7, w.y + 25); g.moveTo(bx + 7, w.y + 11); g.lineTo(bx - 7, w.y + 25); g.stroke()
  g.strokeRect(bx - 41, w.y + 12, 13, 12)
  g.beginPath(); g.moveTo(bx - 78, w.y + 19); g.lineTo(bx - 64, w.y + 19); g.stroke()
  if (w.hot) { g.fillStyle = RED; g.fillRect(bx - 18, w.y + 3, 36, 30); g.strokeStyle = PAPER; g.beginPath(); g.moveTo(bx - 7, w.y + 11); g.lineTo(bx + 7, w.y + 25); g.moveTo(bx + 7, w.y + 11); g.lineTo(bx - 7, w.y + 25); g.stroke() }
  // body
  g.fillStyle = INK; g.font = '20px Consolas, "Cascadia Mono", monospace'; g.textBaseline = 'alphabetic'
  let y = w.y + 76
  for (const l of w.lines) { g.globalAlpha = w.alpha * 0.8; g.fillText(l, w.x + 22, y); y += 32 }
  g.globalAlpha = w.alpha
  if (w.typed) {
    const max = Math.floor((w.w - 44) / 11)
    const rows = []; for (let k = 0; k < w.typed.length; k += max) rows.push(w.typed.slice(k, k + max))
    for (const r of rows.slice(-4)) { g.fillStyle = RED; g.fillText(r, w.x + 22, y); y += 32 }
  }
  if (w.caret !== false && w.lines && Math.floor(t * 2) % 2 === 0) { g.fillStyle = INK; g.fillRect(w.x + 22 + ((w.typed.length % Math.floor((w.w - 44) / 11)) * 11), y - 54 + (w.typed ? 0 : 22), 2, 24) }
  if (w.progress != null) {
    const p = (w.progress(t)) % 1
    g.fillStyle = PAPER2; g.fillRect(w.x + 22, w.y + w.h - 40, w.w - 44, 8)
    g.fillStyle = RED; g.fillRect(w.x + 22, w.y + w.h - 40, (w.w - 44) * p, 8)
  }
  g.restore()
}
function clockText(t) {
  const s = 21 * 3600 + 47 * 60 + 12 + Math.floor(t)
  const p = (n) => String(n).padStart(2, '0')
  return `${p(Math.floor(s / 3600) % 24)}:${p(Math.floor(s / 60) % 60)}:${p(s % 60)}`
}
function drawTaskbar(t) {
  const g = dg
  g.fillStyle = 'rgba(20,16,20,0.94)'; g.fillRect(0, FLOOR, W, H - FLOOR)
  g.fillStyle = 'rgba(244,239,228,0.10)'; g.fillRect(0, FLOOR, W, 1)
  const icons = [PAPER, RED, GOLD, '#8a8f98', PAPER2, '#5b6b8c']
  const x0 = W / 2 - (icons.length * 44) / 2
  icons.forEach((c, k) => { g.fillStyle = c; g.globalAlpha = 0.9; g.fillRect(x0 + k * 44 + 8, FLOOR + 10, 28, 28); g.globalAlpha = 1 })
  g.fillStyle = 'rgba(244,239,228,0.85)'; g.fillRect(x0 + 2 * 44 + 18, FLOOR + 43, 8, 3) // running indicator
  g.fillStyle = PAPER; g.font = EN(500, 16); g.fontStretch = 'normal'; g.textAlign = 'right'; g.textBaseline = 'middle'
  g.fillText(clockText(t), W - 22, FLOOR + 24); g.textAlign = 'left'
}

// ---------------------------------------------------------------- cursor
let cursorPath = []   // [t, x, y, down]
let cursorOn = false
function cursorAt(t) {
  if (!cursorPath.length) return null
  let k = 0; while (k < cursorPath.length - 1 && cursorPath[k + 1][0] <= t) k++
  const a = cursorPath[k], b = cursorPath[k + 1]
  if (!b || t <= a[0]) return { x: a[1], y: a[2], down: a[3] }
  const u = ease((t - a[0]) / (b[0] - a[0]))
  return { x: a[1] + (b[1] - a[1]) * u, y: a[2] + (b[2] - a[2]) * u, down: a[3] }
}
const clicks = []
function drawCursor(t) {
  for (const c of clicks) {
    const k = (t - c.t) / 0.35
    if (k < 0 || k > 1) continue
    cg.strokeStyle = RED; cg.globalAlpha = 1 - k; cg.lineWidth = 4
    cg.beginPath(); cg.arc(c.x, c.y, 10 + 34 * out3(k), 0, Math.PI * 2); cg.stroke(); cg.globalAlpha = 1
  }
  if (!cursorOn) return
  const p = cursorAt(t); if (!p) return
  cg.save(); cg.translate(p.x, p.y); const s = p.down ? 1.25 : 1.4; cg.scale(s, s)
  cg.beginPath(); [[0, 0], [0, 25], [6, 19], [11, 30], [15, 28], [10, 18], [18, 18]].forEach(([x, y], i) => (i ? cg.lineTo(x, y) : cg.moveTo(x, y))); cg.closePath()
  cg.fillStyle = '#fff'; cg.fill(); cg.lineWidth = 1.6; cg.strokeStyle = INK; cg.stroke()
  cg.restore()
}

// ---------------------------------------------------------------- manga type
function tone(g, x, y, w, h, color = 'rgba(20,16,20,0.16)', step = 9, r = 1.6) {
  g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); g.fillStyle = color
  for (let yy = y; yy < y + h + step; yy += step) for (let xx = x + ((yy / step) % 2 ? step / 2 : 0); xx < x + w + step; xx += step) { g.beginPath(); g.arc(xx, yy, r, 0, Math.PI * 2); g.fill() }
  g.restore()
}
function wrap(g, text, maxW) {
  const words = text.split(' '), lines = []; let cur = ''
  for (const w of words) { const t = cur ? cur + ' ' + w : w; if (g.measureText(t).width > maxW && cur) { lines.push(cur); cur = w } else cur = t }
  if (cur) lines.push(cur)
  return lines
}
// caption: JP tag, condensed title, one-line sub. Slides in, holds, slides out.
function caption(t, c) {
  const k = (t - c.t0), e = c.t1 - t
  if (k < 0 || e < 0) return
  const a = Math.min(clamp(k / 0.25), clamp(e / 0.2))
  const dx = (1 - out3(k / 0.3)) * -60 + (e < 0.2 ? (1 - e / 0.2) * -30 : 0)
  const g = cg, x = (c.x ?? 64) + dx, y = c.y ?? 60
  g.save(); g.globalAlpha = a
  g.font = EN(700, c.size || 54); g.fontStretch = 'condensed'
  const lines = wrap(g, c.en, c.maxW || 860)
  const tw = Math.max(...lines.map((l) => g.measureText(l).width))
  g.font = EN(500, 24); g.fontStretch = 'normal'
  const sw = c.sub ? g.measureText(c.sub).width : 0
  const lh = (c.size || 54) * 1.02
  const bw = Math.max(tw, sw) + 56, bh = 30 + lines.length * lh + (c.sub ? 44 : 6)
  g.fillStyle = INK; g.fillRect(x + 8, y + 8, bw, bh)
  g.fillStyle = PAPER; g.fillRect(x, y, bw, bh)
  tone(g, x, y, bw, bh, 'rgba(20,16,20,0.07)', 8, 1.3)
  g.lineWidth = 4; g.strokeStyle = INK; g.strokeRect(x, y, bw, bh)
  g.fillStyle = RED; g.fillRect(x, y, 10, bh)
  g.fillStyle = INK; g.textBaseline = 'top'
  g.font = EN(700, c.size || 54); g.fontStretch = 'condensed'
  lines.forEach((l, i) => g.fillText(l, x + 30, y + 22 + i * lh))
  if (c.sub) { g.font = EN(500, 24); g.fontStretch = 'normal'; g.fillStyle = '#3a3238'; g.fillText(c.sub, x + 30, y + 28 + lines.length * lh) }
  if (c.jp) {
    g.font = JP(30); const jw = g.measureText(c.jp).width + 28
    g.fillStyle = RED; g.fillRect(x + bw - jw + 14, y - 32, jw, 46)
    g.lineWidth = 3; g.strokeStyle = INK; g.strokeRect(x + bw - jw + 14, y - 32, jw, 46)
    g.fillStyle = PAPER; g.textBaseline = 'middle'; g.fillText(c.jp, x + bw - jw + 28, y - 8)
  }
  g.restore()
}
// the title band (hook + end card)
function titleBand(t, t0, t1, { sub, url } = {}) {
  const k = t - t0, e = t1 - t
  if (k < 0 || e < 0) return
  const g = cg
  const open = out3(k / 0.35) * clamp(e / 0.25)
  const cy = 300, h = (url ? 330 : 280) * open
  g.save()
  g.translate(0, cy); g.transform(1, -0.035, 0, 1, 0, 0)
  g.fillStyle = INK; g.fillRect(0, -h / 2 + 12, W, h)
  g.fillStyle = PAPER; g.fillRect(0, -h / 2, W, h - 12)
  tone(g, 0, -h / 2, W, h - 12, 'rgba(20,16,20,0.08)', 9, 1.5)
  g.fillStyle = RED; g.fillRect(0, -h / 2, W, 8)
  if (open > 0.6) {
    const a = clamp((open - 0.6) / 0.4)
    const slam = 1 + (1 - out3((k - 0.2) / 0.25)) * 0.35
    g.globalAlpha = a
    g.save(); g.translate(W / 2, -18 - (url ? 22 : 0)); g.scale(slam, slam)
    g.font = EN(700, 170); g.fontStretch = 'condensed'; g.textAlign = 'center'; g.textBaseline = 'middle'
    g.fillStyle = INK; g.fillText('STAND PET', 0, 0)
    g.font = JP(56); const jw = g.measureText('スタンド').width + 36
    g.fillStyle = RED; g.save(); g.rotate(-0.06); g.fillRect(-470 - jw / 2, -118, jw, 76)
    g.fillStyle = PAPER; g.fillText('スタンド', -470, -80); g.restore()
    g.restore()
    if (k > 0.55) {
      g.globalAlpha = a * clamp((k - 0.55) / 0.3)
      g.font = EN(500, 34); g.fontStretch = 'normal'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#3a3238'
      g.fillText(sub || 'A Stand user who lives on your desktop.', W / 2, 78 - (url ? 26 : 0))
      if (url) { g.font = EN(700, 50); g.fontStretch = 'condensed'; g.fillStyle = RED; g.fillText(url, W / 2, 132) }
    }
  }
  g.restore()
}
// ink wipe between scenes, fully covering at time b
function wipe(t, b) {
  const k = (t - (b - 0.3)) / 0.6
  if (k <= 0 || k >= 1) return
  const g = cg, skew = 260
  const lead = -skew + (W + 2 * skew) * out3(k * 2 > 1 ? 1 : k * 2), tail = k < 0.5 ? -skew - 10 : -skew + (W + 2 * skew) * ease((k - 0.5) * 2)
  g.save()
  g.fillStyle = INK
  g.beginPath(); g.moveTo(tail, 0); g.lineTo(lead + skew, 0); g.lineTo(lead, H); g.lineTo(tail - skew, H); g.closePath(); g.fill()
  g.fillStyle = RED
  g.beginPath(); g.moveTo(lead + skew, 0); g.lineTo(lead + skew + 18, 0); g.lineTo(lead + 18, H); g.lineTo(lead, H); g.closePath(); g.fill()
  g.restore()
}

// ---------------------------------------------------------------- full-screen cards
function paperPage(g) { g.fillStyle = PAPER; g.fillRect(0, 0, W, H); tone(g, 0, 0, W, H, 'rgba(20,16,20,0.09)', 10, 1.6) }
function panelScene(t, t0) {
  const k = t - t0, g = cg
  paperPage(g)
  // the big faint ghost word
  g.save(); g.globalAlpha = 0.07; g.font = JP(330); g.fillStyle = INK; g.textBaseline = 'alphabetic'; g.fillText('スタンド', -20, H - 40); g.restore()
  const s = 1.0, pw = 1120 * s, ph = 740 * s
  const px = 736 + (1 - out3(k / 0.5)) * 900, py = 196
  g.fillStyle = INK; g.fillRect(px + 14, py + 14, pw, ph)
  if (panelImg && panelImg.complete) g.drawImage(panelImg, px, py, pw, ph)
  g.lineWidth = 6; g.strokeStyle = INK; g.strokeRect(px - 3, py - 3, pw + 6, ph + 6)
  const subs = [
    [0, 3.5, '登場人物', 'THE PANEL IS A MANGA PAGE', '106 characters. Click one to make them your main.'],
    [3.5, 8.0, '矢', 'PIERCE WITH THE ARROW', 'Someone new awakens. The unmet come first.'],
    [8.0, 11.0, '舞台', '83 STAGES, ONE-CLICK WALLPAPER', 'Backdrops straight from the packs.'],
    [11.0, 14.01, '設定', 'TUNED FOR YOUR DISPLAY', 'Frame cap, fullscreen hiding, start with Windows.'],
  ]
  for (const [a, b, jp, en, sub] of subs) if (k >= a && k < b) {
    const kk = k - a, e = b - k
    const al = Math.min(clamp(kk / 0.25), clamp(e / 0.2)), dy = (1 - out3(kk / 0.35)) * 40
    g.save(); g.globalAlpha = al
    g.font = JP(64); g.fillStyle = RED; g.textBaseline = 'top'
    const jw = g.measureText(jp).width + 40
    g.fillRect(64, 250 + dy, jw, 92); g.lineWidth = 4; g.strokeStyle = INK; g.strokeRect(64, 250 + dy, jw, 92)
    g.fillStyle = PAPER; g.fillText(jp, 84, 262 + dy)
    g.font = EN(700, 76); g.fontStretch = 'condensed'; g.fillStyle = INK
    const lines = wrap(g, en, 600)
    lines.forEach((l, i) => g.fillText(l, 64, 380 + dy + i * 80))
    g.font = EN(500, 27); g.fontStretch = 'normal'; g.fillStyle = '#3a3238'
    wrap(g, sub, 600).forEach((l, i) => g.fillText(l, 64, 400 + dy + lines.length * 80 + i * 36))
    g.restore()
  }
}
function numbersScene(t, t0) {
  const k = t - t0, g = cg
  g.fillStyle = INK; g.fillRect(0, 0, W, H)
  tone(g, 0, 0, W, H, 'rgba(244,239,228,0.05)', 10, 1.6)
  const rows = [['106', 'CHARACTERS · 84 WITH THEIR OWN VOICE LINES', GOLD], ['52', 'STANDS: SUMMON, RUSH, SUPER', RED], ['120 Hz', 'FIXED-STEP PHYSICS, SMOOTH AT ANY REFRESH RATE', GOLD], ['~6 %', 'OF ONE CPU CORE WHILE THEY IDLE', RED]]
  rows.forEach(([n, label, col], i) => {
    const kk = k - 0.5 - i * 1.0
    if (kk < 0) return
    const y = 150 + i * 205, slam = 1 + (1 - out3(kk / 0.18)) * 0.6
    g.save(); g.globalAlpha = clamp(kk / 0.08)
    g.translate(560, y + 80); g.scale(slam, slam)
    g.font = EN(700, 170); g.fontStretch = 'condensed'; g.textAlign = 'right'; g.textBaseline = 'middle'; g.fillStyle = col
    g.fillText(n, 0, 0)
    g.restore()
    g.save(); g.globalAlpha = clamp((kk - 0.1) / 0.2)
    g.fillStyle = PAPER; g.fillRect(610, y + 74, 14, 14)
    g.font = EN(600, 48); g.fontStretch = 'condensed'; g.textBaseline = 'middle'; g.fillStyle = PAPER
    g.fillText(label, 650, y + 82)
    g.restore()
  })
}

// ---------------------------------------------------------------- engine helpers
const A = (id) => V.actors.find((a) => a.entry.id === id)
const ID = { jotaro: 'made_in_mugen/jotaro', dio: 'made_in_mugen/dio', giorno: 'made_in_mugen/giorno', josuke: 'made_in_mugen/josuke', boss: 'made_in_mugen/diavolo', kira: 'made_in_mugen/kira', pucci: 'made_in_mugen/pucci' }
function clear() { for (const a of [...V.actors]) V.remove(a); V.main = null }
async function place(id, x, { main = false, facing = 1 } = {}) {
  const a = await V.spawn(id)
  a.alpha = 1; a.teleport(x, FLOOR); a.state = 'idle'; a.surf = { id: 'floor0', x1: 0 }; a.facing = facing
  a.anim('idle'); a.nextThink = 1e15
  if (main) { a.isMain = true; V.main = a }
  return a
}
function walk(a, x) { a.target = x; a.state = 'walk'; a.facing = Math.sign(x - a.x) || 1; a.anim('walk') || a.anim('idle'); a.nextThink = 1e15 }
const synth = (kind, vol = 1) => V.log.push({ t: V.t, synth: kind, vol })

// ---------------------------------------------------------------- the storyboard
// scene boundaries (s) are wipes; every cut sits on the 120 BPM grid (0.5 s)
const CAPS = [
  { t0: 4.6, t1: 8.4, jp: '召喚', en: 'DOUBLE-CLICK: THEIR STAND APPEARS', sub: 'Star Platinum, right next to Jotaro.' },
  { t0: 8.6, t1: 12.4, jp: '連打', en: 'TYPE FAST AND THEY RUSH WITH YOU', sub: 'ORA ORA ORA, at your typing speed.' },
  { t0: 12.6, t1: 18.3, jp: '投げ', en: 'GRAB THEM. THROW THEM.', sub: 'Walls bounce. Hard landings knock them down.' },
  { t0: 18.6, t1: 26.3, jp: '窓', en: 'YOUR WINDOWS ARE PLATFORMS', sub: 'They hop on, ride along, and fall when you close it.' },
  { t0: 26.7, t1: 30.3, jp: '仲間', en: 'BRING A PARTY OF THREE', sub: 'Companions wander the desktop with your main.' },
  { t0: 30.8, t1: 34.0, jp: '宿敵', en: 'RIVALS SHOW UP', sub: 'Jotaro vs DIO. Josuke vs Kira. Giorno vs Diavolo.', y: 40 },
  { t0: 47.2, t1: 54.3, jp: '時よ止まれ', en: 'TIME STOP, ON YOUR ACTUAL DESKTOP', sub: 'The screen freezes. Everyone else stops mid-step.' },
  { t0: 54.7, t1: 58.3, jp: 'キング・クリムゾン', en: 'KING CRIMSON ERASES TIME', sub: 'The skipped seconds never happened.' },
  { t0: 58.7, t1: 63.3, jp: 'バイツァ・ダスト', en: 'BITES THE DUST: EVERYONE REWINDS', sub: 'Five seconds of history, played backwards.' },
  { t0: 63.7, t1: 69.3, jp: 'メイド・イン・ヘブン', en: 'MADE IN HEAVEN: TIME ACCELERATES', sub: 'Day, night, day. Everyone at triple speed.' },
  { t0: 69.7, t1: 72.4, jp: '必殺', en: 'EVERY STAND HAS A SUPER', sub: '52 Stands wired up from the sprite packs.' },
]
const WIPES = [30.5, 47.0, 54.5, 58.5, 63.5, 69.5, 72.5, 86.5, 91.5]
const END = 97.5

let held = null, rider = null, mode = 'desk'
const ev = []
const at = (t, fn) => ev.push({ t, fn })

// 0  hook: Jotaro drops onto the taskbar
at(0, async () => {
  wall = 'cairo'; wins = []
  win({ id: 'notes', x: 1180, y: 560, w: 560, h: 330, title: 'notes.txt', lines: ['- finish part 5', '- reread steel ball run', '- buy a hat'] })
  syncPlatforms()
  await V.setMain(ID.jotaro); V.main.teleport(700, -60); V.main.vy = 300
})
at(1.5, () => synth('stamp'))
// summon
at(4.5, () => { cursorOn = true; cursorPath = [[4.5, 1500, 260, 0], [5.4, 712, 905, 0], [5.6, 712, 905, 1], [5.66, 712, 905, 0], [5.74, 712, 905, 1], [5.8, 712, 905, 0], [6.6, 900, 760, 0]] })
at(5.6, () => { clicks.push({ t: 5.6, x: 712, y: 905 }); synth('click') })
at(5.74, () => { clicks.push({ t: 5.74, x: 712, y: 905 }); synth('click'); V.summon(V.main) })
// typing rush
at(8.4, () => { cursorPath = [[8.4, 900, 760, 0], [9.0, 1400, 700, 0]] })
const TYPE = 'oraoraoraoraoraoraoraoraoraoraoraoraoraoraoraoraoraora'
for (let k = 0; k < 44; k++) at(8.7 + k / 16, () => { wins[0].typed = TYPE.slice(0, k + 1); if (k % 2 === 0) synth('key', 0.5) })
at(9.3, () => { V.main.facing = 1; V.rush(V.main) })
at(10.9, () => V.rush(V.main))
// grab and throw
at(12.5, () => { cursorPath = [[12.5, 1400, 700, 0], [12.95, 705, 930, 0], [13.0, 705, 930, 1], [13.75, 930, 470, 1], [13.92, 620, 420, 1], [13.95, 620, 420, 0], [15.0, 700, 300, 0]] })
at(13.0, () => {
  const a = V.main; held = { a, dx: 0, dy: -102 }
  a.state = 'held'; a.surf = null; if (a.stand) a.stand.phase = 'leave'
  a.anim('airHit') || a.anim('hit') || a.anim('fall'); a.say('hurt', 0.8); synth('click')
})
at(13.95, () => {
  const a = held.a; held = null
  a.px = a.x; a.py = a.y; a.state = 'air'; a.surf = null; a.vx = -2700; a.vy = -420; a.tumble = true
  a.anim('fall') || a.anim('airHit'); V.sfx('ドォン', a.x, a.y - 60, { size: 40, life: 600, fill: '#f4efe4' })
})
// window platforms
let jumped = false
at(18.4, () => { cursorPath = [[18.4, 700, 300, 0]] })
const tryJump = () => { if (!jumped && V.main.state === 'idle') { jumped = true; const w = wins[0]; V.jump(V.main, { id: 'win-notes', x1: w.x, x2: w.x + w.w, y: w.y }); V.main.vx = (w.x + 200 - V.main.x) / ((Math.sqrt(2 * 2600 * (V.main.y - w.y + 90)) / 2600) + Math.sqrt(2 * 90 / 2600)) } }
for (let k = 0; k < 20; k++) at(18.6 + k * 0.1, tryJump)
at(20.3, () => { cursorPath = [[20.3, 700, 300, 0], [20.9, 1330, 578, 0], [21.0, 1330, 578, 1], [22.6, 770, 578, 1], [22.7, 770, 578, 0], [23.3, 1094, 578, 0], [23.75, 1094, 578, 0], [23.8, 1094, 578, 1], [23.86, 1094, 578, 0], [24.6, 1300, 380, 0]] })
at(21.0, () => { synth('click'); rider = { x0: 1180, x1: 620, t0: 21.0, t1: 22.6 } })
at(23.3, () => { wins[0].hot = true })
at(23.8, () => { clicks.push({ t: 23.8, x: 1094, y: 578 }); synth('click'); wins[0].alpha = 0; syncPlatforms() })
// party
at(26.5, async () => {
  cursorOn = false
  wins = []; syncPlatforms()
  V.set({ party: [ID.giorno, ID.josuke] }); await V.syncParty()
  const g = A(ID.giorno), j = A(ID.josuke)
  g.teleport(1240, -80); j.teleport(1560, -260)
  for (const a of [g, j]) { a.vx = 0; a.nextThink = 1e15 }
})
at(28.4, () => { const g = A(ID.giorno); if (g && g.state === 'idle') walk(g, 1020) })
at(28.9, () => { const j = A(ID.josuke); if (j) j.act('taunt', 'taunt') })
// rivals
at(30.5, async () => { clear(); V.set({ party: [] }); await place(ID.jotaro, 700, { main: true }) })
at(30.9, () => { V.fight(ID.dio, { winner: 'A' }) })
// time stop
at(47.0, async () => {
  clear(); wall = 'cairo'
  win({ id: 'player', x: 1260, y: 120, w: 520, h: 210, title: 'now playing', lines: ['sono chi no sadame.flac'], caret: false, solid: false, progress: (t) => 0.18 + (t - 47) * 0.04 })
  const m = await place(ID.jotaro, 960, { main: true })
  const g = await place(ID.giorno, 300), j = await place(ID.josuke, 1650, { facing: -1 })
  walk(g, 760); walk(j, 1200)
})
at(48.0, () => { V.ability(V.main); synth('musicCut') })
for (let s = 1; s <= 5; s++) at(48.0 + 1.2 + s * 0.9, () => synth('tick'))
at(53.9, () => synth('musicResume'))
// King Crimson
at(54.5, async () => {
  clear(); wins = []; wall = 'coliseum'
  await place(ID.boss, 820, { main: true })
  const g = await place(ID.giorno, 1500, { facing: -1 }); walk(g, 1150)
})
at(55.1, () => V.ability(V.main))
// Bites the Dust
at(58.5, async () => {
  clear(); wall = 'morioh'
  const k = await place(ID.kira, 600, { main: true }), j = await place(ID.josuke, 1550, { facing: -1 })
  walk(k, 1000); walk(j, 1150)
})
at(60.6, () => V.ability(V.main))
// Made in Heaven
at(63.5, async () => {
  clear(); wall = 'cape'
  await place(ID.pucci, 960, { main: true })
  const a = await place(ID.jotaro, 250), b = await place(ID.giorno, 1700, { facing: -1 })
  walk(a, 1650); walk(b, 260)
})
at(64.0, () => V.ability(V.main))
// super cut-in
at(69.5, async () => { clear(); wall = 'cairo'; await place(ID.giorno, 760, { main: true }) })
at(69.8, () => V.ability(V.main))
// panel, numbers
at(72.5, () => { clear(); mode = 'panel' })
for (let i = 0; i < 4; i++) at(87 + i, () => synth('stamp'))
at(86.5, () => { mode = 'numbers' })
// end card
at(91.5, async () => {
  mode = 'desk'; wall = 'cairo'; wins = []; syncPlatforms()
  const j = await place(ID.jotaro, 760, { main: true }); V.summon(j, true)
})
at(92.0, () => { V.main.act('win', 'win') || V.main.say('win'); synth('stamp') })

// ---------------------------------------------------------------- per frame
let frame = 0, ei = 0
ev.sort((a, b) => a.t - b.t)
async function tick() {
  const t = frame / FPS
  // scripted events due by now (in order; async ones are awaited so loads never race the clock)
  while (ei < ev.length && ev[ei].t <= t + 1e-6) { const r = ev[ei++].fn(); if (r && r.then) await r }
  if (held) { const p = cursorAt(t); held.a.x = p.x + held.dx; held.a.y = p.y - held.dy; held.a.px = held.a.x; held.a.py = held.a.y; held.a.facing = -1 }
  if (rider) { const u = ease((t - rider.t0) / (rider.t1 - rider.t0)); wins[0].x = rider.x0 + (rider.x1 - rider.x0) * u; syncPlatforms(); if (t >= rider.t1) rider = null }
  for (const w of wins) if (w.alpha === 0 && w.id === 'notes') w.solid = false
  // the engine: exactly one video frame of simulation
  V.advance(1000 / FPS)
  // desktop behind, cards in front
  drawWall(t); for (const w of wins) drawWin(w, t); drawTaskbar(t)
  cg.clearRect(0, 0, W, H)
  if (mode === 'panel') panelScene(t, 72.5)
  else if (mode === 'numbers') numbersScene(t, 86.5)
  else {
    for (const c of CAPS) caption(t, c)
    titleBand(t, 1.3, 4.45)
    titleBand(t, 92.6, END + 1, { sub: 'A Stand user who lives on your desktop.', url: 'github.com/Gyrusk' })
    drawCursor(t)
  }
  for (const b of WIPES) wipe(t, b)
  if (t > END - 0.5) { cg.fillStyle = `rgba(20,16,20,${clamp((t - (END - 0.5)) / 0.5)})`; cg.fillRect(0, 0, W, H) }
  frame++
  return { t, done: t >= END - 1e-6, panel: mode === 'panel' }
}

window.__stage = {
  FPS, END,
  async init() {
    V.setGeometry({ bounds: { x: 0, y: 0, width: W, height: H }, floors: [{ x1: 0, x2: W, y: FLOOR, top: 0 }], hz: 60 })
    V.set({ scale: 2.5, party: [], wander: false, physics: true, windowPlatforms: true, encounters: false, muted: false, volume: 1, fpsCap: 'max' })
    // warm every character used, so no sprite is still loading when its scene starts
    for (const id of Object.values(ID)) { const a = await V.spawn(id); for (const k of Object.values(a.entry.anims)) a.char.preload(k); V.remove(a) }
    await Promise.all(Object.values(WALLS).map((w) => w.img.decode().catch(() => {})))
    await document.fonts.load(EN(700, 60)); await document.fonts.load(JP(40)); await document.fonts.load('20px Consolas')
    await new Promise((r) => setTimeout(r, 2500))
    return Object.keys(WALLS).map((k) => [k, WALLS[k].img.naturalWidth])
  },
  tick,
  setPanel(src) { return new Promise((r) => { const i = new Image(); i.onload = () => { panelImg = i; r(true) }; i.onerror = () => r(false); i.src = src }) },
  get log() { return V.log },
}
})()
