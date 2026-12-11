// One character on the desktop: body, Stand, physics and its own small canvas.
import { Player, lib } from '../sprites.js'
import { world, G, WALK, rnd, pick, clamp, surfaces, surfaceAt, floorUnder, groundBelow, worldLeft, worldRight, play, hitSound } from './core.js'
import { resolveAnims, capabilities } from './anims.js'
import { loreOf } from './social.js'
import { spark, ring, hush } from './fx.js'

const HARD = 950          // px/s: landing faster than this while tumbling is a knockdown
const HIST = 48           // position history for rewinds (16 Hz, 3 s)

export class Actor {
  constructor(cfg, entry, char) {
    this.uid = cfg.uid; this.cfg = cfg; this.entry = entry; this.char = char
    this.A = resolveAnims(entry, char)
    this.can = capabilities(this.A, entry, char)
    this.lore = loreOf(entry)
    this.T = this.lore.t
    this.body = new Player(char, this.A.ids.idle)
    this.x = this.px = 0; this.y = this.py = 0; this.vx = this.vy = 0; this.rx = 0; this.ry = 0
    this.facing = Math.random() < 0.5 ? -1 : 1
    this.state = 'air'; this.surf = null; this.tumble = false; this.bounced = false
    this.target = null; this.walkSpeed = 1; this.downUntil = 0; this.getting = false
    this.stand = null
    this.alpha = 1; this.fade = 0; this.removed = false
    this.task = null; this.nextThink = world.t + rnd(1500, 5000)
    this.energy = rnd(0.55, 1)
    this.mem = []
    this.cool = {}               // cooldowns: name -> world.t when available again
    this.frozenUntil = 0; this.tint = ''; this.pinned = 0; this.speed = 1; this.speedUntil = 0
    this.hist = new Float64Array(HIST * 3); this.histN = 0; this.histK = 0; this.histT = 0
    this.rect = null; this.standRect = null
    this.voice = null
    this.height = Math.max(50, char.height(this.A.ids.idle))
    this.paintKey = new Float64Array(14).fill(NaN)
    for (const id of Object.values(this.A.ids)) if (id != null) char.preload(id)
    const st = entry.stand
    if (st) for (const k of [st.summon, st.idle, st.rush]) if (k != null) char.preload(k)
  }
  get sc() { return this.cfg.scale ?? world.settings.scale }
  get headY() { return this.height * this.sc }
  get grounded() { return this.state !== 'air' && this.state !== 'held' }
  get busy() { return this.task && this.task.locked }
  get name() { return this.entry.name }

  // ------------------------------------------------------------ animation
  play(name, { loop = true, hold = false } = {}) {
    const id = this.A.ids[name]
    if (id == null) return false
    this.body.set(id, { loop })
    if (hold) this.body.done = true
    this.animName = name
    return true
  }
  idle() { this.state = 'idle'; this.getting = false; this.target = null; this.play('idle') }
  /** A one-shot animation, then back to standing. */
  act(name, { then = null, voice = null } = {}) {
    if (!this.grounded || this.state === 'down') return false
    if (voice) this.say(voice)
    if (this.A.ids[name] == null) return false
    this.state = 'act'; this.actThen = then
    this.play(name, { loop: false })
    this.actUntil = world.t + Math.min(this.body.length, 6000) + 400 // a last frame held "forever" (MUGEN time -1) still ends
    return true
  }
  walkTo(x, speed = 1) {
    if (!this.grounded || this.state === 'down') return false
    const s = this.surf && surfaceAt(this.surf.id, this.x)
    if (s && s.floor) x = clamp(x, s.x1 + 20, s.x2 - 20)
    if (Math.abs(x - this.x) < 4) return false
    this.target = x; this.walkSpeed = speed; this.state = 'walk'
    this.facing = Math.sign(x - this.x) || this.facing
    this.play('walk')
    return true
  }
  sit() {
    if (!this.grounded || this.state === 'down' || !this.can.sit) return false
    this.state = 'sit'
    if (this.A.ids.sitDown != null && this.A.ids.sitDown !== this.A.ids.sit) { this.play('sitDown', { loop: false }); this.afterAnim = () => this.state === 'sit' && this.play('sit') }
    else this.play('sit')
    return true
  }
  sleep() {
    if (!this.grounded || this.state === 'down' || !this.can.sleep) return false
    this.state = 'sleep'; this.play('lie')
    return true
  }
  /** Stand up from sitting or sleeping. */
  rise(then = null) {
    if (this.state === 'sleep') { if (this.act('getup', { then })) return true }
    else if (this.state === 'sit' && this.A.ids.standUp != null && this.A.ids.standUp !== this.A.ids.sit) { if (this.act('standUp', { then })) return true }
    this.idle(); then && then()
    return true
  }
  face(x) { if (Math.abs(x - this.x) > 6) this.facing = x > this.x ? 1 : -1 }
  turnTo(x) {
    const want = x > this.x ? 1 : -1
    if (want === this.facing) return
    this.facing = want
    if (this.state === 'idle' && this.can.turn) this.act('turn')
  }
  say(kind, vol = 1) {
    const e = this.entry, list = (e.voices && e.voices[kind]) || []
    if (!e.snd || !list.length) return false
    const [g, i] = pick(list)
    if (this.voice) this.voice.pause()
    this.voice = play(lib(`${e.snd}/${g}_${i}.wav`), vol * 0.8, this)
    return !!this.voice
  }

  // ------------------------------------------------------------ memory (short-term, a few minutes)
  remember(kind, who = null) {
    this.mem.push({ t: world.t, kind, who: who && who.uid })
    if (this.mem.length > 24) this.mem.shift()
  }
  recall(kind, who = null, within = 120000) {
    for (let k = this.mem.length - 1; k >= 0; k--) {
      const m = this.mem[k]
      if (world.t - m.t > within) break
      if (m.kind === kind && (!who || m.who === who.uid)) return m
    }
    return null
  }
  ready(name) { return (this.cool[name] || 0) <= world.t }
  cooldown(name, ms) { this.cool[name] = world.t + ms }

  // ------------------------------------------------------------ placement & forces
  teleport(x, y) { this.x = this.px = x; this.y = this.py = y }
  drop(x, y) { this.teleport(x, y); this.vx = 0; this.vy = 120; this.state = 'air'; this.surf = null; this.tumble = false; this.play('fall') || this.play('jumpUp') || this.play('idle') }
  knock(vx, vy) {
    this.dismiss(true)
    this.state = 'air'; this.surf = null; this.vx = vx; this.vy = vy; this.tumble = true
    this.play('airHit') || this.play('fall')
    this.say('hurt', 0.6)
  }
  flinch() { if (this.grounded && this.state !== 'down') { this.state = 'act'; this.actThen = null; this.play('hit', { loop: false }); this.actUntil = world.t + 1500 } }
  jumpTo(s, tx) {
    tx = tx ?? rnd(s.x1 + 30, s.x2 - 30)
    const rise = Math.max(60, this.y - s.y + 70)
    const vy = -Math.sqrt(2 * G * rise), tUp = -vy / G, tDown = Math.sqrt(2 * Math.max(10, rise - (this.y - s.y)) / G)
    this.vx = (tx - this.x) / (tUp + tDown); this.vy = vy
    this.facing = Math.sign(this.vx) || this.facing
    this.state = 'air'; this.surf = null; this.tumble = false
    this.play('jumpUp')
  }

  // ------------------------------------------------------------ Stand
  summon(quiet = false) {
    const st = this.entry.stand
    if (!this.can.stand) return false
    if (this.stand && this.stand.phase !== 'leave') return true
    this.stand = { player: new Player(this.char, st.summon ?? st.idle, { loop: false }), alpha: this.stand ? this.stand.alpha : 0, phase: 'summon', x: this.x, y: this.y, t: 0 }
    if (st.summon == null || !this.char.has(st.summon)) this.stand.player.set(st.idle)
    if (!quiet) this.say('summon', 0.7)
    ring(this.x + (st.offsetX || 0) * this.sc * this.facing, this.y - this.headY * 0.55, { r1: 70 * this.sc / 2 + 30, color: '#b07cff', width: 2, alpha: 0.55, life: 500 })
    world.kick()
    return true
  }
  dismiss(fast = false) { if (this.stand && this.stand.phase !== 'leave') { this.stand.phase = 'leave'; this.stand.fast = fast } }
  rush(loop = false) {
    const st = this.entry.stand
    if (!this.can.rush || !this.grounded || this.state === 'down') return false
    if (!this.stand || this.stand.phase === 'leave') this.stand = { player: null, alpha: 1, phase: 'rush', x: this.x, y: this.y, t: 0 }
    this.stand.phase = 'rush'; this.stand.player = new Player(this.char, st.rush, { loop }); this.stand.t = 0
    return true
  }
  stopRush() { const st = this.stand, e = this.entry.stand; if (st && st.phase === 'rush') { st.phase = 'idle'; st.player = new Player(this.char, e.idle) } }
  stepStand(ms, dt) {
    const st = this.stand, e = this.entry.stand
    st.player.step(ms); st.t += ms
    const rushing = st.phase === 'rush'
    const tx = this.x + (rushing ? Math.abs(e.rushOffsetX ?? 46) : (e.offsetX || 0)) * this.sc * this.facing
    const k = 1 - Math.pow(rushing ? 0.0001 : 0.01, dt)
    st.x += (tx - st.x) * k; st.y += (this.y - st.y) * k
    if (st.phase === 'summon') { st.alpha = Math.min(1, st.alpha + ms / 300); if (st.player.done) { st.phase = 'idle'; st.player.set(e.idle) } }
    else if (rushing && st.player.done) { st.phase = 'idle'; st.player.set(e.idle) }
    else if (st.phase === 'leave') { st.alpha -= ms / (st.fast ? 180 : 420); if (st.alpha <= 0) this.stand = null }
    else if (st.phase === 'idle' && st.alpha < 1) st.alpha = Math.min(1, st.alpha + ms / 300)
    if (this.stand && (this.state === 'air' || this.state === 'held' || this.state === 'down' || this.state === 'sleep') && st.phase !== 'leave') { st.phase = 'leave'; st.fast = true }
  }

  // ------------------------------------------------------------ simulation
  step(dt) {
    if (!isFinite(this.x) || !isFinite(this.y)) { const f = world.geometry.floors[0]; this.drop((f.x1 + f.x2) / 2, f.top + 40) }
    this.px = this.x; this.py = this.y
    if (this.fade) { this.alpha = clamp(this.alpha + this.fade * dt * 2.2, 0, 1); if (this.alpha === 0 || this.alpha === 1) this.fade = 0 }
    if (this.frozenUntil > world.t) return
    if (this.speedUntil && this.speedUntil <= world.t) { this.speed = 1; this.speedUntil = 0 }
    dt *= this.speed
    const ms = dt * 1000
    this.body.step(ms)
    if (this.stand) this.stepStand(ms, dt)
    if (this.state === 'held') return
    // energy: activity tires them, rest restores
    const drain = this.state === 'walk' ? 0.0035 : this.state === 'sleep' ? -0.012 : this.state === 'sit' ? -0.004 : 0.0006
    this.energy = clamp(this.energy - drain * dt * (drain > 0 ? 1.4 - this.T.rest * 0.6 : 1), 0, 1)
    if (this.body.done && this.afterAnim) { const f = this.afterAnim; this.afterAnim = null; f() }
    if (this.state === 'act' && (this.body.done || world.t > this.actUntil)) { const f = this.actThen; this.actThen = null; this.idle(); if (f) f() }
    if (this.state === 'walk' && this.pinned <= world.t) {
      const sp = WALK * this.sc * this.walkSpeed * dt
      this.x += Math.sign(this.target - this.x) * Math.min(sp, Math.abs(this.target - this.x))
      if (Math.abs(this.target - this.x) < 1) this.idle()
    }
    if (this.state === 'down') {
      this.vx *= Math.pow(0.02, dt); this.x += this.vx * dt
      if (this.getting) { if (this.body.done || world.t > this.downUntil) this.idle() }
      else if (world.t > this.downUntil) { if (this.play('getup', { loop: false })) { this.getting = true; this.downUntil = world.t + 2500 } else this.idle() }
    }
    // riding a window top: follow it while it moves, fall when it goes away
    if (this.surf && this.state !== 'air') {
      const s = surfaceAt(this.surf.id, this.x)
      if (!s) {
        this.vx = this.state === 'walk' ? this.facing * WALK * this.sc * this.walkSpeed : 0
        this.state = 'air'; this.vy = 0; this.surf = null; this.tumble = false
        this.play('fall') || this.play('jumpUp')
      } else {
        if (!s.floor && this.surf.x1 != null) this.x += s.x1 - this.surf.x1
        this.surf.x1 = s.x1; this.y = s.y
      }
    }
    if (this.state === 'air') this.stepAir(dt)
    // position history for rewinds
    this.histT += ms
    if (this.histT >= 62) {
      this.histT = 0
      const k = this.histK * 3; this.hist[k] = this.x; this.hist[k + 1] = this.y; this.hist[k + 2] = this.facing
      this.histK = (this.histK + 1) % HIST; this.histN = Math.min(HIST, this.histN + 1)
    }
  }
  stepAir(dt) {
    this.vy = Math.min(this.vy + G * dt, 3600)
    const ny = this.y + this.vy * dt
    let nx = this.x + this.vx * dt
    const L = worldLeft() + 16, R = worldRight() - 16, top = this.headY * 0.9
    if (nx < L || nx > R) {
      nx = clamp(nx, L, R)
      if (Math.abs(this.vx) > 700) { spark(nx, this.y - this.headY / 2, 2, this.sc / 2); hitSound(0.25); this.facing = -this.facing }
      this.vx = -this.vx * 0.45
    }
    if (ny < top && this.vy < 0) this.vy = -this.vy * 0.35
    let landed = null
    if (this.vy > 0) for (const s of surfaces()) if (nx >= s.x1 && nx <= s.x2 && this.y <= s.y + 0.5 && ny >= s.y && (!landed || s.y < landed.y)) landed = s
    this.x = nx
    if (landed) { this.y = landed.y; this.surf = { id: landed.id, x1: landed.x1 }; this.land(this.vy) }
    else this.y = ny
    if (this.y > world.H + 300) { const f = floorUnder(this.x); this.teleport(clamp(this.x, f.x1 + 40, f.x2 - 40), f.y); this.surf = { id: 'floor' + world.geometry.floors.indexOf(f) }; this.vy = 0; this.idle() }
  }
  land(v) {
    this.vy = 0
    if (this.tumble) {
      if (v > HARD) { spark(this.x, this.y - 8, v > 2000 ? 3 : 2, this.sc / 2); hitSound(clamp(v / 3000, 0.15, 0.6)) }
      if (v > HARD * 1.6 && !this.bounced) { this.bounced = true; this.vy = -v * 0.28; this.vx *= 0.6; this.y -= 1; this.surf = null; this.play('bounce', { loop: false }) || this.play('fall'); return }
      this.tumble = false; this.bounced = false; this.vx *= 0.5
      this.state = 'down'; this.downUntil = world.t + rnd(900, 1600); this.play('lie')
      if (this.onLand) { const f = this.onLand; this.onLand = null; f() }
      return
    }
    this.vx = 0
    this.idle()
    if (v > 500 && this.A.ids.land != null) { this.state = 'act'; this.actThen = null; this.play('land', { loop: false }); this.actUntil = world.t + 1500 }
    if (this.onLand) { const f = this.onLand; this.onLand = null; f() }
  }
  /** Where it was `ms` ago (from the position history). */
  past(ms) {
    const n = Math.min(this.histN, Math.round(ms / 62))
    if (!n) return null
    const k = ((this.histK - n + HIST) % HIST) * 3
    return { x: this.hist[k], y: this.hist[k + 1], facing: this.hist[k + 2] }
  }

  /** Does anything about this character change on screen right now? (drives the frame pacing) */
  moving() {
    if (this.frozenUntil > world.t) return false
    if (this.state === 'walk' || this.state === 'air' || this.state === 'held' || this.fade) return true
    if (this.state === 'down' && Math.abs(this.vx) > 2) return true
    const st = this.stand
    if (st && (st.phase !== 'idle' || st.alpha < 1 || Math.abs(st.x - this.x - (this.entry.stand.offsetX || 0) * this.sc * this.facing) > 1)) return true
    return false
  }
  /** ms until the picture changes on its own (only meaningful when not moving). */
  untilChange() {
    if (this.frozenUntil > world.t) return this.frozenUntil - world.t
    let m = this.body.untilChange() / this.speed
    if (this.stand) m = Math.min(m, this.stand.player.untilChange(), 60) // the floating Stand bobs gently
    return m
  }

  // ------------------------------------------------------------ rendering (own canvas, moved by the compositor)
  measure() {
    const sc = this.sc, e = this.entry, st = e.stand
    let L = 40, T = 60
    const scan = (action, dx = 0, dy = 0) => {
      if (action == null) return
      for (const f of this.char.frames(action)) {
        const s = this.char.sprites.get(`${f.g}_${f.i}`); if (!s) continue
        const l = f.x - s.ax + dx, r = l + s.w, t = f.y - s.ay + dy
        L = Math.max(L, Math.abs(l), Math.abs(r)); T = Math.max(T, -t)
      }
    }
    for (const id of new Set(Object.values(this.A.ids))) scan(id)
    if (st) { scan(st.idle, st.offsetX || 0, st.offsetY || 0); scan(st.summon, st.offsetX || 0, st.offsetY || 0); scan(st.rush, Math.abs(st.rushOffsetX ?? 46), st.offsetY || 0) }
    L = Math.min(L, 420); T = Math.min(T, 360)
    this.box = { w: Math.ceil((L * 2 + 40) * sc), h: Math.ceil((T + 20) * sc + 36), foot: Math.ceil(12 * sc + 10), sc }
  }
  canvas(parent) {
    if (!this.box || this.box.sc !== this.sc) { this.measure(); if (this.cv) { this.cv.remove(); this.cv = null } }
    if (!this.cv) {
      const DPR = world.DPR
      this.cv = document.createElement('canvas'); this.cv.className = 'actor'
      this.cv.style.width = this.box.w + 'px'; this.cv.style.height = this.box.h + 'px'
      this.cv.width = Math.round(this.box.w * DPR); this.cv.height = Math.round(this.box.h * DPR)
      this.g = this.cv.getContext('2d')
      parent.appendChild(this.cv)
      this.paintKey.fill(NaN); this.appliedTint = null
    }
    return this.cv
  }
  render(alpha, parent) {
    const DPR = world.DPR, snap = (v) => Math.round(v * DPR) / DPR
    const cv = this.canvas(parent)
    const x = snap(this.px + (this.x - this.px) * alpha), y = snap(this.py + (this.y - this.py) * alpha)
    this.rx = x; this.ry = y
    const sc = this.sc, b = this.box
    const ox = snap(x - b.w / 2), oy = snap(y - b.h + b.foot)
    if (ox !== this.lox || oy !== this.loy) { cv.style.transform = `translate3d(${ox}px,${oy}px,0)`; this.lox = ox; this.loy = oy }
    const tint = this.frozenUntil > world.t ? this.tint || 'grayscale(1) contrast(1.2)' : this.pinned > world.t ? 'brightness(0.8) contrast(1.2)' : ''
    if (tint !== this.appliedTint) { cv.style.filter = tint; this.appliedTint = tint }
    const st = this.stand, e = this.entry.stand
    const rushing = !!(st && st.phase === 'rush')
    const bob = st ? Math.round(Math.sin(st.t / 480) * 2.5 * sc / 2) : 0
    const ground = this.state === 'held' ? null : this.state === 'air' ? groundBelow(x, y) : y
    const shadow = ground != null && ground - y < b.foot + 220 ? Math.round(ground - y) : -1
    // repaint only when something visible changed (no strings, no garbage)
    const k = this.paintKey
    const v0 = this.body.action, v1 = this.body.i, v2 = this.facing, v3 = Math.round(this.alpha * 32), v4 = shadow
    const v5 = st ? st.player.action : -1, v6 = st ? st.player.i : -1, v7 = st ? Math.round(st.x - x) : 0, v8 = st ? Math.round(st.y - y) : 0, v9 = bob, v10 = st ? Math.round(st.alpha * 24) : 0
    const v11 = this.pinned > world.t ? 1 : 0
    if (k[0] === v0 && k[1] === v1 && k[2] === v2 && k[3] === v3 && k[4] === v4 && k[5] === v5 && k[6] === v6 && k[7] === v7 && k[8] === v8 && k[9] === v9 && k[10] === v10 && k[11] === v11) {
      if (this.rect) { this.rect.x += x - this.lx; this.rect.y += y - this.ly }
      if (this.standRect) { this.standRect.x += x - this.lx; this.standRect.y += y - this.ly }
      this.lx = x; this.ly = y
      return false
    }
    k[0] = v0; k[1] = v1; k[2] = v2; k[3] = v3; k[4] = v4; k[5] = v5; k[6] = v6; k[7] = v7; k[8] = v8; k[9] = v9; k[10] = v10; k[11] = v11
    this.lx = x; this.ly = y
    const g = this.g
    g.setTransform(DPR, 0, 0, DPR, -ox * DPR, -oy * DPR)
    g.clearRect(ox, oy, b.w, b.h)
    if (this.alpha <= 0) { this.rect = this.standRect = null; return true }
    if (shadow >= 0) {
      const s = Math.max(0.3, 1 - shadow / 500)
      g.globalAlpha = 0.2 * s * this.alpha; g.fillStyle = '#000'
      g.beginPath(); g.ellipse(x, y + Math.min(shadow, b.foot - 6) - 1, 22 * sc * s, 4 * sc * s, 0, 0, Math.PI * 2); g.fill(); g.globalAlpha = 1
    }
    const sink = v11 ? 3 * sc : 0
    const drawStand = () => { this.standRect = st.player.draw(g, snap(st.x), snap(st.y + (e.offsetY || 0) * sc + (rushing ? 0 : bob - 3 * sc)), this.facing, sc, clamp(st.alpha, 0, 1) * this.alpha * (rushing ? 1 : 0.92)) }
    this.standRect = null
    if (st && e && !rushing) drawStand()
    this.rect = this.body.draw(g, x, y + sink, this.facing, sc, this.alpha)
    if (st && e && rushing) drawStand()
    return true
  }
  destroy() {
    this.removed = true
    if (this.cv) this.cv.remove()
    if (this.voice) this.voice.pause()
    hush(this)
  }
}
