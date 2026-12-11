// Stand abilities, scaled down to the pets' own little world. They freeze, move, heal or bump other
// characters and draw small effects around them. None of them touches your screen, windows or apps:
// there is no screen capture, no full-screen tint and no screen shake.
import { world, rnd, pick, chance, clamp, after, surfaceAt, hitSound, floorUnder } from './core.js'
import { bond, lineOf } from './social.js'
import { spark, ring, particles, explosion, streak, lines, addFx, say } from './fx.js'
import { setTask, interrupt, notify } from './brain.js'
import { cinematicCutin } from './cinematic.js'
import { reactToAbility } from './talk.js'

let RULES = []
export function initAbilities(data) {
  RULES = (data.rules || []).map((r) => ({ ...r, re: new RegExp(r.match, 'i') }))
}
const standName = (e) => (e.stand && e.stand.name) || e.standName || ''
const cache = new Map()
/** The ability rule for a character, or null (then "Use Ability" is a plain Stand rush, if it has one). */
export function abilityFor(entry) {
  if (cache.has(entry.id)) return cache.get(entry.id)
  const sn = standName(entry)
  const r = RULES.find((x) => x.re.test(sn)) || RULES.find((x) => x.re.test(entry.id)) || null
  cache.set(entry.id, r)
  return r
}
const BENIGN = new Set(['heal', 'life', 'hamon'])
const chest = (a) => ({ x: a.x, y: a.y - a.headY * 0.55 })
const others = (a) => world.actors.filter((o) => o !== a && !o.removed && o.alpha > 0.5)
function nearest(a, pred, maxD = 650) {
  let best = null, bd = maxD
  for (const o of others(a)) { const d = Math.hypot(o.x - a.x, o.y - a.y); if (d < bd && pred(o)) { bd = d; best = o } }
  return best
}

/** Small chance an idle character uses a harmless ability on its own (or a rough one in Active mode). */
export function autonomousAbility(a) {
  const S = world.settings
  if (S.dnd || world.screenshot) return null
  const r = abilityFor(a.entry)
  if (!r || !a.ready('ability')) return null
  if (r.kind === 'heal') {
    const t = nearest(a, (o) => (o.state === 'down' || o.pinned > world.t) && bond(a.lore, o.lore).warmth > -0.2, 700)
    return t ? { rule: r, target: t, score: 4 } : null
  }
  if (r.kind === 'life') return { rule: r, score: 0.05 + a.T.play * 0.1 }
  if (S.combat === 'active' && !BENIGN.has(r.kind)) {
    const t = nearest(a, (o) => bond(a.lore, o.lore).heat > 0.3 && o.cfg.mode !== 'passive', 600)
    return t ? { rule: r, target: t, score: 0.12 * (0.3 + a.T.agg) } : null
  }
  return null
}

/** Use a's ability. opts: { rule, target, quiet }. Returns true if something happened. */
export function useAbility(a, { rule = abilityFor(a.entry), target = null, quiet = false } = {}) {
  if (a.removed || !a.grounded || a.state === 'down' || a.frozenUntil > world.t) return false
  if (a.state === 'sit' || a.state === 'sleep') { a.rise(() => useAbility(a, { rule, target, quiet })); return true }
  if (!rule) { // no special power: a Stand rush, or the signature move
    if (a.rush()) { a.say('rush', 0.6); burstAt(a, 5); return true }
    return a.act('special', { voice: 'special' }) || a.act('taunt')
  }
  const fn = KINDS[rule.kind]
  if (!fn) return false
  if (!target) target = pickTarget(a, rule.kind)
  if (target && (target.removed || target.cfg.mode === 'passive' && !BENIGN.has(rule.kind))) target = null
  a.cooldown('ability', (rule.cooldown || 20) * 1000)
  interrupt(a, 'replaced')
  const task = { name: 'ability', locked: true, t0: world.t, update: () => world.t - task.t0 < (task.ms || 1500) }
  setTask(a, task)
  if (target) a.face(target.x)
  if (world.settings.cinematic && !quiet) cinematicCutin(a, rule.label)
  a.say(rule.kind === 'timestop' ? 'timestop' : 'super', 0.7) || a.say('special', 0.7)
  task.ms = fn(a, target) || 1500
  notify({ x: a.x, y: a.y - 40, by: a, loud: ['explode', 'timestop', 'erase'].includes(rule.kind), kind: 'ability' })
  // when it's over, one or two of the others say what they make of it
  if (world.settings.bubbles !== false) after(task.ms + 250, () => {
    const near = world.actors.filter((o) => o !== a && !o.removed && Math.abs(o.x - a.x) < 900).sort(() => Math.random() - 0.5).slice(0, 2)
    near.forEach((o, k) => after(k * 1500, () => reactToAbility(o, rule.kind, a)))
  })
  return true
}
function pickTarget(a, kind) {
  if (kind === 'heal') return nearest(a, (o) => o.state === 'down' || o.pinned > world.t) || nearest(a, (o) => bond(a.lore, o.lore).warmth > 0.3)
  if (BENIGN.has(kind) || kind === 'timestop' || kind === 'heaven' || kind === 'erase') return null
  return nearest(a, (o) => bond(a.lore, o.lore).heat > 0.1) || nearest(a, () => true, 500)
}
function burstAt(a, n) {
  for (let k = 0; k < n; k++) after(120 + k * 140, () => { if (a.removed) return; spark(a.x + a.facing * rnd(60, 110) * a.sc / 2, a.y - a.headY * rnd(0.45, 0.75), pick([0, 1]), a.sc / 2); hitSound(0.2) })
}
const freeze = (o, ms, tint = '') => { o.frozenUntil = world.t + ms; o.tint = tint; if (o.state === 'walk') o.idle() }
function flinch(o, push = 0) { if (!o || o.removed) return; if (push && o.grounded) o.knock(push, -260); else o.flinch(); o.remember('hit-by-ability') }

const KINDS = {
  // The World / Star Platinum: everyone else stops for a few seconds and loses their colour
  timestop(a) {
    a.summon(true)
    const c = chest(a)
    ring(c.x, c.y, { r0: 10, r1: 260, life: 700, color: '#ffffff', width: 3, alpha: 0.9 })
    ring(c.x, c.y, { r0: 4, r1: 180, life: 900, color: '#6a4bd6', width: 2, alpha: 0.6 })
    const ms = rnd(3500, 5000)
    for (const o of others(a)) freeze(o, ms, 'grayscale(1) contrast(1.25) brightness(0.95)')
    after(ms - 300, () => ring(c.x, c.y, { r0: 200, r1: 8, life: 400, color: '#ffffff', width: 2, alpha: 0.6 }))
    after(ms, () => a.dismiss())
    // the one who stopped time may take a few steps
    after(600, () => { if (!a.removed && a.grounded && chance(0.6)) a.walkTo(a.x + a.facing * rnd(60, 160)) })
    return ms
  },
  // King Crimson: the others skip a moment; Diavolo is simply somewhere else
  erase(a) {
    const ms = 1300
    for (const o of others(a)) freeze(o, ms, 'grayscale(1) sepia(1) saturate(5) hue-rotate(-40deg) brightness(0.8)')
    a.fade = -1
    after(450, () => {
      if (a.removed) return
      const s = a.surf && surfaceAt(a.surf.id, a.x)
      const x1 = s ? s.x1 + 40 : a.x - 300, x2 = s ? s.x2 - 40 : a.x + 300
      a.teleport(clamp(a.x + pick([-1, 1]) * rnd(180, 420), x1, x2), a.y)
      a.facing = -a.facing; a.fade = 1
      lines(a.x, a.y - a.headY / 2, { n: 12, color: '#d7261e', r0: 18, r1: 60 })
    })
    return ms
  },
  // Killer Queen: a small explosion on the target (or just in front)
  explode(a, t) {
    a.summon(true)
    const x = t ? t.x : a.x + a.facing * 160, y = t ? t.y - t.headY * 0.4 : a.y - 30
    if (t) ring(x, y, { r0: 30, r1: 6, life: 500, color: '#ff7ab8', width: 2 })
    after(650, () => {
      explosion(x, y, 0.9)
      hitSound(0.35)
      if (t && !t.removed) flinch(t, Math.sign(t.x - a.x || 1) * rnd(200, 300))
      after(600, () => a.dismiss())
    })
    return 1600
  },
  // Crazy Diamond: fixes whoever is hurt
  heal(a, t) {
    a.summon(true)
    if (!t) { particles(a.x, a.y - a.headY * 0.6, { n: 10, colors: ['#ff9ec8', '#fff'], spread: 50, up: 90, gravity: -40, life: 900 }); after(1000, () => a.dismiss()); return 1200 }
    if (Math.abs(t.x - a.x) > 140 && a.grounded) a.walkTo(t.x - Math.sign(t.x - a.x) * 80, 1.3)
    after(400, () => {
      if (t.removed) return
      particles(t.x, t.y - t.headY * 0.5, { n: 16, colors: ['#ff9ec8', '#fff', '#c3a6ff'], spread: 60, up: 140, gravity: -30, life: 1100, shape: 'diamond', size: 5 })
      ring(t.x, t.y - t.headY * 0.5, { r1: 70, color: '#ff9ec8', life: 600 })
      t.pinned = 0; t.frozenUntil = 0
      if (t.state === 'down') { t.downUntil = world.t; t.getting = false }
      t.energy = Math.min(1, t.energy + 0.4)
      t.remember('healed', a)
      if (chance(0.6)) say(t, bond(t.lore, a.lore).warmth > 0.2 ? 'Thanks.' : 'Hmph.', 1600)
      after(900, () => a.dismiss())
    })
    return 2000
  },
  // Gold Experience: flowers and butterflies
  life(a) {
    a.summon(true)
    const x = a.x + a.facing * rnd(40, 100), y = a.y
    flowers(x, y, 5)
    butterflies(x, y - 30)
    after(1600, () => a.dismiss())
    return 1800
  },
  // Gold Experience Requiem: the target goes back to where it was
  zero(a, t) {
    a.summon(true)
    if (!t) return KINDS.life(a)
    const p = t.past(2800)
    ring(t.x, t.y - t.headY / 2, { r1: 90, color: '#ffd400', life: 700 })
    freeze(t, 900, 'sepia(1) saturate(3) hue-rotate(5deg)')
    after(900, () => { if (t.removed || !p) return; t.state = 'air'; t.surf = null; t.teleport(p.x, p.y - 2); t.vx = t.vy = 0; t.facing = p.facing; ring(t.x, t.y - t.headY / 2, { r0: 90, r1: 6, color: '#ffd400', life: 500 }) })
    after(1500, () => a.dismiss())
    return 1700
  },
  // Hierophant Green: a handful of emeralds
  emerald(a, t) {
    a.summon(true)
    const s = chest(a)
    const tx = t ? t.x : a.x + a.facing * 320, ty = t ? t.y - t.headY * 0.5 : s.y
    for (let k = 0; k < 9; k++) after(250 + k * 55, () => {
      const y0 = s.y + rnd(-14, 14), y1 = ty + rnd(-18, 18)
      emeraldShot(s.x + a.facing * 30, y0, tx + rnd(-10, 10), y1)
    })
    after(650, () => { if (t && !t.removed) { flinch(t); particles(t.x, ty, { n: 10, colors: ['#34d17a', '#b8ffd6'], spread: 70, up: 100, shape: 'diamond', size: 5 }) } })
    after(1400, () => a.dismiss())
    return 1600
  },
  // Silver Chariot: a flurry of thrusts
  slash(a, t) {
    a.summon(true)
    if (t && Math.abs(t.x - a.x) > 160) a.walkTo(t.x - Math.sign(t.x - a.x) * 110, 1.5)
    a.rush()
    for (let k = 0; k < 6; k++) after(200 + k * 110, () => {
      const x = (t ? t.x : a.x + a.facing * 120) + rnd(-20, 20), y = (t ? t.y - t.headY * 0.55 : a.y - a.headY * 0.55) + rnd(-25, 25)
      streak(x - a.facing * 50, y + rnd(-10, 10), x + a.facing * 40, y + rnd(-10, 10), { life: 160, color: '#e8eef8', width: 2 })
    })
    after(800, () => { if (t && !t.removed) flinch(t, Math.sign(t.x - a.x || 1) * 160) })
    after(1300, () => a.dismiss())
    return 1500
  },
  // Made in Heaven: everyone speeds up
  heaven(a) {
    a.summon(true)
    const ms = 4500
    for (const o of world.actors) { o.speed = 2.6; o.speedUntil = world.t + ms / 2.6 }
    for (let k = 0; k < 12; k++) after(k * 320, () => { for (const o of world.actors) if (!o.removed && Math.random() < 0.5) streak(o.x - 60, o.y - rnd(10, o.headY), o.x + 60, o.y - rnd(10, o.headY), { life: 200, color: '#ffffff', width: 1, alpha: 0.7 }) })
    for (const o of world.actors) if (o !== a && o.state === 'idle' && chance(0.6)) o.walkTo(o.x + rnd(-260, 260))
    after(ms / 2.6, () => a.dismiss())
    return ms / 2.6
  },
  // D4C: two characters trade places
  swap(a, t) {
    const o = t || pick(others(a))
    if (!o) return 800
    const [ax, ay, ox, oy] = [a.x, a.y, o.x, o.y]
    a.fade = -1; o.fade = -1
    after(350, () => {
      if (a.removed || o.removed) return
      a.state = 'air'; o.state = 'air'; a.surf = o.surf = null
      a.teleport(ox, oy - 2); o.teleport(ax, ay - 2); a.vx = a.vy = o.vx = o.vy = 0
      a.fade = 1; o.fade = 1
      ring(a.x, a.y - a.headY / 2, { r1: 50, color: '#f0c14b', life: 400 }); ring(o.x, o.y - o.headY / 2, { r1: 50, color: '#f0c14b', life: 400 })
    })
    return 1000
  },
  // Echoes Act 3: the target becomes too heavy to move
  pin(a, t) {
    a.summon(true)
    if (!t) { after(900, () => a.dismiss()); return 1000 }
    after(300, () => {
      if (t.removed) return
      t.pinned = world.t + 4500
      if (t.state === 'walk') t.idle()
      lines(t.x, t.y, { n: 10, r0: 10, r1: 34, life: 500 })
      ring(t.x, t.y - 4, { r0: 30, r1: 10, life: 500, color: '#141014', width: 2 })
    })
    after(1200, () => a.dismiss())
    return 1400
  },
  // Stone Free: reels the target in on a string
  string(a, t) {
    a.summon(true)
    if (!t || !t.grounded) { after(900, () => a.dismiss()); return 1000 }
    const x0 = t.x, x1 = a.x + Math.sign(t.x - a.x) * 90
    const f = addFx({ x: (a.x + t.x) / 2, y: a.y - 40, rx: Math.abs(t.x - a.x) / 2 + 30, ry: 80, life: 900, draw: (g, k) => {
      g.strokeStyle = '#3aa0ff'; g.lineWidth = 2; g.globalAlpha = 1 - k * 0.6
      g.beginPath(); g.moveTo(a.rx + a.facing * 16, a.ry - a.headY * 0.55); g.lineTo(t.rx, t.ry - t.headY * 0.5); g.stroke(); g.globalAlpha = 1
    } })
    after(250, () => { if (!t.removed && t.grounded) { t.state = 'air'; t.surf = null; t.tumble = true; t.vx = (x1 - x0) / 0.55; t.vy = -520; t.play('airHit') } })
    after(1100, () => a.dismiss())
    return 1300
  },
  // Sticky Fingers: zips into the ground and comes out somewhere else
  zip(a) {
    a.summon(true)
    zipper(a.x, a.y)
    a.fade = -1
    after(500, () => {
      if (a.removed) return
      const s = a.surf && surfaceAt(a.surf.id, a.x)
      const x = clamp(a.x + pick([-1, 1]) * rnd(200, 450), (s ? s.x1 : a.x - 500) + 40, (s ? s.x2 : a.x + 500) - 40)
      a.teleport(x, a.y); zipper(x, a.y); a.fade = 1; a.dismiss()
    })
    return 1100
  },
  // The Hand: erases the space between them
  pull(a, t) {
    a.summon(true)
    a.rush()
    const x = a.x + a.facing * 90
    addFx({ x, y: a.y - a.headY / 2, r: 70, life: 380, draw: (g, k) => { g.globalAlpha = 1 - k; g.strokeStyle = '#141014'; g.lineWidth = 6; g.beginPath(); g.arc(x, a.y - a.headY / 2, 46, -1.2 + k, 1.2 + k); g.stroke(); g.globalAlpha = 1 } })
    after(250, () => {
      if (t && !t.removed && t.grounded && Math.abs(t.y - a.y) < 5) { t.teleport(a.x + a.facing * 80 * a.sc / 2 + a.facing * 40, t.y); t.flinch(); t.face(a.x) }
    })
    after(900, () => a.dismiss())
    return 1000
  },
  // Magician's Red: a small flame burst
  flame(a, t) {
    a.summon(true)
    const x = t ? t.x : a.x + a.facing * 140, y = t ? t.y - t.headY * 0.4 : a.y - 40
    for (let k = 0; k < 4; k++) after(200 + k * 120, () => particles(x + rnd(-14, 14), y + 20, { n: 10, colors: ['#ff4b1f', '#ffb13b', '#fff2a8'], spread: 30, up: 220, gravity: -120, size: 4, life: 600 }))
    after(500, () => t && !t.removed && flinch(t, Math.sign(t.x - a.x || 1) * 160))
    after(1200, () => a.dismiss())
    return 1400
  },
  // Hamon: a ripple of light
  hamon(a, t) {
    const c = chest(a)
    for (let k = 0; k < 3; k++) after(k * 160, () => ring(c.x + a.facing * 20, c.y, { r0: 6, r1: 60, life: 450, color: '#ffd84a', width: 2 }))
    particles(c.x + a.facing * 20, c.y, { n: 12, colors: ['#ffd84a', '#fff'], spread: 60, up: 80, gravity: 0, life: 600 })
    if (t && Math.abs(t.x - a.x) < 140) after(300, () => flinch(t, Math.sign(t.x - a.x || 1) * 140))
    a.act('special')
    return 900
  },
  // Heaven's Door: the target turns into a book for a moment
  book(a, t) {
    a.summon(true)
    if (!t) { after(900, () => a.dismiss()); return 1000 }
    freeze(t, 3000, 'sepia(0.7) brightness(1.1)')
    particles(t.x, t.y - t.headY * 0.6, { n: 8, colors: ['#f4efe4', '#ffffff'], spread: 50, up: 60, gravity: 20, size: 7, life: 1400 })
    after(1000, () => a.dismiss())
    return 1200
  },
  // Purple Haze: a little cloud; whoever is in it gets dizzy
  haze(a, t) {
    a.summon(true)
    const x = t ? t.x : a.x + a.facing * 140
    particles(x, a.y - 20, { n: 22, colors: ['#9b59d0', '#c79bea'], spread: 50, up: 40, gravity: -10, size: 8, life: 1600, shape: 'petal', r: 160 })
    after(500, () => { if (t && !t.removed && t.grounded && t.A.ids.dizzy != null) { t.state = 'down'; t.play('dizzy'); t.downUntil = world.t + 2200; t.getting = true } })
    after(1300, () => a.dismiss())
    return 1500
  },
  // Cream: vanishes into the void and reappears further along
  void(a) {
    a.summon(true)
    const x0 = a.x, x1 = a.x + a.facing * rnd(200, 360)
    a.fade = -1
    addFx({ x: (x0 + x1) / 2, y: a.y - a.headY / 2, rx: Math.abs(x1 - x0) / 2 + 60, ry: 60, life: 700, draw: (g, k) => { g.globalAlpha = 0.85 * (1 - Math.abs(k - 0.5) * 2) ; g.fillStyle = '#141014'; g.beginPath(); g.arc(x0 + (x1 - x0) * k, a.y - a.headY / 2, 30, 0, Math.PI * 2); g.fill(); g.globalAlpha = 1 } })
    after(700, () => { if (a.removed) return; const s = a.surf && surfaceAt(a.surf.id, a.x); a.teleport(s ? clamp(x1, s.x1 + 30, s.x2 - 30) : x1, a.y); a.fade = 1; a.dismiss() })
    return 1100
  },
  // Sex Pistols / Emperor: a ricocheting shot
  shot(a, t) {
    a.summon(true)
    const s = chest(a), tx = t ? t.x : a.x + a.facing * 400, ty = t ? t.y - t.headY * 0.5 : s.y
    after(300, () => { streak(s.x + a.facing * 20, s.y, tx, ty, { life: 160, color: '#ffe28a', width: 2 }); hitSound(0.2) })
    after(460, () => { if (t && !t.removed) { flinch(t); spark(tx, ty, 0, t.sc / 2) } })
    after(1000, () => a.dismiss())
    return 1200
  },
}

function emeraldShot(x1, y1, x2, y2) {
  addFx({ x: (x1 + x2) / 2, y: (y1 + y2) / 2, rx: Math.abs(x2 - x1) / 2 + 16, ry: Math.abs(y2 - y1) / 2 + 16, life: 320, draw: (g, k) => {
    const x = x1 + (x2 - x1) * k, y = y1 + (y2 - y1) * k
    g.save(); g.translate(x, y); g.rotate(Math.PI / 4); g.fillStyle = '#34d17a'; g.fillRect(-4, -4, 8, 8); g.strokeStyle = '#0d5a2f'; g.lineWidth = 1.5; g.strokeRect(-4, -4, 8, 8); g.restore()
  } })
}
function zipper(x, y) {
  addFx({ x, y: y - 6, rx: 60, ry: 20, life: 700, draw: (g, k) => {
    const w = 50 * Math.sin(Math.min(1, k * 2) * Math.PI / 2) * (1 - Math.max(0, k - 0.7) / 0.3)
    g.strokeStyle = '#c9c9d4'; g.lineWidth = 2
    g.beginPath(); g.moveTo(x - w, y - 6); g.lineTo(x + w, y - 6); g.stroke()
    for (let i = -w; i < w; i += 6) { g.beginPath(); g.moveTo(x + i, y - 9); g.lineTo(x + i, y - 3); g.stroke() }
  } })
}
function flowers(x, y, n) {
  const fl = Array.from({ length: n }, (_, k) => ({ x: x + (k - (n - 1) / 2) * 14 + rnd(-4, 4), h: rnd(10, 22), c: pick(['#ff6fa8', '#ffd84a', '#ffffff', '#ff9a3c']) }))
  addFx({ x, y: y - 20, rx: n * 10 + 20, ry: 30, life: 4000, draw: (g, k) => {
    const grow = Math.min(1, k * 5), fade = k > 0.85 ? 1 - (k - 0.85) / 0.15 : 1
    g.globalAlpha = fade
    for (const f of fl) {
      const h = f.h * grow
      g.strokeStyle = '#3c9a4a'; g.lineWidth = 2; g.beginPath(); g.moveTo(f.x, y); g.lineTo(f.x, y - h); g.stroke()
      g.fillStyle = f.c; g.fillRect(f.x - 3, y - h - 3, 6, 6); g.fillStyle = '#ffd84a'; g.fillRect(f.x - 1, y - h - 1, 2, 2)
    }
    g.globalAlpha = 1
  } })
}
function butterflies(x, y) {
  const bs = Array.from({ length: 3 }, () => ({ ph: rnd(0, 6), vx: rnd(-40, 40), c: pick(['#ffd84a', '#ff9ec8', '#8fd3ff']) }))
  addFx({ x, y: y - 60, r: 130, life: 3000, draw: (g, k, f) => {
    const t = f.t / 1000
    g.globalAlpha = k > 0.8 ? 1 - (k - 0.8) / 0.2 : 1
    for (const b of bs) {
      const bx = x + b.vx * t + Math.sin(t * 2 + b.ph) * 16, by = y - t * 35 + Math.sin(t * 5 + b.ph) * 6
      const flap = Math.abs(Math.sin(t * 14 + b.ph)) * 5 + 1
      g.fillStyle = b.c; g.fillRect(bx - flap - 1, by - 2, flap, 4); g.fillRect(bx + 1, by - 2, flap, 4)
      g.fillStyle = '#141014'; g.fillRect(bx - 0.5, by - 3, 1.5, 6)
    }
    g.globalAlpha = 1
  } })
}
