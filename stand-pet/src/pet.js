// Stand Pet — the desktop layer.
//
// Timing: the world runs on a fixed 120 Hz simulation (MUGEN animations advance 60 ticks/s inside it) and
// every displayed frame interpolates between the last two simulation states. requestAnimationFrame follows
// the monitor's own refresh, so a 144/165/240 Hz panel gets proportionally smoother motion, VRR (G-Sync /
// FreeSync) just sees a steady, vsynced window, and a 60 Hz laptop costs no extra. When nothing but idle
// breathing is on screen, or on battery, frames are capped lower; when a fullscreen app or the lock screen
// is up, rendering stops entirely.
import { Character, Player, lib, hitRect } from './sprites.js'

// Layers. A transparent window on Windows is a layered window: every repainted pixel is copied to the
// desktop compositor, so the cost follows the *area that changes*, not the frame rate. Each character
// therefore paints into its own small canvas that is moved with a compositor transform (no repaint), and
// only repaints when its sprite frame changes. The two screen-sized canvases are touched only while an
// effect is on screen: 'under' for frozen/erased desktop captures, 'over' for manga text, sparks, cut-ins.
const over = document.getElementById('c')
const under = document.createElement('canvas'); under.id = 'u'
document.body.prepend(under)
const octx = over.getContext('2d'), uctx = under.getContext('2d')
let ctx = octx
let W = 0, H = 0, DPR = 1
function resize() {
  DPR = window.devicePixelRatio || 1
  W = window.innerWidth; H = window.innerHeight
  for (const c of [over, under]) { c.width = Math.round(W * DPR); c.height = Math.round(H * DPR) }
  fullDirty = true
  for (const a of actors || []) a.key = null
}
let fullDirty = true
window.addEventListener('resize', resize)

const init = await window.pet.init()
let { settings, pets, geometry } = init
let battery = init.battery
let platforms = []
let paused = false
const byId = new Map(pets.map((p) => [p.id, p]))

// ------------------------------------------------------------------ tuning
const SIM = 1 / 120
const G = 2600              // px/s² (screen pixels: the pets live on your real desktop)
const WALK = 48             // px/s per unit of scale
const HARD_LANDING = 950    // px/s: faster than this and you hit the ground like a MUGEN knockdown
const rnd = (a, b) => a + Math.random() * (b - a)
const pick = (a) => a[Math.floor(Math.random() * a.length)]
// video mode (pet.html?video): a virtual clock that only moves when the recorder says so
const VIDEO = new URLSearchParams(location.search).has('video')
let vclock = VIDEO ? 0 : null
const now = () => (vclock ?? performance.now())

// ------------------------------------------------------------------ audio
const voices = new Set()
function play(url, vol = 1) {
  if (VIDEO) { if (url) window.__video.log.push({ t: now(), url, vol }); return null }
  if (settings.muted || !url) return null
  const a = new Audio(url)
  a.volume = Math.max(0, Math.min(1, settings.volume * vol))
  a.play().catch(() => {})
  voices.add(a); a.onended = () => voices.delete(a)
  return a
}
const HIT_SOUNDS = [0, 1, 2, 3, 4].map((i) => lib(`made_in_mugen/data/common_snd/5_${i}.wav`))
let lastHitSound = 0
function hitSound(vol = 0.55) { const t = now(); if (t - lastHitSound > 55) { lastHitSound = t; play(pick(HIT_SOUNDS), vol) } }

// ------------------------------------------------------------------ shared hit sparks (MUGEN fightfx)
let FX = null
Character.load({ air: 'made_in_mugen/data/fightfx_air.json', sff: 'made_in_mugen/data/fightfx_sff' }).then((c) => { FX = c; for (const a of [0, 1, 2, 3, 12, 62]) c.preload(a) }).catch(() => {})

// ------------------------------------------------------------------ Stand lore
const RUSH_WORD = [[/world|diego|dio|giorno|gold experience/i, '無駄'], [/crazy diamond|josuke/i, 'ドラ'], [/sticky|bruno/i, 'アリ'],
  [/aerosmith|narancia/i, 'ボラ'], [/stone free|jolyne|star platinum|jotaro/i, 'オラ'], [/killer queen|kira|kosaku/i, 'シバ'], [/spice girl|trish/i, 'ワナ'],
  [/purple haze|fugo/i, 'ウバ'], [/whitesnake|pucci/i, 'ウリ'], [/silver chariot|polnareff/i, 'ホラ'], [/echoes|koichi/i, 'ＡＣＴ３'], [/hamon|joseph|jonathan|zeppeli/i, '波紋']]
const ABILITY = [
  [/^the world|star platinum/i, 'timestop'], [/^king crimson/i, 'erase'], [/killer queen$/i, 'bitesdust'], [/requiem/i, 'zero'],
  [/whitesnake|made in heaven/i, 'heaven'], [/d4c/i, 'heaven'],
]
const RIVALS = [[/jotaro/i, /^dio$|dio p6|shadow dio/i], [/^dio|diego|shadow dio/i, /jotaro/i], [/josuke/i, /^kira|kosaku/i], [/kira|kosaku/i, /josuke/i],
  [/giorno/i, /diavolo|boss/i], [/diavolo|boss/i, /giorno/i], [/jolyne/i, /pucci/i], [/pucci/i, /jolyne/i], [/johnny/i, /valentine/i], [/valentine/i, /johnny|gyro/i],
  [/joseph/i, /kars|santana|esidisi/i], [/kars|santana/i, /joseph|caesar/i], [/jonathan|zeppeli/i, /dio brando/i], [/dio brando/i, /jonathan|zeppeli/i],
  [/polnareff/i, /vanilla|diavolo/i], [/vanilla/i, /polnareff|iggy/i], [/kakyoin/i, /^dio$|dio p6/i], [/avdol/i, /^dio$|hol horse/i], [/bruno/i, /diavolo|boss/i],
  [/rohan/i, /^kira/i], [/koichi/i, /^kira|kosaku/i], [/okuyasu/i, /^kira/i], [/mista/i, /ghiaccio|prosciutto/i], [/narancia/i, /prosciutto|risotto/i]]
const standName = (e) => (e.stand && e.stand.name) || e.standName || ''
const rushWord = (e) => (e.stand && e.stand.rushText) || (RUSH_WORD.find(([r]) => r.test(standName(e) + ' ' + e.name)) || [0, 'オラ'])[1]
const abilityOf = (e) => (ABILITY.find(([r]) => r.test(standName(e))) || [0, 'cutin'])[1]

// ------------------------------------------------------------------ surfaces: taskbar floor(s) + window tops
function surfaces() {
  const s = geometry.floors.map((f, k) => ({ id: 'floor' + k, x1: f.x1, x2: f.x2, y: f.y, floor: true }))
  return settings.windowPlatforms ? s.concat(platforms) : s
}
function floorUnder(x) {
  let best = null
  for (const f of geometry.floors) if (x >= f.x1 && x <= f.x2) best = f
  return best || geometry.floors.reduce((a, b) => (Math.abs((b.x1 + b.x2) / 2 - x) < Math.abs((a.x1 + a.x2) / 2 - x) ? b : a))
}
const worldLeft = () => Math.min(...geometry.floors.map((f) => f.x1))
const worldRight = () => Math.max(...geometry.floors.map((f) => f.x2))

// ------------------------------------------------------------------ actors
const actors = []
resize()
let main = null
let timeScale = 1
let frozen = null            // Set of actors held still by a time stop / erase
let shake = 0

class Actor {
  constructor(entry, char, { isMain = false, temp = false } = {}) {
    this.entry = entry; this.char = char; this.isMain = isMain; this.temp = temp
    this.body = new Player(char, entry.anims.idle ?? 0)
    this.x = this.px = 0; this.y = this.py = 0; this.vx = 0; this.vy = 0
    this.facing = -1; this.state = 'air'; this.surf = null
    this.stand = null; this.alpha = temp ? 0 : 1; this.fade = 0
    this.nextThink = now() + rnd(2500, 6000); this.target = null
    this.hist = []; this.histT = 0
    this.rect = null; this.standRect = null; this.voice = null; this.downT = 0; this.tumble = false
    this.busy = false        // scripted (fight, ability): no wandering
    this.height = Math.max(60, char.height(entry.anims.idle ?? 0))
    for (const k of Object.values(entry.anims)) char.preload(k)
    if (entry.stand) for (const k of [entry.stand.summon, entry.stand.idle, entry.stand.rush]) char.preload(k)
  }
  has(name) { return this.entry.anims[name] != null && this.char.has(this.entry.anims[name]) }
  anim(name, loop = true) { if (this.has(name)) { this.body.set(this.entry.anims[name], { loop }); return true } return false }
  say(kind, vol = 1) {
    const e = this.entry, list = (e.voices && e.voices[kind]) || []
    if (!e.snd || !list.length) return false
    const [g, i] = pick(list)
    if (this.voice) this.voice.pause()
    this.voice = play(lib(`${e.snd}/${g}_${i}.wav`), vol)
    return true
  }
  idle() { this.state = 'idle'; this.getting = false; this.anim('idle'); this.nextThink = now() + rnd(3000, 9000) }
  act(name, voice) {
    if (voice) this.say(voice)
    if (!this.has(name) || this.state === 'air' || this.state === 'held' || this.state === 'down') return false
    this.state = 'act'; this.anim(name, false); return true
  }
  teleport(x, y) { this.x = this.px = x; this.y = this.py = y }
  get sc() { return settings.scale }
}

async function spawn(id, opts = {}) {
  const entry = byId.get(id) || pets[0]
  const char = await Character.load(entry)
  const a = new Actor(entry, char, opts)
  actors.push(a)
  return a
}
function remove(a) {
  const k = actors.indexOf(a); if (k >= 0) actors.splice(k, 1)
  if (a.cv) a.cv.remove()
  if (a.voice) a.voice.pause()
}

async function setMain(id) {
  const old = main
  const f0 = old && isFinite(old.x) ? floorUnder(old.x) : geometry.floors[0]
  const keepX = Math.max(f0.x1 + 160, Math.min(f0.x2 - 160, old && isFinite(old.x) ? old.x : f0.x1 + (f0.x2 - f0.x1) * 0.72))
  const a = await spawn(id, { isMain: true })
  if (old) remove(old)
  main = a
  // arrive from the sky, land with weight, then the intro pose
  a.teleport(keepX, -40); a.vy = 400; a.state = 'air'; a.anim('jumpUp') || a.anim('idle')
  a.onLand = () => { a.act('intro', 'intro') || a.say('intro'); menacing(a.x, a.y - a.height * a.sc) }
}
async function syncParty() {
  const want = (settings.party || []).filter((id) => id !== settings.petId && byId.has(id))
  for (const a of actors.filter((x) => !x.isMain && !x.temp && !want.includes(x.entry.id))) remove(a)
  for (const id of want) {
    if (actors.some((x) => x.entry.id === id && !x.temp)) continue
    const a = await spawn(id)
    const f = pick(geometry.floors)
    a.teleport(rnd(f.x1 + 80, f.x2 - 80), -60); a.vy = 300; a.state = 'air'; a.anim('jumpUp') || a.anim('idle'); a.alpha = 1
    a.onLand = () => a.act('intro', 'intro')
  }
}

// ------------------------------------------------------------------ Stand
function summon(a, quiet = false) {
  const st = a.entry.stand
  if (!st || !a.char.has(st.idle)) { if (!quiet) signature(a); return false }
  if (a.stand && a.stand.phase !== 'leave') { if (!quiet) a.stand.phase = 'leave'; return true }
  a.stand = { player: new Player(a.char, st.summon ?? st.idle, { loop: false }), alpha: 0, phase: 'summon', x: a.x, y: a.y, t: 0 }
  if (!quiet) {
    a.say('summon') || a.say('special')
    label(standName(a.entry), a.x - 40 * a.facing, a.y - a.height * a.sc - 34)
    menacing(a.x, a.y - a.height * a.sc * 0.8)
  }
  return true
}
function rush(a, { loop = false, quiet = false } = {}) {
  const st = a.entry.stand
  if (!st || st.rush == null || !a.char.has(st.rush)) { signature(a); return false }
  if (a.state === 'air' || a.state === 'held' || a.state === 'down') return false
  if (!a.stand || a.stand.phase === 'leave') a.stand = { player: null, alpha: 1, phase: 'rush', x: a.x, y: a.y, t: 0 }
  a.stand.phase = 'rush'; a.stand.player = new Player(a.char, st.rush, { loop }); a.stand.t = 0
  if (!quiet) {
    a.say('rush') || a.say('super') || a.say('special')
    const w = rushWord(a.entry)
    for (let k = 0; k < 10; k++) after(k * 95, () => sfx(w, a.x + a.facing * rnd(90, 230) * a.sc / 2, a.y - rnd(0.35, 1.05) * a.height * a.sc, { size: rnd(34, 58), life: 650, fill: k % 2 ? '#ff2d55' : '#ffd400' }))
    for (let k = 0; k < 7; k++) after(120 + k * 130, () => { spark(a.x + a.facing * rnd(70, 130) * a.sc, a.y - rnd(0.4, 0.8) * a.height * a.sc, pick([0, 1, 2])); hitSound(0.35) })
  }
  return true
}
function signature(a) {
  if (a.act('special', 'special')) return
  a.act('taunt', 'taunt')
}

// ------------------------------------------------------------------ fx: manga text, sparks, speed lines
let fx = []
const timers = []
function after(ms, fn) { timers.push({ at: now() + ms, fn }) }
function sfx(text, x, y, { color = '#140b16', fill = '#ffd400', size = 46, life = 1100, rise = 40, rot = -0.12, font = 'jp' } = {}) {
  const half = text.length * size * (font === 'en' ? 0.32 : 0.55) + 12 // keep the whole word on screen
  x = Math.max(worldLeft() + half, Math.min(worldRight() - half, x))
  fx.push({ kind: 'text', text, x, y, color, fill, size, life, t: 0, rise, rot: rot + rnd(-0.1, 0.1), font })
}
function label(text, x, y) { if (text) sfx(text.toUpperCase(), x, y, { size: 26, fill: '#f4efe4', color: '#140b16', life: 1700, rise: 18, rot: -0.05, font: 'en' }) }
function menacing(x, y, n = 5) {
  for (let k = 0; k < n; k++) after(k * 150, () => sfx('ゴ', x + rnd(-110, 110), y - rnd(0, 70), { fill: '#8b3dff', color: '#14001f', size: rnd(40, 62), life: 1600, rise: 55 }))
}
function spark(x, y, anim = 2) {
  if (!FX || !FX.has(anim)) return
  fx.push({ kind: 'spark', p: new Player(FX, anim, { loop: false }), x, y, t: 0, life: 900, s: rnd(1.1, 1.7) })
}
function burst(x, y, life = 380) { fx.push({ kind: 'lines', x, y, t: 0, life, seed: Math.random() * 1000 }) }

// ------------------------------------------------------------------ desktop overlays (abilities, cut-ins)
let overlay = null
async function grab() {
  if (VIDEO) return window.__video.desk ? [{ x: 0, y: 0, w: W, h: H, bmp: await createImageBitmap(window.__video.desk) }] : []
  try {
    const caps = await window.pet.capture()
    return Promise.all(caps.map(async (c) => ({ ...c, bmp: await createImageBitmap(new Blob([c.jpg], { type: 'image/jpeg' })) })))
  } catch { return [] }
}
function filtered(caps, filter, tint) {
  return caps.map((c) => {
    const o = new OffscreenCanvas(c.bmp.width, c.bmp.height), g = o.getContext('2d')
    g.filter = filter; g.drawImage(c.bmp, 0, 0)
    if (tint) { g.filter = 'none'; g.globalCompositeOperation = 'multiply'; g.fillStyle = tint; g.fillRect(0, 0, o.width, o.height) }
    return { ...c, bmp: o }
  })
}
function drawCaps(caps, alpha = 1) { ctx.globalAlpha = alpha; for (const c of caps) ctx.drawImage(c.bmp, c.x, c.y, c.w, c.h); ctx.globalAlpha = 1 }

const portraitCache = new Map()
function portraitOf(a) {
  let im = portraitCache.get(a.entry.id)
  if (!im) {
    const vs = a.char.sprites.get('9000_2'), big = a.char.sprites.get('9000_1')
    const s = vs && vs.h >= 120 ? vs : big
    im = new Image(); im.crossOrigin = 'anonymous'
    im.src = s ? lib(`${a.entry.sff}/${s.file}`) : (a.entry.portrait ? lib(a.entry.portrait) : '')
    portraitCache.set(a.entry.id, im)
  }
  return im
}

let tone = null
function tonePattern() {
  if (tone) return tone
  const c = new OffscreenCanvas(6, 6), g = c.getContext('2d')
  g.fillStyle = '#f4efe4'; g.fillRect(0, 0, 6, 6)
  g.fillStyle = 'rgba(20,16,20,0.28)'; g.beginPath(); g.arc(3, 3, 1.1, 0, Math.PI * 2); g.fill()
  return (tone = ctx.createPattern(c, 'repeat'))
}

// a manga cut-in band: portrait slides in, Stand name slams down
function cutin(a, title, sub, { side = 1, y = null, dur = 1500 } = {}) {
  const f = floorUnder(a.x)
  const cy = y ?? (f.top + (f.y - f.top) * 0.42)
  fx.push({ kind: 'cutin', a, title, sub, side, cy, x1: f.x1, x2: f.x2, t: 0, life: dur, img: portraitOf(a) })
  fullDirty = true
}

async function ability(a) {
  if (overlay || !a || a.busy) return
  const kind = abilityOf(a.entry)
  const nm = standName(a.entry) || a.entry.name
  a.busy = true
  if (kind === 'cutin') {
    cutin(a, nm, a.entry.name)
    a.say('super') || a.say('special')
    after(1100, () => { a.busy = false; (a.entry.stand && rush(a)) || signature(a) })
    return
  }
  const others = new Set(actors.filter((x) => x !== a))
  if (kind === 'timestop') {
    a.say('timestop') || a.say('super')
    label(nm === 'Star Platinum' ? 'Star Platinum: The World' : 'The World', a.x, a.y - a.height * a.sc - 24)
    summon(a, true)
    const caps = await grab()
    overlay = { kind, a, t: 0, dur: 6200, caps, inv: filtered(caps, 'invert(1) hue-rotate(180deg) saturate(1.4)'), gray: filtered(caps, 'grayscale(1) contrast(1.15) brightness(0.82) sepia(0.25) hue-rotate(180deg)') }
    frozen = others
    sfx('時よ止まれ', a.x, a.y - a.height * a.sc - 120, { size: 54, life: 1800, fill: '#f4efe4', color: '#140b16', rise: 10 })
    for (let s = 1; s <= 5; s++) after(1200 + s * 900, () => overlay && overlay.kind === 'timestop' && sfx(`${s}秒経過`, a.x + 120, a.y - a.height * a.sc - 40, { size: 30, fill: '#f4efe4', life: 800, rise: 8, rot: 0 }))
    after(5600, () => sfx('そして時は動き出す', a.x, a.y - a.height * a.sc - 90, { size: 40, life: 1600, fill: '#ffd400', rise: 10 }))
  } else if (kind === 'erase') {
    a.say('super') || a.say('special')
    const caps = await grab()
    overlay = { kind, a, t: 0, dur: 3200, caps, red: filtered(caps, 'grayscale(1) invert(1) contrast(1.35) brightness(1.1)', '#d0102e'), slices: Array.from({ length: 14 }, () => rnd(-1, 1)) }
    frozen = others
    sfx('キング・クリムゾン', a.x, a.y - a.height * a.sc - 70, { size: 48, fill: '#ff2d55', life: 1800 })
    after(900, () => { // the erased time: Diavolo is simply somewhere else now
      const f = floorUnder(a.x); a.teleport(rnd(f.x1 + 120, f.x2 - 120), a.y); a.facing = -a.facing; burst(a.x, a.y - a.height * a.sc / 2, 500)
    })
    after(2600, () => sfx('時を消し飛ばした', a.x, a.y - a.height * a.sc - 60, { size: 40, fill: '#f4efe4', life: 1500 }))
  } else if (kind === 'bitesdust' || kind === 'zero') {
    a.say('super') || a.say('special')
    const caps = await grab()
    overlay = { kind, a, t: 0, dur: 2600, caps, tint: filtered(caps, kind === 'zero' ? 'sepia(1) saturate(3) hue-rotate(5deg) brightness(1.05)' : 'sepia(0.9) contrast(1.2) brightness(0.8)') }
    for (const x of actors) x.rewind = x.hist.slice()
    sfx(kind === 'zero' ? 'ゴールド・エクスペリエンス・レクイエム' : 'バイツァ・ダスト', a.x, a.y - a.height * a.sc - 70, { size: kind === 'zero' ? 30 : 50, fill: kind === 'zero' ? '#ffd400' : '#ff7ab8', life: 2000 })
  } else if (kind === 'heaven') {
    a.say('super') || a.say('special')
    overlay = { kind, a, t: 0, dur: 5200 }
    timeScale = 3.2
    sfx(standName(a.entry) === 'D4C' ? 'いともたやすく' : 'メイド・イン・ヘブン', a.x, a.y - a.height * a.sc - 70, { size: 44, fill: '#f4efe4', life: 2000 })
  }
  fullDirty = true
}
function endOverlay() {
  if (!overlay) return
  const { a } = overlay
  if (overlay.kind === 'heaven') timeScale = 1
  for (const x of actors) x.rewind = null
  frozen = null; overlay = null; fullDirty = true
  if (a) a.busy = false
}

// ------------------------------------------------------------------ fights
let fighting = false
async function fight(withId, { winner } = {}) {
  if (fighting || overlay || !main || main.state !== 'idle' && main.state !== 'walk') return
  fighting = true
  let rival = withId ? actors.find((x) => x.entry.id === withId) : actors.find((x) => !x.isMain && !x.temp && x.state !== 'air')
  if (!rival && withId && byId.has(withId)) {
    rival = await spawn(withId, { temp: true })
    const f = floorUnder(main.x), side = main.x - f.x1 > f.x2 - main.x ? -1 : 1
    rival.teleport(Math.max(f.x1 + 90, Math.min(f.x2 - 90, main.x + side * rnd(420, 620))), -80)
    rival.vy = 500; rival.state = 'air'; rival.alpha = 1; rival.anim('jumpUp') || rival.anim('idle')
  }
  if (!rival) {
    const rule = RIVALS.find(([me]) => me.test(main.entry.name))
    const pool = pets.filter((p) => p.id !== main.entry.id && (rule ? rule[1].test(p.name) : p.stand))
    const id = pick(pool.length ? pool : pets.filter((p) => p.stand && p.id !== main.entry.id)).id
    rival = await spawn(id, { temp: true })
    const f = floorUnder(main.x)
    const side = main.x - f.x1 > f.x2 - main.x ? -1 : 1
    rival.teleport(Math.max(f.x1 + 90, Math.min(f.x2 - 90, main.x + side * rnd(420, 620))), -80)
    rival.vy = 500; rival.state = 'air'; rival.alpha = 1; rival.anim('jumpUp') || rival.anim('idle')
  }
  const A = main, B = rival
  A.busy = B.busy = true
  await waitFor(() => B.state !== 'air' && A.state !== 'air', 4000)
  // face off
  A.facing = Math.sign(B.x - A.x) || 1; B.facing = -A.facing
  A.idle(); B.idle()
  A.say('intro'); after(500, () => B.say('intro'))
  vs(A, B)
  menacing(A.x, A.y - A.height * A.sc, 4); menacing(B.x, B.y - B.height * B.sc, 4)
  await wait(1800)
  summon(A, true); summon(B, true)
  await wait(700)
  // close the distance
  const gap = 210 * settings.scale / 2 + 90
  await walkTo(A, (A.x + B.x) / 2 - A.facing * gap / 2, 2200)
  await walkTo(B, (A.x + B.x) / 2 + A.facing * gap / 2 + 0, 2200)
  A.facing = Math.sign(B.x - A.x) || 1; B.facing = -A.facing
  // the clash
  const t0 = now()
  const rA = rush(A, { loop: true, quiet: true }), rB = rush(B, { loop: true, quiet: true })
  if (!rA) A.act('special'); if (!rB) B.act('special')
  A.say('rush') || A.say('super'); after(250, () => B.say('rush') || B.say('super'))
  const wA = rushWord(A.entry), wB = rushWord(B.entry)
  while (now() - t0 < 3200) {
    const mx = (A.x + B.x) / 2, my = Math.min(A.y, B.y) - Math.max(A.height, B.height) * settings.scale * rnd(0.35, 0.8)
    spark(mx + rnd(-30, 30), my, pick([0, 1, 2, 3])); hitSound(0.4); shake = Math.max(shake, 3)
    sfx(wA, A.x + A.facing * rnd(40, 160), my - rnd(0, 60), { size: rnd(30, 52), life: 600, fill: '#ffd400' })
    sfx(wB, B.x + B.facing * rnd(40, 160), my - rnd(0, 60), { size: rnd(30, 52), life: 600, fill: '#ff2d55' })
    await wait(rnd(90, 150))
  }
  // the decisive blow
  const aWins = winner ? winner === 'A' : Math.random() < 0.65
  const win = aWins ? A : B, lose = aWins ? B : A
  for (const x of [A, B]) if (x.stand) { x.stand.phase = 'idle'; x.stand.player = new Player(x.char, x.entry.stand.idle) }
  burst((A.x + B.x) / 2, A.y - A.height * settings.scale * 0.6, 520); shake = 14; hitSound(1); hitSound(1)
  spark((A.x + B.x) / 2, A.y - A.height * settings.scale * 0.6, 3)
  knock(lose, win.facing * 950, -1150)
  sfx('再起不能', lose.x, lose.y - lose.height * settings.scale - 30, { size: 48, fill: '#f4efe4', life: 2400, rise: 20 })
  await wait(700)
  win.busy = false; win.act('win', 'win') || win.say('win')
  sfx('勝利', win.x, win.y - win.height * settings.scale - 40, { size: 44, life: 1800, fill: '#ffd400' })
  await waitFor(() => lose.state === 'idle', 6000)
  lose.busy = false
  if (lose.temp || (win.temp && lose === A)) { /* nothing */ }
  const temp = [A, B].find((x) => x.temp)
  if (temp) { await wait(2500); temp.fade = -1; await wait(800); remove(temp) }
  for (const x of [A, B]) { x.busy = false; if (x.stand) x.stand.phase = 'leave' }
  fighting = false
}
function vs(A, B) {
  const f = floorUnder(A.x)
  fx.push({ kind: 'vs', A, B, x1: f.x1, x2: f.x2, cy: f.top + (f.y - f.top) * 0.38, t: 0, life: 1900, iA: portraitOf(A), iB: portraitOf(B) })
  fullDirty = true
}
function knock(a, vx, vy) {
  a.stand && (a.stand.phase = 'leave')
  a.state = 'air'; a.surf = null; a.vx = vx; a.vy = vy; a.tumble = true
  a.anim('fall') || a.anim('airHit') || a.anim('hit')
  a.say('hurt')
}
const wait = (ms) => new Promise((r) => after(ms, r))
async function waitFor(cond, ms) { const t = now(); while (!cond() && now() - t < ms) await wait(50) }
async function walkTo(a, x, ms) {
  if (Math.abs(a.x - x) < 10) return
  a.target = x; a.state = 'walk'; a.facing = Math.sign(x - a.x); a.anim('walk')
  await waitFor(() => a.state !== 'walk', ms)
  if (a.state === 'walk') a.idle()
}

// ------------------------------------------------------------------ commands
window.pet.on('cmd', (c, arg) => {
  if (!main) return
  if (c === 'stand') summon(main)
  else if (c === 'rush') rush(main) || 0
  else if (c === 'ability') ability(main)
  else if (c === 'fight') fight(arg)
  else if (c === 'special') signature(main)
  else if (c === 'taunt') { main.act('taunt', 'taunt'); menacing(main.x, main.y - main.height * main.sc) }
  else if (c === 'welcome') { main.act('intro', 'intro') || main.say('intro') }
  else if (c === 'win') main.act('win', 'win') || main.say('win')
  else if (c === 'drop') { for (const a of actors) { a.state = 'air'; a.surf = null; a.vy = -900; a.vx = rnd(-500, 500); a.tumble = true; a.anim('fall') || a.anim('airHit') } }
})
window.pet.on('settings', (s) => {
  const changed = s.petId !== settings.petId
  const scaleChanged = s.scale !== settings.scale
  settings = s
  if (changed) setMain(s.petId)
  syncParty()
  if (scaleChanged) for (const a of actors) { a.state = 'air'; a.surf = null; a.vy = 0 } // re-settle at the new size
  fullDirty = true
})
window.pet.on('platforms', (p) => { if (!VIDEO) platforms = p })
window.pet.on('geometry', (g) => { geometry = g; fullDirty = true; for (const a of actors) { a.state = 'air'; a.surf = null } })
window.pet.on('battery', (b) => { battery = b })
window.pet.on('paused', (p) => {
  paused = p
  if (!p) { last = now(); acc = 0; fullDirty = true; requestAnimationFrame(frame) }
})

// ------------------------------------------------------------------ input: hover, click, drag & throw
let hover = null, drag = null, clickTimer = 0
function actorAt(mx, my) {
  for (let k = actors.length - 1; k >= 0; k--) {
    const a = actors[k]
    if (a.alpha < 0.3) continue
    if (hitRect(a.rect, mx, my, 2) || hitRect(a.standRect, mx, my, 2)) return a
  }
  return null
}
window.addEventListener('mousemove', (e) => {
  const mx = e.clientX, my = e.clientY
  if (drag) {
    const t = now()
    drag.samples.push([mx, my, t]); while (drag.samples.length > 6) drag.samples.shift()
    if (Math.hypot(mx - drag.sx, my - drag.sy) > 5) drag.moved = true
    if (drag.moved && drag.a.state !== 'held') {
      const a = drag.a
      a.state = 'held'; a.surf = null; a.stand && (a.stand.phase = 'leave')
      a.anim('airHit') || a.anim('hit') || a.anim('fall')
      a.say('hurt', 0.8)
    }
    if (drag.a.state === 'held') {
      const a = drag.a
      a.facing = mx < a.x - 2 ? -1 : mx > a.x + 2 ? 1 : a.facing
      a.x = mx - drag.dx; a.y = my - drag.dy
    }
    return
  }
  const a = actorAt(mx, my)
  if (!!a !== !!hover) window.pet.mouseOverPet(!!a)
  hover = a
  document.body.style.cursor = a ? 'grab' : 'default'
})
window.addEventListener('mousedown', (e) => {
  if (!hover || e.button !== 0) return
  drag = { a: hover, sx: e.clientX, sy: e.clientY, dx: e.clientX - hover.x, dy: e.clientY - hover.y, moved: false, samples: [[e.clientX, e.clientY, now()]] }
  document.body.style.cursor = 'grabbing'
})
window.addEventListener('mouseup', (e) => {
  if (!drag) return
  const d = drag; drag = null
  const a = d.a
  document.body.style.cursor = 'grab'
  if (d.moved) {
    // throw: velocity from the last few mouse samples
    const s = d.samples, p = s[0], q = s[s.length - 1], dt = Math.max(16, q[2] - p[2]) / 1000
    let vx = (q[0] - p[0]) / dt, vy = (q[1] - p[1]) / dt
    const sp = Math.hypot(vx, vy), max = 4200
    if (sp > max) { vx *= max / sp; vy *= max / sp }
    a.px = a.x; a.py = a.y
    a.state = 'air'; a.surf = null
    if (settings.physics) { a.vx = vx; a.vy = vy; a.tumble = sp > 700 } else { a.vx = 0; a.vy = 0; a.tumble = false }
    if (a.tumble) { a.anim('fall') || a.anim('airHit'); if (sp > 1800) sfx('ドォン', a.x, a.y - 60, { size: 40, life: 600, fill: '#f4efe4' }) }
    return
  }
  clearTimeout(clickTimer)
  if (e.detail >= 2) summon(a)
  else clickTimer = setTimeout(() => {
    const r = Math.random()
    if (r < 0.4) a.act('taunt', 'taunt') || a.say('taunt')
    else if (r < 0.7) signature(a)
    else a.act('intro', 'intro') || a.say('intro')
  }, 260)
})
window.addEventListener('contextmenu', (e) => { if (hover) { e.preventDefault(); window.pet.openPanel() } })

// ------------------------------------------------------------------ simulation
function think(a, t) {
  if (a.busy || frozen?.has(a) || drag?.a === a) return
  if (a.state !== 'idle' || t < a.nextThink) return
  a.nextThink = t + rnd(3500, 10000)
  if (!settings.wander) return
  const s = a.surf && surfaces().find((p) => p.id === a.surf.id && a.x >= p.x1 - 6 && a.x <= p.x2 + 6)
  if (!s) return
  const r = Math.random()
  // hop up onto a window top that is close by
  if (settings.physics && r < 0.22 && a.has('jumpUp')) {
    const up = surfaces().filter((p) => !p.floor && p.y < a.y - 40 && a.y - p.y < 520 && p.x2 - p.x1 > 120 && Math.abs((p.x1 + p.x2) / 2 - a.x) < 700)
    if (up.length) return jump(a, pick(up))
  }
  if (r < 0.32 && a.isMain) { a.act('taunt'); return }
  // walk along this surface; sometimes straight off the edge of a window
  const offEdge = !s.floor && Math.random() < 0.3
  const tx = offEdge ? (Math.random() < 0.5 ? s.x1 - 40 : s.x2 + 40) : rnd(s.x1 + 40, s.x2 - 40)
  if (Math.abs(tx - a.x) < 60) return
  a.target = tx; a.state = 'walk'; a.facing = Math.sign(tx - a.x); a.anim('walk') || a.anim('idle')
}
function jump(a, p) {
  const tx = rnd(p.x1 + 40, p.x2 - 40), apex = a.y - p.y + 90
  const vy = -Math.sqrt(2 * G * apex), tUp = -vy / G, tDown = Math.sqrt(2 * 90 / G)
  a.vx = (tx - a.x) / (tUp + tDown); a.vy = vy; a.facing = Math.sign(a.vx) || a.facing
  a.state = 'air'; a.surf = null; a.tumble = false
  a.anim('jumpUp')
}

function stepActor(a, dt, t) {
  if (!isFinite(a.x) || !isFinite(a.y)) { const f = geometry.floors[0]; a.teleport((f.x1 + f.x2) / 2, f.top + 40); a.vx = a.vy = 0; a.state = 'air'; a.surf = null }
  a.px = a.x; a.py = a.y
  if (frozen?.has(a)) return
  if (a.fade) { a.alpha = Math.max(0, Math.min(1, a.alpha + a.fade * dt * 1.6)) }
  if (a.temp && a.alpha < 1 && !a.fade) a.alpha = Math.min(1, a.alpha + dt * 3)
  const ms = dt * 1000
  a.body.step(ms)
  if (a.stand) stepStand(a, ms, dt)
  if (a.state === 'held') return
  if (a.rewind) return
  if (a.state === 'act' && a.body.done) a.idle()
  if (a.state === 'walk') {
    const sp = WALK * a.sc * dt
    a.x += Math.sign(a.target - a.x) * Math.min(sp, Math.abs(a.target - a.x))
    if (Math.abs(a.target - a.x) < 1) a.idle()
  }
  if (a.state === 'down') {
    a.vx *= Math.pow(0.02, dt); a.x += a.vx * dt
    if (a.getting) { if (a.body.done || t > a.downT) a.idle() }
    else if (t > a.downT) { if (a.anim('getup', false)) { a.getting = true; a.downT = t + 2500 } else a.idle() }
  }
  // riding a window top: follow it, fall when it leaves
  if (a.surf && a.state !== 'air') {
    const s = surfaces().find((p) => p.id === a.surf.id && a.x >= p.x1 - 6 && a.x <= p.x2 + 6)
    if (!s) { a.vx = a.state === 'walk' ? a.facing * WALK * a.sc : 0; a.state = 'air'; a.vy = 0; a.surf = null; a.anim('fall') || a.anim('jumpUp') || a.anim('idle') }
    else {
      if (!s.floor && a.surf.x1 != null) a.x += s.x1 - a.surf.x1
      a.surf = { id: s.id, x1: s.x1 }; a.y = s.y
    }
  }
  if (a.state === 'air') {
    a.vy = Math.min(a.vy + G * dt, 3600)
    const ny = a.y + a.vy * dt
    let nx = a.x + a.vx * dt
    // walls and ceiling of the whole layer
    const L = worldLeft() + 16, R = worldRight() - 16, top = a.height * a.sc * 0.9
    if (nx < L || nx > R) {
      nx = Math.max(L, Math.min(R, nx))
      if (Math.abs(a.vx) > 600) { impact(a, nx, a.y - a.height * a.sc / 2, Math.abs(a.vx)); a.facing = -a.facing }
      a.vx = -a.vx * 0.5
    }
    let landed = null
    if (a.vy > 0) {
      for (const s of surfaces()) {
        if (nx >= s.x1 && nx <= s.x2 && a.y <= s.y + 0.5 && ny >= s.y && (!landed || s.y < landed.y)) landed = s
      }
    }
    if (ny < top && a.vy < 0) { a.vy = -a.vy * 0.4; impact(a, nx, 4, 700) }
    a.x = nx
    if (landed) {
      a.y = landed.y; a.surf = { id: landed.id, x1: landed.x1 }
      land(a, a.vy, t)
    } else {
      a.y = ny
      // a jump arc switches to the falling half of the animation
      if (!a.tumble && a.vy > 0 && a.body.action === a.entry.anims.jumpUp && a.entry.anims.fall == null) {}
    }
    // fell below every surface (e.g. window closed over a gap): put back on the floor
    if (a.y > H + 200) { const f = floorUnder(a.x); a.teleport(Math.max(f.x1 + 40, Math.min(f.x2 - 40, a.x)), f.y); a.state = 'idle'; a.surf = { id: 'floor' + geometry.floors.indexOf(f) } }
  }
  // history for rewinds (30 Hz, 5 s)
  a.histT += dt
  if (a.histT >= 1 / 30) { a.histT = 0; a.hist.push([a.x, a.y, a.facing, a.body.action, a.body.i]); if (a.hist.length > 150) a.hist.shift() }
}
function land(a, v, t) {
  a.vy = 0
  if (a.tumble) {
    // MUGEN knockdown: hit the ground, bounce once if it was hard, lie there, get up
    if (v > HARD_LANDING) impact(a, a.x, a.y, v)
    if (v > HARD_LANDING * 1.5 && !a.bounced) { a.bounced = true; a.vy = -v * 0.3; a.vx *= 0.6; a.state = 'air'; a.y -= 1; a.surf = null; a.anim('bounce', false) || a.anim('fall'); return }
    a.tumble = false; a.bounced = false
    a.state = 'down'; a.downT = t + 1000; a.anim('lie') || a.anim('bounce', false)
    a.say('hurt')
  } else {
    a.tumble = false; a.vx = 0
    if (a.onLand) { const f = a.onLand; a.onLand = null; a.idle(); f(); return }
    if (a.state !== 'act') { a.idle(); if (v > 500 && a.has('land')) { a.state = 'act'; a.anim('land', false) } }
  }
}
function impact(a, x, y, v) {
  shake = Math.max(shake, Math.min(16, v / 160))
  spark(x, y - 10, v > 2000 ? 3 : 2); hitSound(Math.min(1, v / 2200))
  if (v > 1500) { burst(x, y - 20, 300); sfx(pick(['ドゴォ', 'バァン', 'ドン']), x, y - 50, { size: 44, life: 700, fill: '#f4efe4' }) }
}
function stepStand(a, ms, dt) {
  const st = a.stand, e = a.entry.stand
  st.player.step(ms); st.t += ms
  // the Stand drifts after its user instead of being glued on
  const rushing = st.phase === 'rush'
  const tx = a.x + (rushing ? Math.abs(e.rushOffsetX ?? 46) : (e.offsetX || 0)) * a.sc * a.facing
  const k = 1 - Math.pow(rushing ? 0.0001 : 0.004, dt)
  st.x += (tx - st.x) * k; st.y += (a.y - st.y) * k
  if (st.phase === 'summon') { st.alpha = Math.min(1, st.alpha + ms / 260); if (st.player.done) { st.phase = 'idle'; st.player.set(e.idle) } }
  else if (rushing && st.player.done) { st.phase = 'idle'; st.player.set(e.idle) }
  else if (st.phase === 'leave') { st.alpha -= ms / 320; if (st.alpha <= 0) a.stand = null }
  if (a.state === 'air' || a.state === 'held' || a.state === 'down') { if (a.stand && st.phase !== 'leave') st.phase = 'leave' }
}

function stepRewind(a, dt) {
  if (!a.rewind || !a.rewind.length) return
  const n = Math.max(1, Math.round(a.rewind.length * dt / 1.6))
  let h
  for (let k = 0; k < n && a.rewind.length; k++) h = a.rewind.pop()
  if (!h) return
  a.px = a.x; a.py = a.y
  a.x = h[0]; a.y = h[1]; a.facing = h[2]
  if (a.body.action !== h[3]) a.body.set(h[3])
  a.body.i = Math.min(h[4], a.body.frames.length - 1); a.body.t = 0
  if (!a.rewind.length) { a.rewind = null; a.hist = []; a.state = 'air'; a.vx = 0; a.vy = 0; a.surf = null }
}

function stepWorld(dt) {
  const t = now()
  for (let k = timers.length - 1; k >= 0; k--) if (t >= timers[k].at) { const f = timers[k].fn; timers.splice(k, 1); f() }
  if (overlay) {
    overlay.t += dt * 1000
    if (overlay.kind === 'bitesdust' || overlay.kind === 'zero') for (const a of actors) stepRewind(a, dt)
    if (overlay.t >= overlay.dur) endOverlay()
  }
  const sdt = dt * timeScale
  for (const a of actors) { think(a, t); if (!a.rewind) stepActor(a, sdt, t) }
  for (const f of fx) { f.t += dt * 1000; if (f.p) f.p.step(dt * 1000) }
  if (fx.length) fx = fx.filter((f) => f.t < f.life && !(f.kind === 'spark' && f.p.done))
  shake = Math.max(0, shake - dt * 40)
}

// ------------------------------------------------------------------ rendering
const snap = (v) => Math.round(v * DPR) / DPR
function frame(t) {
  if (paused || VIDEO) return
  const dt = Math.min(0.1, (t - last) / 1000)
  // pacing: while anything moves, the display's own refresh (vsync; 144/165/200 Hz panels get it all);
  // calm desktop → 60 sim steps; battery → 60 / 30. Calm frames rarely repaint anything anyway.
  const lively = overlay || fx.length || drag || actors.some((a) => a.state !== 'idle' || (a.stand && a.stand.phase !== 'idle'))
  const cap = settings.fpsCap === 'max' ? 1000 : settings.fpsCap === 30 || settings.fpsCap === 60 ? settings.fpsCap : battery ? (lively ? 60 : 30) : (lively ? 1000 : 60)
  if (t - last < 1000 / cap - 1.5) { requestAnimationFrame(frame); return }
  last = t
  acc += dt
  let n = 0
  while (acc >= SIM && n < 12) { stepWorld(SIM); acc -= SIM; n++ }
  if (n === 12) acc = 0
  render(acc / SIM)
  fps = fps * 0.95 + (1 / Math.max(dt, 0.001)) * 0.05
  requestAnimationFrame(frame)
}
let last = now(), acc = 0, fps = 60, paints = 0

// The box a character can ever occupy (body + Stand, either facing), measured once from its frames.
function measure(a) {
  const sc = a.sc, e = a.entry, st = e.stand
  let L = 40, T = 60
  const scan = (action, dx = 0, dy = 0) => {
    for (const f of a.char.frames(action)) {
      const s = a.char.sprites.get(`${f.g}_${f.i}`); if (!s) continue
      const l = f.x - s.ax + dx, r = l + s.w, t = f.y - s.ay + dy
      L = Math.max(L, Math.abs(l), Math.abs(r)); T = Math.max(T, -t)
    }
  }
  for (const k of ['idle', 'walk', 'intro', 'win', 'taunt', 'special', 'hit', 'airHit', 'fall', 'bounce', 'lie', 'getup', 'jumpUp', 'land']) if (e.anims[k] != null) scan(e.anims[k])
  if (st) { scan(st.idle, st.offsetX || 0, st.offsetY || 0); scan(st.summon, st.offsetX || 0, st.offsetY || 0); if (st.rush != null) scan(st.rush, Math.abs(st.rushOffsetX ?? 46), st.offsetY || 0) }
  L = Math.min(L, 420); T = Math.min(T, 360)
  a.box = { w: Math.ceil((L * 2 + 50) * sc), h: Math.ceil((T + 26) * sc + 40), foot: Math.ceil(14 * sc + 10), sc }
}
function canvasFor(a) {
  if (!a.box || a.box.sc !== a.sc) { measure(a); if (a.cv) { a.cv.remove(); a.cv = null } }
  if (!a.cv) {
    a.cv = document.createElement('canvas'); a.cv.className = 'actor'
    a.cv.style.width = a.box.w + 'px'; a.cv.style.height = a.box.h + 'px'
    a.cv.width = Math.round(a.box.w * DPR); a.cv.height = Math.round(a.box.h * DPR)
    a.g = a.cv.getContext('2d')
    over.before(a.cv)
    a.key = null
  }
  return a.cv
}

function render(alpha) {
  const sx = shake ? Math.round(rnd(-shake, shake)) : 0, sy = shake ? Math.round(rnd(-shake, shake) * 0.6) : 0
  for (const a of actors) {
    const cv = canvasFor(a)
    const x = snap(a.px + (a.x - a.px) * alpha), y = snap(a.py + (a.y - a.py) * alpha)
    const sc = a.sc, b = a.box
    const ox = snap(x - b.w / 2), oy = snap(y - b.h + b.foot)
    cv.style.transform = `translate3d(${ox + sx}px, ${oy + sy}px, 0)`
    cv.style.zIndex = a.isMain ? 3 : a.temp ? 2 : 1
    const st = a.stand, e = a.entry.stand
    const rushing = st && st.phase === 'rush'
    const bob = st ? Math.round(Math.sin(st.t / 420) * 3 * sc / 2) : 0
    const still = !!(frozen?.has(a) && overlay && overlay.kind === 'timestop')
    const ground = a.state === 'held' ? null : a.state === 'air' ? groundBelow(a.x, a.y) : y
    const shadow = ground != null && ground - y < b.foot + 200 ? Math.round(ground - y) : null
    const key = [a.body.action, a.body.i, a.facing, Math.round(a.alpha * 32), still, shadow,
      st ? [st.player.action, st.player.i, Math.round(st.x - x), Math.round(st.y - y), bob, Math.round(st.alpha * 32)] : 0].join()
    if (key === a.key) { // nothing new to paint: just keep the hit-test rects in step with the move
      if (a.rect) { a.rect.x += x - a.lx; a.rect.y += y - a.ly }
      if (a.standRect) { a.standRect.x += x - a.lx; a.standRect.y += y - a.ly }
      a.lx = x; a.ly = y
      continue
    }
    a.key = key; a.lx = x; a.ly = y; paints++
    const g = a.g
    ctx = g
    g.setTransform(DPR, 0, 0, DPR, -ox * DPR, -oy * DPR) // draw in screen coordinates
    g.clearRect(ox, oy, b.w, b.h)
    if (a.alpha <= 0) { a.rect = a.standRect = null; ctx = octx; continue }
    if (shadow != null && shadow >= 0) {
      const k = Math.max(0.25, 1 - shadow / 500)
      g.globalAlpha = 0.22 * k * a.alpha; g.fillStyle = '#000'
      g.beginPath(); g.ellipse(x, y + Math.min(shadow, b.foot - 6) - 2, 24 * sc * k, 4.5 * sc * k, 0, 0, Math.PI * 2); g.fill(); g.globalAlpha = 1
    }
    const drawStand = () => {
      a.standRect = st.player.draw(g, snap(st.x), snap(st.y + (e.offsetY || 0) * sc + (rushing ? 0 : bob - 4 * sc)), a.facing, sc, Math.max(0, st.alpha) * a.alpha * (rushing ? 1 : 0.94))
    }
    a.standRect = null
    if (st && e && !rushing) drawStand()
    if (still) g.filter = 'grayscale(1) contrast(1.25) brightness(0.95)'
    a.rect = a.body.draw(g, x, y, a.facing, sc, a.alpha)
    if (still) g.filter = 'none'
    if (st && e && rushing) drawStand()
    ctx = octx
  }

  // screen-sized layers: painted only while something is on them, cleared once afterwards
  const busyUnder = !!overlay, busyOver = fx.length > 0 || (overlay && overlay.kind === 'timestop' || overlay?.kind === 'erase')
  if (busyUnder || under.dirty) {
    uctx.setTransform(DPR, 0, 0, DPR, 0, 0); uctx.clearRect(0, 0, W, H)
    if (overlay) { ctx = uctx; drawOverlayBack(overlay); ctx = octx }
    under.dirty = busyUnder
  }
  if (busyOver || over.dirty) {
    octx.setTransform(DPR, 0, 0, DPR, 0, 0); octx.clearRect(0, 0, W, H)
    ctx = octx
    for (const f of fx) drawFx(f, () => {})
    if (overlay) drawOverlayFront(overlay)
    over.dirty = busyOver
  }
}function groundBelow(x, y) {
  let best = null
  for (const s of surfaces()) if (x >= s.x1 && x <= s.x2 && s.y >= y - 1 && (best == null || s.y < best)) best = s.y
  return best
}

function drawFx(f, grow) {
  const k = f.t / f.life
  if (f.kind === 'text') {
    const pop = k < 0.1 ? 0.5 + (k / 0.1) * 0.65 : 1.15 - Math.min(0.15, (k - 0.1) * 0.5)
    ctx.save()
    ctx.globalAlpha = k > 0.72 ? 1 - (k - 0.72) / 0.28 : 1
    ctx.translate(f.x, f.y - f.rise * k); ctx.rotate(f.rot); ctx.scale(pop, pop)
    ctx.font = f.font === 'en' ? `700 ${f.size}px Bahnschrift, "Segoe UI", sans-serif` : `900 ${f.size}px "Yu Gothic UI", "Yu Gothic", Meiryo, sans-serif`
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round'
    if (f.font === 'en') { // a black caption box, like a manga name tag
      const w = ctx.measureText(f.text).width + 26
      ctx.fillStyle = '#140b16'; ctx.fillRect(-w / 2, -f.size * 0.72, w, f.size * 1.4)
      ctx.fillStyle = f.fill; ctx.fillText(f.text, 0, 1)
      grow(f.x - w, f.y - f.size * 2, w * 2, f.size * 3)
    } else {
      ctx.lineWidth = f.size / 5.5; ctx.strokeStyle = f.color; ctx.strokeText(f.text, 0, 0)
      ctx.fillStyle = f.fill; ctx.fillText(f.text, 0, 0)
      const w = f.size * f.text.length * 1.3
      grow(f.x - w / 2, f.y - f.size * 2 - f.rise, w, f.size * 3 + f.rise)
    }
    ctx.restore()
  } else if (f.kind === 'spark') {
    const r = f.p.draw(ctx, f.x, f.y, 1, f.s * settings.scale / 2)
    if (r) grow(r.x, r.y, r.w, r.h)
  } else if (f.kind === 'lines') {
    ctx.save(); ctx.translate(f.x, f.y)
    ctx.globalAlpha = 1 - k; ctx.strokeStyle = '#140b16'
    let s = f.seed
    for (let i = 0; i < 46; i++) {
      s = (s * 9301 + 49297) % 233280; const ang = (s / 233280) * Math.PI * 2
      const r0 = 60 + k * 160, r1 = r0 + 120 + (i % 5) * 40
      ctx.lineWidth = 1 + (i % 3)
      ctx.beginPath(); ctx.moveTo(Math.cos(ang) * r0, Math.sin(ang) * r0); ctx.lineTo(Math.cos(ang) * r1, Math.sin(ang) * r1); ctx.stroke()
    }
    ctx.restore(); grow(f.x - 500, f.y - 500, 1000, 1000)
  } else if (f.kind === 'cutin') drawCutin(f, k)
  else if (f.kind === 'vs') drawVs(f, k)
}

// ease helpers
const easeOut = (x) => 1 - Math.pow(1 - Math.max(0, Math.min(1, x)), 3)
function band(x1, x2, cy, h, skew, open, fill = true) {
  const hh = (h / 2) * open
  ctx.beginPath()
  ctx.moveTo(x1 - 40, cy - hh + skew); ctx.lineTo(x2 + 40, cy - hh - skew); ctx.lineTo(x2 + 40, cy + hh - skew); ctx.lineTo(x1 - 40, cy + hh + skew); ctx.closePath()
}
function drawCutin(f, k) {
  const t = f.t, open = t < 160 ? easeOut(t / 160) : t > f.life - 220 ? easeOut((f.life - t) / 220) : 1
  const h = Math.min(260, (f.x2 - f.x1) * 0.2), skew = 26
  ctx.save()
  band(f.x1, f.x2, f.cy, h + 16, skew, open); ctx.fillStyle = '#140b16'; ctx.fill()
  band(f.x1, f.x2, f.cy, h, skew, open); ctx.fillStyle = tonePattern(); ctx.fill()
  ctx.clip()
  // speed lines streaming right to left
  ctx.strokeStyle = 'rgba(20,16,20,0.55)'
  for (let i = 0; i < 26; i++) {
    const yy = f.cy - h / 2 + ((i * 37) % h), xx = f.x2 - ((t * 3.2 + i * 211) % (f.x2 - f.x1 + 400))
    ctx.lineWidth = 1 + (i % 3); ctx.beginPath(); ctx.moveTo(xx, yy); ctx.lineTo(xx + 160 + (i % 4) * 60, yy); ctx.stroke()
  }
  // portrait slides in
  const img = f.img
  if (img.complete && img.naturalWidth) {
    const ph = h * 1.35, pw = img.naturalWidth * (ph / img.naturalHeight)
    const slide = easeOut((t - 80) / 380)
    const px = f.x1 + (f.x2 - f.x1) * 0.08 - (1 - slide) * 500 + t * 0.03
    ctx.imageSmoothingEnabled = false
    ctx.drawImage(img, px, f.cy - ph * 0.42, pw, ph)
  }
  // name
  const nx = f.x1 + (f.x2 - f.x1) * 0.56, slam = t < 260 ? 1 : easeOut((t - 260) / 160)
  ctx.globalAlpha = slam
  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic'
  ctx.font = `700 ${Math.round(h * 0.3)}px Bahnschrift, sans-serif`
  const title = f.title.toUpperCase()
  ctx.lineWidth = 10; ctx.lineJoin = 'round'; ctx.strokeStyle = '#140b16'; ctx.strokeText(title, nx, f.cy + h * 0.06)
  ctx.fillStyle = '#f4efe4'; ctx.fillText(title, nx, f.cy + h * 0.06)
  ctx.fillStyle = '#d7261e'; ctx.fillRect(nx, f.cy + h * 0.13, Math.min(ctx.measureText(title).width, 520) * slam, 8)
  ctx.font = `700 ${Math.round(h * 0.11)}px Bahnschrift, sans-serif`; ctx.fillStyle = '#140b16'
  ctx.fillText(f.sub.toUpperCase(), nx + 2, f.cy + h * 0.29)
  ctx.restore()
}
function drawVs(f, k) {
  const t = f.t, open = t < 180 ? easeOut(t / 180) : t > f.life - 240 ? easeOut((f.life - t) / 240) : 1
  const w = f.x2 - f.x1, h = Math.min(230, w * 0.17)
  const rows = [[f.A, f.iA, f.cy - h * 0.58, 1, '#f4efe4'], [f.B, f.iB, f.cy + h * 0.58, -1, '#e8ddc6']]
  ctx.save()
  for (const [a, img, cy, dir, paper] of rows) {
    ctx.save()
    band(f.x1, f.x2, cy, h + 14, 18 * dir, open); ctx.fillStyle = '#140b16'; ctx.fill()
    band(f.x1, f.x2, cy, h, 18 * dir, open); ctx.fillStyle = tonePattern(); ctx.fill(); ctx.clip()
    if (img.complete && img.naturalWidth) {
      const ph = h * 1.5, pw = img.naturalWidth * (ph / img.naturalHeight), s = easeOut((t - 60) / 420)
      const px = dir > 0 ? f.x1 + w * 0.12 - (1 - s) * 600 : f.x2 - w * 0.12 - pw + (1 - s) * 600
      ctx.imageSmoothingEnabled = false
      ctx.save(); if (dir < 0) { ctx.translate(px * 2 + pw, 0); ctx.scale(-1, 1) }
      ctx.drawImage(img, px, cy - ph * 0.4, pw, ph); ctx.restore()
    }
    ctx.font = `700 ${Math.round(h * 0.26)}px Bahnschrift, sans-serif`; ctx.textAlign = dir > 0 ? 'right' : 'left'
    const tx = dir > 0 ? f.x2 - w * 0.1 : f.x1 + w * 0.1
    ctx.lineWidth = 9; ctx.lineJoin = 'round'; ctx.strokeStyle = '#140b16'; ctx.strokeText(a.entry.name.toUpperCase(), tx, cy + h * 0.08)
    ctx.fillStyle = paper; ctx.fillText(a.entry.name.toUpperCase(), tx, cy + h * 0.08)
    const sn = standName(a.entry)
    if (sn) { ctx.font = `700 ${Math.round(h * 0.11)}px Bahnschrift, sans-serif`; ctx.fillStyle = '#d7261e'; ctx.fillText(`「${sn.toUpperCase()}」`, tx, cy + h * 0.27) }
    ctx.restore()
  }
  // VS stamp
  const s = t < 300 ? 0 : t < 420 ? 1.6 - easeOut((t - 300) / 120) * 0.6 : 1
  if (s) {
    ctx.translate((f.x1 + f.x2) / 2, f.cy); ctx.rotate(-0.12); ctx.scale(s * open, s * open)
    ctx.font = `900 ${Math.round(h * 0.75)}px Bahnschrift, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
    ctx.lineWidth = 16; ctx.strokeStyle = '#140b16'; ctx.strokeText('VS', 0, 0)
    ctx.fillStyle = '#d7261e'; ctx.fillText('VS', 0, 0)
  }
  ctx.restore()
}

function drawOverlayBack(o) {
  const t = o.t, a = o.a
  const cx = a.x, cy = a.y - a.height * a.sc * 0.55
  const R = Math.hypot(W, H)
  if (o.kind === 'timestop') {
    // sphere of inverted colour bursts out, collapses, leaving a still, grey world
    const grow = Math.min(1, t / 650), shrink = t > 650 ? Math.min(1, (t - 650) / 500) : 0
    const r = R * easeOut(grow) * (1 - easeOut(shrink))
    const out = t > o.dur - 500 ? (o.dur - t) / 500 : 1
    if (t < 650 + 500) drawCaps(o.caps)
    else drawCaps(o.gray, 1), out < 1 && drawCaps(o.caps, 1 - out)
    if (r > 1) { ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.clip(); drawCaps(o.inv); ctx.restore() }
    if (t < 1150) { ctx.save(); ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.lineWidth = 6; ctx.beginPath(); ctx.arc(cx, cy, Math.max(1, r), 0, Math.PI * 2); ctx.stroke(); ctx.restore() }
    if (t > 1150 && out === 1) { // clock ticks: a faint pulse from the user
      const p = ((t - 1150) % 900) / 900
      ctx.save(); ctx.globalAlpha = 0.25 * (1 - p); ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(cx, cy, 60 + p * 400, 0, Math.PI * 2); ctx.stroke(); ctx.restore()
    }
  } else if (o.kind === 'erase') {
    const fadeIn = Math.min(1, t / 250), fadeOut = t > o.dur - 400 ? (o.dur - t) / 400 : 1
    drawCaps(o.caps)
    ctx.save(); ctx.globalAlpha = fadeIn * fadeOut
    // the erased seconds: the world smears sideways in slices while only the King moves
    for (const c of o.red) {
      const n = o.slices.length, sh = c.h / n, bh = c.bmp.height / n
      for (let i = 0; i < n; i++) {
        const dx = o.slices[i] * (t / 1000) * 140
        ctx.drawImage(c.bmp, 0, i * bh, c.bmp.width, bh, c.x + dx, c.y + i * sh, c.w, sh + 1)
      }
    }
    ctx.restore()
    ctx.fillStyle = `rgba(0,0,0,${0.25 * fadeIn * fadeOut})`; ctx.fillRect(0, 0, W, H)
  } else if (o.kind === 'bitesdust' || o.kind === 'zero') {
    const fade = Math.min(1, t / 200) * (t > o.dur - 350 ? (o.dur - t) / 350 : 1)
    drawCaps(o.caps); drawCaps(o.tint, fade)
    // scanlines + a clock running backwards
    ctx.save(); ctx.globalAlpha = 0.18 * fade; ctx.fillStyle = '#000'
    for (let y = (t / 8) % 6; y < H; y += 6) ctx.fillRect(0, y, W, 2)
    ctx.restore()
    for (const f of geometry.floors) {
      const ccx = (f.x1 + f.x2) / 2, ccy = f.top + (f.y - f.top) * 0.45, rr = Math.min(f.x2 - f.x1, f.y - f.top) * 0.28
      ctx.save(); ctx.globalAlpha = 0.55 * fade; ctx.strokeStyle = o.kind === 'zero' ? '#ffd400' : '#fff'; ctx.lineWidth = 6
      ctx.beginPath(); ctx.arc(ccx, ccy, rr, 0, Math.PI * 2); ctx.stroke()
      for (let i = 0; i < 12; i++) { const an = i / 12 * Math.PI * 2; ctx.beginPath(); ctx.moveTo(ccx + Math.cos(an) * rr * 0.86, ccy + Math.sin(an) * rr * 0.86); ctx.lineTo(ccx + Math.cos(an) * rr, ccy + Math.sin(an) * rr); ctx.stroke() }
      const m = -t / 90, hr = -t / 1080
      ctx.lineWidth = 8; ctx.beginPath(); ctx.moveTo(ccx, ccy); ctx.lineTo(ccx + Math.cos(hr) * rr * 0.5, ccy + Math.sin(hr) * rr * 0.5); ctx.stroke()
      ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(ccx, ccy); ctx.lineTo(ccx + Math.cos(m) * rr * 0.8, ccy + Math.sin(m) * rr * 0.8); ctx.stroke()
      ctx.restore()
    }
  } else if (o.kind === 'heaven') {
    // days fly past: the light cycles over the desktop and streaks rush by
    const fade = Math.min(1, t / 400) * (t > o.dur - 500 ? (o.dur - t) / 500 : 1)
    const phase = (t / 1100) % 1, day = Math.sin(phase * Math.PI)
    ctx.fillStyle = `rgba(${Math.round(16 + 200 * day)},${Math.round(20 + 170 * day)},${Math.round(70 + 130 * day)},${0.5 * fade})`
    ctx.fillRect(0, 0, W, H)
    // sun by day, moon by night, each crossing the sky in about a second
    for (const f of geometry.floors) {
      const half = (t / 550) % 2 < 1, p = (t / 550) % 1
      const x = f.x1 + (f.x2 - f.x1) * p, y = f.top + (f.y - f.top) * (0.75 - Math.sin(p * Math.PI) * 0.6)
      ctx.save(); ctx.globalAlpha = 0.85 * fade
      ctx.fillStyle = half ? '#fff6d8' : '#dfe6ff'
      ctx.beginPath(); ctx.arc(x, y, half ? 46 : 34, 0, Math.PI * 2); ctx.fill()
      if (!half) { ctx.globalCompositeOperation = 'destination-out'; ctx.beginPath(); ctx.arc(x + 14, y - 8, 30, 0, Math.PI * 2); ctx.fill() }
      ctx.restore()
    }
    ctx.save(); ctx.globalAlpha = 0.5 * fade; ctx.strokeStyle = '#fff'
    for (let i = 0; i < 40; i++) {
      const y = (i * 97.3) % H, x = W - ((t * (2 + (i % 5)) + i * 331) % (W + 600))
      ctx.lineWidth = 1 + (i % 3); ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 300, y); ctx.stroke()
    }
    ctx.restore()
  }
}
function drawOverlayFront(o) {
  if (o.kind === 'timestop' && o.t < 140) { ctx.fillStyle = `rgba(255,255,255,${0.5 * (1 - o.t / 140)})`; ctx.fillRect(0, 0, W, H) }
  if (o.kind === 'erase' && o.t > o.dur - 200) { ctx.fillStyle = `rgba(255,255,255,${0.4 * (o.dur - o.t) / 200})`; ctx.fillRect(0, 0, W, H) }
}

// ------------------------------------------------------------------ life: random encounters, stats
setInterval(() => {
  if (!settings.encounters || paused || fighting || overlay || !main || main.busy) return
  if (Math.random() < 0.18) fight()
}, 4 * 60 * 1000)
if (!VIDEO) setInterval(() => window.pet.command('stats', { fps: Math.round(fps), actors: actors.length, battery, hz: geometry.hz }), 2000)

// ------------------------------------------------------------------ boot
if (!VIDEO) { await setMain(settings.petId); await syncParty(); requestAnimationFrame(frame) }
else window.__video = {
  log: [], desk: null,
  get t() { return vclock },
  advance(ms) {
    acc += ms / 1000
    while (acc >= SIM - 1e-9) { vclock += SIM * 1000; stepWorld(SIM); acc -= SIM }
    render(Math.max(0, acc / SIM))
  },
  setPlatforms(p) { platforms = p },
  setGeometry(g) { geometry = g },
  set(patch) { settings = { ...settings, ...patch } },
  setMain, syncParty, jump, think, spawn, remove, summon, rush, signature, ability, fight, knock, walkTo, sfx, label, menacing, burst, spark, impact, cutin, floorUnder,
  get actors() { return actors }, get main() { return main }, set main(a) { main = a }, get overlay() { return overlay }, get fighting() { return fighting },
}
// for the debug runner (PET_STEPS "js" steps)
window.__pet = { actors, ability: () => ability(main), fight, spawn, remove, summon, rush, signature, knock, floorUnder, jump, surfaces, get platforms() { return platforms }, get main() { return main }, get fps() { return fps } }
window.__errors = []
window.addEventListener('error', (e) => window.__errors.push(String(e.message)))
window.addEventListener('unhandledrejection', (e) => window.__errors.push(String(e.reason && e.reason.message || e.reason)))
