// Everyone but the main walks across the floor, so a time stop / erase / rewind has motion to act on.
(() => {
  const out = []
  for (const a of __pet.actors) {
    if (a === __pet.main || a.state !== 'idle') continue
    const x = a.x < 960 ? Math.min(1750, a.x + 520) : Math.max(170, a.x - 520)
    a.target = x; a.state = 'walk'; a.facing = Math.sign(x - a.x) || 1; a.anim('walk') || a.anim('idle'); a.nextThink = 1e15
    out.push(a.entry.name + '→' + Math.round(x))
  }
  return out.join(', ') || 'nobody idle'
})()
