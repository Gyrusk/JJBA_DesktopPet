// Window watcher: knows where the other apps' windows are (their tops become platforms) and whether a
// fullscreen app is in front. Runs winwatch.exe, compiled once from winwatch.cs with the C# compiler that
// ships with Windows (.NET Framework 4). It sleeps until Windows reports a window change, so it costs
// nothing while you work. If compiling is impossible, the older PowerShell poller is used instead.
const { app } = require('electron')
const path = require('path')
const fs = require('fs')
const crypto = require('crypto')
const { spawn, execFileSync } = require('child_process')

function compiled(srcDir) {
  const src = path.join(srcDir, 'winwatch.cs')
  const code = fs.readFileSync(src)
  const hash = crypto.createHash('sha1').update(code).digest('hex').slice(0, 10)
  const dir = path.join(app.getPath('userData'), 'bin')
  const exe = path.join(dir, `winwatch-${hash}.exe`)
  if (fs.existsSync(exe)) return exe
  const csc = path.join(process.env.WINDIR || 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe')
  if (!fs.existsSync(csc)) return null
  fs.mkdirSync(dir, { recursive: true })
  for (const f of fs.readdirSync(dir)) if (/^winwatch-.*\.exe$/.test(f)) try { fs.unlinkSync(path.join(dir, f)) } catch {}
  try {
    execFileSync(csc, ['/nologo', '/optimize+', '/target:exe', `/out:${exe}`, src], { windowsHide: true, timeout: 30000 })
    return fs.existsSync(exe) ? exe : null
  } catch (e) { console.warn('winwatch compile failed:', String(e.stdout || e.message).slice(0, 300)); return null }
}

function startWatcher(srcDir, onChange) {
  let child = null, stopped = false
  const launch = () => {
    let exe = null
    try { exe = compiled(srcDir) } catch (e) { console.warn('winwatch:', e.message) }
    const env = { ...process.env, STANDPET_PID: String(process.pid) }
    child = exe
      ? spawn(exe, [], { env, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
      : spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(srcDir, 'windows.ps1')], { env, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
    child.kind = exe ? 'event' : 'poll'
    let buf = ''
    child.stdout.on('data', (d) => {
      buf += d
      let nl
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl).trim(); buf = buf.slice(nl + 1)
        if (line) try { onChange(JSON.parse(line)) } catch {}
      }
    })
    child.stderr.on('data', (d) => console.warn('[winwatch]', String(d).trim()))
    child.stdin.on('error', () => {})
    const me = child
    child.on('exit', () => { if (child === me) child = null; if (!stopped) setTimeout(() => !stopped && !child && launch(), 3000) })
  }
  launch()
  return {
    get kind() { return child && child.kind },
    get pid() { return child && child.pid },
    stop() { stopped = true; if (child) { try { child.stdin.end() } catch {} child.kill() } },
  }
}

module.exports = { startWatcher }
