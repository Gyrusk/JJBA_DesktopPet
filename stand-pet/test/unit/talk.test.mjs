// Dialogue data: every character in the game has its own voice, a Stand entry and at least one scene;
// scenes only name real characters; templates fill in without leftovers.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const lore = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/lore.json'), 'utf8'))
const T = { voices: {}, scenes: [], generic: [], stand: [], solo: [], stands: {}, abilityReact: {} }
for (const f of fs.readdirSync(path.join(ROOT, 'data/talk')).filter((f) => f.endsWith('.json'))) {
  const d = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/talk', f), 'utf8'))
  Object.assign(T.voices, d.voices || {}); Object.assign(T.stands, d.stands || {})
  for (const k of ['scenes', 'generic', 'stand', 'solo']) if (d[k]) T[k].push(...d[k])
  for (const [k, v] of Object.entries(d.abilityReact || {})) T.abilityReact[k] = { ...(T.abilityReact[k] || {}), ...v }
}
const keys = Object.keys(lore.characters)
const castKeys = (s) => Object.values(s.cast).filter(Array.isArray).flat()

test('every character has a voice with the basics', () => {
  const missing = keys.filter((k) => !T.voices[k])
  assert.deepEqual(missing, [])
  for (const k of keys) for (const ctx of ['n', 'g', 't', 'r', 'i', 'h', 'w']) assert.ok(T.voices[k][ctx] && T.voices[k][ctx].length, `${k} has no "${ctx}"`)
})
test('every character has a Stand entry and appears in a hand-written scene', () => {
  assert.deepEqual(keys.filter((k) => !(k in T.stands)), [])
  const inScene = new Set([...T.scenes, ...T.stand].flatMap(castKeys))
  assert.deepEqual(keys.filter((k) => !inScene.has(k)), [])
})
test('scenes, remarks and reactions only name real characters; ids are unique', () => {
  const bad = []
  for (const s of [...T.scenes, ...T.stand]) for (const k of castKeys(s)) if (!lore.characters[k]) bad.push(s.id + ':' + k)
  for (const e of T.solo) if (Array.isArray(e.who)) for (const k of e.who) if (!lore.characters[k]) bad.push(e.id + ':' + k)
  for (const [kind, m] of Object.entries(T.abilityReact)) for (const k of Object.keys(m)) if (!lore.characters[k]) bad.push(kind + ':' + k)
  assert.deepEqual(bad, [])
  const ids = [...T.scenes, ...T.stand, ...T.generic, ...T.solo].map((s) => s.id)
  assert.equal(new Set(ids).size, ids.length, 'duplicate scene ids')
})
test('every scene line uses a role in its cast and only known placeholders', () => {
  for (const s of [...T.scenes, ...T.stand, ...T.generic]) {
    const roles = s.cast ? Object.keys(s.cast) : s.group ? ['A', 'B', 'C'] : ['A', 'B']
    for (const [role, text] of s.lines) {
      assert.ok(roles.includes(role), `${s.id}: role ${role}`)
      for (const m of text.matchAll(/\{([^}]*)\}/g)) assert.match(m[1], /^[A-D](:(g|t|r|i|f|v|s|wk|h|w|win|lose)|\.(stand|name))?$/, `${s.id}: {${m[1]}}`)
    }
  }
})
