// The character manager: who is on the desktop, the full cast with search and filters, saved groups,
// and settings. An ordinary window; nothing here runs while it is closed.
import { Character, Player, lib } from './sprites.js'
import { initLore, loreOf, bond, BOND_LABEL } from './engine/social.js'

const $ = (s, r = document) => r.querySelector(s)
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); for (const k of kids) if (k != null) e.append(k); return e }
const init = await window.pet.init()
let settings = init.settings
const pets = init.pets
const byId = new Map(pets.map((p) => [p.id, p]))
initLore(init.lore)
const lore = new Map(pets.map((p) => [p.id, loreOf(p)]))
const standOf = (p) => (p.stand && p.stand.name) || p.standName || ''
const hasStand = (p) => !!standOf(p) && !/^(hamon|vampirism|pillar man|ultimate life form|german science|bubble launcher|ball breaker)$/i.test(standOf(p))
const save = (patch) => window.pet.update(patch)

// ---------------------------------------------------------------- tabs (keyboard: arrows move between tabs)
const tabs = [...document.querySelectorAll('nav [role=tab]')]
function show(tab) {
  for (const b of tabs) { const on = b.dataset.tab === tab; b.setAttribute('aria-selected', on); b.tabIndex = on ? 0 : -1 }
  for (const s of document.querySelectorAll('.tab')) s.classList.toggle('on', s.id === tab)
  if (tab === 'cast') { renderGrid(); $('#q').focus() }
}
tabs.forEach((b, k) => {
  b.onclick = () => show(b.dataset.tab)
  b.onkeydown = (e) => { const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (d) { const n = tabs[(k + d + tabs.length) % tabs.length]; n.focus(); show(n.dataset.tab) } }
})
document.addEventListener('click', (e) => { const g = e.target.closest('[data-goto]'); if (g) { e.preventDefault(); show(g.dataset.goto) } })
window.pet.on('tab', show)

// ---------------------------------------------------------------- quick toggles
function syncQuick() {
  $('#qPause').checked = settings.paused; $('#qPeace').checked = settings.combat === 'peaceful'; $('#qMute').checked = settings.muted
  $('#deskCount').textContent = settings.roster.length ? `(${settings.roster.length})` : ''
}
$('#qPause').onchange = (e) => save({ paused: e.target.checked })
$('#qPeace').onchange = (e) => save({ combat: e.target.checked ? 'peaceful' : 'ambient' })
$('#qMute').onchange = (e) => save({ muted: e.target.checked })

// ---------------------------------------------------------------- on the desktop
const MODES = [['auto', 'Autonomous'], ['stay', 'Stay here'], ['cursor', 'Follow cursor'], ['follow', 'Follow…'], ['passive', 'Passive']]
function renderDesk() {
  const ul = $('#deskList'); ul.textContent = ''
  $('#deskEmpty').hidden = settings.roster.length > 0
  $('#addRandom').disabled = settings.roster.length >= init.max
  for (const r of settings.roster) {
    const p = byId.get(r.id); if (!p) continue
    const size = el('select', { ariaLabel: 'Size' }, ...[[null, 'Default'], [1, 'Small'], [1.5, 'Medium'], [2, 'Normal'], [2.5, 'Large'], [3, 'Huge'], [4, 'Giant']].map(([v, l]) => el('option', { value: v ?? '', textContent: l, selected: (r.scale ?? null) === v })))
    size.onchange = () => window.pet.roster('patch', r.uid, { scale: size.value === '' ? null : Number(size.value) })
    const vol = el('input', { type: 'range', min: 0, max: 1, step: 0.05, value: r.volume, ariaLabel: 'Volume' })
    vol.onchange = () => window.pet.roster('patch', r.uid, { volume: Number(vol.value) })
    const mute = el('input', { type: 'checkbox', checked: r.muted }); mute.onchange = () => window.pet.roster('patch', r.uid, { muted: mute.checked })
    const mode = el('select', { ariaLabel: 'Behaviour' })
    for (const [v, l] of MODES) {
      if (v === 'follow') for (const o of settings.roster) { if (o.uid === r.uid) continue; mode.append(el('option', { value: 'follow:' + o.uid, textContent: 'Follow ' + (byId.get(o.id)?.name || '?'), selected: r.mode === 'follow' && r.follow === o.uid })) }
      else mode.append(el('option', { value: v, textContent: l, selected: r.mode === v }))
    }
    mode.onchange = () => { const [m, f] = mode.value.split(':'); window.pet.roster('patch', r.uid, { mode: m, follow: f || null }) }
    const rm = el('button', { textContent: 'Remove', className: 'quiet' }); rm.onclick = () => window.pet.roster('remove', r.uid)
    ul.append(el('li', {},
      el('img', { className: 'face', src: lib(p.icon || p.portrait || ''), alt: '' }),
      el('div', { className: 'who' }, el('b', { textContent: p.name }), el('small', { textContent: standOf(p) || '—' })),
      el('label', {}, 'Size ', size), el('label', {}, 'Volume ', vol), el('label', {}, mute, 'Mute'), el('label', {}, mode),
      el('span', { className: 'sp' }), rm))
  }
}
$('#addRandom').onclick = () => window.pet.roster('random')
$('#toCast').onclick = () => show('cast')
$('#clearAll').onclick = () => { if (settings.roster.length && confirm('Remove everyone from the desktop?')) window.pet.roster('clear') }
$('#photo').onclick = () => window.pet.command('photo')
$('#saveGroup').onclick = async () => { if (!settings.roster.length) return; const name = await ask('Group name'); if (name) window.pet.roster('save-group', name) }
function ask(label) {
  return new Promise((res) => {
    const d = $('#ask'); $('#askLabel').textContent = label; $('#askInput').value = ''
    d.onclose = () => res(d.returnValue === 'ok' ? $('#askInput').value.trim() : null)
    d.showModal()
  })
}

// ---------------------------------------------------------------- the cast
const parts = [...new Set(pets.map((p) => lore.get(p.id).part).filter(Boolean))].sort()
for (const n of parts) $('#fPart').append(el('option', { value: n, textContent: `Part ${n}` }))
for (const [k, g] of Object.entries(init.lore.groups)) $('#fGroup').append(el('option', { value: k, textContent: g.label }))
for (const id of ['#q', '#fPart', '#fStand', '#fSide', '#fGroup', '#fFav']) $(id).addEventListener('input', () => renderGrid())
let selected = null
function filtered() {
  const q = $('#q').value.trim().toLowerCase(), part = $('#fPart').value, st = $('#fStand').value, side = $('#fSide').value, grp = $('#fGroup').value, fav = $('#fFav').checked
  return pets.filter((p) => {
    const L = lore.get(p.id)
    if (q && !(p.name + ' ' + standOf(p) + ' ' + (L.name || '')).toLowerCase().includes(q)) return false
    if (part && String(L.part) !== part) return false
    if (st && (st === 'yes') !== hasStand(p)) return false
    if (side === 'hero' && !L.hero) return false
    if (side === 'villain' && !L.villain) return false
    if (grp && !L.groups.includes(grp)) return false
    if (fav && !settings.favourites.includes(p.id)) return false
    return true
  }).sort((a, b) => (lore.get(a.id).part || 9) - (lore.get(b.id).part || 9) || a.name.localeCompare(b.name))
}
function renderGrid() {
  const grid = $('#grid'); grid.textContent = ''
  const on = new Set(settings.roster.map((r) => r.id))
  const list = filtered()
  for (const p of list) {
    const add = el('button', { className: 'add', textContent: '+', title: 'Add to desktop', ariaLabel: `Add ${p.name}` })
    add.onclick = (e) => { e.stopPropagation(); window.pet.roster('add', p.id) }
    const card = el('div', { className: 'card', role: 'option', tabIndex: 0, title: `${p.name}${standOf(p) ? ' — ' + standOf(p) : ''}\nsprites by ${p.author || 'unknown'}` },
      el('img', { src: lib(p.icon || p.portrait || ''), alt: '', loading: 'lazy' }),
      el('b', { textContent: p.name }), el('small', { textContent: standOf(p) || ' ' }),
      settings.favourites.includes(p.id) ? el('span', { className: 'star', textContent: '★' }) : null,
      on.has(p.id) ? el('span', { className: 'on', textContent: 'on desktop' }) : null, add)
    card.dataset.id = p.id
    card.setAttribute('aria-selected', selected === p.id)
    card.onclick = () => select(p.id)
    card.ondblclick = () => window.pet.roster('add', p.id)
    card.onkeydown = (e) => {
      if (e.key === 'Enter') window.pet.roster('add', p.id)
      if (e.key === ' ') { e.preventDefault(); select(p.id) }
      const cols = Math.max(1, Math.round(grid.clientWidth / card.offsetWidth))
      const d = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: cols, ArrowUp: -cols }[e.key]
      if (d) { e.preventDefault(); const n = grid.children[[...grid.children].indexOf(card) + d]; if (n) { n.focus(); n.click() } }
    }
    grid.append(card)
  }
  if (!list.length) grid.append(el('p', { className: 'empty', textContent: 'No one matches.' }))
  if (!selected && list[0]) select(list[0].id)
}

// preview: the character standing, plus buttons to watch its other animations
let prev = null, prevChar = null, prevT = 0
const pc = $('#preview'), pg = pc.getContext('2d')
async function select(id) {
  selected = id
  for (const c of document.querySelectorAll('.card')) c.setAttribute('aria-selected', c.dataset.id === id)
  const p = byId.get(id), L = lore.get(id)
  $('#dName').textContent = p.name
  $('#dStand').textContent = standOf(p) ? `「${standOf(p)}」` : ''
  $('#dMeta').textContent = [L.part ? `Part ${L.part}` : null, ...L.groups.map((g) => init.lore.groups[g]?.label), `sprites by ${p.author || 'unknown'}`].filter(Boolean).join(' · ')
  const fav = settings.favourites.includes(id)
  $('#dFav').textContent = fav ? '★ Favourite' : '☆ Favourite'; $('#dFav').setAttribute('aria-pressed', fav)
  $('#dAdd').disabled = settings.roster.length >= init.max
  const T = L.t, names = { soc: 'Sociable', agg: 'Aggressive', cur: 'Curious', nrg: 'Energetic', play: 'Playful', ind: 'Independent', loy: 'Loyal', rest: 'Likes rest' }
  $('#dTraits').textContent = ''
  for (const [k, n] of Object.entries(names)) $('#dTraits').append(el('span', { textContent: n }), Object.assign(el('i'), { style: `--v:${Math.round(T[k] * 100)}%` }))
  const bonds = pets.filter((o) => o.id !== id).map((o) => ({ o, b: bond(L, lore.get(o.id)) })).filter(({ b }) => b.type !== 'stranger' && b.type !== 'neutral' && b.type !== 'self' || b.canon)
  const seen = new Set()
  const top = bonds.sort((x, y) => (y.b.canon ? 1 : 0) - (x.b.canon ? 1 : 0) || Math.abs(y.b.warmth) + y.b.heat - (Math.abs(x.b.warmth) + x.b.heat)).filter(({ o }) => { const k = lore.get(o.id).key; if (seen.has(k)) return false; seen.add(k); return true }).slice(0, 8)
  $('#dBonds').textContent = ''
  for (const { o, b } of top) $('#dBonds').append(el('li', {}, `${lore.get(o.id).name || o.name} — ${BOND_LABEL[b.type] || b.type} `, b.note ? el('small', { textContent: `(${b.note})` }) : null))
  if (!top.length) $('#dBonds').append(el('li', { className: 'empty', textContent: 'Gets along with everyone well enough.' }))
  prevChar = null
  try {
    const c = await Character.load(p)
    if (selected !== id) return
    prevChar = c; prev = new Player(c, p.anims.idle ?? 0)
    const anims = $('#dAnim'); anims.textContent = ''
    for (const [label, a] of [['Idle', p.anims.idle ?? 0], ['Walk', p.anims.walk ?? 20], ['Sit', 11], ['Sleep', 5110], ['Taunt', p.anims.taunt ?? 195], ['Win', p.anims.win ?? 181], ['Stand', p.stand?.idle]]) {
      if (a == null || !c.has(a)) continue
      const b = el('button', { textContent: label }); b.onclick = () => { prev = new Player(c, a, { loop: true }) }
      anims.append(b)
    }
  } catch { prev = null }
}
$('#dAdd').onclick = () => selected && window.pet.roster('add', selected)
$('#dFav').onclick = () => { if (!selected) return; const f = settings.favourites.includes(selected); save({ favourites: f ? settings.favourites.filter((x) => x !== selected) : [...settings.favourites, selected] }) }
function drawPreview(t) {
  const dt = Math.min(100, t - (prevT || t)); prevT = t
  pg.clearRect(0, 0, pc.width, pc.height)
  if (prev && prevChar) {
    prev.step(dt)
    const h = Math.max(80, prevChar.height(prev.action) || 100)
    const sc = Math.max(1, Math.min(2, Math.floor((pc.height * 0.72) / h * 2) / 2))
    prev.draw(pg, pc.width / 2, pc.height * 0.82, 1, sc)
  }
  if (!document.hidden) requestAnimationFrame(drawPreview)
}
requestAnimationFrame(drawPreview)
document.addEventListener('visibilitychange', () => { if (!document.hidden) requestAnimationFrame(drawPreview) })

// ---------------------------------------------------------------- groups
function renderGroups() {
  const row = (g, custom) => {
    const spawn = el('button', { textContent: 'Put on desktop', className: 'primary' }); spawn.onclick = () => window.pet.roster('group', g.ids, true)
    const add = el('button', { textContent: 'Add' }); add.onclick = () => window.pet.roster('group', g.ids, false)
    const del = custom ? el('button', { textContent: 'Delete', className: 'quiet' }) : null
    if (del) del.onclick = () => window.pet.roster('delete-group', g.name)
    return el('li', {}, el('div', { className: 'who' }, el('b', { textContent: g.name })), el('span', { className: 'names', textContent: g.ids.map((id) => byId.get(id)?.name).filter(Boolean).join(', ') }), spawn, add, del)
  }
  $('#presetList').textContent = ''; for (const g of init.presets) $('#presetList').append(row(g, false))
  $('#groupList').textContent = ''; for (const g of settings.groups) $('#groupList').append(row(g, true))
  $('#noGroups').hidden = settings.groups.length > 0
}

// ---------------------------------------------------------------- settings
const getK = (k) => k.split('.').reduce((o, p) => o && o[p], settings)
function setK(k, v) {
  if (!k.includes('.')) return save({ [k]: v })
  const [a, b] = k.split('.'); save({ [a]: { ...settings[a], [b]: v } })
}
function renderSettings() {
  for (const inp of document.querySelectorAll('[data-k]')) {
    const v = getK(inp.dataset.k)
    if (inp.type === 'checkbox') inp.checked = !!v; else inp.value = v ?? ''
    const out = document.querySelector(`[data-o="${inp.dataset.k}"]`)
    if (out) out.textContent = inp.dataset.k === 'volume' ? Math.round(v * 100) + '%' : v + '×'
  }
  const pl = $('#packList')
  pl.textContent = init.packs.length ? 'Packs: ' + init.packs.map((p) => p.ok ? `${p.name} (${p.count})` : `${p.name} — ${p.error}`).join(', ') : 'No custom packs. See the README for the pack format.'
}
for (const inp of document.querySelectorAll('[data-k]')) {
  inp.addEventListener(inp.type === 'range' ? 'input' : 'change', () => {
    const k = inp.dataset.k
    const v = inp.type === 'checkbox' ? inp.checked : inp.type === 'range' ? Number(inp.value) : inp.value
    const out = document.querySelector(`[data-o="${k}"]`)
    if (out) out.textContent = k === 'volume' ? Math.round(v * 100) + '%' : v + '×'
    setK(k, v)
  })
}
$('#shortcut').onclick = async () => { const ok = await window.pet.shortcut(); $('#shortcut').textContent = ok ? 'Shortcut created ✓' : 'Could not create it' }
$('#packs').onclick = () => window.pet.openPacks()
window.pet.on('stats', (s) => {
  $('#perf').textContent = `${s.actors} on screen · ${s.fps} frames/s now (${s.paints} sprite repaints/s)\ndisplay ~${s.hz} Hz, frame cap ${s.cap} fps${s.work ? ` · ${s.work.p50} ms work per frame (worst ${s.work.max})` : ''} · window watcher: ${s.watcher === 'event' ? 'event-driven' : s.watcher || 'off'}${s.battery ? ' · on battery' : ''}`
})
$('#perf').style.whiteSpace = 'pre-line'

// ---------------------------------------------------------------- about
const authors = new Map()
for (const p of pets) { const a = p.author || 'unknown'; authors.set(a, (authors.get(a) || 0) + 1) }
$('#authors').textContent = 'Sprite authors: ' + [...authors].sort((a, b) => b[1] - a[1]).map(([a, n]) => `${a} (${n})`).join(', ')

// ---------------------------------------------------------------- live updates
function renderAll() { syncQuick(); renderDesk(); renderGroups(); renderSettings(); if ($('#cast').classList.contains('on')) renderGrid() }
window.pet.on('settings', (s) => { settings = s; renderAll(); if (selected) { const fav = settings.favourites.includes(selected); $('#dFav').textContent = fav ? '★ Favourite' : '☆ Favourite' } })
renderAll()
show(new URLSearchParams(location.search).get('tab') || (settings.roster.length ? 'desk' : 'cast'))
