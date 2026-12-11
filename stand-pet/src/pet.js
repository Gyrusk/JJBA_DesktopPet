// Stand Pet — the desktop layer (renderer).
// A transparent, click-through, never-focused window over the work area. Characters live on the taskbar
// and on top of other windows, decide what to do on their own (engine/brain.js), get along or not
// (engine/social.js), and only ever draw small things right around themselves.
import { Character } from './sprites.js'
import { world, rnd, pick, clamp, chance, invalidateSurfaces, surfaces, floorUnder, after } from './engine/core.js'
import { Actor } from './engine/actor.js'
import { initLore, bond, BOND_LABEL, lineOf } from './engine/social.js'
import { think, interrupt, setTask, notify, welcomeBack, groupTick, sitTask, sleepTask, poseTask, standOutTask, walkTask, wake, visitTask, available } from './engine/brain.js'
import { startSpar, stopAllFights, fights, combatStats } from './engine/combat.js'
import { initAbilities, abilityFor, useAbility } from './engine/abilities.js'
import { initTalk, voiceForLore, sceneById, sceneFor, groupSceneFor, standMeeting, playScene, sceneText, soloLine, voice } from './engine/talk.js'
import { setAudience, audiencePlatforms, inAudience } from './engine/audience.js'
import { setVoiceHook } from './engine/social.js'
import { stepFx, renderFx, fxCount, renderBubbles, nextBubbleEnd, say, hush, ring, clearFx } from './engine/fx.js'
import { cinematicOn } from './engine/cinematic.js'
import { createLoop } from './engine/loop.js'

const actorsLayer = document.getElementById('actors')
const init = await window.pet.init()
world.settings = init.settings
world.pets = init.pets
world.byId = new Map(init.pets.map((p) => [p.id, p]))
world.geometry = init.geometry
world.platforms = init.platforms || []
world.battery = init.battery
world.sizes = init.sizes || {}
initLore(init.lore)
initAbilities(init.abilities)
initTalk(init.talk || {})
setVoiceHook(voiceForLore)
const saving = () => { const s = world.settings.batterySaver; world.batterySaving = s === 'on' || (s === 'auto' && world.battery) }
saving()

function resize() {
  world.DPR = window.devicePixelRatio || 1
  world.W = window.innerWidth; world.H = window.innerHeight
  for (const a of world.actors) { a.box = null }
}
window.addEventListener('resize', resize)
resize()

// ---------------------------------------------------------------- the cast on the desktop
const loading = new Set()
async function syncRoster() {
  const want = world.settings.roster
  const keep = new Set(want.map((r) => r.uid))
  for (const a of [...world.actors]) if (!keep.has(a.uid)) removeActor(a)
  for (const r of want) {
    const a = world.actors.find((x) => x.uid === r.uid)
    if (a) {
      const modeChanged = a.cfg.mode !== r.mode || a.cfg.follow !== r.follow
      a.cfg = r
      if (modeChanged && a.task && (a.task.follow || r.mode === 'stay' || r.mode === 'passive')) interrupt(a, 'mode')
      if (modeChanged) a.nextThink = world.t
      continue
    }
    if (loading.has(r.uid)) continue
    loading.add(r.uid)
    const entry = world.byId.get(r.id)
    try { if (entry) addActor(r, entry, await Character.load(entry)) } catch (e) { console.warn('could not load', r.id, e.message) }
    loading.delete(r.uid)
  }
  world.kick()
}
function addActor(cfg, entry, char) {
  if (world.actors.some((x) => x.uid === cfg.uid) || !world.settings.roster.some((r) => r.uid === cfg.uid)) return
  const a = new Actor(cfg, entry, char)
  world.actors.push(a)
  // appear where it was last time, or quietly on the taskbar
  const p = cfg.pos
  const fl = world.geometry.floors
  const okPos = p && fl.some((f) => p.x >= f.x1 + 10 && p.x <= f.x2 - 10 && p.y >= f.top && p.y <= f.y + 2)
  if (okPos) { a.teleport(p.x, p.y - 1); a.state = 'air'; a.vy = 0 }
  else {
    const f = pick(fl)
    const taken = world.actors.filter((o) => o !== a).map((o) => o.x)
    let x = rnd(f.x1 + 120, f.x2 - 120)
    for (let k = 0; k < 8 && taken.some((t) => Math.abs(t - x) < 120); k++) x = rnd(f.x1 + 120, f.x2 - 120)
    a.teleport(x, f.y); a.state = 'idle'; a.surf = { id: 'floor' + fl.indexOf(f), x1: f.x1 }
  }
  a.play('idle'); if (!okPos) a.state = 'idle'
  a.alpha = 0; a.fade = 1
  a.facing = a.x > (fl[0].x1 + fl[0].x2) / 2 ? -1 : 1
  ring(a.x, a.y - a.headY * 0.5, { r1: 50 * a.sc / 2 + 20, color: '#ffffff', width: 2, alpha: 0.5, life: 450 })
  a.nextThink = world.t + rnd(1500, 4000)
}
function removeActor(a) {
  interrupt(a, 'removed')
  for (const o of world.actors) if (o.task && o.task.with === a) interrupt(o, 'removed')
  a.fade = -1
  a.removed = true
  hush(a)
  setTimeout(() => { a.destroy(); const k = world.actors.indexOf(a); if (k >= 0) world.actors.splice(k, 1) }, 320)
}
const byUid = (uid) => world.actors.find((a) => a.uid === uid && !a.removed)

// ---------------------------------------------------------------- simulation + rendering
function step(dt) {
  for (let k = 0; k < world.actors.length; k++) {
    const a = world.actors[k]
    if (a.removed) { a.px = a.x; a.py = a.y; if (a.fade) a.alpha = clamp(a.alpha + a.fade * dt * 3, 0, 1); continue }
    think(a, dt)
    a.step(dt)
  }
  groupTick()
  stepFx(dt)
}
function render(alpha) {
  let p = 0
  for (const a of world.actors) if (a.render(alpha, actorsLayer)) p++
  renderFx()
  renderBubbles()
  return p
}
function lively() {
  if (world.dragging || fxCount() || cinematicOn()) return true
  for (const a of world.actors) if (a.moving()) return true
  return false
}
function nextChange() {
  let m = Math.min(2000, nextBubbleEnd())
  for (const a of world.actors) {
    m = Math.min(m, a.untilChange())
    if (a.task) m = Math.min(m, 250)
    else m = Math.min(m, Math.max(0, a.nextThink - world.t))
    if (a.speedUntil || a.pinned > world.t) m = Math.min(m, 100)
  }
  return m
}
const loop = createLoop({ step, render, lively, nextChange })

// ---------------------------------------------------------------- input: hover, click, drag & throw
let hover = null, drag = null, clickTimer = 0
function actorAt(mx, my) {
  for (let k = world.actors.length - 1; k >= 0; k--) {
    const a = world.actors[k]
    if (a.removed || a.alpha < 0.4) continue
    if (hitRectSafe(a.rect, mx, my) || hitRectSafe(a.standRect, mx, my)) return a
  }
  return null
}
import { hitRect } from './sprites.js'
const hitRectSafe = (r, x, y) => { try { return hitRect(r, x, y, 2) } catch { return false } }

window.addEventListener('mousemove', (e) => {
  const mx = e.clientX, my = e.clientY
  world.cursor.x = mx; world.cursor.y = my; world.cursor.t = world.t
  if (drag) {
    drag.samples.push(mx, my, performance.now()); if (drag.samples.length > 24) drag.samples.splice(0, 3)
    if (!drag.moved && Math.hypot(mx - drag.sx, my - drag.sy) > 5) startHold(drag)
    if (drag.moved) { const a = drag.a; a.x = mx - drag.ox; a.y = my - drag.oy; a.face(a.x + (mx - drag.lastX) * 10); drag.lastX = mx; world.kick() }
    return
  }
  const a = actorAt(mx, my)
  if (!!a !== !!hover) { window.pet.mouseOverPet(!!a); document.body.style.cursor = a ? 'grab' : 'default' }
  hover = a
})
window.addEventListener('mousedown', (e) => {
  if (!hover || e.button !== 0) return
  drag = { a: hover, sx: e.clientX, sy: e.clientY, lastX: e.clientX, moved: false, samples: [e.clientX, e.clientY, performance.now()] }
  document.body.style.cursor = 'grabbing'
})
// Pick up without a jump: the point under the cursor stays the same spot on the character, even though
// the picture switches to the dangling pose.
function startHold(d) {
  const a = d.a
  d.moved = true
  const r = a.rect || { x: a.x - 20, y: a.y - a.headY, w: 40, h: a.headY }
  const fx = clamp((d.sx - r.x) / r.w, 0, 1), fy = clamp((d.sy - r.y) / r.h, 0, 1)
  interrupt(a, 'grabbed')
  for (const o of world.actors) if (o.task && o.task.with === a) interrupt(o, 'grabbed')
  a.dismiss(true)
  a.state = 'held'; a.surf = null; a.vx = a.vy = 0; a.tumble = false
  a.play('airHit', { hold: true }) || a.play('hit', { hold: true }) || a.play('fall', { hold: true })
  const b = a.body.bounds(a.facing, a.sc) || { x: -20, y: -a.headY, w: 40, h: a.headY }
  d.ox = b.x + fx * b.w; d.oy = b.y + fy * b.h
  a.x = a.px = d.sx - d.ox; a.y = a.py = d.sy - d.oy
  world.dragging = a
  a.remember('grabbed')
  if (chance(0.35)) say(a, lineOf(a.lore, 'grabbed'), 1400)
}
window.addEventListener('mouseup', (e) => {
  if (!drag || e.button !== 0) return
  const d = drag; drag = null; world.dragging = null
  const a = d.a
  document.body.style.cursor = hover ? 'grab' : 'default'
  if (d.moved) {
    // velocity over the last ~80 ms of movement
    const s = d.samples, n = s.length / 3, tEnd = s[(n - 1) * 3 + 2]
    let k = n - 1
    while (k > 0 && tEnd - s[(k - 1) * 3 + 2] < 80) k--
    const dt = Math.max(16, tEnd - s[k * 3 + 2]) / 1000
    let vx = (s[(n - 1) * 3] - s[k * 3]) / dt, vy = (s[(n - 1) * 3 + 1] - s[k * 3 + 1]) / dt
    if (performance.now() - tEnd > 60) vx = vy = 0 // held still before letting go: just drop
    const sp = Math.hypot(vx, vy), max = 3600
    if (sp > max) { vx *= max / sp; vy *= max / sp }
    a.state = 'air'; a.surf = null
    const fling = world.settings.physics && world.settings.throwing && sp > 700
    if (fling) { a.vx = vx; a.vy = vy; a.tumble = sp > 1500; a.remember(a.tumble ? 'thrown' : 'tossed') }
    else { a.vx = 0; a.vy = 0; a.tumble = false }
    if (!a.tumble) a.airPose()
    else a.play('fall') || a.play('airHit')
    if (a.tumble) a.onLand = () => { if (chance(0.5)) after(1500, () => say(a, lineOf(a.lore, 'thrown'), 1600)) }
    world.kick()
    return
  }
  // a click: say hi / react
  clearTimeout(clickTimer)
  if (e.detail >= 2) { toggleStand(a); return }
  clickTimer = setTimeout(() => interact(a), 240)
})
window.addEventListener('contextmenu', (e) => {
  e.preventDefault()
  const a = hover || actorAt(e.clientX, e.clientY)
  if (!a) return
  window.pet.menu(menuInfo(a))
})
function menuInfo(a) {
  const r = abilityFor(a.entry)
  return {
    uid: a.uid, name: a.entry.name, stand: (a.entry.stand && a.entry.stand.name) || a.entry.standName || '',
    can: a.can, standOut: !!(a.stand && a.stand.phase !== 'leave'), ability: r ? r.label : a.can.rush ? 'Stand rush' : null,
    abilityReady: a.ready('ability'), state: a.state,
    others: world.actors.filter((o) => o !== a && !o.removed).map((o) => { const b = bond(a.lore, o.lore); return { uid: o.uid, name: o.entry.name, bond: BOND_LABEL[b.type] || b.type, heat: b.heat, warmth: b.warmth } }),
  }
}

// ---------------------------------------------------------------- commands (context menu, tray, tests)
function interact(a) {
  if (!a || a.removed) return
  if (a.state === 'sleep') { interrupt(a, 'woken'); wake(a); return }
  if (!a.grounded || a.busy) return
  interrupt(a, 'poked')
  a.face(world.cursor.x)
  const r = Math.random()
  if (r < 0.45 && a.can.taunt) a.act('taunt', { voice: chance(0.4) ? 'taunt' : null })
  else if (r < 0.7 && a.can.intro) a.act('intro', { voice: chance(0.4) ? 'intro' : null })
  else a.say('intro', 0.6)
  say(a, lineOf(a.lore, 'greet'), 1800)
  a.nextThink = world.t + 3000
}
function toggleStand(a) {
  if (!a.can.stand) { a.act('special', { voice: 'special' }); return }
  if (a.stand && a.stand.phase !== 'leave') { interrupt(a, 'replaced'); a.dismiss(); return }
  if (a.state === 'sit' || a.state === 'sleep') a.rise()
  setTask(a, standOutTask(rnd(10000, 20000)))
}
function perform(a, what) {
  if (a.state === 'held' || a.state === 'air') return
  interrupt(a, 'replaced')
  const standUp = (then) => (a.state === 'sit' || a.state === 'sleep' ? a.rise(then) : then())
  if (what === 'sit') { if (a.state !== 'sit') standUp(() => setTask(a, sitTask(rnd(20000, 45000)))) }
  else if (what === 'sleep') { if (a.state === 'sit') a.idle(); setTask(a, sleepTask(rnd(60000, 150000))) }
  else if (what === 'walk') standUp(() => { const s = surfaces().find((p) => p.id === a.surf?.id) || floorUnder(a.x); setTask(a, walkTask(clamp(a.x + pick([-1, 1]) * rnd(200, 500), s.x1 + 30, s.x2 - 30))) })
  else if (what === 'taunt' || what === 'pose' || what === 'win' || what === 'intro') standUp(() => setTask(a, poseTask(what === 'pose' ? (a.can.win ? 'win' : 'taunt') : what)))
  else if (what === 'signature') standUp(() => a.act('special', { voice: 'special' }) || a.act('taunt'))
  a.nextThink = world.t + 2000
}
function withOther(a, o, kind) {
  if (!a || !o) return
  if (kind === 'spar') { if (world.settings.combat === 'peaceful') return; if (a.state === 'sit' || a.state === 'sleep') a.rise(); startSpar(a, o, { manual: true, friendly: bond(a.lore, o.lore).warmth > 0.2 }) }
  else if (kind === 'chat' || kind === 'visit') { interrupt(a, 'replaced'); if (a.state === 'sit' || a.state === 'sleep') a.rise(); setTask(a, visitTask(o, bond(a.lore, o.lore))) }
  else if (kind === 'ability') useAbility(a, { target: o })
}
function groupPhoto() {
  world.screenshot = true
  stopAllFights()
  const f = world.geometry.floors[0]
  const live = world.actors.filter((a) => !a.removed)
  const span = live.reduce((s, a) => s + 46 * a.sc * 2.2, 0)
  let x = (f.x1 + f.x2) / 2 - span / 2
  for (const a of live) {
    interrupt(a, 'photo'); hush(a)
    const w = 46 * a.sc * 2.2, tx = x + w / 2; x += w
    a.facing = tx < (f.x1 + f.x2) / 2 ? 1 : -1
    if (!a.grounded) continue
    if (a.state === 'sit' || a.state === 'sleep') a.idle()
    if (Math.abs(a.y - f.y) > 4) { a.drop(tx, f.y - 300); continue }
    setTask(a, walkTask(tx, (b) => { b.facing = tx < (f.x1 + f.x2) / 2 ? 1 : -1; b.act(b.can.win ? 'win' : 'taunt'); return false }, 1.6))
  }
  setTimeout(() => { world.screenshot = false }, 14000)
}
window.pet.on('cmd', (c, uid, arg, arg2) => {
  const a = uid ? byUid(uid) : null
  if (c === 'interact') interact(a)
  else if (c === 'stand' && a) toggleStand(a)
  else if (c === 'ability' && a) useAbility(a)
  else if (c === 'perform' && a) perform(a, arg)
  else if (c === 'with' && a) withOther(a, byUid(arg), arg2)
  else if (c === 'photo') groupPhoto()
  else if (c === 'calm') stopAllFights()
})

// ---------------------------------------------------------------- events from the main process
window.pet.on('settings', (s) => {
  const old = world.settings
  world.settings = s
  saving()
  invalidateSurfaces()
  if (s.combat === 'peaceful' && old.combat !== 'peaceful') stopAllFights()
  if (s.dnd) for (const a of world.actors) hush(a)
  if (s.paused !== old.paused) { if (s.paused) loop.stop(); else loop.start() }
  syncRoster()
})
window.pet.on('platforms', (p) => { if (audiencePlatforms(p)) return; world.platforms = p; invalidateSurfaces(); world.kick() })
window.pet.on('app', (k) => { world.app = k || '' })
window.pet.on('fullscreen', (info) => { setAudience(info); world.kick() })
window.pet.on('geometry', (g) => { world.geometry = g; invalidateSurfaces(); for (const a of world.actors) if (a.state !== 'held') { a.state = 'air'; a.surf = null }; world.kick() })
window.pet.on('battery', (b) => { world.battery = b; saving() })
window.pet.on('paused', (p) => { world.paused = p; if (p || world.settings.paused) loop.stop(); else loop.start() })
window.pet.on('away', (away) => { const was = world.away; world.away = away; if (was && !away && world.settings.idleReactions) welcomeBack(); world.kick() })
window.pet.on('typing', (rate) => {
  if (!world.settings.typingReactions || rate < 5) return
  const a = world.actors.find((x) => x.state === 'idle' && !x.task && x.T.cur > 0.5)
  if (a && chance(0.2)) { a.face(world.cursor.x); if (chance(0.2)) say(a, pick(['Busy?', 'Typing fast…', '…']), 1500) }
})

// positions are remembered, so everyone is where you left them next time
let lastPos = ''
setInterval(() => {
  const pos = {}
  for (const a of world.actors) if (!a.removed && a.grounded && a.state !== 'down') pos[a.uid] = { x: Math.round(a.x), y: Math.round(a.y) }
  const j = JSON.stringify(pos)
  if (j !== lastPos) { lastPos = j; window.pet.positions(pos) }
}, 15000)
let lastPerf = { n: 0, paints: 0, steps: 0, t: performance.now() }
setInterval(() => {
  const p = loop.perf, t = performance.now(), dt = (t - lastPerf.t) / 1000
  window.pet.stats({ fps: Math.round((p.n - lastPerf.n) / dt), paints: Math.round((p.paints - lastPerf.paints) / dt), actors: world.actors.length, hz: Math.round(loop.hz), cap: loop.cap, work: loop.workStats(), battery: world.battery })
  lastPerf = { n: p.n, paints: p.paints, steps: p.steps, t }
}, 3000)

// ---------------------------------------------------------------- boot
await syncRoster()
if (!world.settings.paused) loop.start()

// for tests and the debug runner (PET_STEPS "js" steps)
window.__perf = loop.perf
window.__pet = {
  world, loop, get actors() { return world.actors }, byUid, interact, menuInfo, toggleStand, perform, withOther, groupPhoto, useAbility, startSpar, notify, fights, combatStats,
  talk: { sceneById, sceneFor, groupSceneFor, standMeeting, playScene, sceneText, soloLine, voice, setAudience, inAudience },
  simulate: (s) => loop.simulate(s),
  take: () => loop.take(),
  state: () => world.actors.map((a) => ({ uid: a.uid, id: a.entry.id, x: Math.round(a.x), y: Math.round(a.y), state: a.state, task: a.task && a.task.name, energy: +a.energy.toFixed(2), stand: !!a.stand, anim: a.body.action })),
}
window.__errors = []
window.addEventListener('error', (e) => window.__errors.push(String(e.message)))
window.addEventListener('unhandledrejection', (e) => window.__errors.push(String((e.reason && e.reason.message) || e.reason)))
