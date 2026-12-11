// What the characters say: their own voices, scripted scenes between specific characters, small talk built
// from both characters' voices (so every pair sounds like *them*), group scenes, Stand moments, and
// remarks about the time, the crowd, or the kind of app you're in. Data: data/talk/*.json.
import { world, after, pick, chance } from './core.js'
import { bond } from './social.js'
import { say } from './fx.js'

let V = {}, SCENES = [], GENERIC = [], SOLO = [], FALLBACK = {}, STAND = [], AREACT = {}
const seen = new Map()          // scene id -> when it last played
const recent = new Map()        // actor uid -> last few lines (no repeats)
let nextSolo = 0

export function initTalk(data) {
  V = data.voices || {}; SCENES = data.scenes || []; GENERIC = data.generic || []; SOLO = data.solo || []; FALLBACK = data.fallback || {}
  STAND = data.stand || []; AREACT = data.abilityReact || {}; STANDS = data.stands || {}
}
let STANDS = {}
export const talkReady = () => SCENES.length > 0

const MOOD = { idle: 'i', greet: 'g', friend: 'f', wary: 'v', grabbed: 'h', thrown: 'h', sleep: 's', wake: 'wk', won: 'win', lost: 'lose', see: 'r', watch: 'w', topic: 't', react: 'r' }
export function shortName(a) { return (V[a.lore.key] && V[a.lore.key].n) || String(a.lore.name || a.entry.name).split(/[\s(]/)[0] }
export function standName(a) { return STANDS[a.lore.key] || a.entry.standName || '' }

/** One line from this character's own voice for a context ('t', 'g', or a mood like 'greet'). */
export function voice(a, ctx, other = null) {
  ctx = MOOD[ctx] || ctx
  const own = V[a.lore.key] && V[a.lore.key][ctx]
  let list = own && own.length ? own : FALLBACK[ctx] || FALLBACK.i || ['…']
  const r = recent.get(a.uid) || []
  const fresh = list.filter((l) => !r.includes(l))
  const line = pick(fresh.length ? fresh : list)
  r.push(line); if (r.length > 10) r.shift(); recent.set(a.uid, r)
  return fill(line, { A: a, B: other })
}
/** For social.lineOf: same, from the lore object only (no actor). */
export function voiceForLore(lore, mood) {
  const ctx = MOOD[mood] || mood
  const own = V[lore.key] && V[lore.key][ctx]
  const list = own && own.length ? own : FALLBACK[ctx]
  return list && list.length ? pick(list).replace(/\{B\}/g, 'you') : null
}

function fill(text, cast) {
  return text.replace(/\{([A-D])(?::(\w+)|\.(stand|name))?\}/g, (_, r, ctx, prop) => {
    const who = r === 'B' && !ctx && !prop ? cast.B : cast[r]
    if (!who) return 'you'
    if (prop === 'stand') return standName(who) || 'my Stand'
    if (ctx) { const other = r === 'A' ? cast.B : cast.A; return voice(who, ctx, other) }
    return shortName(who)
  })
}

// ---------------------------------------------------------------- matching
function matches(spec, a) {
  if (spec == null || spec === '*') return true
  const L = a.lore
  if (Array.isArray(spec)) return spec.includes(L.key)
  if (spec.startsWith('group:')) return (L.groups || []).includes(spec.slice(6))
  if (spec.startsWith('part:')) return String(L.part) === spec.slice(5)
  if (spec === 'villain') return !!L.villain
  if (spec === 'hero') return !L.villain
  if (spec === 'stand') return !!a.can.stand
  return L.key === spec
}
const REL = { friend: ['friend', 'best_friend', 'ally', 'love'], rival: ['rival', 'enemy'], friendly_rival: ['friendly_rival'], family: ['family'], mentor: ['mentor'], student: ['student'], leader: ['leader'], follower: ['follower'], self: ['self'], stranger: ['stranger'], neutral: ['neutral'] }
function relOk(rel, a, b) { return !rel || (REL[rel] || [rel]).includes(bond(a.lore, b.lore).type) }
function whenOk(w, cast) {
  if (!w) return true
  const h = new Date().getHours()
  if (w.hour && !(w.hour[0] <= w.hour[1] ? h >= w.hour[0] && h < w.hour[1] : h >= w.hour[0] || h < w.hour[1])) return false
  const n = world.actors.filter((o) => !o.removed).length
  if (w.count != null && n !== w.count) return false
  if (w.countAtLeast != null && n < w.countAtLeast) return false
  if (w.app && world.app !== w.app) return false
  if (w.sleeping && !(cast[w.sleeping] && cast[w.sleeping].state === 'sleep')) return false
  if (w.awake && cast[w.awake] && cast[w.awake].state === 'sleep') return false
  if (w.standOut && !(cast[w.standOut] && cast[w.standOut].can.stand)) return false
  return true
}
const fresh = (id, ms) => world.t - (seen.get(id) ?? -1e12) > ms

/** The best scene for a meeting a → b: a hand-written one if any fits, else small talk from their voices. */
export function sceneFor(a, b) {
  if (!talkReady()) return null
  const cands = []
  for (const s of SCENES) {
    if (!fresh(s.id, 20 * 60000)) continue
    for (const [x, y] of [[a, b], [b, a]]) {
      if (!matches(s.cast.A, x) || !matches(s.cast.B, y)) continue
      if (s.rel && !relOk(s.rel, x, y)) continue
      if (!whenOk(s.when, { A: x, B: y })) continue
      const spec = (v) => (Array.isArray(v) ? 3 : v === '*' ? 0.4 : 1.4)
      cands.push({ s, cast: { A: x, B: y }, w: (s.w || 1) * (spec(s.cast.A) + spec(s.cast.B)) })
      break
    }
  }
  // a hand-written scene most of the time when there is one; otherwise small talk
  if (cands.length && chance(0.8)) {
    let t = Math.random() * cands.reduce((m, c) => m + c.w, 0)
    for (const c of cands) if ((t -= c.w) <= 0) return c
    return cands[0]
  }
  const g = GENERIC.filter((s) => !s.group && fresh(s.id, 3 * 60000) && relOk(s.rel, a, b) && whenOk(s.when, { A: a, B: b }))
  const any = g.length ? g : GENERIC.filter((s) => !s.group && (s.rel === 'stranger' || s.rel === 'neutral'))
  return any.length ? { s: pick(any), cast: { A: a, B: b } } : null
}
/** A scene for three or more gathered characters. */
export function groupSceneFor(members) {
  if (!talkReady() || members.length < 3) return null
  const [A, B, C] = members.slice().sort(() => Math.random() - 0.5)
  const own = SCENES.filter((s) => s.cast.C && fresh(s.id, 20 * 60000) && matches(s.cast.A, A) && matches(s.cast.B, B) && matches(s.cast.C, C))
  if (own.length) return { s: pick(own), cast: { A, B, C } }
  // a pair inside the group may have something to say, the third chimes in
  const pair = sceneFor(A, B)
  if (pair && pair.s.cast) return { ...pair, extra: C }
  const g = GENERIC.filter((s) => s.group)
  return g.length ? { s: pick(g), cast: { A, B, C } } : null
}

/** A named scene with a chosen cast (tests, the showcase director). */
export function sceneById(id, cast) {
  const s = [...SCENES, ...STAND, ...GENERIC].find((x) => x.id === id)
  return s ? { s, cast } : null
}
/** The scene's lines with everything filled in, without playing it (tests, previews). */
export function sceneText({ s, cast }) { return s.lines.map(([role, text]) => [cast[role] ? shortName(cast[role]) : '?', fill(text, cast)]) }

/** Play a scene: one bubble at a time, each held long enough to read. Returns a controller. */
export function playScene({ s, cast, extra }, { onDone } = {}) {
  seen.set(s.id, world.t)
  const ctl = { done: false, stop() { this.done = true } }
  let k = 0
  const next = () => {
    if (ctl.done) return
    const ln = s.lines[k++]
    if (!ln) { if (extra && !extra.removed && chance(0.6)) say(extra, voice(extra, 'r', cast.A), 2000); ctl.done = true; onDone && onDone(); return }
    const [role, text, action] = ln
    const who = cast[role]
    if (!who || who.removed) { ctl.done = true; onDone && onDone(); return }
    const line = fill(text, cast)
    const ms = Math.min(4600, 1300 + line.length * 55)
    for (const o of Object.values(cast)) if (o && o !== who && !o.removed && o.state === 'idle') o.face(who.x)
    if (who.state === 'idle' || who.state === 'sit') { const other = role === 'A' ? cast.B : cast.A; if (other) who.face(other.x) }
    say(who, line, ms)
    doAction(who, action, cast)
    after(ms + 250, next)
  }
  next()
  return ctl
}
function doAction(a, action, cast) {
  if (!action || a.removed) return
  if (action === 'taunt' || action === 'laugh') { a.act('taunt') || a.act('win') }
  else if (action === 'win') a.act('win') || a.act('taunt')
  else if (action === 'stand') { if (a.can.stand) a.summon() }
  else if (action === 'sit') a.sit()
  else if (action === 'turn') { a.facing = -a.facing; if (a.can.turn) a.act('turn') }
  else if (action === 'away') { const s = a.surf; if (s) a.walkTo(a.x + (Math.random() < 0.5 ? -1 : 1) * 220) }
  else if (action === 'sleep') { if (a.state === 'idle') a.sleep() }
}

/** Something one character might say about the world right now (time, crowd, the app in front). */
export function soloLine(a) {
  if (!talkReady() || world.t < nextSolo || a.state === 'sleep') return null
  const c = []
  for (const e of SOLO) {
    if (!fresh(e.id + a.uid, 25 * 60000)) continue
    if (e.who !== '*' && !(Array.isArray(e.who) && e.who.includes(a.lore.key))) continue
    if (!whenOk(e.when, { A: a })) continue
    const lines = e.by ? e.by[a.lore.key] : e.lines
    if (!lines || !lines.length) continue
    c.push({ e, lines, w: e.who === '*' ? 1 : 4 })
  }
  if (!c.length) return null
  let t = Math.random() * c.reduce((m, x) => m + x.w, 0), got = c[0]
  for (const x of c) if ((t -= x.w) <= 0) { got = x; break }
  seen.set(got.e.id + a.uid, world.t)
  nextSolo = world.t + 90000
  return { text: fill(pick(got.lines), { A: a }), action: got.e.action }
}
export function sayAboutWorld(a) {
  const s = soloLine(a)
  if (!s) return false
  say(a, s.text, Math.min(4600, 1400 + s.text.length * 55))
  if (s.action) after(1800, () => doAction(a, s.action, { A: a }))
  return true
}

// ---------------------------------------------------------------- Stand moments
const ABILITY_REACT = {
  timestop: ['Time… stopped?!', 'Did… everything just freeze?', 'ZA WARUDO?!', 'What just happened?!'],
  erase: ['Wait, when did you move?!', 'Time… skipped?', 'Huh? I lost a second.'],
  explode: ['Whoa!', 'Was that a BOMB?!', 'My ears!'],
  heal: ['Thanks!', 'Good as new!'],
  zero: ['Huh?! It went back?', 'Return to… zero?'],
  life: ['Flowers?', 'A butterfly!', 'Pretty…'],
  heaven: ['Everything is so FAST!', 'Is it… accelerating?'],
  default: ['!?', 'Whoa!', 'What was that?!']
}
export function reactToAbility(o, kind, user) {
  if (o.removed || o.state === 'sleep') return
  const self = ABILITY_REACT[kind] || ABILITY_REACT.default
  const b = bond(o.lore, user.lore)
  let text = pick(self)
  const own = AREACT[kind] && AREACT[kind][o.lore.key]
  if (own) text = own
  else if (b.heat > 0.5 && chance(0.4)) text = voice(o, 'v', user)
  else if (b.warmth > 0.5 && chance(0.3)) text = voice(o, 'r', user)
  say(o, text, 1800)
}
/** Two Stand users meeting: both bring their Stands out and size each other up. */
export function standMeeting(a, b) {
  for (const [x, y] of [[a, b], [b, a]]) {
    const own = STAND.filter((s) => fresh(s.id, 20 * 60000) && matches(s.cast.A, x) && matches(s.cast.B, y))
    if (own.length) return { s: pick(own), cast: { A: x, B: y } }
  }
  if (!a.can.stand || !b.can.stand || !standName(a) || !standName(b)) return null
  const friendly = bond(a.lore, b.lore).warmth > 0.2
  const lines = friendly
    ? [['A', 'Want to see my Stand? {A.stand}!', 'stand'], ['B', 'Nice! Here\'s mine. {B.stand}!', 'stand'], ['A', '{A:r}']]
    : [['A', 'So you\'re a Stand user too.', 'stand'], ['B', '{B.stand}. Remember the name.', 'stand'], ['A', '{A:v}']]
  return { s: { id: 'stand-' + a.lore.key + b.lore.key, lines }, cast: { A: a, B: b } }
}
