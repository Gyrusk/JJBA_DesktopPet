// Data and logic that need no window: settings, relationships, animation fallbacks, abilities, packs.
//   npm test          (node --test test/unit/)
// The animation test reads every character's AIR file from the asset library (../assets/library or
// runtime-lib); it is skipped if neither is present.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { initLore, loreOf, bond } from '../../src/engine/social.js'
import { resolveAnims, capabilities } from '../../src/engine/anims.js'

const require = createRequire(import.meta.url)
const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const read = (f) => JSON.parse(fs.readFileSync(path.join(APP, f), 'utf8'))
const pets = read('pets.json')
const lore = read('data/lore.json')
const abilities = read('data/abilities.json')
const { sanitize, migrate, createStore, MAX_CHARACTERS } = require('../../src/main/settings.js')
const { loadPacks } = require('../../src/main/packs.js')
initLore(lore)

// ------------------------------------------------------------------ settings
test('settings: defaults are calm', () => {
  const s = sanitize({}, new Set())
  assert.equal(s.combat, 'ambient')
  assert.equal(s.cinematic, false)
  assert.equal(s.typingReactions, false)
  assert.equal(s.dnd, false)
  assert.equal(s.paused, false)
})
test('settings: bad values are clamped or replaced', () => {
  const ids = new Set(['a', 'b'])
  const s = sanitize({ scale: 99, volume: -3, combat: 'war', fpsCap: 'max', roster: [{ id: 'a', scale: 0.1, mode: 'chaos' }, { id: 'zzz' }, null], favourites: ['a', 'nope'] }, ids)
  assert.equal(s.scale, 4); assert.equal(s.volume, 0); assert.equal(s.combat, 'ambient'); assert.equal(s.fpsCap, 'auto')
  assert.equal(s.roster.length, 1); assert.equal(s.roster[0].scale, 1); assert.equal(s.roster[0].mode, 'auto')
  assert.deepEqual(s.favourites, ['a'])
})
test('settings: roster is capped and uids are unique', () => {
  const ids = new Set(['a'])
  const s = sanitize({ roster: Array.from({ length: 30 }, () => ({ id: 'a', uid: 'same' })) }, ids)
  assert.equal(s.roster.length, MAX_CHARACTERS)
  assert.equal(new Set(s.roster.map((r) => r.uid)).size, MAX_CHARACTERS)
})
test('settings: version 1 files migrate (main + party, encounters off → peaceful)', () => {
  const m = migrate({ petId: 'a', party: ['b'], encounters: false, scale: 3, fpsCap: 'max' })
  const s = sanitize(m, new Set(['a', 'b']))
  assert.deepEqual(s.roster.map((r) => r.id), ['a', 'b'])
  assert.equal(s.combat, 'peaceful'); assert.equal(s.scale, 3); assert.equal(s.fpsCap, 'auto')
})
test('settings: save → reload round trip, atomic write, read-only mode', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'standpet-'))
  const file = path.join(dir, 'settings.json')
  const list = [{ id: 'x' }, { id: 'y' }]
  const st = createStore(file, list)
  const uid = st.addCharacter('y', { mode: 'stay' })
  st.patchCharacter(uid, { scale: 2.5, pos: { x: 100.4, y: 500 } })
  st.update({ combat: 'peaceful', schedule: { enabled: true, sleep: '22:30', wake: '06:00' }, favourites: ['y'] })
  st.flush()
  assert.ok(!fs.existsSync(file + '.tmp'))
  const again = createStore(file, list).get()
  const r = again.roster.find((x) => x.uid === uid)
  assert.equal(r.mode, 'stay'); assert.equal(r.scale, 2.5); assert.deepEqual(r.pos, { x: 100, y: 500 })
  assert.equal(again.combat, 'peaceful'); assert.equal(again.schedule.sleep, '22:30'); assert.deepEqual(again.favourites, ['y'])
  const ro = createStore(path.join(dir, 'ro.json'), list, { readOnly: true }); ro.update({ volume: 0.1 }); ro.flush()
  assert.ok(!fs.existsSync(path.join(dir, 'ro.json')))
  fs.writeFileSync(file, '{ broken')
  assert.equal(createStore(file, list).get().roster.length, 1, 'a broken file falls back to defaults')
})

// ------------------------------------------------------------------ lore & relationships
test('lore: every character in pets.json has personality data', () => {
  const missing = pets.filter((p) => loreOf(p).key.startsWith('pet:')).map((p) => p.id)
  assert.deepEqual(missing, [])
})
test('lore: every pair of characters gets a sensible bond (all ' + pets.length ** 2 + ' ordered pairs)', () => {
  const L = pets.map(loreOf)
  for (const a of L) for (const b of L) {
    const r = bond(a, b)
    assert.ok(r && typeof r.type === 'string', `${a.key}/${b.key}`)
    assert.ok(Number.isFinite(r.warmth) && Number.isFinite(r.heat), `${a.key}/${b.key}`)
    assert.ok(r.warmth >= -1 && r.warmth <= 1 && r.heat >= 0 && r.heat <= 1)
  }
})
const B = (a, b) => bond(loreOf(pets.find((p) => p.id === a)), loreOf(pets.find((p) => p.id === b)))
test('lore: iconic pairs', () => {
  assert.equal(B('made_in_mugen/jotaro', 'made_in_mugen/dio').type, 'rival')
  assert.equal(B('made_in_mugen/jotaro', 'made_in_mugen/kakyoin').type, 'friend')
  assert.equal(B('made_in_mugen/joseph', 'made_in_mugen/caesar').type, 'friendly_rival')
  assert.equal(B('made_in_mugen/giorno', 'made_in_mugen/bruno').type, 'friend')
  assert.equal(B('made_in_mugen/josuke', 'made_in_mugen/okuyasu').type, 'best_friend')
  assert.equal(B('made_in_mugen/dio', 'made_in_mugen/vanilla_ice').type, 'leader')
  assert.equal(B('made_in_mugen/vanilla_ice', 'made_in_mugen/dio').type, 'follower')
  assert.equal(B('made_in_mugen/old_joseph', 'made_in_mugen/jotaro').type, 'family')
  assert.equal(B('made_in_mugen/jotaro', 'made_in_mugen/jotaro_p4').type, 'self')
  assert.ok(B('made_in_mugen/jotaro', 'made_in_mugen/dio').heat > 0.6)
  assert.ok(B('made_in_mugen/josuke', 'made_in_mugen/okuyasu').heat === 0)
})
test('lore: generic rules cover pairs nobody wrote down', () => {
  assert.equal(B('made_in_mugen/vanilla_ice', 'made_in_mugen/enya').type, 'ally') // same group
  assert.equal(B('made_in_mugen/avdol', 'made_in_mugen/midler').type, 'enemy') // opposed groups
  assert.equal(B('made_in_mugen/stroheim', 'made_in_mugen/weather').type, 'stranger') // different parts
})

// ------------------------------------------------------------------ abilities
test('abilities: rules compile and name effects that exist', () => {
  const src = fs.readFileSync(path.join(APP, 'src/engine/abilities.js'), 'utf8')
  const kinds = new Set([...src.matchAll(/^ {2}(\w+)\(a(, t)?\) \{/gm)].map((m) => m[1]))
  for (const r of abilities.rules) { new RegExp(r.match, 'i'); assert.ok(kinds.has(r.kind), `unknown kind ${r.kind}`) }
})
test('abilities: the famous ones are mapped', () => {
  const kind = (id) => { const p = pets.find((x) => x.id === id), sn = (p.stand && p.stand.name) || p.standName || ''; const r = abilities.rules.find((x) => new RegExp(x.match, 'i').test(sn)); return r && r.kind }
  assert.equal(kind('made_in_mugen/dio'), 'timestop'); assert.equal(kind('made_in_mugen/jotaro'), 'timestop')
  assert.equal(kind('made_in_mugen/the_boss'), 'erase'); assert.equal(kind('made_in_mugen/kira'), 'explode')
  assert.equal(kind('made_in_mugen/josuke'), 'heal'); assert.equal(kind('made_in_mugen/giorno'), 'life')
  assert.equal(kind('made_in_mugen/kakyoin'), 'emerald'); assert.equal(kind('made_in_mugen/polnareff'), 'slash')
  assert.equal(kind('made_in_mugen/pucci'), 'heaven'); assert.equal(kind('made_in_mugen/funny_valentine'), 'swap')
})

// ------------------------------------------------------------------ animations, across the whole roster
const LIB = [path.resolve(APP, '..', 'assets', 'library'), path.join(APP, 'runtime-lib')].find((d) => fs.existsSync(d))
test('animations: every character resolves every behaviour to something it has', { skip: !LIB && 'no asset library' }, () => {
  const counts = {}
  const problems = []
  for (const p of pets) {
    const air = JSON.parse(fs.readFileSync(path.join(LIB, p.air), 'utf8'))
    const char = { air, has: (a) => a != null && air[String(a)] && air[String(a)].length > 0, frames: (a) => air[String(a)] || [] }
    const A = resolveAnims(p, char)
    for (const k of ['idle', 'walk']) if (A.ids[k] == null || !char.has(A.ids[k])) problems.push(`${p.id}: no ${k}`)
    for (const [k, v] of Object.entries(A.ids)) if (v != null && !char.has(v)) problems.push(`${p.id}: ${k} → ${v} missing`)
    const can = capabilities(A, p, { has: char.has })
    for (const [k, v] of Object.entries(can)) counts[k] = (counts[k] || 0) + (v ? 1 : 0)
  }
  assert.deepEqual(problems, [])
  console.log('  capabilities across', pets.length, 'characters:', JSON.stringify(counts))
  assert.ok(counts.sit >= pets.length * 0.9 && counts.sleep >= pets.length * 0.9)
})

// ------------------------------------------------------------------ custom packs
test('packs: loaded, namespaced, path tricks rejected', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'standpet-packs-'))
  fs.mkdirSync(path.join(dir, 'mine'))
  fs.writeFileSync(path.join(dir, 'mine', 'pets.json'), JSON.stringify([
    { id: 'hero', name: 'Hero', air: 'hero/air.json', sff: 'hero/sff', anims: { idle: 0 } },
    { id: 'evil', name: 'Evil', air: '../../etc/air.json', sff: 'x', anims: { idle: 0 } },
  ]))
  fs.writeFileSync(path.join(dir, 'mine', 'lore.json'), JSON.stringify({ characters: { hero: { ids: ['hero'], name: 'Hero', part: 0, groups: [], t: { soc: 1 } } }, relations: [['hero', 'jotaro', 'friend', 0.8]] }))
  fs.mkdirSync(path.join(dir, 'empty'))
  const r = loadPacks(dir, lore)
  assert.deepEqual(r.pets.map((p) => p.id), ['pack:mine/hero'])
  assert.equal(r.pets[0].air, '@packs/mine/hero/air.json')
  assert.ok(r.lore.characters['mine:hero'])
  assert.ok(r.lore.relations.some((x) => x[0] === 'mine:hero' && x[1] === 'jotaro'))
  assert.equal(r.list.find((x) => x.name === 'empty').ok, false)
  assert.equal(Object.keys(lore.characters).length < Object.keys(r.lore.characters).length, true, 'base lore is not mutated')
})
