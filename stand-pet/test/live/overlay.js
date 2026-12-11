// Manga overlay for the live desktop take: captions, title band, ink wipes, the numbers card and the end card.
// Same type and shapes as the first showcase video (test/video/stage.js). draw(t) is a pure function of the
// time in seconds on the app's step clock; render_overlay.js steps it and pipes frames (with alpha) to ffmpeg.
const W = 1920, H = 1080
const INK = '#141014', PAPER = '#f4efe4', RED = '#d7261e', GOLD = '#e9c86a'
const EN = (w, px) => `${w} ${px}px Bahnschrift, "Segoe UI", sans-serif`
const JP = (px) => `700 ${px}px "Yu Mincho", "YuMincho", serif`
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x))
const ease = (x) => { x = clamp(x); return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2 }
const out3 = (x) => 1 - Math.pow(1 - clamp(x), 3)
const g = document.getElementById('c').getContext('2d')

function tone(x, y, w, h, color = 'rgba(20,16,20,0.16)', step = 9, r = 1.6) {
  g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); g.fillStyle = color
  for (let yy = y; yy < y + h + step; yy += step) for (let xx = x + ((yy / step) % 2 ? step / 2 : 0); xx < x + w + step; xx += step) { g.beginPath(); g.arc(xx, yy, r, 0, Math.PI * 2); g.fill() }
  g.restore()
}
function wrap(text, maxW) {
  const words = text.split(' '), lines = []; let cur = ''
  for (const w of words) { const t = cur ? cur + ' ' + w : w; if (g.measureText(t).width > maxW && cur) { lines.push(cur); cur = w } else cur = t }
  if (cur) lines.push(cur)
  return lines
}
function caption(t, c) {
  const k = t - c.t0, e = c.t1 - t
  if (k < 0 || e < 0) return
  const a = Math.min(clamp(k / 0.25), clamp(e / 0.2))
  const dx = (1 - out3(k / 0.3)) * -60 + (e < 0.2 ? (1 - e / 0.2) * -30 : 0)
  const size = c.size || 54, x = (c.x ?? 64) + dx, y = c.y ?? 60
  g.save(); g.globalAlpha = a
  g.font = EN(700, size); g.fontStretch = 'condensed'
  const lines = wrap(c.en, c.maxW || 860)
  const tw = Math.max(...lines.map((l) => g.measureText(l).width))
  g.font = EN(500, 24); g.fontStretch = 'normal'
  const sw = c.sub ? g.measureText(c.sub).width : 0
  const lh = size * 1.02
  const bw = Math.max(tw, sw) + 56, bh = 30 + lines.length * lh + (c.sub ? 44 : 6)
  g.fillStyle = INK; g.fillRect(x + 8, y + 8, bw, bh)
  g.fillStyle = PAPER; g.fillRect(x, y, bw, bh)
  tone(x, y, bw, bh, 'rgba(20,16,20,0.07)', 8, 1.3)
  g.lineWidth = 4; g.strokeStyle = INK; g.strokeRect(x, y, bw, bh)
  g.fillStyle = RED; g.fillRect(x, y, 10, bh)
  g.fillStyle = INK; g.textBaseline = 'top'
  g.font = EN(700, size); g.fontStretch = 'condensed'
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
function titleBand(t, t0, t1, { sub, url } = {}) {
  const k = t - t0, e = t1 - t
  if (k < 0 || e < 0) return
  const open = out3(k / 0.35) * clamp(e / 0.25)
  const cy = 300, h = (url ? 330 : 280) * open
  g.save()
  g.translate(0, cy); g.transform(1, -0.035, 0, 1, 0, 0)
  g.fillStyle = INK; g.fillRect(0, -h / 2 + 12, W, h)
  g.fillStyle = PAPER; g.fillRect(0, -h / 2, W, h - 12)
  tone(0, -h / 2, W, h - 12, 'rgba(20,16,20,0.08)', 9, 1.5)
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
function wipe(t, b) {
  const k = (t - (b - 0.3)) / 0.6
  if (k <= 0 || k >= 1) return
  const skew = 260
  const lead = -skew + (W + 2 * skew) * out3(k * 2 > 1 ? 1 : k * 2), tail = k < 0.5 ? -skew - 10 : -skew + (W + 2 * skew) * ease((k - 0.5) * 2)
  g.save(); g.fillStyle = INK
  g.beginPath(); g.moveTo(tail, 0); g.lineTo(lead + skew, 0); g.lineTo(lead, H); g.lineTo(tail - skew, H); g.closePath(); g.fill()
  g.fillStyle = RED
  g.beginPath(); g.moveTo(lead + skew, 0); g.lineTo(lead + skew + 18, 0); g.lineTo(lead + 18, H); g.lineTo(lead, H); g.closePath(); g.fill()
  g.restore()
}
function numbersScene(t, t0) {
  const k = t - t0
  g.fillStyle = INK; g.fillRect(0, 0, W, H)
  tone(0, 0, W, H, 'rgba(244,239,228,0.05)', 10, 1.6)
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
// the 'LIVE · REAL DESKTOP' tag, bottom right above the clock, the whole way through the desktop part
function liveTag(t) {
  const a = clamp((t - 4.4) / 0.4) * clamp((100.2 - t) / 0.3)
  if (a <= 0) return
  g.save(); g.globalAlpha = a
  g.font = EN(700, 26); g.fontStretch = 'condensed'; g.textBaseline = 'middle'
  const label = 'LIVE · NOT A MOCKUP · THIS IS MY ACTUAL DESKTOP', w = g.measureText(label).width + 52, x = W - w - 24, y = 982
  g.fillStyle = INK; g.fillRect(x + 5, y + 5, w, 36)
  g.fillStyle = PAPER; g.fillRect(x, y, w, 36); g.lineWidth = 3; g.strokeStyle = INK; g.strokeRect(x, y, w, 36)
  const on = Math.floor(t * 1.6) % 2 === 0
  g.fillStyle = RED; g.globalAlpha = a * (on ? 1 : 0.35); g.beginPath(); g.arc(x + 20, y + 18, 7, 0, Math.PI * 2); g.fill()
  g.globalAlpha = a; g.fillStyle = INK; g.fillText(label, x + 36, y + 19)
  g.restore()
}

// ---------------------------------------------------------------- timeline (seconds on the app's step clock)
const P = { y: 18, size: 44 }   // while the panel is open: small, above it
const CAPS = [
  { t0: 4.6, t1: 8.4, jp: '召喚', en: 'DOUBLE-CLICK: THEIR STAND APPEARS', sub: 'Star Platinum, right next to Jotaro.' },
  { t0: 8.6, t1: 12.7, jp: '連打', en: 'TYPE FAST AND THEY RUSH WITH YOU', sub: 'Real typing, in Notepad. ORA ORA ORA at your speed.' },
  { t0: 13.0, t1: 20.5, jp: '窓', en: 'YOUR WINDOWS ARE PLATFORMS', sub: 'He hops on, rides the drag, and drops when you close it.' },
  { t0: 20.8, t1: 25.0, jp: '投げ', en: 'GRAB THEM. THROW THEM.', sub: 'Walls bounce. Hard landings knock them down.' },
  { t0: 27.3, t1: 31.9, jp: '宿敵', en: 'RIVALS SHOW UP', sub: 'Jotaro vs DIO. Josuke vs Kira. Giorno vs Diavolo.', y: 34 },
  { t0: 45.2, t1: 48.9, jp: '仲間', en: 'BRING A PARTY OF THREE', sub: 'Giorno and Josuke join Jotaro on the desktop.' },
  { t0: 49.3, t1: 56.5, jp: '時よ止まれ', en: 'TIME STOP, ON YOUR ACTUAL DESKTOP', sub: 'The screen freezes. Everyone else stops mid-step.' },
  { t0: 57.6, t1: 64.1, jp: 'キング・クリムゾン', en: 'KING CRIMSON ERASES TIME', sub: 'The skipped seconds never happened.' },
  { t0: 65.0, t1: 71.6, jp: 'バイツァ・ダスト', en: 'BITES THE DUST: EVERYONE REWINDS', sub: 'Five seconds of history, played backwards.' },
  { t0: 72.6, t1: 80.6, jp: 'メイド・イン・ヘブン', en: 'MADE IN HEAVEN: TIME ACCELERATES', sub: 'Day, night, day. Everyone at triple speed.' },
  { t0: 81.6, t1: 87.1, jp: '必殺', en: 'EVERY STAND HAS A SUPER', sub: '52 Stands wired up from the sprite packs.', x: 1060, y: 640, maxW: 760 },
  { t0: 88.0, t1: 90.4, jp: '登場人物', en: 'THE PANEL: 106 CHARACTERS', sub: 'Click one to make them your main.', ...P },
  { t0: 90.6, t1: 94.3, jp: '矢', en: 'PIERCE WITH THE ARROW', sub: 'Someone new awakens. The unmet come first.', ...P },
  { t0: 94.6, t1: 96.9, jp: '舞台', en: '83 STAGES AS BACKDROPS', sub: 'Your wallpaper only changes if you click the button.', ...P },
  { t0: 97.1, t1: 100.2, jp: '設定', en: 'TUNED FOR YOUR DISPLAY', sub: 'Frame cap, fullscreen hiding, live FPS readout.', ...P },
]
const WIPES = [57.0, 64.5, 72.0, 81.0, 100.4, 105.4]
const NUM0 = 100.4, NUM1 = 105.4, END = 110.4
const STAMPS = [1.3, 100.9, 101.9, 102.9, 103.9, 105.9]   // for the mixer

window.overlayInfo = { END, WIPES, STAMPS, NUM0, NUM1 }
window.draw = (t) => {
  g.clearRect(0, 0, W, H)
  if (t >= NUM0 && t < NUM1) numbersScene(t, NUM0)
  else {
    liveTag(t)
    for (const c of CAPS) caption(t, c)
    titleBand(t, 1.0, 4.4)
    titleBand(t, 105.9, END + 1, { sub: 'A Stand user who lives on your desktop.', url: 'github.com/Gyrusk' })
  }
  for (const b of WIPES) wipe(t, b)
  if (t > END - 0.5) { g.fillStyle = `rgba(20,16,20,${clamp((t - (END - 0.5)) / 0.5)})`; g.fillRect(0, 0, W, H) }
}
