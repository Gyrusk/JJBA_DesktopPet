// Stand Pet — main process.
// One transparent, always-on-top, click-through layer covers the work area. Clicks only land when the
// cursor is over a visible pixel of a character (the renderer decides). Abilities capture the screen
// and play their effect on top of it.
const { app, BrowserWindow, Tray, Menu, ipcMain, screen, globalShortcut, powerMonitor, nativeImage, protocol, net, desktopCapturer, shell } = require('electron')
const path = require('path')
const fs = require('fs')
const { pathToFileURL } = require('url')
const { execFile } = require('child_process')

const { spawn } = require('child_process')
const ROOT = path.resolve(__dirname, '..')
// Installed: the bundled library sits next to the app (resources/library). From source: the full extracted library.
const LIB = app.isPackaged ? path.join(process.resourcesPath, 'library') : path.resolve(ROOT, '..', 'assets', 'library')
// files a separate process must read can't live inside app.asar
const UNPACKED = __dirname.replace(/app\.asar(?=[\\/]|$)/, 'app.asar.unpacked')
const PETS = JSON.parse(fs.readFileSync(path.join(ROOT, 'pets.json'), 'utf8'))
const STAGES = (() => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'stages.json'), 'utf8')) } catch { return [] } })()

// ---------- GPU: Chromium composites the transparent layer with DirectComposition, so the pet costs the
// desktop compositor one extra plane and never forces tearing or breaks VRR on other windows.
// A few sprites need no discrete GPU: Windows keeps hybrid laptops on the integrated one (lower power),
// and the frame cap drops on battery (see the renderer's pacing).
app.commandLine.appendSwitch('enable-gpu-rasterization')
app.commandLine.appendSwitch('enable-zero-copy')
app.commandLine.appendSwitch('disable-renderer-backgrounding')
const APP_ICON = app.isPackaged ? process.execPath : path.join(ROOT, 'build', 'icon.ico')
app.setAppUserModelId('StandPet')
const SETTINGS_FILE = () => path.join(app.getPath('userData'), 'settings.json')

const DEFAULTS = {
  petId: 'made_in_mugen/jotaro',
  party: [],
  scale: 2,
  volume: 0.7,
  muted: false,
  wander: true,
  typingRush: true,
  idleTaunts: true,
  encounters: true,
  rushKeysPerSec: 7,
  arrowPulls: 0,
  seen: [],
  physics: true,
  windowPlatforms: true,
  hideInFullscreen: true,
  fpsCap: 'auto', // auto = display refresh on AC, 60 on battery; or 30 / 60 / 'max'
  backdrop: null, // stage image shown behind the panel hero
}

let settings = { ...DEFAULTS }
// PET_VIDEO=<recorder.js>: render a video with the real engine; never touches the user's settings
const VIDEO = process.env.PET_VIDEO
if (!VIDEO) try { settings = { ...DEFAULTS, ...JSON.parse(fs.readFileSync(SETTINGS_FILE(), 'utf8')) } } catch {}
const saveSettings = () => VIDEO || fs.writeFileSync(SETTINGS_FILE(), JSON.stringify(settings, null, 1))

let pet, panel, tray

protocol.registerSchemesAsPrivileged([{ scheme: 'lib', privileges: { standard: true, supportFetchAPI: true, stream: true, corsEnabled: true } }])

// The pet layer spans every monitor when they share one scale factor; with mixed DPI a single
// transparent window can't be pixel-exact on both, so it stays on the primary display.
function layerBounds() {
  const ds = screen.getAllDisplays()
  const same = ds.every((d) => d.scaleFactor === ds[0].scaleFactor)
  const use = same ? ds : [screen.getPrimaryDisplay()]
  const x = Math.min(...use.map((d) => d.bounds.x)), y = Math.min(...use.map((d) => d.bounds.y))
  const r = Math.max(...use.map((d) => d.bounds.x + d.bounds.width)), b = Math.max(...use.map((d) => d.bounds.y + d.bounds.height))
  return { bounds: { x, y, width: r - x, height: b - y }, displays: use }
}
let layer = null
function geometry() {
  layer = layerBounds()
  const o = layer.bounds
  return {
    bounds: o,
    floors: layer.displays.map((d) => ({ x1: d.workArea.x - o.x, x2: d.workArea.x + d.workArea.width - o.x, y: d.workArea.y + d.workArea.height - o.y, top: d.workArea.y - o.y })),
    hz: Math.max(...layer.displays.map((d) => d.displayFrequency || 60)),
  }
}

function createPet() {
  const g = geometry()
  pet = new BrowserWindow({
    ...g.bounds,
    transparent: true, frame: false, resizable: false, movable: false, hasShadow: false,
    skipTaskbar: true, focusable: false, alwaysOnTop: true, show: false, enableLargerThanScreen: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), backgroundThrottling: false },
  })
  pet.setAlwaysOnTop(true, 'screen-saver')
  pet.setIgnoreMouseEvents(true, { forward: true })
  pet.loadFile(path.join(__dirname, 'pet.html'))
  pet.once('ready-to-show', () => pet.showInactive())
  const relayout = () => {
    const g = geometry()
    pet.setBounds(g.bounds)
    send('geometry', g)
  }
  for (const ev of ['display-metrics-changed', 'display-added', 'display-removed']) screen.on(ev, relayout)
}

// ---------- window tops become platforms; fullscreen apps hide the layer ----------
let watcher = null, fullscreen = false
function startWindowWatch() {
  const script = path.join(UNPACKED, 'native', 'windows.ps1')
  watcher = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script], {
    env: { ...process.env, STANDPET_PID: String(process.pid) }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
  })
  let buf = ''
  watcher.stdout.on('data', (d) => {
    buf += d
    let nl
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl).trim(); buf = buf.slice(nl + 1)
      if (line) try { onWindows(JSON.parse(line)) } catch {}
    }
  })
  watcher.stderr.on('data', (d) => console.warn('[windows]', String(d).trim()))
  watcher.on('exit', () => { watcher = null })
  app.on('will-quit', () => watcher && watcher.kill())
}
function onWindows({ w, fs: fsNow }) {
  if (!pet || pet.isDestroyed() || !layer) return
  if (settings.hideInFullscreen && fsNow !== fullscreen) {
    fullscreen = fsNow
    if (fullscreen) pet.hide(); else pet.showInactive()
    send('paused', fullscreen)
  }
  const o = layer.bounds
  // physical → DIP per monitor, then into layer coordinates; z-order is preserved (top first)
  const rects = w.map(([id, l, t, r, b]) => {
    const d = screen.screenToDipRect(null, { x: l, y: t, width: r - l, height: b - t })
    return { id, l: d.x - o.x, t: d.y - o.y, r: d.x + d.width - o.x, b: d.y + d.height - o.y }
  })
  // the visible part of each window's top edge, after cutting away whatever lies above it
  const plats = []
  rects.forEach((win, k) => {
    if (win.t < 90) return // maximized or hugging the top: no room to stand
    let segs = [[win.l + 8, win.r - 8]]
    for (let j = 0; j < k; j++) {
      const a = rects[j]
      if (a.t - 2 <= win.t && a.b >= win.t) segs = segs.flatMap(([x1, x2]) => (a.r <= x1 || a.l >= x2) ? [[x1, x2]] : [[x1, a.l], [a.r, x2]].filter(([p, q]) => q - p > 0))
    }
    for (const [x1, x2] of segs) if (x2 - x1 >= 70) plats.push({ id: win.id, x1, x2, y: win.t })
  })
  send('platforms', plats)
}

function openPanel(tab) {
  if (panel && !panel.isDestroyed()) {
    panel.show(); panel.focus()
    if (tab) panel.webContents.send('tab', tab)
    return
  }
  panel = new BrowserWindow({
    width: 1120, height: 740, minWidth: 900, minHeight: 600, frame: false, backgroundColor: '#f4efe4',
    title: 'Stand Pet', icon: APP_ICON, show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js') },
  })
  panel.loadFile(path.join(__dirname, 'panel.html'), tab ? { query: { tab } } : undefined)
  panel.once('ready-to-show', () => panel.show())
}

function trayIcon() {
  const p = PETS.find((x) => x.id === settings.petId)
  const f = p && p.icon ? path.join(LIB, p.icon) : null
  const img = f && fs.existsSync(f) ? nativeImage.createFromPath(f) : nativeImage.createEmpty()
  return img.isEmpty() ? img : img.resize({ width: 32, height: 32, quality: 'best' })
}

function buildTray() {
  if (!tray) { tray = new Tray(trayIcon()); tray.on('click', () => openPanel()) }
  else tray.setImage(trayIcon())
  const p = PETS.find((x) => x.id === settings.petId)
  const stand = p && (p.stand ? p.stand.name : p.standName)
  tray.setToolTip(`Stand Pet — ${p ? p.name : ''}${stand ? ' 「' + stand + '」' : ''}`)
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: p ? p.name : 'Stand Pet', enabled: false },
    { type: 'separator' },
    { label: p && p.stand ? `Summon ${p.stand.name}\tCtrl+Alt+S` : 'Signature move\tCtrl+Alt+S', click: () => send('cmd', 'stand') },
    { label: 'Rush\tCtrl+Alt+O', click: () => send('cmd', 'rush') },
    { label: 'Stand ability\tCtrl+Alt+Z', click: () => send('cmd', 'ability') },
    { label: 'Pick a fight\tCtrl+Alt+F', click: () => send('cmd', 'fight') },
    { label: 'Pierce with the Arrow\tCtrl+Alt+A', click: () => openPanel('arrow') },
    { type: 'separator' },
    { label: 'Mute', type: 'checkbox', checked: settings.muted, click: (i) => update({ muted: i.checked }) },
    { label: 'Wander', type: 'checkbox', checked: settings.wander, click: (i) => update({ wander: i.checked }) },
    { label: 'Open Stand Pet…\tCtrl+Alt+P', click: () => openPanel() },
    { type: 'separator' },
    { label: 'Quit', click: () => app.quit() },
  ]))
}

function send(ch, ...args) {
  for (const w of [pet, panel]) if (w && !w.isDestroyed()) w.webContents.send(ch, ...args)
}

function update(patch) {
  if (patch.party) patch.party = [...new Set(patch.party)].filter((id) => id !== (patch.petId || settings.petId)).slice(0, 3)
  if (patch.petId && !settings.seen.includes(patch.petId)) patch.seen = [...settings.seen, patch.petId]
  settings = { ...settings, ...patch }
  if (settings.party.includes(settings.petId)) settings.party = settings.party.filter((id) => id !== settings.petId)
  saveSettings()
  send('settings', settings)
  buildTray()
}

// ---------- typing speed (global keyboard hook) ----------
function startTypingHook() {
  let uIOhook
  try { ({ uIOhook } = require('uiohook-napi')) } catch (e) { console.warn('keyboard hook unavailable:', e.message); return }
  const stamps = []
  let lastRush = 0
  uIOhook.on('keydown', () => {
    const now = Date.now()
    stamps.push(now)
    while (stamps.length && now - stamps[0] > 2000) stamps.shift()
    const rate = stamps.length / 2
    send('typing', rate)
    if (settings.typingRush && rate >= settings.rushKeysPerSec && now - lastRush > 6000) {
      lastRush = now
      send('cmd', 'rush')
    }
  })
  uIOhook.start()
  app.on('will-quit', () => uIOhook.stop())
}

// ---------- user idle → taunt / welcome back ----------
function startIdleWatch() {
  let tauntedThisIdle = false
  setInterval(() => {
    const idle = powerMonitor.getSystemIdleTime()
    if (idle < 5) {
      if (tauntedThisIdle) send('cmd', 'welcome')
      tauntedThisIdle = false
    } else if (settings.idleTaunts && idle > 90 && !tauntedThisIdle) {
      tauntedThisIdle = true
      send('cmd', 'taunt')
    }
  }, 2000)
}

// ---------- wallpaper (Windows) ----------
function setWallpaper(rel) {
  const src = path.resolve(LIB, rel)
  if (!src.startsWith(LIB) || !fs.existsSync(src)) return Promise.resolve(false)
  const dst = path.join(app.getPath('userData'), 'wallpaper' + path.extname(src))
  fs.copyFileSync(src, dst)
  // the path travels as an environment variable, never inside the command text
  const ps = `Add-Type -TypeDefinition 'using System.Runtime.InteropServices; public class W { [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int SystemParametersInfo(int a, int b, string c, int d); }'; ` +
    `Set-ItemProperty -Path 'HKCU:\\Control Panel\\Desktop' -Name WallpaperStyle -Value 10; Set-ItemProperty -Path 'HKCU:\\Control Panel\\Desktop' -Name TileWallpaper -Value 0; ` +
    `[W]::SystemParametersInfo(20, 0, $env:SP_WALL, 3) | Out-Null`
  return new Promise((res) => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { env: { ...process.env, SP_WALL: dst }, windowsHide: true }, (err) => res(!err)))
}

ipcMain.handle('init', () => ({ settings, pets: PETS, stages: STAGES, geometry: geometry(), battery: powerMonitor.isOnBatteryPower(), gpu: app.getGPUFeatureStatus() }))
ipcMain.on('update', (_, patch) => update(patch))
ipcMain.on('mouse-over-pet', (_, over) => pet && !pet.isDestroyed() && pet.setIgnoreMouseEvents(!over, { forward: true }))
ipcMain.on('open-panel', (_, tab) => openPanel(tab))
ipcMain.on('panel', (_, action) => {
  if (!panel || panel.isDestroyed()) return
  if (action === 'close') panel.close()
  if (action === 'minimize') panel.minimize()
})
ipcMain.on('pet-cmd', (_, c, arg) => send('cmd', c, arg))
// One frozen picture of every monitor in the layer, for time stop / erase / rewind effects.
// Half resolution is plenty under the effect filters and keeps the round-trip fast.
ipcMain.handle('capture', async () => {
  if (!layer) return []
  const ds = layer.displays
  const W = Math.max(...ds.map((d) => d.bounds.width)), H = Math.max(...ds.map((d) => d.bounds.height))
  // keep the pets themselves out of the frozen picture (WDA_EXCLUDEFROMCAPTURE), only for this one grab,
  // so normal screenshots and recordings still show them
  pet.setContentProtection(true)
  let sources
  try {
    await new Promise((r) => setTimeout(r, 40))
    sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: Math.round(W * 0.6), height: Math.round(H * 0.6) } })
  } finally { pet.setContentProtection(false) }
  const o = layer.bounds
  return ds.map((d, k) => {
    const s = sources.find((x) => x.display_id === String(d.id)) || sources[k]
    return s ? { x: d.bounds.x - o.x, y: d.bounds.y - o.y, w: d.bounds.width, h: d.bounds.height, jpg: s.thumbnail.toJPEG(82) } : null
  }).filter(Boolean)
})
ipcMain.handle('set-wallpaper', (_, rel) => setWallpaper(rel))
ipcMain.handle('shortcut', () => {
  const lnk = path.join(app.getPath('desktop'), 'Stand Pet.lnk')
  return shell.writeShortcutLink(lnk, { target: process.execPath, args: app.isPackaged ? '' : `"${ROOT}"`, cwd: app.isPackaged ? path.dirname(process.execPath) : ROOT, description: 'Stand Pet — your Stand lives on the desktop', icon: APP_ICON, iconIndex: 0, appUserModelId: 'StandPet' })
})

app.whenReady().then(() => {
  const TYPES = { '.png': 'image/png', '.wav': 'audio/wav', '.json': 'application/json', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg' }
  protocol.handle('lib', async (req) => {
    const rel = decodeURIComponent(new URL(req.url).pathname).replace(/^\/+/, '')
    const file = path.resolve(LIB, rel)
    if (!file.startsWith(LIB + path.sep)) return new Response('forbidden', { status: 403 })
    let r
    try { r = await net.fetch(pathToFileURL(file).toString()) } catch {
      if (process.env.PET_SNAPSHOT) console.log('[lib] missing', rel)
      return new Response('not found', { status: 404, headers: { 'access-control-allow-origin': '*' } })
    }
    return new Response(r.body, { status: r.status, headers: { 'content-type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream', 'access-control-allow-origin': '*', 'cache-control': 'max-age=31536000, immutable' } })
  })
  if (VIDEO) return require(path.resolve(ROOT, VIDEO))({ PETS, STAGES, LIB, ROOT, src: __dirname, update, setPanel: (w) => { panel = w }, setPet: (w) => { pet = w } })
  // Stand Pet never starts itself: clear a start-with-Windows entry an older version may have left behind
  try { app.setLoginItemSettings(app.isPackaged ? { openAtLogin: false } : { openAtLogin: false, path: process.execPath, args: [ROOT] }) } catch {}
  createPet()
  buildTray()
  startTypingHook()
  startIdleWatch()
  startWindowWatch()
  powerMonitor.on('on-battery', () => send('battery', true))
  powerMonitor.on('on-ac', () => send('battery', false))
  powerMonitor.on('lock-screen', () => send('paused', true))
  powerMonitor.on('unlock-screen', () => send('paused', fullscreen))
  const keys = { 'Control+Alt+S': 'stand', 'Control+Alt+O': 'rush', 'Control+Alt+Z': 'ability', 'Control+Alt+F': 'fight' }
  for (const [k, c] of Object.entries(keys)) globalShortcut.register(k, () => send('cmd', c))
  globalShortcut.register('Control+Alt+P', () => openPanel())
  globalShortcut.register('Control+Alt+A', () => openPanel('arrow'))
  if (process.env.PET_SNAPSHOT) debugRun(process.env.PET_SNAPSHOT, process.env.PET_SCRIPT || 'default')
})

app.on('window-all-closed', (e) => e.preventDefault()) // live in the tray
app.on('will-quit', () => globalShortcut.unregisterAll())
if (!app.requestSingleInstanceLock()) app.quit()
else app.on('second-instance', () => openPanel())

// ---------- debug: PET_SNAPSHOT=<dir> [PET_SCRIPT=name] runs a scripted demo and saves PNGs ----------
function debugRun(dir, script) {
  fs.mkdirSync(dir, { recursive: true })
  const shot = async (w, name) => {
    if (!w || w.isDestroyed()) return
    const img = await w.webContents.capturePage()
    fs.writeFileSync(path.join(dir, name + '.png'), img.toPNG())
    console.log('snapshot', name)
  }
  const log = (who) => (_e, level, msg, line, src) => { if (level >= 1 || /error|warn/i.test(msg)) console.log(`[${who}]`, msg, src ? `${path.basename(src)}:${line}` : '') }
  pet.webContents.on('console-message', log('pet'))
  const steps = {
    default: [[500, () => { openPanel(); panel.webContents.on('console-message', log('panel')) }], [3000, () => shot(pet, 'pet-intro')], [4500, () => shot(panel, 'panel')],
      [5000, () => send('cmd', 'stand')], [6800, () => shot(pet, 'pet-stand')], [7200, () => send('cmd', 'rush')], [7800, () => shot(pet, 'pet-rush')], [9500, () => app.quit()]],
  }
  // PET_STEPS: JSON, or @file.json; a js step's code may also be @file.js
  const readArg = (v) => (typeof v === 'string' && v.startsWith('@') ? fs.readFileSync(path.resolve(ROOT, v.slice(1)), 'utf8') : v)
  const custom = process.env.PET_STEPS ? JSON.parse(readArg(process.env.PET_STEPS)).map(([t, k, a, b]) => [t, k, k === 'js' ? readArg(a) : a, b]) : null
  const run = custom
    ? custom.map(([t, kind, a, b]) => [t, () => kind === 'cmd' ? send('cmd', a, b) : kind === 'shot' ? shot(a === 'panel' ? panel : pet, b) : kind === 'panel' ? (openPanel(a), panel.webContents.on('console-message', log('panel'))) : kind === 'update' ? update(a) : kind === 'tab' ? panel.webContents.send('tab', a) : kind === 'js' ? (b === 'panel' ? panel : pet).webContents.executeJavaScript(a).then((r) => r !== undefined && console.log('[js]', JSON.stringify(r)), (e) => console.log('[js error]', e.message)) : kind === 'quit' ? app.quit() : null])
    : steps[script]
  fs.writeFileSync(path.join(dir, 'ready.txt'), String(Date.now())) // lets an outside director sync to the step clock
  for (const [t, fn] of run) setTimeout(fn, t)
}
