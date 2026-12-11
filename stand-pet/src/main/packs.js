// Custom character packs: %APPDATA%\stand-pet\packs\<pack>\pets.json (same format as the bundled
// pets.json, paths relative to the pack folder) and optionally lore.json (characters / relations to add).
// Pack characters get ids "pack:<pack>/<id>" and their files are served as lib://a/@packs/<pack>/...
// Nothing in a pack is executed; it is only ever read as JSON, images and sounds.
const fs = require('fs')
const path = require('path')

const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')) } catch { return null } }
const safe = (p) => typeof p === 'string' && !p.includes('..') && !path.isAbsolute(p)

function loadPacks(dir, baseLore) {
  const lore = { ...baseLore, characters: { ...baseLore.characters }, relations: [...baseLore.relations] }
  const pets = [], list = []
  let names = []
  try { names = fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name) } catch { return { pets, lore, list } }
  for (const name of names) {
    if (!/^[\w .-]{1,60}$/.test(name)) continue
    const entries = readJson(path.join(dir, name, 'pets.json'))
    if (!Array.isArray(entries)) { list.push({ name, ok: false, error: 'no pets.json' }); continue }
    const base = `@packs/${name}/`
    let n = 0
    for (const e of entries) {
      if (!e || !e.id || !e.name || !safe(e.air) || !safe(e.sff) || !e.anims) continue
      pets.push({
        ...e,
        id: `pack:${name}/${e.id}`,
        pack: name,
        air: base + e.air, sff: base + e.sff,
        snd: safe(e.snd) ? base + e.snd : null,
        icon: safe(e.icon) ? base + e.icon : null, portrait: safe(e.portrait) ? base + e.portrait : null,
      })
      n++
    }
    const pl = readJson(path.join(dir, name, 'lore.json'))
    if (pl && pl.characters) for (const [k, c] of Object.entries(pl.characters)) {
      if (!c || !Array.isArray(c.ids)) continue
      lore.characters[`${name}:${k}`] = { ...c, ids: c.ids.map((id) => (id.includes('/') && !id.startsWith('pack:') ? id : `pack:${name}/${id}`)), groups: (c.groups || []).filter((g) => lore.groups[g]) }
    }
    if (pl && Array.isArray(pl.relations)) for (const r of pl.relations) if (Array.isArray(r) && r.length >= 3) lore.relations.push([r[0].includes(':') || lore.characters[r[0]] ? r[0] : `${name}:${r[0]}`, r[1].includes(':') || lore.characters[r[1]] ? r[1] : `${name}:${r[1]}`, ...r.slice(2)])
    list.push({ name, ok: true, count: n })
  }
  // relations may only name characters that exist
  lore.relations = lore.relations.filter((r) => lore.characters[r[0]] && lore.characters[r[1]] && lore.bonds[r[2]])
  return { pets, lore, list }
}

module.exports = { loadPacks }
