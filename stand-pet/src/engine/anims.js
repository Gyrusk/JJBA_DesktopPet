// Which MUGEN animation each pet behaviour uses, per character, with fallbacks.
// MUGEN numbers its common animations by convention (0 stand, 5 turn, 10/11/12 crouch down/hold/up,
// 20 walk, 40-47 jump, 5000+ get-hit, 5110 lying down, 5120 get up, 5300 dizzy, 180s win, 190s intro,
// 195 taunt). pets.json may name its own choices (from the character audit and overrides/*.json), which
// win. Anything a character lacks falls back to something that exists, and finally to standing.
const CANDIDATES = {
  idle: (e) => [e.anims.idle, 0],
  walk: (e) => [e.anims.walk, 20],
  turn: () => [5],
  sitDown: () => [10],
  sit: (e) => [11, e.anims.crouch],
  standUp: () => [12],
  lie: (e) => [5110, e.anims.lie],
  getup: (e) => [e.anims.getup, 5120],
  // controlled jumps and falls: MUGEN's jump set (40 take-off, 41/42 rising, 44/45 coming down, 47 landing)
  jumpStart: () => [40],
  jumpUp: (e) => [e.anims.jumpUp, 41, 42],
  jumpFwd: () => [42, 41],
  jumpDown: () => [44, 45, 41],
  jumpFwdDown: () => [45, 44, 42],
  land: (e) => [e.anims.land, 47],
  crouch: (e) => [11, e.anims.crouch, 10],
  // out of control (thrown, knocked): the get-hit air set
  fall: (e) => [e.anims.fall, 5050, 5030, 5035],
  hit: (e) => [e.anims.hit, 5000, 5005],
  airHit: (e) => [e.anims.airHit, 5030, 5035, 5000],
  bounce: (e) => [e.anims.bounce, 5100],
  dizzy: () => [5300],
  taunt: (e) => [e.anims.taunt, 195],
  intro: (e) => [e.anims.intro, 191, 190],
  win: (e) => [e.anims.win, 181, 180],
  special: (e) => [e.anims.special],
}
// one-shot animations longer than this would look like a cutscene on the desktop: skipped
const MAX_ONESHOT_MS = { taunt: 4500, intro: 4500, win: 4500, special: 3500, turn: 600, sitDown: 900, standUp: 900, getup: 2500, land: 700, jumpStart: 260 }
const LOOPING = new Set(['idle', 'walk', 'sit', 'lie', 'jumpUp', 'jumpFwd', 'jumpDown', 'jumpFwdDown', 'crouch', 'fall', 'dizzy'])
const FALLBACK = { sit: 'idle', lie: 'sit', dizzy: 'idle', airHit: 'hit', hit: 'idle', fall: 'airHit', jumpUp: 'jumpDown', jumpDown: 'jumpUp', bounce: 'fall', walk: 'idle', crouch: 'sit' }
const FALLBACK2 = { jumpFwd: 'jumpUp', jumpFwdDown: 'jumpDown', jumpUp: 'idle', jumpDown: 'idle' }

function lengthMs(frames) {
  let n = 0
  for (const f of frames) n += Math.max(1, f.t)
  return (n * 1000) / 60
}

/** { name: actionNumber | null } for every behaviour, plus how long each one-shot lasts. */
export function resolveAnims(entry, char) {
  const ids = {}, ms = {}
  for (const [name, cands] of Object.entries(CANDIDATES)) {
    ids[name] = null
    for (const c of cands(entry)) {
      if (c == null || !char.has(c)) continue
      const frames = char.frames(c)
      const len = lengthMs(frames)
      if (!LOOPING.has(name) && MAX_ONESHOT_MS[name] && len > MAX_ONESHOT_MS[name]) continue
      ids[name] = c; ms[name] = len
      break
    }
  }
  for (const [name, fb] of Object.entries(FALLBACK)) if (ids[name] == null) { ids[name] = ids[fb] ?? null; ms[name] = ms[fb] }
  for (const [name, fb] of Object.entries(FALLBACK2)) if (ids[name] == null) { ids[name] = ids[fb] ?? null; ms[name] = ms[fb] }
  if (ids.idle == null) ids.idle = Number(Object.keys(char.air)[0]) // something, rather than nothing
  if (ids.walk == null) ids.walk = ids.idle
  return { ids, ms }
}

/** What a character can do, for menus and the activity planner. */
export function capabilities(A, entry, char) {
  const st = entry.stand
  return {
    sit: A.ids.sit != null && A.ids.sit !== A.ids.idle,
    sleep: A.ids.lie != null && A.ids.lie !== A.ids.idle,
    taunt: A.ids.taunt != null,
    intro: A.ids.intro != null,
    win: A.ids.win != null,
    signature: A.ids.special != null,
    turn: A.ids.turn != null,
    stand: !!(st && char.has(st.idle)),
    rush: !!(st && st.rush != null && char.has(st.rush)),
  }
}
