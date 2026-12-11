// Stand Pet — main process.
// One transparent, always-on-top, never-focused layer covers the desktop. It ignores the mouse except
// over a character's visible pixels (the renderer decides), so the rest of your screen works as usual.
// Menus are native Windows menus; the character manager is an ordinary window you open from the tray.
const { app, BrowserWindow, Tray, Menu, ipcMain, screen, powerMonitor, nativeImage, protocol, net, shell } = require('electron')
const path = require('path')
const fs = require('fs')
const { pathToFileURL } = require('url')
const { createStore, MAX_CHARACTERS } = require('./main/settings')
const { startWatcher } = require('./main/watcher')
const { loadPacks } = require('./main/packs')

const ROOT = path.resolve(__dirname, '..')
// Installed: the bundled library sits next to the app (resources/library). From source: the full extracted library.
const LIB = app.isPackaged ? path.join(process.resourcesPath, 'library') : path.resolve(ROOT, '..', 'assets', 'library')
const UNPACKED = __dirname.replace(/app\.asar(?=[\\/]|$)/, 'app.asar.unpacked') // files another process reads can't live in app.asar
const PACKS = path.join(app.getPath('userData'), 'packs')
const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')) } catch { return d } }
const BASE_PETS = readJson(path.join(ROOT, 'pets.json'), [])
const BASE_LORE = readJson(path.join(ROOT, 'data', 'lore.json'), { characters: {}, relations: [], groups: {}, bonds: {} })
const ABILITIES = readJson(path.join(ROOT, 'data', 'abilities.json'), { rules: [] })
const SIZES = readJson(path.join(ROOT, 'data', 'sizes.json'), {})
// dialogue: every data/talk/*.json merged (voices, scenes, stand scenes, world remarks)
const TALK = (() => {
  const t = { voices: {}, scenes: [], generic: [], stand: [], solo: [], fallback: {}, abilityReact: {} }
  let dir = []; try { dir = fs.readdirSync(path.join(ROOT, 'data', 'talk')).filter((f) => f.endsWith('.json')).sort() } catch {}
  for (const f of dir) {
    const d = readJson(path.join(ROOT, 'data', 'talk', f), {})
    Object.assign(t.voices, d.voices || {}); Object.assign(t.fallback, d.fallback || {}); t.stands = { ...(t.stands || {}), ...(d.stands || {}) }
    for (const k of ['scenes', 'generic', 'stand', 'solo']) if (Array.isArray(d[k])) t[k].push(...d[k])
    for (const [k, v] of Object.entries(d.abilityReact || {})) t.abilityReact[k] = { ...(t.abilityReact[k] || {}), ...v }
  }
  return t
})()
const packs = loadPacks(PACKS, BASE_LORE)
const LORE = packs.lore
// a few alternate builds carry their file name as their name ("jonathan_asb"): show the real name instead
const loreName = new Map(Object.values(LORE.characters).flatMap((c) => c.ids.map((id) => [id, c.name])))
const PETS = [...BASE_PETS, ...packs.pets].map((p) => (/^[a-z0-9_ ]+$/.test(p.name) && loreName.has(p.id) ? { ...p, name: `${loreName.get(p.id)} (alt)` } : p))
const APP_ICON = app.isPackaged ? process.execPath : path.join(ROOT, 'build', 'icon.ico')
app.setAppUserModelId('StandPet')

// Chromium composites the transparent layer with DirectComposition: one extra plane for the desktop
// compositor, no forced repaints of other windows and no effect on games' VRR.
app.commandLine.appendSwitch('enable-gpu-rasterization')
app.commandLine.appendSwitch('disable-renderer-backgrounding')

const TEST = !!process.env.PET_SNAPSHOT
const store = createStore(process.env.PET_SETTINGS || path.join(app.getPath('userData'), 'settings.json'), PETS, { readOnly: !!process.env.PET_READONLY })
let settings = store.get()
let pet = null, manager = null, tray = null, watcher = null, fullscreen = false, stats = {}

protocol.registerSchemesAsPrivileged([{ scheme: 'lib', privileges: { standard: true, supportFetchAPI: true, stream: true, corsEnabled: true } }])

// ---------------------------------------------------------------- the layer
// It spans every monitor when they share one scale factor; with mixed DPI a single transparent window
// can't be pixel-exact on both, so it stays on the primary display.
let layer = null
function geometry() {
  const ds = screen.getAllDisplays()
  const same = ds.every((d) => d.scaleFactor === ds[0].scaleFactor)
  const use = same ? ds : [screen.getPrimaryDisplay()]
  const x = Math.min(...use.map((d) => d.bounds.x)), y = Math.min(...use.map((d) => d.bounds.y))
  const r = Math.max(...use.map((d) => d.bounds.x + d.bounds.width)), b = Math.max(...use.map((d) => d.bounds.y + d.bounds.height))
  layer = { bounds: { x, y, width: r - x, height: b - y }, displays: use }
  const o = layer.bounds
  return {
    bounds: o,
    floors: use.map((d) => ({ x1: d.workArea.x - o.x, x2: d.workArea.x + d.workArea.width - o.x, y: d.workArea.y + d.workArea.height - o.y, top: d.workArea.y - o.y, bottom: d.bounds.y + d.bounds.height - o.y })),
    hz: Math.max(...use.map((d) => d.displayFrequency || 60)),
    mixedDpi: !same,
  }
}
function createLayer() {
  const g = geometry()
  pet = new BrowserWindow({
    ...g.bounds,
    transparent: true, frame: false, resizable: false, movable: false, hasShadow: false, thickFrame: false,
    skipTaskbar: true, focusable: false, alwaysOnTop: true, show: false, enableLargerThanScreen: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), backgroundThrottling: false, spellcheck: false },
  })
  pet.setAlwaysOnTop(true, 'screen-saver')
  pet.setIgnoreMouseEvents(true, { forward: true })
  pet.loadFile(path.join(__dirname, 'pet.html'))
  pet.once('ready-to-show', () => { if (!settings.hidden) pet.showInactive() })
  const relayout = () => { const g = geometry(); pet.setBounds(g.bounds); send('geometry', g) }
  for (const ev of ['display-metrics-changed', 'display-added', 'display-removed']) screen.on(ev, relayout)
}
function showLayer() {
  if (!pet || pet.isDestroyed()) return
  const m = settings.fullscreenMode
  const hideFs = fullscreen && (m === 'hide' || (m === 'audience' && appKind === 'game'))
  const visible = !settings.hidden && !hideFs
  if (visible && !pet.isVisible()) pet.showInactive()
  if (!visible && pet.isVisible()) pet.hide()
  send('paused', !visible)
}

// ---------------------------------------------------------------- other windows: platforms + fullscreen
// The kind of app in front, from its process name only (window titles are never read).
const APP_KINDS = [
  ['game', /^(steam|steamwebhelper|epicgameslauncher|riotclientservices|leagueclient|league of legends|valorant.*|r5apex.*|fortnite.*|cs2|csgo|dota2|gta5|gtav|eldenring|minecraft.*|javaw|robloxplayerbeta|overwatch|rocketleague|genshinimpact|starrail|zenlesszonezero|wutheringwaves.*|cyberpunk2077|witcher3|bg3.*|helldivers2|eurotrucks2|forzahorizon.*|eafc.*|fifa.*|cod|modernwarfare|blackops.*|destiny2|warframe.*|pathofexile.*|diablo iv|hearthstone|wow|battle\.net|ubisoftconnect|upc|eadesktop|origin|goggalaxy|xboxpcapp|gamebar|osu!|osu)$/],
  ['code', /^(code|code - insiders|cursor|windsurf|devenv|idea64|pycharm64|webstorm64|rider64|clion64|goland64|studio64|sublime_text|notepad\+\+|atom|zed|nvim-qt|neovide|android studio)$/],
  ['terminal', /^(windowsterminal|wt|cmd|powershell|pwsh|conhost|wezterm-gui|alacritty|mintty|putty)$/],
  ['browser', /^(chrome|msedge|firefox|brave|opera|opera_gx|vivaldi|arc|zen|librewolf|waterfox|iexplore)$/],
  ['music', /^(spotify|itunes|applemusic|foobar2000|musicbee|aimp|winamp|tidal|deezer|groove|zunemusic|vlc-music)$/],
  ['video', /^(ffplay|microsoft\.media\.player|vlc|mpc-hc64|mpc-hc|mpc-be64|potplayermini64|potplayer|mpv|netflix|disney\+|primevideo|zunevideo|video\.ui|plex|kodi|obs64|obs)$/],
  ['chat', /^(discord|slack|teams|ms-teams|telegram|whatsapp|signal|zoom|skype|messenger|element)$/],
  ['office', /^(winword|excel|powerpnt|onenote|outlook|olk|soffice.*|wps|et|wpp|acrord32|acrobat|notion|obsidian)$/],
  ['text', /^(notepad|wordpad|typora|marktext)$/],
  ['calc', /^(calculatorapp|calc|calculator)$/],
  ['art', /^(photoshop|illustrator|krita|clipstudiopaint|mspaint|paint|gimp.*|aseprite|blender|figma|procreate|paintdotnet|sai2?)$/],
  ['files', /^(explorer)$/],
]
let appKind = '', appName = ''
function kindOf(proc) { for (const [k, re] of APP_KINDS) if (re.test(proc)) return k; return '' }
function onWindows({ w, fs: fsNow, app = '' }) {
  if (!pet || pet.isDestroyed() || !layer) return
  if (app !== appName) {
    appName = app
    const k = kindOf(app)
    if (k !== appKind) { appKind = k; send('app', k); if (fullscreen) showLayer() }
  }
  if (fsNow !== fullscreen) {
    fullscreen = fsNow; showLayer()
    // fullscreen covers the taskbar, so the floor drops to the very bottom of the screen while it lasts
    send('fullscreen', fullscreen && settings.fullscreenMode === 'audience' ? { kind: appKind } : null)
  }
  const o = layer.bounds
  const rects = w.map(([id, l, t, r, b]) => {
    const d = screen.screenToDipRect(null, { x: l, y: t, width: r - l, height: b - t })
    return { id, l: d.x - o.x, t: d.y - o.y, r: d.x + d.width - o.x, b: d.y + d.height - o.y }
  })
  // the visible part of each window's top edge, after cutting away whatever lies above it
  const plats = []
  rects.forEach((win, k) => {
    if (win.t < 90) return // maximised or hugging the top: no room to stand
    let segs = [[win.l + 8, win.r - 8]]
    for (let j = 0; j < k; j++) {
      const a = rects[j]
      if (a.t - 2 <= win.t && a.b >= win.t) segs = segs.flatMap(([x1, x2]) => (a.r <= x1 || a.l >= x2) ? [[x1, x2]] : [[x1, a.l], [a.r, x2]].filter(([p, q]) => q - p > 0))
    }
    for (const [x1, x2] of segs) if (x2 - x1 >= 70) plats.push({ id: win.id, x1, x2, y: win.t, wx: win.l })
  })
  lastPlatforms = plats
  send('platforms', plats)
}
let lastPlatforms = []

// ---------------------------------------------------------------- settings
function send(ch, ...args) { for (const w of [pet, manager]) if (w && !w.isDestroyed()) w.webContents.send(ch, ...args) }
function update(patch) {
  const before = settings
  settings = store.update(patch)
  send('settings', settings)
  if (before.hidden !== settings.hidden || before.fullscreenMode !== settings.fullscreenMode) {
    showLayer()
    send('fullscreen', fullscreen && settings.fullscreenMode === 'audience' ? { kind: appKind } : null)
  }
  if (before.typingReactions !== settings.typingReactions) typingHook(settings.typingReactions)
  buildTray()
}
function addCharacter(id, extra) {
  const uid = store.addCharacter(id, extra)
  if (uid) { settings = store.get(); send('settings', settings); buildTray() }
  return uid
}
function addRandom() {
  const have = new Set(settings.roster.map((r) => r.id))
  const pool = PETS.filter((p) => !have.has(p.id))
  if (pool.length) addCharacter(pool[Math.floor(Math.random() * pool.length)].id)
}
const PRESETS = [
  { name: 'Stardust Crusaders', ids: ['made_in_mugen/jotaro', 'made_in_mugen/old_joseph', 'made_in_mugen/avdol', 'made_in_mugen/kakyoin', 'made_in_mugen/polnareff', 'made_in_mugen/iggy'] },
  { name: 'Team Bucciarati (Passione)', ids: ['made_in_mugen/giorno', 'made_in_mugen/bruno', 'made_in_mugen/abbacchio', 'made_in_mugen/mista', 'made_in_mugen/narancia', 'made_in_mugen/fugo'] },
  { name: 'Diamond is Unbreakable', ids: ['made_in_mugen/josuke', 'made_in_mugen/okuyasu', 'made_in_mugen/koichi', 'made_in_mugen/rohan', 'made_in_mugen/jotaro_p4', 'made_in_mugen/kira'] },
  { name: 'Joestar Family', ids: ['made_in_mugen/jonathan_(asb)', 'made_in_mugen/joseph', 'made_in_mugen/jotaro', 'made_in_mugen/josuke', 'made_in_mugen/giorno', 'made_in_mugen/jolyne'] },
  { name: 'Villains', ids: ['made_in_mugen/dio', 'made_in_mugen/kira', 'made_in_mugen/diavolo', 'made_in_mugen/pucci', 'made_in_mugen/kars', 'made_in_mugen/funny_valentine'] },
  { name: "DIO's Mansion", ids: ['made_in_mugen/dio', 'made_in_mugen/vanilla_ice', 'made_in_mugen/enya', 'made_in_mugen/hol_horse', 'made_in_mugen/pet_shop', 'made_in_mugen/nukesaku'] },
].map((g) => ({ ...g, ids: g.ids.filter((id) => PETS.some((p) => p.id === id)) }))
function spawnGroup(ids, replace = true) {
  const keep = replace ? [] : settings.roster
  const roster = [...keep]
  for (const id of ids) if (roster.length < MAX_CHARACTERS) roster.push({ id })
  update({ roster })
}

// ---------------------------------------------------------------- tray
function trayIcon() {
  const first = settings.roster[0] && PETS.find((x) => x.id === settings.roster[0].id)
  const f = first && first.icon ? path.join(LIB, first.icon) : null
  let img = f && fs.existsSync(f) ? nativeImage.createFromPath(f) : nativeImage.createEmpty()
  if (img.isEmpty() && fs.existsSync(path.join(ROOT, 'build', 'icon.ico'))) img = nativeImage.createFromPath(path.join(ROOT, 'build', 'icon.ico'))
  return img.isEmpty() ? img : img.resize({ width: 32, height: 32, quality: 'best' })
}
function buildTray() {
  if (TEST && !process.env.PET_TRAY) return
  if (!tray) { tray = new Tray(trayIcon()); tray.on('click', () => openManager()) } else tray.setImage(trayIcon())
  const n = settings.roster.length
  tray.setToolTip(`Stand Pet — ${n} on the desktop${settings.paused ? ' (paused)' : ''}`)
  const favs = settings.favourites.map((id) => PETS.find((p) => p.id === id)).filter(Boolean)
  const full = n >= MAX_CHARACTERS
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Add Character', submenu: [
      { label: 'Random character', enabled: !full, click: addRandom },
      { label: 'Choose…', click: () => openManager('cast') },
      ...(favs.length ? [{ type: 'separator' }, ...favs.map((p) => ({ label: p.name, enabled: !full, click: () => addCharacter(p.id) }))] : []),
      { type: 'separator' },
      ...PRESETS.concat(settings.groups).map((g) => ({ label: `Group: ${g.name}`, click: () => spawnGroup(g.ids) })),
    ] },
    { label: 'Manage Characters…', click: () => openManager('desk') },
    { type: 'separator' },
    { label: settings.hidden ? 'Show All' : 'Hide All', click: () => update({ hidden: !settings.hidden }) },
    { label: settings.paused ? 'Resume' : 'Pause', click: () => update({ paused: !settings.paused }) },
    { label: 'Peaceful Mode', type: 'checkbox', checked: settings.combat === 'peaceful', click: (i) => update({ combat: i.checked ? 'peaceful' : 'ambient' }) },
    { label: 'Do Not Disturb', type: 'checkbox', checked: settings.dnd, click: (i) => update({ dnd: i.checked }) },
    { label: 'Mute', type: 'checkbox', checked: settings.muted, click: (i) => update({ muted: i.checked }) },
    { label: 'Group Photo', enabled: n > 0, click: () => send('cmd', 'photo') },
    { type: 'separator' },
    { label: 'Settings…', click: () => openManager('settings') },
    { label: 'Exit', click: () => app.quit() },
  ]))
}

// ---------------------------------------------------------------- per-character context menu (native)
function showCharacterMenu(info) {
  const r = settings.roster.find((x) => x.uid === info.uid)
  if (!r || !pet) return
  const cmd = (c, a, b) => () => send('cmd', c, info.uid, a, b)
  const patch = (p) => () => { store.patchCharacter(info.uid, p); settings = store.get(); send('settings', settings) }
  const can = info.can
  const actions = [
    can.sit && { label: 'Sit', click: cmd('perform', 'sit') },
    can.sleep && { label: 'Sleep', click: cmd('perform', 'sleep') },
    (can.win || can.taunt) && { label: 'Pose', click: cmd('perform', 'pose') },
    can.taunt && { label: 'Taunt', click: cmd('perform', 'taunt') },
    { label: 'Walk', click: cmd('perform', 'walk') },
    can.signature && { label: 'Signature Move', click: cmd('perform', 'signature') },
  ].filter(Boolean)
  const others = info.others
  const fav = settings.favourites.includes(r.id)
  const sizes = [[null, 'Default'], [1, 'Small'], [1.5, 'Medium'], [2, 'Normal'], [2.5, 'Large'], [3, 'Huge']]
  const tpl = [
    { label: info.stand ? `${info.name} — ${info.stand}` : info.name, enabled: false },
    { type: 'separator' },
    { label: 'Interact', click: cmd('interact') },
    can.stand ? { label: info.standOut ? 'Dismiss Stand' : 'Summon Stand', click: cmd('stand') } : null,
    info.ability ? { label: `Use Ability: ${info.ability}${info.abilityReady ? '' : ' (resting)'}`, enabled: info.abilityReady, click: cmd('ability') } : null,
    { label: 'Perform Action', submenu: actions },
    { label: 'Behaviour', submenu: [
      { label: 'Autonomous', type: 'radio', checked: r.mode === 'auto', click: patch({ mode: 'auto', follow: null }) },
      { label: 'Stay Here', type: 'radio', checked: r.mode === 'stay', click: patch({ mode: 'stay', follow: null }) },
      { label: 'Follow Cursor', type: 'radio', checked: r.mode === 'cursor', click: patch({ mode: 'cursor', follow: null }) },
      { label: 'Follow Character', enabled: others.length > 0, submenu: others.length ? others.map((o) => ({ label: o.name, type: 'radio', checked: r.mode === 'follow' && r.follow === o.uid, click: patch({ mode: 'follow', follow: o.uid }) })) : [{ label: 'Nobody else is here', enabled: false }] },
      { label: 'Passive', type: 'radio', checked: r.mode === 'passive', click: patch({ mode: 'passive', follow: null }) },
    ] },
    others.length ? { label: 'Interact With…', submenu: others.map((o) => ({ label: `${o.name} — ${o.bond}`, submenu: [
      { label: 'Go and chat', click: cmd('with', o.uid, 'chat') },
      settings.combat !== 'peaceful' ? { label: o.warmth > 0.2 ? 'Friendly spar' : 'Spar', click: cmd('with', o.uid, 'spar') } : null,
      info.ability && info.abilityReady ? { label: `Use ${info.ability} on them`, click: cmd('with', o.uid, 'ability') } : null,
    ].filter(Boolean) })) } : null,
    { label: 'Character Settings', submenu: [
      { label: 'Size', submenu: sizes.map(([v, l]) => ({ label: l, type: 'radio', checked: r.scale === v, click: patch({ scale: v }) })) },
      { label: 'Volume', submenu: [[1, '100%'], [0.6, '60%'], [0.3, '30%']].map(([v, l]) => ({ label: l, type: 'radio', checked: !r.muted && Math.abs(r.volume - v) < 0.01, click: patch({ volume: v, muted: false }) })).concat([{ label: 'Muted', type: 'radio', checked: r.muted, click: patch({ muted: true }) }]) },
      { label: 'Favourite', type: 'checkbox', checked: fav, click: () => update({ favourites: fav ? settings.favourites.filter((x) => x !== r.id) : [...settings.favourites, r.id] }) },
      { label: 'Open in Manager…', click: () => openManager('desk') },
    ] },
    { type: 'separator' },
    { label: 'Remove', click: () => { store.removeCharacter(info.uid); settings = store.get(); send('settings', settings); buildTray() } },
  ].filter(Boolean)
  const menu = Menu.buildFromTemplate(tpl)
  menu.popup(info.at ? { window: pet, x: info.at.x, y: info.at.y } : { window: pet })
  lastMenu = menu
}
let lastMenu = null

// ---------------------------------------------------------------- manager window
function openManager(tab) {
  if (manager && !manager.isDestroyed()) {
    if (manager.isMinimized()) manager.restore()
    manager.show(); manager.focus()
    if (tab) manager.webContents.send('tab', tab)
    return
  }
  manager = new BrowserWindow({
    width: 980, height: 680, minWidth: 760, minHeight: 520, backgroundColor: '#f7f5f0',
    title: 'Stand Pet', icon: APP_ICON, show: false, autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), spellcheck: false },
  })
  manager.setMenu(null)
  manager.loadFile(path.join(__dirname, 'manager.html'), tab ? { query: { tab } } : undefined)
  manager.once('ready-to-show', () => manager.show())
  manager.on('closed', () => { manager = null })
}

// ---------------------------------------------------------------- you, at the computer
function startIdleWatch() {
  let away = false
  setInterval(() => {
    const idle = powerMonitor.getSystemIdleTime()
    const now = idle > 180
    if (now !== away) { away = now; send('away', away) }
  }, 5000)
}
let hook = null
function typingHook(on) {
  if (on && !hook) {
    try {
      const { uIOhook } = require('uiohook-napi')
      const stamps = []
      uIOhook.on('keydown', () => { const t = Date.now(); stamps.push(t); while (stamps.length && t - stamps[0] > 2000) stamps.shift(); if (stamps.length % 6 === 0) send('typing', stamps.length / 2) })
      uIOhook.start(); hook = uIOhook
    } catch (e) { console.warn('keyboard hook unavailable:', e.message) }
  } else if (!on && hook) { try { hook.stop() } catch {} hook = null }
}

// ---------------------------------------------------------------- IPC
ipcMain.handle('init', () => ({ settings, pets: PETS, lore: LORE, abilities: ABILITIES, talk: TALK, sizes: SIZES, geometry: geometry(), platforms: lastPlatforms, battery: powerMonitor.isOnBatteryPower(), presets: PRESETS, max: MAX_CHARACTERS, packs: packs.list }))
ipcMain.on('update', (_, patch) => update(patch))
ipcMain.on('mouse-over-pet', (_, over) => pet && !pet.isDestroyed() && pet.setIgnoreMouseEvents(!over, { forward: true }))
ipcMain.on('menu', (_, info) => showCharacterMenu(info))
ipcMain.on('pet-cmd', (_, c, ...a) => send('cmd', c, ...a))
ipcMain.on('positions', (_, pos) => { store.update({ roster: settings.roster.map((r) => (pos[r.uid] ? { ...r, pos: pos[r.uid] } : r)) }); settings = store.get() })
ipcMain.on('stats', (_, s) => { stats = { ...s, watcher: watcher && watcher.kind }; if (manager && !manager.isDestroyed()) manager.webContents.send('stats', stats) })
ipcMain.on('open-manager', (_, tab) => openManager(tab))
ipcMain.on('window', (_, action) => { if (!manager || manager.isDestroyed()) return; if (action === 'close') manager.close(); if (action === 'minimize') manager.minimize() })
ipcMain.handle('roster', (_, op, a, b) => rosterOp(op, a, b))
function rosterOp(op, a, b) {
  if (op === 'add') return addCharacter(a, b)
  if (op === 'random') return addRandom()
  if (op === 'remove') { store.removeCharacter(a); settings = store.get(); send('settings', settings); buildTray() }
  if (op === 'patch') { store.patchCharacter(a, b); settings = store.get(); send('settings', settings) }
  if (op === 'clear') update({ roster: [] })
  if (op === 'group') spawnGroup(a, b !== false)
  if (op === 'save-group') update({ groups: [...settings.groups.filter((g) => g.name !== a), { name: a, ids: settings.roster.map((r) => r.id) }] })
  if (op === 'delete-group') update({ groups: settings.groups.filter((g) => g.name !== a) })
  return true
}
ipcMain.handle('shortcut', () => {
  const lnk = path.join(app.getPath('desktop'), 'Stand Pet.lnk')
  return shell.writeShortcutLink(lnk, { target: process.execPath, args: app.isPackaged ? '' : `"${ROOT}"`, cwd: app.isPackaged ? path.dirname(process.execPath) : ROOT, description: 'Stand Pet — JoJo characters living on your desktop', icon: APP_ICON, iconIndex: 0, appUserModelId: 'StandPet' })
})
ipcMain.handle('open-packs', () => { fs.mkdirSync(PACKS, { recursive: true }); return shell.openPath(PACKS) })

// ---------------------------------------------------------------- boot
app.whenReady().then(() => {
  const TYPES = { '.png': 'image/png', '.wav': 'audio/wav', '.json': 'application/json', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg' }
  protocol.handle('lib', async (req) => {
    const rel = decodeURIComponent(new URL(req.url).pathname).replace(/^\/+/, '')
    // custom packs live under the user's app-data folder: lib://a/@packs/<pack>/...
    const root = rel.startsWith('@packs/') ? PACKS : LIB
    const file = path.resolve(root, rel.startsWith('@packs/') ? rel.slice(7) : rel)
    if (!file.startsWith(root + path.sep)) return new Response('forbidden', { status: 403 })
    let r
    try { r = await net.fetch(pathToFileURL(file).toString()) } catch {
      if (TEST) console.log('[lib] missing', rel)
      return new Response('not found', { status: 404, headers: { 'access-control-allow-origin': '*' } })
    }
    return new Response(r.body, { status: r.status, headers: { 'content-type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream', 'access-control-allow-origin': '*', 'cache-control': 'max-age=31536000, immutable' } })
  })
  // Stand Pet never starts itself: clear a start-with-Windows entry an older version may have left behind
  try { app.setLoginItemSettings(app.isPackaged ? { openAtLogin: false } : { openAtLogin: false, path: process.execPath, args: [ROOT] }) } catch {}
  createLayer()
  buildTray()
  startIdleWatch()
  if (settings.typingReactions) typingHook(true)
  if (!process.env.PET_NO_WATCH) watcher = startWatcher(path.join(UNPACKED, 'native'), onWindows)
  powerMonitor.on('on-battery', () => send('battery', true))
  powerMonitor.on('on-ac', () => send('battery', false))
  powerMonitor.on('lock-screen', () => send('paused', true))
  powerMonitor.on('unlock-screen', () => showLayer())
  if (TEST) debugRun(process.env.PET_SNAPSHOT)
})
app.on('window-all-closed', (e) => e.preventDefault()) // lives in the tray
app.on('will-quit', () => { store.flush(); if (watcher) watcher.stop(); typingHook(false) })
if (!app.requestSingleInstanceLock()) app.quit()
else app.on('second-instance', () => openManager())

// ---------------------------------------------------------------- debug: PET_SNAPSHOT=<dir> PET_STEPS=<json | @file> runs scripted steps
function debugRun(dir) {
  fs.mkdirSync(dir, { recursive: true })
  const shot = async (w, name) => {
    if (!w || w.isDestroyed()) return
    const img = await w.webContents.capturePage()
    fs.writeFileSync(path.join(dir, name + '.png'), img.toPNG())
    console.log('snapshot', name)
  }
  const log = (who) => (_e, level, msg, line, src) => { if (level >= 1 || /error|warn/i.test(msg)) console.log(`[${who}]`, msg, src ? `${path.basename(src)}:${line}` : '') }
  pet.webContents.on('console-message', log('pet'))
  const readArg = (v) => (typeof v === 'string' && v.startsWith('@') ? fs.readFileSync(path.resolve(ROOT, v.slice(1)), 'utf8') : v)
  const steps = JSON.parse(readArg(process.env.PET_STEPS || '[[3000,"shot","pet","pet"],[3500,"quit"]]')).map(([t, k, a, b]) => [t, k, k === 'js' || k === 'jsq' ? readArg(a) : a, b])
  const win = (w) => (w === 'manager' ? manager : pet)
  const run = ([, kind, a, b]) => {
    if (kind === 'cmd') send('cmd', a, b)
    else if (kind === 'shot') shot(win(a), b)
    else if (kind === 'manager') { openManager(a); manager.webContents.on('console-message', log('manager')) }
    else if (kind === 'update') update(a)
    else if (kind === 'roster') rosterOp(...a)
    else if (kind === 'menu') showCharacterMenu(a)
    else if (kind === 'js') win(b).webContents.executeJavaScript(a).then((r) => r !== undefined && console.log('[js]', JSON.stringify(r)), (e) => console.log('[js error]', e.message))
    else if (kind === 'jsq') win(b).webContents.executeJavaScript(a).then((r) => { console.log('[js]', JSON.stringify(r)); app.quit() }, (e) => { console.log('[js error]', e.message); app.quit() })
    else if (kind === 'main') { try { const r = eval(a); if (r !== undefined) console.log('[main]', JSON.stringify(r)) } catch (e) { console.log('[main error]', e.message) } }
    else if (kind === 'quit') app.quit()
  }
  fs.writeFileSync(path.join(dir, 'ready.txt'), String(Date.now())) // lets an outside script sync to the step clock
  for (const s of steps) setTimeout(() => run(s), s[0])
}
