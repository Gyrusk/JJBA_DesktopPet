// Ambient combat: rivals occasionally spar, briefly and right where they stand. A spar is small (a few
// sparks between two characters), short (a few seconds), rare (cooldowns per pair and overall), limited
// to two participants, and stops the moment you pick one of them up. Modes:
//   peaceful  never;  ambient (default) rarely, only real rivals;  active more often;  manual only from the menu.
import { world, rnd, chance, clamp, hitSound, after } from './core.js'
import { bond, lineOf } from './social.js'
import { spark, say, lines } from './fx.js'
import { setTask, interrupt, available, notify } from './brain.js'
import { cinematicVs } from './cinematic.js'
import { abilityFor, useAbility } from './abilities.js'

const MODE = {
  peaceful: null,
  ambient: { heat: 0.45, global: 8 * 60000, pair: 25 * 60000, mul: 0.35, maxFights: 1 },
  active: { heat: 0.2, global: 90000, pair: 5 * 60000, mul: 1.2, maxFights: 2 },
  manual: null,
}
let nextGlobal = 60000
const pairCool = new Map()
const pairKey = (a, b) => (a.uid < b.uid ? a.uid + b.uid : b.uid + a.uid)
export const fights = new Set()
export const combatStats = { started: 0, autonomous: 0 }

/** Would `a` like to spar with someone nearby right now? */
export function sparCandidate(a) {
  const S = world.settings, M = MODE[S.combat]
  if (!M || S.dnd || world.screenshot || fights.size >= M.maxFights || world.t < nextGlobal) return null
  if (a.cfg.mode === 'passive' || a.cfg.mode === 'stay' || a.energy < 0.3) return null
  let best = null
  for (const o of world.actors) {
    if (o === a || o.cfg.mode === 'passive' || !available(o) || o.state === 'sit' || Math.abs(o.x - a.x) > 700 || Math.abs(o.y - a.y) > 4) continue
    const b = bond(a.lore, o.lore)
    if (b.heat < M.heat) continue
    if ((pairCool.get(pairKey(a, o)) || 0) > world.t) continue
    if (a.recall('spar-lost', o, 180000) && a.T.agg < 0.6) continue
    const score = b.heat * (0.2 + a.T.agg) * M.mul * a.energy
    if (!best || score > best.score) best = { o, score, friendly: b.type === 'friendly_rival' || b.warmth > 0.2 }
  }
  return best
}

/** A short spar between a and o. Returns false if it could not start. */
export function startSpar(a, o, { friendly = false, manual = false } = {}) {
  if (a === o || a.removed || o.removed || !available(a) || !available(o, { sleepingOk: manual })) return false
  if (fights.size >= 2 || fights.has(a) || fights.has(o)) return false
  const M = MODE[world.settings.combat] || MODE.active
  nextGlobal = world.t + M.global
  pairCool.set(pairKey(a, o), world.t + M.pair)
  const f = { a, o, friendly, phase: 'approach', t0: world.t, ended: false, nextHit: 0 }
  fights.add(a); fights.add(o)
  combatStats.started++; if (!manual) combatStats.autonomous++
  const end = (why) => {
    if (f.ended) return
    f.ended = true
    fights.delete(a); fights.delete(o)
    for (const x of [a, o]) { x.stopRush(); x.dismiss(); if (x.task?.fight === f) x.task = null; if (x.state === 'walk') x.idle() }
  }
  // `a` drives the spar; `o` only watches for it breaking (a may be held or frozen and not thinking)
  const mk = (me, other) => ({ name: 'spar', fight: f, locked: true, with: other, t0: world.t, update: (x) => {
    if (me === a) return drive(f)
    if (!f.ended && (broken(a) || broken(o) || world.t - f.t0 > 16000)) f.end('broken')
    return !f.ended
  }, end: (x, why) => { if (why !== 'done') end(why) } })
  interrupt(a, 'replaced'); interrupt(o, 'replaced')
  if (o.state === 'sleep' || o.state === 'sit') o.rise()
  setTask(a, mk(a, o)); setTask(o, mk(o, a))
  f.end = end
  return true
}

const broken = (x) => x.removed || x.state === 'held' || x.state === 'air' || x.frozenUntil > world.t
function drive(f) {
  const { a, o } = f
  if (f.ended) return false
  if (broken(a) || broken(o) || world.t - f.t0 > 16000) { f.end('broken'); return false }
  const gap = Math.max(a.sc, o.sc) * 46 * 1.9
  if (f.phase === 'approach') {
    const mid = (a.x + o.x) / 2, dir = Math.sign(o.x - a.x) || 1
    const ta = mid - dir * gap / 2, to = mid + dir * gap / 2
    let close = true
    for (const [x, t] of [[a, ta], [o, to]]) {
      if (Math.abs(x.x - t) > 10) { close = false; if (x.state === 'idle' || x.state === 'act' && x.animName !== 'hit') x.walkTo(t, 1.1) }
      else if (x.state === 'walk') x.idle()
    }
    if (!close && world.t - f.t0 < 6000) return true
    if (a.state === 'walk') a.idle(); if (o.state === 'walk') o.idle()
    a.face(o.x); o.face(a.x)
    f.phase = 'face'; f.t1 = world.t
    if (!f.friendly) { say(a, lineOf(a.lore, 'wary'), 1500); after(700, () => !f.ended && say(o, lineOf(o.lore, 'wary'), 1500)) }
    if (world.settings.cinematic) cinematicVs(a, o)
    a.summon(true); o.summon(true)
    notify({ x: (a.x + o.x) / 2, y: a.y - 40, by: a, kind: 'spar' })
    return true
  }
  if (f.phase === 'face') {
    if (world.t - f.t1 < (world.settings.cinematic ? 1700 : 700)) return true
    f.phase = 'clash'; f.t2 = world.t; f.dur = rnd(1300, 2700)
    for (const x of [a, o]) { if (!x.rush(true)) x.act('special') || x.act('taunt'); x.say('rush', 0.6) }
    return true
  }
  if (f.phase === 'clash') {
    a.face(o.x); o.face(a.x)
    if (world.t > f.nextHit) {
      f.nextHit = world.t + rnd(140, 260)
      const mx = (a.x + o.x) / 2 + rnd(-14, 14), my = Math.min(a.y, o.y) - Math.max(a.headY, o.headY) * rnd(0.4, 0.75)
      spark(mx, my, chance(0.8) ? 0 : 1, Math.min(a.sc, o.sc) / 2)
      hitSound(0.22)
      for (const x of [a, o]) if (!x.stand && x.state === 'idle') x.act(chance(0.5) ? 'special' : 'taunt')
    }
    if (world.t - f.t2 < f.dur) return true
    // result
    a.stopRush(); o.stopRush()
    if (f.friendly) {
      lines((a.x + o.x) / 2, Math.min(a.y, o.y) - 60, { n: 10, r0: 14, r1: 40 })
      say(a, lineOf(a.lore, 'won'), 1800); after(900, () => say(o, lineOf(o.lore, 'friend'), 1800))
      a.remember('spar-draw', o); o.remember('spar-draw', a)
      f.phase = 'after'; f.t3 = world.t
      return true
    }
    const pa = 0.5 + (a.T.agg - o.T.agg) * 0.3
    const win = chance(pa) ? a : o, lose = win === a ? o : a
    // the winner may finish with their Stand ability (active mode only, and only some abilities)
    const ab = world.settings.combat === 'active' && chance(0.35) && abilityFor(win.entry)
    if (ab && ['explode', 'emerald', 'slash', 'shot', 'flame', 'hamon'].includes(ab.kind)) useAbility(win, { rule: ab, target: lose, quiet: true })
    else {
      spark((a.x + o.x) / 2, Math.min(a.y, o.y) - lose.headY * 0.55, 2, lose.sc / 2)
      hitSound(0.4)
      lose.knock(Math.sign(lose.x - win.x) * rnd(220, 340), -rnd(480, 620))
    }
    win.remember('spar-won', lose); lose.remember('spar-lost', win)
    after(600, () => { if (!win.removed && win.grounded) { win.act(chance(0.6) ? 'win' : 'taunt'); say(win, lineOf(win.lore, 'won'), 1800) } })
    after(2400, () => { if (!lose.removed) say(lose, lineOf(lose.lore, 'lost'), 1600) })
    f.phase = 'after'; f.t3 = world.t
    return true
  }
  if (f.phase === 'after') {
    if (world.t - f.t3 < 1200) return true
    f.end('done')
    return false
  }
  return false
}

/** Stop every fight at once (e.g. switching to Peaceful). */
export function stopAllFights() {
  const seen = new Set()
  for (const x of fights) { const f = x.task?.fight; if (f && !seen.has(f)) { seen.add(f); f.end('stopped') } }
  fights.clear()
}
