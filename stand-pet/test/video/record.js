// Showcase recorder. Run through the app itself so it uses the real engine, panel, data and lib:// protocol:
//   $env:PET_VIDEO='test/video/record.js'; $env:PET_VIDEO_OUT='<dir>'; $env:FFMPEG='<ffmpeg.exe>'; electron .
// Optional: PET_VIDEO_STILLS='1.5,5.9' saves PNG stills at those seconds instead of encoding a video.
// 1. The panel (real panel.html) is recorded in real time, 30 fps, from an offscreen window.
// 2. The desktop layer (real pet.html in video mode) is stepped one frame at a time by stage.js and piped
//    to ffmpeg as raw frames. Sounds the engine plays are logged with their times for the mixer.
const { app, BrowserWindow } = require('electron')
const path = require('path'), fs = require('fs'), { spawn } = require('child_process')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

module.exports = async function record(ctx) {
  const OUT = path.resolve(process.env.PET_VIDEO_OUT || 'video-out'), WORK = path.join(OUT, 'work')
  fs.mkdirSync(WORK, { recursive: true })
  const stills = (process.env.PET_VIDEO_STILLS || '').split(',').filter(Boolean).map(Number)
  const W = 1920, H = 1080
  try {
    ctx.update({ petId: 'made_in_mugen/jotaro', party: ['made_in_mugen/giorno', 'made_in_mugen/josuke'], backdrop: 'made_in_mugen/stages/Cairo_sff/combined.png', seen: [], arrowPulls: 0, scale: 2.5, wander: false, encounters: false, idleTaunts: false, typingRush: false, fpsCap: 'auto', volume: 1, muted: false })
    const panelLog = await panelPass(ctx, path.join(WORK, 'panel'))
    ctx.update({ party: [], backdrop: null })

    const win = new BrowserWindow({ width: W, height: H, useContentSize: true, show: false, frame: false, enableLargerThanScreen: true, webPreferences: { preload: path.join(ctx.src, 'preload.js'), offscreen: true, backgroundThrottling: false } })
    win.webContents.setAudioMuted(true); win.webContents.setFrameRate(60)
    ctx.setPet(win)
    const wc = win.webContents
    wc.on('console-message', (_e, level, msg) => { if (level >= 2) console.log('[page]', msg) })
    await win.loadFile(path.join(ctx.src, 'pet.html'), { query: { video: '1' } })
    win.setContentSize(W, H)
    for (let k = 0; k < 100 && !(await wc.executeJavaScript('!!window.__video')); k++) await sleep(100)
    console.log('page', await wc.executeJavaScript('[innerWidth, innerHeight, devicePixelRatio].join()'))
    await wc.executeJavaScript(fs.readFileSync(path.join(__dirname, 'stage.js'), 'utf8'))
    console.log('walls', JSON.stringify(await wc.executeJavaScript('__stage.init()')))
    const FPS = 30, END = await wc.executeJavaScript('__stage.END'), N = Math.round(END * FPS)

    let ff = null
    if (!stills.length) {
      ff = spawn(process.env.FFMPEG || 'ffmpeg', ['-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'bgra', '-s', `${W}x${H}`, '-r', String(FPS), '-i', '-',
        '-c:v', 'libx264', '-preset', 'slow', '-crf', '14', '-tune', 'animation', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', path.join(WORK, 'video.mp4')], { stdio: ['pipe', 'inherit', 'inherit'] })
    }
    const want = new Set(stills.map((s) => Math.round(s * FPS)))
    const last = stills.length ? Math.max(...want) : N - 1
    const pframes = fs.existsSync(path.join(WORK, 'panel')) ? fs.readdirSync(path.join(WORK, 'panel')).filter((f) => f.endsWith('.jpg')).sort() : []
    const t0 = Date.now()
    for (let n = 0; n <= last; n++) {
      const t = n / FPS
      if (t >= 72.5 && t < 86.5 && pframes.length) {
        const k = Math.min(pframes.length - 1, Math.round((t - 72.5) * FPS))
        const b64 = fs.readFileSync(path.join(WORK, 'panel', pframes[k])).toString('base64')
        await wc.executeJavaScript(`__stage.setPanel('data:image/jpeg;base64,${b64}')`)
      }
      await wc.executeJavaScript('__stage.tick()')
      if (stills.length && !want.has(n)) continue
      await wc.executeJavaScript('new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))')
      let img = await wc.capturePage()
      const sz = img.getSize()
      if (sz.width !== W || sz.height !== H) img = img.resize({ width: W, height: H, quality: 'best' })
      if (stills.length) { fs.writeFileSync(path.join(OUT, `still-${t.toFixed(2)}.png`), img.toPNG()); continue }
      const buf = img.toBitmap()
      if (!ff.stdin.write(buf)) await new Promise((r) => ff.stdin.once('drain', r))
      if (n % 150 === 0) console.log(`frame ${n}/${N}  ${((Date.now() - t0) / 1000).toFixed(0)}s  (${sz.width}x${sz.height})`)
    }
    const log = await wc.executeJavaScript('__stage.log')
    fs.writeFileSync(path.join(WORK, stills.length ? 'events-stills.json' : 'events.json'), JSON.stringify({ end: END, lib: ctx.LIB, events: [...log, ...panelLog] }, null, 0))
    const errs = await wc.executeJavaScript('window.__errors')
    if (errs.length) console.log('page errors:', JSON.stringify(errs.slice(0, 20)))
    if (ff) { ff.stdin.end(); await new Promise((r) => ff.on('close', r)) }
    console.log('done', ((Date.now() - t0) / 1000).toFixed(0) + 's')
  } catch (e) { console.error('record failed:', e && e.stack || e) }
  app.exit(0)
}

// The real panel, recorded in real time: Cast → Arrow (pierce) → Stages → Settings, 14 s.
async function panelPass(ctx, dir) {
  if (fs.existsSync(path.join(dir, 'log.json'))) return JSON.parse(fs.readFileSync(path.join(dir, 'log.json'), 'utf8'))
  fs.mkdirSync(dir, { recursive: true })
  const w = new BrowserWindow({ width: 1120, height: 740, useContentSize: true, show: false, frame: false, enableLargerThanScreen: true, webPreferences: { preload: path.join(ctx.src, 'preload.js'), offscreen: true, backgroundThrottling: false } })
  ctx.setPanel(w)
  const wc = w.webContents
  wc.setAudioMuted(true); wc.setFrameRate(30)
  let latest = null
  wc.on('paint', (_e, _d, image) => { latest = image })
  await w.loadFile(path.join(ctx.src, 'panel.html'))
  // sounds the panel plays are logged (for the mix), not played
  await wc.executeJavaScript(`window.__plog = []; HTMLMediaElement.prototype.play = function () { window.__plog.push({ t: performance.now(), src: this.src, vol: this.volume }); return Promise.resolve() }; 1`)
  await sleep(3000)
  const js = (code) => wc.executeJavaScript(code).catch((e) => console.log('[panel js]', e.message))
  const scroll = (to, ms) => js(`(() => { const el = document.querySelector('.tab:not([hidden])') || document.scrollingElement; const s = el.scrollTop, t0 = performance.now(); const f = (n) => { const k = Math.min(1, (n - t0) / ${ms}); el.scrollTop = s + (${to} - s) * (k < .5 ? 4*k*k*k : 1 - Math.pow(-2*k + 2, 3) / 2); if (k < 1) requestAnimationFrame(f) }; requestAnimationFrame(f); 1 })()`)
  const force = (id) => js(`(async () => { const { settings, pets } = await window.pet.init(); const seen = new Set(settings.seen || []); const pool = pets.filter((p) => p.id !== settings.petId && p.portrait); const ws = pool.map((p) => (seen.has(p.id) ? 1 : 4) * (p.stand ? 1.5 : 1)); const k = pool.findIndex((p) => p.id === '${id}'); if (k < 0) return 'missing'; const tot = ws.reduce((a, b) => a + b, 0); const before = ws.slice(0, k).reduce((a, b) => a + b, 0); const r0 = Math.random; Math.random = () => { Math.random = r0; return (before + ws[k] / 2) / tot }; return 'ok' })()`)
  const steps = [
    [1200, () => scroll(330, 2000)],
    [3500, () => wc.send('tab', 'arrow')],
    [4400, async () => { console.log('force', await force('made_in_mugen/dio')); await js(`document.querySelector('#pierce').click(); 1`) }],
    [8000, () => wc.send('tab', 'stages')],
    [8800, () => scroll(260, 1600)],
    [11000, () => wc.send('tab', 'settings')],
    [11600, () => scroll(520, 1200)],
  ]
  wc.invalidate(); await sleep(200)
  const pt0 = await wc.executeJavaScript('performance.now()')
  const t0 = Date.now(), N = 14 * 30 + 2
  let si = 0
  for (let k = 0; k < N; k++) {
    const due = t0 + k * 1000 / 30
    while (Date.now() < due) await sleep(Math.max(1, due - Date.now() - 1))
    while (si < steps.length && Date.now() - t0 >= steps[si][0]) steps[si++][1]()
    if (latest) fs.writeFileSync(path.join(dir, String(k).padStart(4, '0') + '.jpg'), latest.toJPEG(93))
  }
  const plog = await wc.executeJavaScript('window.__plog')
  const log = plog.filter((p) => p.t >= pt0).map((p) => ({ t: 72500 + (p.t - pt0), url: p.src, vol: p.vol || 1 }))
  fs.writeFileSync(path.join(dir, 'log.json'), JSON.stringify(log))
  w.destroy()
  return log
}
