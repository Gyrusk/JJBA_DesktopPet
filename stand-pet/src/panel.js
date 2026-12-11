import { Character, Player, lib } from './sprites.js'

const $ = (s) => document.querySelector(s)
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e }
let { settings, pets, stages } = await window.pet.init()
const byId = new Map(pets.map((p) => [p.id, p]))
let entry = null, char = null, body = null, standP = null

const standOf = (p) => (p.stand && p.stand.name) || p.standName || ''
const ABILITY_TEXT = [
  [/^the world/i, 'Time stop — the desktop freezes and turns grey for five seconds; only they can move.'],
  [/star platinum/i, 'Star Platinum: The World — five seconds of stopped time.'],
  [/^king crimson/i, 'Time erase — the world smears, the seconds vanish, they are simply somewhere else.'],
  [/killer queen$/i, 'Bites the Dust — the clock runs backwards and everyone rewinds five seconds.'],
  [/requiem/i, 'Return to zero — everything rewinds, again and again.'],
  [/whitesnake|made in heaven/i, 'Made in Heaven — time accelerates; days flash past over your desktop.'],
  [/d4c/i, 'Love Train — everything around them speeds up.'],
]
const abilityText = (p) => { const s = standOf(p); const m = ABILITY_TEXT.find(([r]) => r.test(s)); return m ? m[1] : s ? `Super cut-in — ${s} steps out with everything it has.` : '' }

// ---------- window chrome ----------
$('#close').onclick = () => window.pet.panel('close')
$('#min').onclick = () => window.pet.panel('minimize')

// ---------- tabs ----------
function showTab(name) {
  document.querySelectorAll('.tabs button').forEach((x) => x.classList.toggle('on', x.dataset.tab === name))
  document.querySelectorAll('.tab').forEach((t) => (t.hidden = t.id !== 'tab-' + name))
}
document.querySelectorAll('.tabs button').forEach((b) => (b.onclick = () => showTab(b.dataset.tab)))
window.pet.on('tab', showTab)
const q = new URLSearchParams(location.search)
if (q.get('tab')) showTab(q.get('tab'))

// ---------- cast ----------
let filter = 'all'
document.querySelectorAll('#filters button').forEach((b) => (b.onclick = () => {
  filter = b.dataset.f
  document.querySelectorAll('#filters button').forEach((x) => x.classList.toggle('on', x === b))
  renderCast()
}))
function setParty(list) { window.pet.update({ party: list }) }
function renderCast() {
  const term = $('#search').value.trim().toLowerCase()
  const list = pets.filter((p) => (p.name.toLowerCase().includes(term) || standOf(p).toLowerCase().includes(term))
    && (filter === 'all' || (filter === 'stand' && p.stand) || (filter === 'voice' && p.snd && Object.values(p.voices || {}).some((v) => v.length))))
  const party = settings.party || []
  $('#cast').replaceChildren(...list.map((p) => {
    const b = el('button', 'card' + (p.id === settings.petId ? ' on' : ''))
    b.title = `${p.name}${standOf(p) ? ' 「' + standOf(p) + '」' : ''} — sprites by ${p.author || 'unknown'}`
    if (p.portrait) { const im = el('img'); im.loading = 'lazy'; im.src = lib(p.portrait); b.append(im) }
    const s = el('span', null, p.name)
    if (standOf(p)) s.append(el('small', null, standOf(p)))
    b.append(s)
    if (p.stand) b.append(el('i', 'tag', 'STAND'))
    if (p.id !== settings.petId) {
      const inParty = party.includes(p.id)
      const add = el('i', 'add' + (inParty ? ' in' : ''), inParty ? '✓' : '+')
      add.title = inParty ? 'Remove from party' : 'Add to party'
      add.onclick = (e) => { e.stopPropagation(); setParty(inParty ? party.filter((x) => x !== p.id) : [...party, p.id].slice(-3)) }
      b.append(add)
    }
    b.onclick = () => window.pet.update({ petId: p.id })
    return b
  }))
}
$('#search').oninput = renderCast

function renderParty() {
  const box = $('#party')
  const party = (settings.party || []).filter((id) => byId.has(id))
  const slots = party.map((id) => {
    const p = byId.get(id)
    const b = el('button', 'slot'); b.title = `${p.name} — click to make main`
    const im = el('img'); im.src = lib(p.icon || p.portrait); b.append(im)
    const x = el('i', 'x', '✕'); x.title = 'Leave the party'
    x.onclick = (e) => { e.stopPropagation(); setParty(party.filter((y) => y !== id)) }
    b.append(x)
    b.onclick = () => window.pet.update({ petId: id, party: [...party.filter((y) => y !== id), settings.petId] })
    return b
  })
  while (slots.length < 3) { const e = el('button', 'slot empty', '+'); e.title = 'Add someone to the party'; e.onclick = () => showTab('cast'); slots.push(e) }
  box.replaceChildren(...slots)
}

// ---------- the Arrow ----------
let pulled = null
function pierce() {
  const stage = $('#arrowStage')
  if (stage.classList.contains('firing')) return
  $('#reveal').hidden = true
  stage.classList.remove('revealed'); void stage.offsetWidth
  stage.classList.add('firing')
  $('#keepMain').hidden = $('#keepParty').hidden = true
  // the unseen first; everyone else still has a chance
  const seen = new Set(settings.seen || [])
  const pool = pets.filter((p) => p.id !== settings.petId && p.portrait)
  const weights = pool.map((p) => (seen.has(p.id) ? 1 : 4) * (p.stand ? 1.5 : 1))
  let r = Math.random() * weights.reduce((a, b) => a + b, 0), k = 0
  while ((r -= weights[k]) > 0) k++
  pulled = pool[Math.min(k, pool.length - 1)]
  setTimeout(async () => {
    stage.classList.remove('firing'); stage.classList.add('revealed')
    const f = el('div', 'flash'); stage.append(f); setTimeout(() => f.remove(), 520)
    // the biggest portrait the character has: versus art first
    let src = lib(pulled.portrait)
    try {
      const spr = await fetch(lib(pulled.sff + '/sprites.json')).then((r) => r.json())
      const vs = spr.sprites.find((s) => s.g === 9000 && s.i === 2)
      if (vs && vs.h >= 120) src = lib(`${pulled.sff}/${vs.file}`)
    } catch {}
    $('#revealImg').src = src
    $('#revealName').textContent = pulled.name
    $('#revealStand').textContent = standOf(pulled) ? `「${standOf(pulled)}」` : ''
    $('#revealJp').textContent = seen.has(pulled.id) ? '再会' : '覚醒'
    $('#reveal').hidden = false
    $('#keepMain').hidden = false
    $('#keepParty').hidden = (settings.party || []).includes(pulled.id)
    playClip(pulled, 'intro') || playClip(pulled, 'win')
    window.pet.update({ arrowPulls: (settings.arrowPulls || 0) + 1, seen: [...new Set([...(settings.seen || []), pulled.id])] })
  }, 560)
}
$('#pierce').onclick = pierce
$('#keepMain').onclick = () => pulled && window.pet.update({ petId: pulled.id })
$('#keepParty').onclick = () => { if (pulled) { setParty([...(settings.party || []), pulled.id].slice(-3)); $('#keepParty').hidden = true } }
function renderArrowCount() { $('#arrowCount').textContent = `${(settings.seen || []).length} / ${pets.length} met · ${settings.arrowPulls || 0} arrows` }

// ---------- stages ----------
function renderStages() {
  $('#stages').replaceChildren(...stages.map((s) => {
    const c = el('div', 'stagecard' + (settings.backdrop === s.image ? ' on' : ''))
    const th = el('span', 'thumb'); const im = el('img'); im.loading = 'lazy'; im.decoding = 'async'; im.src = lib(s.image); th.append(im)
    const meta = el('div', 'meta'); meta.append(el('b', null, s.name)); if (s.hd) meta.append(el('i', 'hd', 'HD'))
    const use = el('div', 'use')
    const bg = el('button', null, settings.backdrop === s.image ? 'Remove backdrop' : 'Backdrop')
    bg.onclick = () => window.pet.update({ backdrop: settings.backdrop === s.image ? null : s.image })
    const wp = el('button', null, 'Wallpaper')
    wp.onclick = async () => {
      wp.textContent = 'Setting…'
      const ok = await window.pet.setWallpaper(s.image)
      wp.textContent = ok ? 'Wallpaper ✓' : 'Failed'
      setTimeout(() => (wp.textContent = 'Wallpaper'), 2200)
    }
    use.append(bg, wp)
    c.append(th, meta, use)
    return c
  }))
}
function renderBackdrop() {
  const img = $('#backdrop'), hero = document.querySelector('.hero')
  if (settings.backdrop) { img.src = lib(settings.backdrop); img.classList.add('on'); hero.classList.add('has-bg') }
  else { img.classList.remove('on'); hero.classList.remove('has-bg') }
}

// ---------- voices ----------
let playing = null
function playClip(p, kind, btn) {
  const clips = (p.voices && p.voices[kind]) || []
  if (!p.snd || !clips.length || settings.muted) return false
  const [sg, si] = clips[Math.floor(Math.random() * clips.length)]
  return playSound(p, sg, si, btn)
}
function playSound(p, sg, si, btn) {
  if (playing) { playing.a.pause(); playing.el && playing.el.classList.remove('playing') }
  const a = new Audio(lib(`${p.snd}/${sg}_${si}.wav`))
  a.volume = settings.volume
  a.play().catch(() => {})
  if (btn) { btn.classList.add('playing'); a.onended = () => btn.classList.remove('playing') }
  playing = { a, el: btn }
  return true
}
function renderVoices() {
  const groups = [['intro', 'Intro'], ['win', 'Victory'], ['taunt', 'Taunt'], ['summon', 'Stand summon'], ['rush', 'Rush'], ['timestop', 'Time stop'], ['special', 'Specials'], ['super', 'Supers'], ['hurt', 'Hurt']]
  const box = $('#voices')
  box.replaceChildren()
  if (!entry.snd) { box.append(el('p', 'empty', 'This character came without a sound bank.')); return }
  for (const [key, label] of groups) {
    const clips = (entry.voices && entry.voices[key]) || []
    if (!clips.length && !['intro', 'win', 'taunt'].includes(key)) continue
    const g = el('div', 'vgroup'); g.append(el('h3', null, label))
    const row = el('div', 'clips')
    if (!clips.length) row.append(el('span', 'empty', 'none found'))
    clips.forEach(([sg, si], n) => {
      const c = el('button', 'clip', `▶ ${String(n + 1).padStart(2, '0')}`)
      c.title = `sound ${sg},${si}`
      c.onclick = () => playSound(entry, sg, si, c)
      row.append(c)
    })
    g.append(row); box.append(g)
  }
}

// ---------- settings ----------
function bindControls() {
  const fmt = { scale: (v) => v + '×', volume: (v) => Math.round(v * 100) + '%', rushKeysPerSec: (v) => v + '/s' }
  const outs = { scale: '#scaleOut', volume: '#volumeOut', rushKeysPerSec: '#rushOut' }
  for (const k of Object.keys(fmt)) {
    const e = $('#' + k)
    e.value = settings[k]; $(outs[k]).textContent = fmt[k](settings[k])
    e.oninput = () => { $(outs[k]).textContent = fmt[k](+e.value) }
    e.onchange = () => window.pet.update({ [k]: +e.value }) // commit on release: no re-layout storm while dragging
  }
  for (const k of ['muted', 'wander', 'physics', 'windowPlatforms', 'encounters', 'idleTaunts', 'typingRush', 'hideInFullscreen', 'startup']) {
    const e = $('#' + k)
    e.checked = !!settings[k]
    e.onchange = () => window.pet.update({ [k]: e.checked })
  }
  const segs = document.querySelectorAll('#fpsCap button')
  const mark = () => segs.forEach((b) => b.classList.toggle('on', String(settings.fpsCap) === b.dataset.v))
  segs.forEach((b) => (b.onclick = () => { const v = b.dataset.v; window.pet.update({ fpsCap: /^\d+$/.test(v) ? +v : v }) }))
  mark()
  $('#shortcut').onclick = async () => { const ok = await window.pet.shortcut(); $('#shortcutOut').textContent = ok ? 'Done — “Stand Pet” is on your desktop.' : 'Could not write the shortcut.' }
  return mark
}
const markFps = bindControls()

let lastStats = null
function renderStats() {
  const s = lastStats
  if (!s) return
  const rows = [['FPS', s.fps], ['Display', s.hz + ' Hz'], ['On screen', s.actors], ['Power', s.battery ? 'Battery' : 'AC']]
  $('#stats').replaceChildren(...rows.map(([k, v]) => { const d = el('div'); d.append(el('dt', null, k), el('dd', null, String(v))); return d }))
  $('#perf').textContent = `${s.fps} FPS · ${s.hz} HZ`
}
window.pet.on('cmd', (c, arg) => { if (c === 'stats') { lastStats = arg; renderStats() } })

// ---------- hero: live preview of the character + Stand ----------
const cv = $('#stage')
const g = cv.getContext('2d')
async function showEntry() {
  entry = byId.get(settings.petId) || pets[0]
  char = null; body = null; standP = null
  $('#name').textContent = entry.name
  $('#author').textContent = entry.author ? `sprites by ${entry.author}` : ''
  $('#standName').textContent = standOf(entry) ? `「${standOf(entry)}」` : ''
  $('#abilityName').textContent = abilityText(entry)
  $('#btnStand').querySelector('b').textContent = entry.stand ? 'Summon' : 'Signature'
  $('#portrait').src = entry.portrait ? lib(entry.portrait) : ''
  const want = entry
  const c = await Character.load(entry)
  if (want !== entry) return
  char = c
  body = new Player(char, entry.anims.idle ?? 0)
  standP = null
  renderVoices()
}

document.querySelectorAll('[data-cmd]').forEach((b) => {
  b.onclick = () => {
    const c = b.dataset.cmd
    window.pet.command(c)
    if (!char || !body) return
    const st = entry.stand
    if (c === 'rush' && st && st.rush != null) standP = new Player(char, st.rush, { loop: false })
    else if (c === 'stand' && st) standP = standP ? null : new Player(char, st.summon ?? st.idle, { loop: false })
    else {
      const a = entry.anims[c === 'win' ? 'win' : c === 'taunt' ? 'taunt' : 'special'] ?? entry.anims.taunt
      if (a != null && char.has(a)) body.set(a, { loop: false })
    }
  }
})

let last = performance.now()
function loop(now) {
  const dt = Math.min(64, now - last)
  last = now
  if (!document.hidden) {
    const dpr = devicePixelRatio || 1
    const w = cv.clientWidth, h = cv.clientHeight
    if (cv.width !== Math.round(w * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr) }
    g.setTransform(dpr, 0, 0, dpr, 0, 0)
    g.clearRect(0, 0, w, h)
    if (char && body) {
      body.step(dt)
      if (body.done) body.set(entry.anims.idle ?? 0)
      const sc = Math.max(1.5, Math.min(3, (h - 20) / Math.max(90, char.height(entry.anims.idle ?? 0))))
      const x = w * 0.36, y = h - 6
      g.fillStyle = 'rgba(20,16,20,0.22)'
      g.beginPath(); g.ellipse(x, y - 2, 26 * sc, 4 * sc, 0, 0, Math.PI * 2); g.fill()
      const st = entry.stand
      if (standP && st) {
        standP.step(dt)
        if (standP.done) standP.set(st.idle)
        const rushing = standP.action === st.rush
        standP.draw(g, x + (rushing ? Math.abs(st.rushOffsetX ?? 46) : (st.offsetX || 0)) * sc, y + (st.offsetY || 0) * sc + (rushing ? 0 : Math.sin(now / 420) * 3 - 4 * sc), 1, sc, 0.96)
      }
      body.draw(g, x, y, 1, sc)
    }
  }
  requestAnimationFrame(loop)
}

window.pet.on('settings', async (s) => {
  const changed = s.petId !== settings.petId
  const old = settings
  settings = s
  renderCast(); renderParty(); renderArrowCount(); markFps()
  if (old.backdrop !== s.backdrop) { renderBackdrop(); renderStages() }
  if (changed) await showEntry()
})

renderCast()
renderParty()
renderStages()
renderBackdrop()
renderArrowCount()
await showEntry()
requestAnimationFrame(loop)
