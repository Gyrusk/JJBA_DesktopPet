// Drop the (just swapped-in) main from above the screen onto the floor at window.__dropX.
(() => {
  const m = __pet.main, x = window.__dropX || 960
  if (!m) return 'no main'
  if (window.__dropped === m) return 'already'
  window.__dropped = m
  m.teleport(x, -160); m.vx = 0; m.vy = 250; m.state = 'air'; m.surf = null; m.tumble = false
  m.anim('fall') || m.anim('jump') || m.anim('idle')
  return 'drop ' + m.entry.id + ' at ' + x
})()