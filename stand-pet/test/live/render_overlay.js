// Renders overlay.html frame by frame (with alpha) to a QuickTime RLE file for compositing over the live take.
//   electron test/live/render_overlay.js <out.mov> [fps=60] [stillsAt=1.5,30]   (FFMPEG env = ffmpeg path)
const { app, BrowserWindow } = require('electron')
const path = require('path'), fs = require('fs'), { spawn } = require('child_process')
const [out, fpsArg, stillsArg] = process.argv.slice(2).filter((a) => !a.startsWith('--') && !a.endsWith('render_overlay.js') && a !== '.')
const FPS = Number(fpsArg || 60), W = 1920, H = 1080
app.disableHardwareAcceleration()
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: W, height: H, useContentSize: true, show: false, frame: false, transparent: true, backgroundColor: '#00000000', enableLargerThanScreen: true, webPreferences: { offscreen: true, backgroundThrottling: false } })
  await win.loadFile(path.join(__dirname, 'overlay.html'))
  win.setContentSize(W, H)
  const wc = win.webContents
  await wc.executeJavaScript('document.fonts.ready.then(() => 1)')
  const { END } = await wc.executeJavaScript('window.overlayInfo')
  const grab = async (t) => {
    await wc.executeJavaScript(`draw(${t}); new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))`)
    const img = await wc.capturePage()
    const s = img.getSize()
    return s.width === W && s.height === H ? img : img.resize({ width: W, height: H })
  }
  if (stillsArg) {
    fs.mkdirSync(out, { recursive: true })
    for (const t of stillsArg.split(',').map(Number)) fs.writeFileSync(path.join(out, `overlay-${t}.png`), (await grab(t)).toPNG())
    return app.quit()
  }
  const ff = spawn(process.env.FFMPEG || 'ffmpeg', ['-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'bgra', '-s', `${W}x${H}`, '-r', String(FPS), '-i', '-', '-c:v', 'qtrle', '-pix_fmt', 'argb', out], { stdio: ['pipe', 'inherit', 'inherit'] })
  const n = Math.ceil(END * FPS)
  for (let f = 0; f < n; f++) {
    const buf = (await grab(f / FPS)).toBitmap()
    if (!ff.stdin.write(buf)) await new Promise((r) => ff.stdin.once('drain', r))
    if (f % (FPS * 10) === 0) console.log(`overlay ${(f / FPS).toFixed(0)}s / ${END}s`)
  }
  ff.stdin.end(); ff.on('close', () => { console.log('overlay done', n, 'frames'); app.quit() })
})
