// MUGEN-style sprite animation player shared by the pet and the panel preview.
// Coordinates follow MUGEN: each sprite has an axis (feet point); each animation frame adds an offset.
export const TICK_MS = 1000 / 60
export const lib = (p) => 'lib://a/' + p.split('/').map(encodeURIComponent).join('/')

const imgCache = new Map()
function image(url) {
  let im = imgCache.get(url)
  if (!im) {
    im = new Image()
    im.decoding = 'async'
    im.crossOrigin = 'anonymous' // lib:// answers with CORS headers, so masks can read pixels
    im.src = url
    imgCache.set(url, im)
  }
  return im
}

export class Character {
  static async load(entry) {
    const [air, spr] = await Promise.all([
      fetch(lib(entry.air)).then((r) => r.json()),
      fetch(lib(entry.sff + '/sprites.json')).then((r) => r.json()),
    ])
    const c = new Character()
    c.entry = entry
    c.air = air
    c.sprites = new Map(spr.sprites.map((s) => [`${s.g}_${s.i}`, s]))
    return c
  }
  has(action) {
    return action != null && this.air[String(action)] && this.air[String(action)].length > 0
  }
  frames(action) {
    return this.air[String(action)] || []
  }
  /** Preload every image used by an action so playback never pops. */
  preload(action) {
    for (const f of this.frames(action)) {
      const s = this.sprites.get(`${f.g}_${f.i}`)
      if (s) image(lib(`${this.entry.sff}/${s.file}`))
    }
  }
  sprite(f) {
    const s = this.sprites.get(`${f.g}_${f.i}`)
    if (!s) return null
    return { meta: s, img: image(lib(`${this.entry.sff}/${s.file}`)) }
  }
  /** Rough on-screen height of an action, for layout (max sprite height in its frames). */
  height(action) {
    let h = 0
    for (const f of this.frames(action)) {
      const s = this.sprites.get(`${f.g}_${f.i}`)
      if (s) h = Math.max(h, s.ay - f.y)
    }
    return h
  }
}

export class Player {
  constructor(char, action, { loop = true } = {}) {
    this.char = char
    this.set(action, { loop })
  }
  set(action, { loop = true } = {}) {
    this.action = action
    this.frames = this.char.frames(action)
    this.loop = loop
    this.i = 0
    this.t = 0
    this.done = this.frames.length === 0
    this.char.preload(action)
    return this
  }
  /** Advance by elapsed milliseconds. */
  step(ms) {
    if (this.done || !this.frames.length) return
    this.t += ms / TICK_MS
    for (;;) {
      const dur = this.frames[this.i].t
      if (dur < 0 || this.t < dur) break // -1 = hold this frame forever
      this.t -= Math.max(dur, 1)
      if (this.i + 1 < this.frames.length) this.i++
      else if (this.loop) this.i = 0
      else { this.done = true; break }
    }
  }
  get frame() {
    return this.frames[this.i]
  }
  /** Milliseconds until the picture changes (Infinity when it is held for good). */
  untilChange() {
    if (this.done || !this.frames.length) return Infinity
    const dur = this.frames[this.i].t
    if (dur < 0) return Infinity
    if (this.frames.length === 1 && this.loop) return Infinity
    return Math.max(0, (dur - this.t) * TICK_MS)
  }
  /** Total length of one play-through in ms (held frames count as one tick). */
  get length() {
    let n = 0
    for (const f of this.frames) n += Math.max(1, f.t)
    return n * TICK_MS
  }
  /** Where the current frame would be drawn, relative to the feet, without drawing it. */
  bounds(facing, scale) {
    const f = this.frame
    const s = f && this.char.sprites.get(`${f.g}_${f.i}`)
    if (!s) return null
    const dir = facing * ((f.flip || '').toUpperCase().includes('H') ? -1 : 1)
    const ox = f.x * scale * facing
    const left = dir > 0 ? ox - s.ax * scale : ox - (s.w - s.ax) * scale
    return { x: left, y: (f.y - s.ay) * scale, w: s.w * scale, h: s.h * scale }
  }
  /** Draw with feet at (x, y). facing: 1 = right, -1 = left. Returns the drawn rect or null. */
  draw(ctx, x, y, facing, scale, alpha = 1) {
    const f = this.frame
    if (!f) return null
    const sp = this.char.sprite(f)
    if (!sp || !sp.img.complete || !sp.img.naturalWidth) return null
    const { meta, img } = sp
    const flipH = (f.flip || '').toUpperCase().includes('H') ? -1 : 1
    const dir = facing * flipH
    const w = meta.w * scale
    const h = meta.h * scale
    const top = y + (f.y - meta.ay) * scale
    ctx.save()
    ctx.globalAlpha = alpha
    ctx.imageSmoothingEnabled = false
    ctx.translate(x + f.x * scale * facing, 0)
    ctx.scale(dir, 1)
    ctx.drawImage(img, -meta.ax * scale, top, w, h)
    ctx.restore()
    const left = dir > 0 ? x + f.x * scale * facing - meta.ax * scale : x + f.x * scale * facing - (meta.w - meta.ax) * scale
    return { x: left, y: top, w, h, img, dir, scale }
  }
}

// Pixel-exact hit testing from a one-time CPU copy of each sprite's alpha channel, so the GPU canvas
// is never read back (getImageData on a GPU canvas stalls the pipeline every mouse move).
const masks = new WeakMap()
function mask(img) {
  let m = masks.get(img)
  if (m) return m
  const c = new OffscreenCanvas(img.naturalWidth, img.naturalHeight)
  const g = c.getContext('2d', { willReadFrequently: true })
  g.drawImage(img, 0, 0)
  let d
  try { d = g.getImageData(0, 0, c.width, c.height).data } catch { d = new Uint8ClampedArray(c.width * c.height * 4).fill(255) } // tainted: fall back to the box
  m = { w: c.width, h: c.height, a: new Uint8Array(c.width * c.height) }
  for (let k = 0; k < m.a.length; k++) m.a[k] = d[k * 4 + 3]
  masks.set(img, m)
  return m
}
/** True when (mx, my) lands on an opaque pixel of a rect returned by Player.draw. */
export function hitRect(r, mx, my, pad = 0) {
  if (!r || mx < r.x - pad || mx > r.x + r.w + pad || my < r.y - pad || my > r.y + r.h + pad) return false
  const m = mask(r.img)
  for (let oy = -pad; oy <= pad; oy += pad || 1) for (let ox = -pad; ox <= pad; ox += pad || 1) {
    let u = Math.floor((mx + ox - r.x) / r.scale), v = Math.floor((my + oy - r.y) / r.scale)
    if (r.dir < 0) u = m.w - 1 - u
    if (u >= 0 && v >= 0 && u < m.w && v < m.h && m.a[v * m.w + u] > 40) return true
  }
  return false
}
