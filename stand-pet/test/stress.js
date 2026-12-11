// Runs inside the pet layer (PET_STEPS "js" step). Every character in the roster is spawned, made to
// summon, rush, do their signature move and get knocked flying; reports anything that throws, never
// draws, or ends up somewhere impossible.
(async () => {
  const P = window.__pet
  const pets = await window.pet.init().then((x) => x.pets)
  const wait = (ms) => new Promise((r) => setTimeout(r, ms))
  const report = { total: pets.length, failed: [], noSprite: [], noStandDraw: [], badPos: [], errors: [] }
  for (let k = 0; k < pets.length; k += 6) {
    const batch = pets.slice(k, k + 6)
    const actors = []
    for (const [n, p] of batch.entries()) {
      try {
        const a = await P.spawn(p.id, { temp: true })
        const f = P.floorUnder(300)
        a.teleport(f.x1 + 150 + n * ((f.x2 - f.x1 - 300) / 6), f.y); a.state = 'idle'; a.surf = { id: 'floor0', x1: f.x1 }; a.alpha = 1; a.busy = true
        actors.push([p, a])
      } catch (e) { report.failed.push([p.id, String(e.message || e)]) }
    }
    await wait(500)
    for (const [p, a] of actors) { try { P.summon(a, true) } catch (e) { report.failed.push([p.id, 'summon ' + e.message]) } }
    await wait(700)
    for (const [p, a] of actors) {
      if (!a.rect) report.noSprite.push(p.id)
      if (p.stand && !a.standRect) report.noStandDraw.push(p.id)
      try { P.rush(a, { quiet: true }) } catch (e) { report.failed.push([p.id, 'rush ' + e.message]) }
    }
    await wait(800)
    for (const [p, a] of actors) { try { P.knock(a, (Math.random() - 0.5) * 2000, -1400) } catch (e) { report.failed.push([p.id, 'knock ' + e.message]) } }
    await wait(2600)
    for (const [p, a] of actors) {
      if (!isFinite(a.x) || !isFinite(a.y) || a.y > innerHeight + 5) report.badPos.push([p.id, a.state, a.x, a.y])
      P.remove(a)
    }
  }
  report.errors = window.__errors.slice(0, 20)
  return report
})()
