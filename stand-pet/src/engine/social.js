// Who is who, and how any two characters feel about each other.
// Data: data/lore.json (per-character traits, groups, canon pair overrides). Every pair gets a bond, even
// characters that never met: hand-picked relations first, then the same person in another era, then
// shared or opposed groups, then hero/villain, then plain strangers.
const DEFAULT_T = { soc: 0.5, agg: 0.35, cur: 0.5, nrg: 0.5, play: 0.4, ind: 0.5, loy: 0.5, rest: 0.5 }
let L = null
const byPet = new Map()
const pairs = new Map()
const cache = new Map()

export function initLore(lore) {
  L = lore
  byPet.clear(); pairs.clear(); cache.clear()
  for (const [key, c] of Object.entries(lore.characters)) for (const id of c.ids) byPet.set(id, key)
  for (const [a, b, type, strength = 0.7, canon = true, note = ''] of lore.relations) {
    pairs.set(a + '|' + b, { type, strength, canon, note, from: a })
    pairs.set(b + '|' + a, { type: type === 'mentor' ? 'student' : type === 'leader' ? 'follower' : type, strength, canon, note, from: a })
  }
}

/** Lore for a pet id; unknown characters (custom packs) get neutral traits. */
export function loreOf(entry) {
  const key = byPet.get(entry.id)
  const c = key && L.characters[key]
  if (!c) return { key: 'pet:' + entry.id, name: entry.name, part: entry.part || 0, groups: entry.groups || [], t: { ...DEFAULT_T, ...(entry.traits || {}) }, lines: entry.lines || [], hero: false, villain: false }
  return { key, ...c, t: { ...DEFAULT_T, ...c.t } }
}

const BOND = (type) => (L.bonds[type] || L.bonds.stranger)
function make(type, strength, extra = {}) {
  const b = BOND(type === 'student' ? 'mentor' : type === 'follower' ? 'leader' : type)
  return { type, strength, warmth: b.warmth * strength, heat: b.heat * strength, ...extra }
}

/** How a feels about b (mostly symmetric; mentor/student and leader/follower have a direction). */
export function bond(a, b) {
  const k = a.key + '|' + b.key
  let r = cache.get(k)
  if (r) return r
  r = compute(a, b)
  cache.set(k, r)
  return r
}
function compute(a, b) {
  if (a.key === b.key) return make('self', 0.8, { note: 'a mirror image' })
  const p = pairs.get(a.key + '|' + b.key)
  if (p) return make(p.type, p.strength, { canon: p.canon, note: p.note })
  if (a.person && a.person === b.person) return make('self', 0.9, { note: 'the same person, another time' })
  const shared = a.groups.filter((g) => b.groups.includes(g))
  if (shared.length) {
    const g = L.groups[shared[0]]
    if (g.leader && g.leader === a.key) return make('leader', 0.6)
    if (g.leader && g.leader === b.key) return make('follower', 0.6)
    return make(g.bond, 0.6, { note: g.label })
  }
  const opposed = a.groups.some((g) => (L.groups[g]?.opposes || []).some((o) => b.groups.includes(o))) ||
    b.groups.some((g) => (L.groups[g]?.opposes || []).some((o) => a.groups.includes(o)))
  if (opposed) return make('enemy', 0.5)
  if ((a.hero && b.villain) || (a.villain && b.hero)) return make('enemy', 0.3, { note: 'from different stories' })
  if (a.villain && b.villain) return make('neutral', 0.6, { note: 'wary of each other' })
  if (a.part && a.part === b.part) return make('neutral', 0.5)
  return make('stranger', 0.6, { note: 'never met' })
}

export const BOND_LABEL = {
  family: 'family', best_friend: 'best friends', friend: 'friends', love: 'sweet on them', mentor: 'their mentor', student: 'their student',
  leader: 'their leader', follower: 'serves them', ally: 'allies', friendly_rival: 'friendly rivals', self: 'another self',
  neutral: 'neutral', stranger: 'strangers', rival: 'rivals', enemy: 'enemies',
}

/** A short line this character might say (for the optional speech bubbles). */
let voiceHook = null
/** talk.js plugs each character's own voice in here. */
export function setVoiceHook(fn) { voiceHook = fn }
export function lineOf(lore, mood = 'idle') {
  if (voiceHook) { const v = voiceHook(lore, mood); if (v) return v }
  const own = lore.lines || []
  const generic = {
    idle: ['…', 'Hm.', 'Hmm…'],
    greet: ['Hey.', 'Yo!', 'Oh, it\'s you.'],
    friend: ['♪', 'Ha ha!', 'Good to see you.'],
    wary: ['…', 'Tch.', 'What do you want?'],
    grabbed: ['Hey!', 'Put me down!', 'Oi!', 'Wh-'],
    thrown: ['Hmph.', 'Ow…', 'Was that necessary?'],
    sleep: ['z', 'z z', 'Zzz…'],
    wake: ['…huh?', '*yawn*', 'Mm.'],
    won: ['Heh.', 'Too slow.', 'Hmph.'],
    lost: ['Tch…', 'Not bad.', 'Ugh…'],
    see: ['!?', 'Whoa.', 'What was that?'],
  }[mood] || ['…']
  if (mood === 'idle' || mood === 'greet' || mood === 'won') return Math.random() < 0.6 && own.length ? own[Math.floor(Math.random() * own.length)] : generic[Math.floor(Math.random() * generic.length)]
  return generic[Math.floor(Math.random() * generic.length)]
}
