// What each character decides to do: a small utility AI. Every few seconds an idle character scores
// the activities it could start (from its personality, energy, the time of day, whether you are around,
// who is nearby and how it feels about them, and what it remembers) and picks one at random weighted by
// those scores. Activities are short tasks that drive the actor (walk, sit, sleep, look, hop, chat...).
// Nothing is scripted end to end, so groups behave a little differently every time.
import { world, rnd, pick, chance, clamp, weighted, surfaces, surfaceAt, floorUnder, after } from './core.js'
import { bond, lineOf } from './social.js'
import { say } from './fx.js'
import { sparCandidate, startSpar } from './combat.js'
import { abilityFor, useAbility, autonomousAbility } from './abilities.js'
import { talkReady, sceneFor, groupSceneFor, playScene, standMeeting, sayAboutWorld } from './talk.js'

const ACTIVITY = { calm: 0.55, normal: 1, lively: 1.6 }
const SOCIAL = { rare: 0.4, normal: 1, often: 1.9 }
const actMul = () => ACTIVITY[world.settings.activity] * (world.batterySaving ? 0.6 : 1)
const socMul = () => SOCIAL[world.settings.social]

export function night() {
  const s = world.settings.schedule
  if (!s || !s.enabled) return false
  const d = new Date(), m = d.getHours() * 60 + d.getMinutes()
  const [sh, sm] = s.sleep.split(':').map(Number), [wh, wm] = s.wake.split(':').map(Number)
  const a = sh * 60 + sm, b = wh * 60 + wm
  return a <= b ? m >= a && m < b : m >= a || m < b
}

/** Free to be asked to do something social (not grabbed, fighting, mid-air, asleep...). */
export function available(o, { sleepingOk = false } = {}) {
  if (o.removed || o.benched || o.busy || o.frozenUntil > world.t || o.alpha < 0.9 || o.task?.audience) return false
  if (o.state === 'air' || o.state === 'held' || o.state === 'down' || o.state === 'act') return false
  if (o.state === 'sleep' && !sleepingOk) return false
  return true
}
const sameGround = (a, b) => a.surf && b.surf && (a.surf.id === b.surf.id || (surfaceAt(a.surf.id, a.x)?.floor && surfaceAt(b.surf.id, b.x)?.floor && Math.abs(a.y - b.y) < 4))
function near(a, maxD) {
  const out = []
  for (const o of world.actors) {
    if (o === a || o.removed) continue
    const d = Math.abs(o.x - a.x) + Math.abs(o.y - a.y) * 1.5
    if (d <= maxD) out.push({ o, d, b: bond(a.lore, o.lore) })
  }
  return out.sort((p, q) => p.d - q.d)
}
const sp = (a) => 46 * a.sc // scale-aware spacing between two characters

// ---------------------------------------------------------------- tasks
function task(name, update, extra = {}) { return { name, update, t0: world.t, ...extra } }
export function setTask(a, t) {
  if (a.task && a.task.end) try { a.task.end(a, 'replaced') } catch {}
  a.task = t
  world.kick()
}
export function interrupt(a, why = 'interrupted') {
  const t = a.task
  if (!t) return
  a.task = null
  if (t.end) try { t.end(a, why) } catch {}
  if (t.partner && t.partner.task && t.partner.task.with === a) interrupt(t.partner, why)
}

const restFor = (ms) => task('rest', (a) => world.t - a.task.t0 < ms)
function walkTask(x, then = null, speed = 1) {
  let started = false
  return task('walk', (a) => {
    if (!started) { started = true; if (!a.walkTo(x, speed)) return then ? then(a) : false }
    if (a.state === 'walk') return true
    return then ? then(a) : false
  })
}
function sitTask(ms, facing = null) {
  let started = false
  return task('sit', (a, dt) => {
    if (!started) { started = true; if (facing) a.face(facing); if (!a.sit()) return false }
    if (a.state !== 'sit') return false
    if (world.t - a.task.t0 > ms) { a.rise(); return false }
    if (chance(dt * 0.05)) a.facing = -a.facing // glance the other way now and then
    return true
  }, { end: (a, why) => { if (why !== 'replaced' && a.state === 'sit') a.rise() } })
}
function sleepTask(ms) {
  let started = false, nextZ = 0
  return task('sleep', (a) => {
    if (!started) { started = true; if (!a.sleep()) return false; a.remember('slept') }
    if (a.state !== 'sleep') return false
    if (world.t > nextZ) { nextZ = world.t + rnd(5000, 9000); say(a, lineOf(a.lore, 'sleep'), 1800) }
    const wakeUp = (!world.away && !night() && a.energy > 0.97) || world.t - a.task.t0 > ms
    if (wakeUp) { wake(a); return false }
    return true
  }, { sleeping: true, end: (a, why) => { if (why !== 'replaced' && a.state === 'sleep') a.rise() } })
}
function wake(a) {
  if (a.state !== 'sleep') return
  a.rise(() => { if (chance(0.5)) setTask(a, stretchTask()) })
  if (chance(0.5)) say(a, lineOf(a.lore, 'wake'), 1600)
  a.remember('woke')
}
function stretchTask() {
  let step = 0
  return task('stretch', (a) => {
    if (a.state === 'act') return true
    step++
    if (step === 1 && a.can.sit && a.A.ids.sitDown != null) return a.act('sitDown', { then: () => a.act('standUp') }) || step < 3
    if (step === 2 && a.can.turn) { a.facing = -a.facing; return a.act('turn') }
    return false
  })
}
function lookTask() {
  let n = 1 + Math.floor(Math.random() * 3), next = 0
  return task('look', (a) => {
    if (a.state === 'act') return true
    if (world.t < next) return true
    if (n-- <= 0) return false
    next = world.t + rnd(700, 1800)
    a.facing = -a.facing
    if (a.can.turn) a.act('turn')
    return true
  })
}
function watchCursorTask(ms) {
  return task('watch', (a) => {
    const c = world.cursor
    if (world.t - a.task.t0 > ms || world.t - c.t > 4000) return false
    if (a.state === 'idle' || a.state === 'sit') a.face(c.x)
    return true
  })
}
function poseTask(name = 'taunt') {
  let started = false
  return task('pose', (a) => {
    if (!started) { started = true; return a.act(name, { voice: chance(0.25) ? 'taunt' : null }) }
    return a.state === 'act'
  })
}
function hopTask(s) {
  let started = false
  return task('hop', (a) => {
    if (!started) { started = true; a.jumpTo(s); return true }
    return a.state === 'air' || (a.state === 'act' && (a.animName === 'jumpStart' || a.animName === 'land' || a.animName === 'crouch'))
  })
}
function standOutTask(ms) {
  let started = false
  return task('stand', (a) => {
    if (!started) { started = true; if (!a.summon()) return false }
    if (!a.stand) return false
    if (world.t - a.task.t0 > ms) { a.dismiss(); return false }
    return true
  }, { end: (a) => a.dismiss() })
}

// --- social: walk over to someone and chat; relax together; gather as a group
function visitTask(o, b) {
  let phase = 'go', lines = 0, nextLine = 0, giveUp = world.t + 9000, scene = null
  const t = task('visit', (a) => {
    if (o.removed) return false
    if (phase === 'go') {
      if (world.t > giveUp || !sameGround(a, o)) return false
      const side = a.x < o.x ? -1 : 1
      const dest = o.x + side * sp(a) * rnd(1.4, 1.9)
      if (Math.abs(a.x - dest) > 18) { if (a.state !== 'walk' || Math.abs(a.target - dest) > 30) a.walkTo(dest); return true }
      if (a.state === 'walk') a.idle()
      if (o.state === 'sleep' || o.task?.sleeping) { phase = 'sitby'; a.face(o.x); setTask(a, sitTask(rnd(15000, 35000), o.x)); a.remember('sat-with', o); return true }
      if (!available(o) || o.cfg.mode === 'stay' && o.state === 'walk') return false
      phase = 'chat'; nextLine = world.t
      interrupt(o, 'replaced'); setTask(o, listenTask(a)); t.partner = o
      a.face(o.x); o.face(a.x)
      if (talkReady()) {
        const sc = (a.can.stand && o.can.stand && chance(0.2) && standMeeting(a, o)) || sceneFor(a, o)
        if (sc) { scene = playScene(sc); giveUp = world.t + 40000 }
      }
      return true
    }
    if (phase === 'chat') {
      if (o.task?.with !== a) { scene && scene.stop(); return false }
      if (scene) {
        if (!scene.done && world.t < giveUp) return true
        scene = null; lines = 99
      }
      if (world.t < nextLine) return true
      if (lines >= 99 || lines >= 2 + Math.floor(rnd(0, 3))) {
        a.remember('chat', o); o.remember('chat', a)
        if (b.warmth > 0.5 && a.energy < 0.6 && chance(0.6) && a.can.sit && o.can.sit) { // relax together
          const ms = rnd(14000, 30000)
          interrupt(o, 'done'); setTask(o, sitTask(ms, a.x)); setTask(a, sitTask(ms, o.x))
          return true
        }
        interrupt(o, 'done')
        return false
      }
      const speaker = lines % 2 ? o : a, other = speaker === a ? o : a
      const mood = b.warmth > 0.45 ? (lines ? 'friend' : 'greet') : b.warmth < 0 ? 'wary' : lines ? 'idle' : 'greet'
      const egg = easterEgg(speaker, other, lines)
      say(speaker, egg || lineOf(speaker.lore, mood), 2200)
      if (chance(0.2) && speaker.can.taunt && b.warmth > 0.4) speaker.act('taunt')
      speaker.face(other.x)
      lines++; nextLine = world.t + rnd(2200, 3000)
      return true
    }
    return false
  }, { with: o, end: () => { if (scene) scene.stop() } })
  return t
}
function listenTask(who) {
  return task('listen', (a) => { if (who.removed || who.task?.partner !== a && who.task?.with !== a) return false; if (a.state === 'idle') a.face(who.x); return world.t - a.task.t0 < 45000 }, { with: who, locked: false })
}
function avoidTask(o) {
  return task('avoid', (a) => {
    if (a.state === 'walk') return true
    if (world.t - a.task.t0 > 200) return false
    const s = a.surf && surfaceAt(a.surf.id, a.x)
    if (!s) return false
    const dir = a.x < o.x ? -1 : 1
    a.walkTo(clamp(a.x + dir * rnd(220, 420), s.x1 + 30, s.x2 - 30), 1.15)
    return true
  })
}
// a few little things fans will recognise
const pairOf = (a, b, x, y) => (a.lore.key === x && b.lore.key === y)
let eggPending = null
function easterEgg(sp, other, n) {
  if (eggPending && eggPending.who === sp) { const t = eggPending.text; eggPending = null; return t }
  if ((sp.lore.person === 'joseph') && n === 0 && chance(0.25)) { eggPending = { who: other, text: '…what? How did you know?' }; return 'Your next line is "…what?"' }
  if (sp.lore.key === 'polnareff' && chance(0.08)) return 'I just walked up the stairs… and ended up at the bottom!'
  return null
}
function glareTask(o, ms) {
  let started = false
  return task('glare', (a) => {
    if (o.removed) return false
    if (!started) {
      started = true; a.face(o.x)
      if (a.can.stand && chance(0.5)) a.summon(true)
      const dioJotaro = pairOf(a, o, 'dio', 'jotaro') || pairOf(a, o, 'jotaro', 'dio')
      if (dioJotaro && chance(0.5) && Math.abs(a.x - o.x) < 260) {
        const dio = a.lore.key === 'dio' ? a : o, jo = dio === a ? o : a
        say(dio, "Oh? You're approaching me?", 2400)
        after(2600, () => !jo.removed && say(jo, "Can't beat you up without getting closer.", 2600))
      } else if (chance(0.5)) say(a, lineOf(a.lore, 'wary'), 1800)
    }
    if (a.state === 'idle') a.face(o.x)
    if (world.t - a.task.t0 > ms) { a.dismiss(); return false }
    return true
  }, { end: (a) => a.dismiss() })
}
function followTask() {
  return task('follow', (a) => {
    const m = a.cfg.mode
    let tx, ty, ts = null
    if (m === 'cursor') { if (world.t - world.cursor.t > 15000) return false; tx = world.cursor.x; ty = world.cursor.y }
    else {
      const o = world.actors.find((x) => x.uid === a.cfg.follow && !x.removed)
      if (!o) return false
      tx = o.x; ty = o.y; ts = o
    }
    if (!a.grounded || a.state === 'down' || a.state === 'act') return true
    if (a.state === 'sit' || a.state === 'sleep') { a.rise(); return true }
    const d = tx - a.x, gap = sp(a) * (ts ? 1.8 : 1.2)
    // a different height: hop up onto their window, or down to the floor
    if (ts && ts.grounded && Math.abs(ts.y - a.y) > 30 && Math.abs(d) < 600 && world.settings.physics) {
      const s = ts.surf && surfaceAt(ts.surf.id, ts.x)
      if (s && (s.y > a.y || a.y - s.y < 520)) { a.jumpTo(s, clamp(ts.x - Math.sign(d || 1) * gap, s.x1 + 20, s.x2 - 20)); return true }
    }
    if (!ts && ty < a.y - 60 && Math.abs(d) < 300 && world.settings.physics && chance(0.01)) {
      const s = surfaces().find((p) => !p.floor && tx >= p.x1 && tx <= p.x2 && p.y < a.y - 40 && a.y - p.y < 520 && p.y > ty - 40)
      if (s) { a.jumpTo(s, tx); return true }
    }
    if (Math.abs(d) > gap * 1.6) { if (a.state !== 'walk' || Math.abs(a.target - (tx - Math.sign(d) * gap)) > 40) a.walkTo(tx - Math.sign(d) * gap, Math.abs(d) > 400 ? 1.6 : 1.1) }
    else if (a.state === 'walk' && Math.abs(d) < gap) a.idle()
    else if (a.state === 'idle') a.face(tx)
    return true
  }, { follow: true })
}
function gatherTask(x, center, lead, ms, kneel) {
  let phase = 'go'
  return task('gather', (a) => {
    if (world.t - a.task.t0 > ms) { if (a.state === 'sit') a.rise(); return false }
    if (phase === 'go') {
      if (Math.abs(a.x - x) > 14) { if (a.state !== 'walk') { if (!a.walkTo(x)) return false } return true }
      if (a.state === 'walk') a.idle()
      phase = 'there'
      a.face(lead ? lead.x : center)
      if ((kneel || chance(0.5)) && a.can.sit) a.sit()
      return true
    }
    if (a.state === 'idle' || a.state === 'sit') a.face(lead && !lead.removed ? lead.x : center)
    if (chance(0.0025 * socMul())) say(a, lineOf(a.lore, kneel ? 'idle' : 'friend'), 2000)
    return a.state !== 'down' && a.state !== 'air'
  }, { end: (a, why) => { if (why !== 'replaced' && a.state === 'sit') a.rise() } })
}

// ---------------------------------------------------------------- choosing
function choose(a) {
  const T = a.T, m = a.cfg.mode, S = world.settings
  const tired = 1 - a.energy, isNight = night(), away = world.away && S.idleReactions
  const mobile = m === 'auto' || m === 'passive'
  const c = world.cursor, cd = Math.hypot(c.x - a.x, c.y - (a.y - a.headY / 2))
  const opts = []
  const grumpy = a.recall('thrown', null, 60000)
  opts.push([() => restFor(rnd(2500, 7000)), 1.0 + T.rest * 0.6 + (isNight ? 1 : 0)])
  if (mobile && !isNight) opts.push([() => wanderTask(a), (0.35 + T.nrg * 1.1 + T.cur * 0.3) * (0.3 + a.energy) * actMul()])
  opts.push([() => lookTask(), 0.35 + T.cur * 0.7])
  if (world.t - c.t < 2500 && cd < 420 && !grumpy) opts.push([() => watchCursorTask(rnd(2500, 6000)), (T.cur * 2 + T.soc * 0.5) * (cd < 200 ? 1.4 : 1)])
  if (grumpy && cd < 260 && mobile) opts.push([() => avoidTask({ x: c.x }), 3])
  if (a.can.sit) opts.push([() => sitTask(rnd(9000, 32000) / actMul()), (tired * 1.4 + T.rest * 0.8 + (isNight ? 1.5 : 0) + (away ? 1.2 : 0)) * (m === 'stay' ? 1.5 : 1)])
  if (a.can.sleep) {
    const sleepy = (a.energy < 0.35 ? (0.4 - a.energy) * 9 * (0.5 + T.rest) : 0) + (away ? 2.2 : 0) + (isNight ? 4 : 0)
    if (sleepy > 0) opts.push([() => sleepTask(rnd(40000, 140000)), sleepy])
  }
  if (a.can.taunt && !isNight) opts.push([() => poseTask(), (0.06 + T.play * 0.45) * actMul()])
  if (a.can.stand && !isNight) opts.push([() => standOutTask(rnd(6000, 15000)), (0.08 + T.play * 0.15 + T.agg * 0.12) * actMul()])
  if (mobile && S.physics && !isNight && a.energy > 0.35) {
    const ups = surfaces().filter((p) => p.id !== a.surf?.id && p.x2 - p.x1 > 110 && Math.abs((p.x1 + p.x2) / 2 - a.x) < 650 && (p.y > a.y + 40 || (a.y - p.y > 40 && a.y - p.y < 500)))
    if (ups.length) opts.push([() => hopTask(pick(ups)), (0.15 + T.nrg * 0.5 + T.cur * 0.35) * a.energy * actMul()])
  }
  // other characters
  if (m !== 'stay' && world.actors.length > 1) {
    const ns = near(a, 900)
    for (const { o, d, b } of ns) {
      if (o.cfg.mode === 'passive' && b.heat > 0) continue
      if (m !== 'passive' && b.warmth > 0.15 && available(o, { sleepingOk: true }) && sameGround(a, o) && !a.recall('chat', o, 100000) && !a.recall('sat-with', o, 100000) && !isNight) {
        opts.push([() => visitTask(o, b), T.soc * (b.warmth + 0.1) * 1.6 * socMul() * (d < 500 ? 1.3 : 1)])
      }
      if (b.heat > 0.2 && d < 320 && sameGround(a, o)) {
        if (T.agg < 0.35 && mobile) opts.push([() => avoidTask(o), (0.5 - T.agg) * b.heat * 2.2])
        else if (m !== 'passive') opts.push([() => glareTask(o, rnd(2500, 5000)), b.heat * (0.3 + T.agg) * 0.8])
      }
      if (o.task && (o.task.name === 'spar' || o.task.name === 'ability') && d < 700 && m !== 'passive') opts.push([() => watchTask(o), 2.5 * (0.3 + T.cur)])
    }
    if (m !== 'passive') {
      const sp = sparCandidate(a)
      if (sp) opts.push([() => ({ spar: sp }), sp.score])
    }
  }
  const ab = m !== 'passive' && autonomousAbility(a)
  if (ab) opts.push([() => ({ ability: ab }), ab.score])
  return weighted(opts)
}
function wanderTask(a) {
  const s = a.surf && surfaceAt(a.surf.id, a.x)
  if (!s) return restFor(1000)
  const offEdge = !s.floor && chance(0.25 + a.T.play * 0.2)
  if (offEdge) return walkTask(chance(0.5) ? s.x1 - 30 : s.x2 + 30)
  // a few candidate spots; prefer room to stand (personal space, unless they like the company) and
  // not the very edge of the screen
  const lo = s.x1 + 40, hi = s.x2 - 40
  let best = a.x, bestScore = -Infinity
  for (let k = 0; k < 6; k++) {
    const x = clamp(a.x + rnd(140, 560) * (chance(0.5) ? -1 : 1), lo, hi)
    let score = Math.min(x - lo, hi - x, 260) / 260 + Math.random() * 0.4
    for (const o of world.actors) {
      if (o === a || o.removed || !o.surf || o.surf.id !== a.surf.id) continue
      const d = Math.abs(o.x - x), w = bond(a.lore, o.lore).warmth
      if (d < sp(a) * 1.6) score -= w > 0.4 ? 0.3 : 1.2
      else if (d < 300 && w > 0.4) score += 0.25 * a.T.soc
    }
    if (score > bestScore) { bestScore = score; best = x }
  }
  return walkTask(best, null, rnd(0.85, 1.1) * (a.T.nrg > 0.75 ? 1.2 : 1))
}
function watchTask(o) {
  return task('watch-other', (a) => {
    if (o.removed || !o.task || (o.task.name !== 'spar' && o.task.name !== 'ability')) return false
    if (a.state === 'idle' || a.state === 'sit') a.face(o.x)
    return world.t - a.task.t0 < 9000
  })
}

/** Called every simulation step for every actor. */
export function think(a, dt) {
  if (a.removed || a.benched || a.state === 'held' || a.frozenUntil > world.t) return
  if (a.task) {
    let keep = false
    try { keep = a.task.update(a, dt) } catch (e) { console.warn('task', a.task.name, e); keep = false }
    if (!keep && a.task) { const t = a.task; a.task = null; if (t.end) try { t.end(a, 'done') } catch {} ; a.nextThink = world.t + rnd(600, 2200) / actMul() }
    return
  }
  if (world.t < a.nextThink || (a.state !== 'idle' && a.state !== 'sit')) return
  a.nextThink = world.t + rnd(2500, 6500) / actMul()
  if (world.screenshot) return
  // now and then, a remark about the time, the crowd or what you're doing (soloLine rate-limits itself)
  if (world.settings.bubbles !== false && chance(0.12 * socMul())) sayAboutWorld(a)
  if (a.cfg.mode === 'cursor' || (a.cfg.mode === 'follow' && a.cfg.follow)) { setTask(a, followTask()); return }
  const pickF = choose(a)
  if (!pickF) return
  const t = pickF()
  if (t.spar) { startSpar(a, t.spar.o, { friendly: t.spar.friendly }); return }
  if (t.ability) { useAbility(a, t.ability); return }
  if (a.state === 'sit' && t.name !== 'sit' && t.name !== 'sleep') { a.rise(() => setTask(a, t)); return }
  setTask(a, t)
}

/** Something happened at (x, y): nearby characters notice. */
export function notify({ x, y, by = null, loud = false, kind = 'event' }) {
  for (const o of world.actors) {
    if (o === by || o.removed || o.busy || o.task?.name === 'spar') continue
    const d = Math.hypot(o.x - x, (o.y - y) * 1.5)
    if (d > (loud ? 700 : 450)) continue
    if (o.state === 'sleep') { if (loud && d < 350) { interrupt(o, 'woken'); wake(o) } continue }
    if (o.state === 'idle' || o.state === 'sit' || o.state === 'walk') {
      if (o.state === 'walk') o.idle()
      o.face(x)
      if (chance(0.35 * (0.4 + o.T.cur))) say(o, lineOf(o.lore, 'see'), 1500)
      o.remember('saw-' + kind, by)
      if (!o.task || o.task.name === 'rest' || o.task.name === 'look') { interrupt(o, 'replaced'); if (by && !by.removed) setTask(o, watchTask(by)) }
    }
  }
}

/** The user came back after being away: some wake up and look your way. */
export function welcomeBack() {
  for (const a of world.actors) {
    if (a.state === 'sleep' && !night() && chance(0.6)) { interrupt(a, 'woken'); wake(a) }
    else if (a.state === 'idle' && chance(0.5)) { a.face(world.cursor.x); if (chance(0.3)) say(a, lineOf(a.lore, 'greet'), 1800) }
  }
}

/** Every ~40 s: maybe a group gathers (3+ friends), or a leader's followers attend them. */
let nextGroup = 20000
export function groupTick() {
  if (world.t < nextGroup) return
  nextGroup = world.t + rnd(35000, 70000) / socMul()
  if (night() || world.actors.length < 3 || world.screenshot) return
  const free = world.actors.filter((o) => available(o) && o.cfg.mode === 'auto' && !o.task?.follow && o.surf && surfaceAt(o.surf.id, o.x)?.floor)
  if (free.length < 3) return
  const host = weighted(free.map((o) => [o, o.T.soc + 0.1]))
  const lead = free.find((o) => free.some((f) => f !== o && bond(f.lore, o.lore).type === 'follower')) || null
  const center = lead || host
  const members = free.filter((o) => o === center || (bond(o.lore, center.lore).warmth > 0.3 && Math.abs(o.x - center.x) < 1200)).slice(0, 6)
  if (members.length < 3 || !chance(0.55 * socMul())) return
  const f = floorUnder(center.x)
  const cx = clamp(center.x, f.x1 + 200, f.x2 - 200), ms = rnd(20000, 40000)
  let k = 0
  for (const o of members) {
    if (o === center) { interrupt(o, 'replaced'); o.walkTo(cx); setTask(o, gatherTask(cx, cx, null, ms, false)); continue }
    k++
    const side = k % 2 ? 1 : -1, slot = Math.ceil(k / 2)
    const x = clamp(cx + side * slot * sp(o) * 1.7, f.x1 + 30, f.x2 - 30)
    interrupt(o, 'replaced')
    setTask(o, gatherTask(x, cx, lead && o !== lead ? lead : null, ms, !!lead && bond(o.lore, lead.lore).type === 'follower'))
  }
  // once everyone has arrived, the group has a proper conversation
  after(6000, () => {
    const here = members.filter((o) => !o.removed && o.task?.name === 'gather')
    const g = here.length >= 3 && groupSceneFor(here)
    if (g) playScene(g)
  })
}

export { sitTask, sleepTask, poseTask, standOutTask, walkTask, wake, followTask, visitTask, restFor }
