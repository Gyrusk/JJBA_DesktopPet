// Hop the main character onto the Calculator window's top edge (the director parks it at x 1450–1790).
(() => {
  if (window.__jumped) return 'already'
  const m = __pet.main
  if (!m || m.state !== 'idle') return 'not idle: ' + (m && m.state)
  const p = __pet.platforms.find((s) => s.x1 > 1300 && s.x2 < 1920 && s.y < 600)
  if (!p) return 'no platform: ' + JSON.stringify(__pet.platforms)
  window.__jumped = true
  __pet.jump(m, p)
  return 'jump ' + JSON.stringify(p)
})()
