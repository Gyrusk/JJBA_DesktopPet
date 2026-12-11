// Settings: one JSON file in userData. Version 2 keeps a roster of characters on the desktop (each with its
// own size, volume and behaviour) instead of v1's single main character + party. v1 files are migrated.
const fs = require('fs')
const path = require('path')

const MAX_CHARACTERS = 12

const DEFAULTS = {
  version: 2,
  roster: [],                // [{ uid, id, scale: null|number, volume: 1, muted: false, mode: 'auto'|'stay'|'cursor'|'follow'|'passive', follow: uid|null, pos: { x, y } | null }]
  scale: 2,                  // default size for characters without their own
  volume: 0.6,
  muted: false,
  activity: 'normal',        // calm | normal | lively
  social: 'normal',          // how often they interact: rare | normal | often
  combat: 'ambient',         // peaceful | ambient | active | manual
  cinematic: false,          // big VS bands and cut-ins (off: everything stays small and local)
  bubbles: true,             // small, short speech bubbles
  physics: true,
  throwing: true,            // a fast fling throws them; off: they just drop
  windowPlatforms: true,
  typingReactions: false,    // needs a global keyboard hook, so it is opt-in
  idleReactions: true,       // they doze off when you are away, perk up when you are back
  hideInFullscreen: true,    // (v2.0; replaced by fullscreenMode)
  fullscreenMode: 'audience', // audience: a few sit in the corner and watch (games: hidden) | hide | normal
  dnd: false,                // do not disturb: no sounds, no bubbles, no confrontations
  paused: false,
  hidden: false,
  batterySaver: 'auto',      // auto (on battery) | on | off
  fpsCap: 'auto',            // auto | 60 | 30
  schedule: { enabled: false, sleep: '23:00', wake: '07:00' },
  favourites: [],
  groups: [],                // [{ name, ids: [] }]
  seen: [],
}

const clampNum = (v, a, b, d) => (typeof v === 'number' && isFinite(v) ? Math.max(a, Math.min(b, v)) : d)
const oneOf = (v, list, d) => (list.includes(v) ? v : d)
let uidN = 0
const newUid = () => Date.now().toString(36) + (uidN++).toString(36) + Math.random().toString(36).slice(2, 5)

function sanitize(s, petIds) {
  const o = { ...DEFAULTS, ...s }
  o.version = 2
  o.scale = clampNum(o.scale, 1, 4, 2)
  o.volume = clampNum(o.volume, 0, 1, 0.6)
  o.activity = oneOf(o.activity, ['calm', 'normal', 'lively'], 'normal')
  o.social = oneOf(o.social, ['rare', 'normal', 'often'], 'normal')
  o.combat = oneOf(o.combat, ['peaceful', 'ambient', 'active', 'manual'], 'ambient')
  o.batterySaver = oneOf(o.batterySaver, ['auto', 'on', 'off'], 'auto')
  o.fullscreenMode = oneOf(o.fullscreenMode, ['audience', 'hide', 'normal'], 'audience')
  o.fpsCap = oneOf(String(o.fpsCap), ['auto', '60', '30'], 'auto')
  o.schedule = { ...DEFAULTS.schedule, ...(o.schedule || {}) }
  for (const k of ['cinematic', 'bubbles', 'physics', 'throwing', 'windowPlatforms', 'typingReactions', 'idleReactions', 'hideInFullscreen', 'dnd', 'paused', 'hidden', 'muted']) o[k] = !!o[k]
  o.favourites = Array.isArray(o.favourites) ? o.favourites.filter((id) => petIds.has(id)) : []
  o.seen = Array.isArray(o.seen) ? o.seen.filter((id) => petIds.has(id)) : []
  o.groups = Array.isArray(o.groups) ? o.groups.filter((g) => g && g.name && Array.isArray(g.ids)).map((g) => ({ name: String(g.name).slice(0, 40), ids: g.ids.filter((id) => petIds.has(id)).slice(0, MAX_CHARACTERS) })) : []
  const seenUid = new Set()
  o.roster = (Array.isArray(o.roster) ? o.roster : []).filter((r) => r && petIds.has(r.id)).slice(0, MAX_CHARACTERS).map((r) => {
    let uid = typeof r.uid === 'string' && r.uid ? r.uid : newUid()
    if (seenUid.has(uid)) uid = newUid()
    seenUid.add(uid)
    return {
      uid, id: r.id,
      scale: r.scale == null ? null : clampNum(r.scale, 1, 4, null),
      volume: clampNum(r.volume, 0, 1, 1),
      muted: !!r.muted,
      mode: oneOf(r.mode, ['auto', 'stay', 'cursor', 'follow', 'passive'], 'auto'),
      follow: typeof r.follow === 'string' ? r.follow : null,
      pos: r.pos && isFinite(r.pos.x) && isFinite(r.pos.y) ? { x: Math.round(r.pos.x), y: Math.round(r.pos.y) } : null,
    }
  })
  return o
}

// v1: { petId, party: [], scale, volume, muted, wander, encounters, physics, windowPlatforms, hideInFullscreen, fpsCap, seen }
function migrate(v1) {
  const ids = [v1.petId, ...(Array.isArray(v1.party) ? v1.party : [])].filter(Boolean)
  return {
    roster: ids.map((id) => ({ id, uid: newUid() })),
    scale: v1.scale, volume: v1.volume, muted: v1.muted,
    combat: v1.encounters === false ? 'peaceful' : 'ambient',
    physics: v1.physics, windowPlatforms: v1.windowPlatforms, hideInFullscreen: v1.hideInFullscreen,
    fpsCap: v1.fpsCap === 'max' ? 'auto' : v1.fpsCap, seen: v1.seen,
  }
}

function createStore(file, pets, { readOnly = false } = {}) {
  const petIds = new Set(pets.map((p) => p.id))
  let raw = {}
  try { raw = JSON.parse(fs.readFileSync(file, 'utf8')) } catch {}
  if (raw && !raw.version && (raw.petId || raw.party)) raw = migrate(raw)
  let settings = sanitize(raw || {}, petIds)
  if (!settings.roster.length && !raw.roster) settings.roster = [{ uid: newUid(), id: petIds.has('made_in_mugen/jotaro') ? 'made_in_mugen/jotaro' : pets[0].id, scale: null, volume: 1, muted: false, mode: 'auto', follow: null, pos: null }]
  let timer = null
  const writeNow = () => {
    clearTimeout(timer); timer = null
    if (readOnly) return
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true })
      const tmp = file + '.tmp'
      fs.writeFileSync(tmp, JSON.stringify(settings, null, 1))
      fs.renameSync(tmp, file) // atomic: a crash mid-write never leaves a broken settings file
    } catch (e) { console.warn('settings not saved:', e.message) }
  }
  return {
    get: () => settings,
    /** Merge a patch (roster entries are merged by uid when given as roster ops). */
    update(patch) {
      settings = sanitize({ ...settings, ...patch }, petIds)
      clearTimeout(timer); timer = setTimeout(writeNow, 400)
      return settings
    },
    addCharacter(id, extra = {}) {
      if (!petIds.has(id) || settings.roster.length >= MAX_CHARACTERS) return null
      const r = { uid: newUid(), id, scale: null, volume: 1, muted: false, mode: 'auto', follow: null, pos: null, ...extra }
      const seen = settings.seen.includes(id) ? settings.seen : [...settings.seen, id]
      this.update({ roster: [...settings.roster, r], seen })
      return r.uid
    },
    patchCharacter(uid, patch) {
      this.update({ roster: settings.roster.map((r) => (r.uid === uid ? { ...r, ...patch } : r)) })
    },
    removeCharacter(uid) {
      this.update({ roster: settings.roster.filter((r) => r.uid !== uid).map((r) => (r.follow === uid ? { ...r, follow: null, mode: r.mode === 'follow' ? 'auto' : r.mode } : r)) })
    },
    flush: writeNow,
  }
}

module.exports = { createStore, DEFAULTS, MAX_CHARACTERS, sanitize, migrate }
