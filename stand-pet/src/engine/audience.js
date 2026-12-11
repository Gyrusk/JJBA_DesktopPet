// Fullscreen "audience mode". When a video, a slideshow or any app goes fullscreen, the characters don't
// stand in front of it and don't simply vanish either: everyone quietly fades out, and two or three of them
// fade back in, small and out of the way in the bottom-right corner, sitting down to watch along with you.
// Now and then one of them mutters something about it. When fullscreen ends, everyone is back where they
// were. Games hide everybody instead (main.js), so nothing ever sits on top of a game.
import { world, rnd, pick, chance, after, invalidateSurfaces } from './core.js'
import { setTask, interrupt } from './brain.js'
import { say } from './fx.js'
import { voice, soloLine } from './talk.js'

let saved = null   // { geometry, platforms, pos: Map(uid -> {x, y}) }
let gen = 0

export const inAudience = () => !!saved
/** platforms that arrive while in audience mode are kept for later */
export function audiencePlatforms(p) { if (saved) { saved.platforms = p; return true } return false }

export function setAudience(info) {
  const g = ++gen
  if (info && !saved) start(info, g)
  else if (!info && saved) stop(g)
  else if (info && saved) world.audience = info
}

function fadeAll(list, dir) { for (const a of list) a.fade = dir }

function start(info, g) {
  saved = { geometry: world.geometry, platforms: world.platforms, pos: new Map() }
  world.audience = info
  const all = world.actors.filter((a) => !a.removed)
  for (const a of all) { saved.pos.set(a.uid, { x: a.x, y: a.y }); interrupt(a, 'replaced'); a.benched = true }
  fadeAll(all, -1)
  after(650, () => {
    if (g !== gen) return
    // the taskbar is gone: the floor is the bottom edge of the screen; window tops are hidden behind the app
    const geo = saved.geometry
    world.geometry = { ...geo, floors: geo.floors.map((f) => ({ ...f, y: f.bottom ?? f.y })) }
    world.platforms = []
    invalidateSurfaces()
    const f = world.geometry.floors.reduce((m, x) => (x.x2 > m.x2 ? x : m), world.geometry.floors[0])
    const awake = all.filter((a) => !a.removed && a.state !== 'held')
    const watchers = awake.slice().sort((a, b) => (b.T.cur + b.T.soc + Math.random()) - (a.T.cur + a.T.soc + Math.random())).slice(0, Math.min(3, awake.length))
    let x = f.x2 - 40
    for (const a of awake) {
      if (watchers.includes(a)) {
        const w = Math.max(60, (a.rect ? a.rect.w : 60) * 0.7)
        a.drop(x - w / 2, f.y - 2)
        x -= w + 6
        a.benched = false
        a.fade = 1
        setTask(a, watchTask())
      } else a.drop(a.x, f.y - 2) // stays invisible until fullscreen ends
    }
  })
}

function stop(g) {
  const back = saved
  const all = world.actors.filter((a) => !a.removed)
  for (const a of all) if (!a.benched) { interrupt(a, 'replaced'); a.fade = -1 }
  after(500, () => {
    if (g !== gen) return
    world.geometry = back.geometry
    world.platforms = back.platforms
    world.audience = null
    saved = null
    invalidateSurfaces()
    for (const a of world.actors) {
      if (a.removed) continue
      const p = back.pos.get(a.uid)
      const f = world.geometry.floors[0]
      if (p) a.drop(p.x, p.y - 2); else a.drop(a.x, f.y - 2)
      a.benched = false
      a.fade = 1
    }
    world.kick()
  })
}

/** Sit (or stand) facing the screen and watch. Every minute or two one of the watchers says something. */
function watchTask() {
  let seated = false, next = world.t + rnd(20000, 45000)
  return {
    name: 'audience', locked: true, t0: world.t, audience: true,
    update(a) {
      if (!saved) return false
      if (!a.grounded) return true
      if (!seated) {
        seated = true
        a.facing = -1
        if (a.can.sit && chance(0.75)) a.sit(); else a.idle()
        return true
      }
      if (world.t > next) {
        next = world.t + rnd(60000, 140000)
        if (world.settings.bubbles !== false && !world.settings.dnd) {
          const s = chance(0.5) && soloLine(a)
          const text = s ? s.text : voice(a, 'w')
          say(a, text, Math.min(4200, 1400 + text.length * 50))
        }
      }
      return true
    },
  }
}
