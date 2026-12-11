// Runs inside the real desktop layer (a PET_STEPS "js" step). Puts every character on the desktop in
// batches, makes each one do everything it can, then soaks, churns and checks invariants.
// Prints one JSON report.
(async () => {
  const P = window.__pet, W = P.world
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const report = { batches: [], problems: [], errors: [], counts: {} }
  const bad = (m) => { if (report.problems.length < 80) report.problems.push(m) }
  const L = Math.min(...W.geometry.floors.map((f) => f.x1)), R = Math.max(...W.geometry.floors.map((f) => f.x2))
  function check(where) {
    for (const a of P.actors) {
      if (a.removed) continue
      if (!Number.isFinite(a.x) || !Number.isFinite(a.y)) bad(`${where}: ${a.entry.id} position NaN`)
      else if (a.x < L - 60 || a.x > R + 60 || a.y > W.H + 20 || a.y < -400) bad(`${where}: ${a.entry.id} out of bounds ${Math.round(a.x)},${Math.round(a.y)}`)
      if (a.mem.length > 24) bad(`${where}: ${a.entry.id} memory unbounded`)
    }
  }
  async function setRoster(ids) {
    await window.pet.roster('group', ids, true)
    for (let k = 0; k < 200; k++) { await sleep(50); if (P.actors.filter((a) => !a.removed).length === ids.length && P.actors.every((a) => a.removed || a.alpha >= 0.99)) break }
    await sleep(200)
  }
  const ids = W.pets.map((p) => p.id)
  // ------------------------------------------------------------ 1) every character, every action
  const t0 = performance.now()
  for (let b = 0; b < ids.length; b += 12) {
    const batch = ids.slice(b, b + 12)
    await setRoster(batch)
    const live = P.actors.filter((a) => !a.removed)
    if (live.length !== batch.length) bad(`batch ${b}: ${live.length}/${batch.length} loaded`)
    for (const a of live) { a.nextThink = 1e15; a.cfg.mode = 'stay' }
    const drawn = new Set()
    const actions = [['perform', 'sit', 2.5], ['perform', 'sleep', 3], ['perform', 'pose', 4], ['perform', 'taunt', 4], ['perform', 'walk', 4], ['perform', 'signature', 4], ['stand', null, 3], ['ability', null, 5]]
    for (const [kind, arg, secs] of actions) {
      for (const a of live) {
        try {
          if (kind === 'perform') P.perform(a, arg)
          else if (kind === 'stand') P.toggleStand(a)
          else if (kind === 'ability') { a.cool = {}; P.useAbility(a) }
          report.counts[kind + (arg ? ':' + arg : '')] = (report.counts[kind + (arg ? ':' + arg : '')] || 0) + 1
        } catch (e) { bad(`${a.entry.id} ${kind} ${arg}: ${e.message}`) }
      }
      for (let s = 0; s < secs * 4; s++) { P.simulate(0.25); await sleep(16) }
      for (const a of live) if (a.rect) drawn.add(a.uid)
      check(`batch ${b} after ${kind} ${arg || ''}`)
      for (const a of live) { a.frozenUntil = 0; a.pinned = 0; a.speed = 1; a.speedUntil = 0 }
    }
    for (const a of live) if (!drawn.has(a.uid)) bad(`${a.entry.id}: never drawn`)
    report.batches.push({ from: b, n: live.length, drawn: drawn.size })
  }
  report.rosterSeconds = Math.round((performance.now() - t0) / 1000)

  // ------------------------------------------------------------ 2) spars, all combat modes
  const pairs = [['made_in_mugen/jotaro', 'made_in_mugen/dio'], ['made_in_mugen/joseph', 'made_in_mugen/caesar'], ['made_in_mugen/giorno', 'made_in_mugen/diavolo'], ['made_in_mugen/josuke', 'made_in_mugen/kira']]
  report.spars = []
  for (const [x, y] of pairs) {
    await setRoster([x, y])
    const [a, o] = P.actors.filter((q) => !q.removed)
    P.withOther(a, o, 'spar')
    const started = P.fights.size === 2
    let s = 0
    for (; s < 120 && P.fights.size; s++) { P.simulate(0.25); await sleep(10) }
    report.spars.push({ pair: x.split('/')[1] + '/' + y.split('/')[1], started, seconds: s / 4, ended: P.fights.size === 0, memories: [a.mem.map((m) => m.kind).join(','), o.mem.map((m) => m.kind).join(',')] })
    if (!started) bad(`spar ${x}/${y} did not start`)
    if (P.fights.size) bad(`spar ${x}/${y} never ended`)
  }
  // a grab ends a spar at once
  await setRoster(['made_in_mugen/jotaro', 'made_in_mugen/dio'])
  { const [a, o] = P.actors.filter((q) => !q.removed); P.withOther(a, o, 'spar'); P.simulate(1); a.state = 'held'; P.simulate(0.2); report.grabEndsSpar = P.fights.size === 0; a.drop(a.x, a.y - 50); P.simulate(2) }
  // peaceful mode: no autonomous spar in 30 simulated minutes, even between arch-rivals
  // autonomous spars per 30 simulated minutes in each mode, with two fresh arch-rivals side by side
  report.autonomousSpars = {}
  for (const mode of ['peaceful', 'ambient', 'active']) {
    window.pet.update({ combat: mode }); await setRoster([])
    await setRoster(['made_in_mugen/jotaro', 'made_in_mugen/dio'])
    W.away = false
    const n0 = P.combatStats.autonomous
    for (let k = 0; k < 360; k++) { P.simulate(5); if (k % 30 === 0) await sleep(1) }
    report.autonomousSpars[mode] = P.combatStats.autonomous - n0
  }
  report.peacefulFights = report.autonomousSpars.peaceful
  window.pet.update({ combat: 'ambient' }); await sleep(300)

  // ------------------------------------------------------------ 3) soak: 3 simulated hours with a mixed cast
  await setRoster(['made_in_mugen/jotaro', 'made_in_mugen/kakyoin', 'made_in_mugen/polnareff', 'made_in_mugen/old_joseph', 'made_in_mugen/avdol', 'made_in_mugen/iggy', 'made_in_mugen/dio', 'made_in_mugen/vanilla_ice'])
  const tasks = {}, states = {}, since = new Map()
  const heap0 = performance.memory.usedJSHeapSize
  const ts = performance.now()
  for (let m = 0; m < 180 * 2; m++) { // 30 s chunks
    P.simulate(30)
    for (const a of P.actors) {
      if (a.removed) continue
      tasks[a.task ? a.task.name : '-'] = (tasks[a.task ? a.task.name : '-'] || 0) + 1
      states[a.state] = (states[a.state] || 0) + 1
      // the same task object (or the same one-shot action with no task) for too long means stuck
      const key = a.task || (a.state === 'act' ? 'act:' + a.animName : null)
      const prev = since.get(a)
      if (!key || !prev || prev.key !== key) since.set(a, { key, t: W.t })
      else if (W.t - prev.t > (typeof key === 'string' ? 30000 : 200000)) bad(`soak: ${a.entry.id} stuck in ${typeof key === 'string' ? key : key.name} (${a.state}) for ${Math.round((W.t - prev.t) / 1000)} s`)
    }
    check('soak')
    if (m % 20 === 0) await sleep(5)
  }
  report.soak = { simulatedHours: 3, realSeconds: Math.round((performance.now() - ts) / 1000), tasks, states, heapMB: [Math.round(heap0 / 1048576), Math.round(performance.memory.usedJSHeapSize / 1048576)] }

  // ------------------------------------------------------------ 4) spawn / remove churn
  const heapA = performance.memory.usedJSHeapSize
  const domA = document.querySelectorAll('canvas').length
  for (let k = 0; k < 60; k++) {
    const pick = Array.from({ length: 6 }, () => ids[Math.floor(Math.random() * ids.length)])
    await setRoster([...new Set(pick)])
    P.simulate(2)
  }
  await setRoster([])
  await sleep(800)
  report.churn = { rounds: 60, heapMB: [Math.round(heapA / 1048576), Math.round(performance.memory.usedJSHeapSize / 1048576)], canvasesBefore: domA, canvasesAfter: document.querySelectorAll('.actor').length, actorsLeft: P.actors.length }
  if (P.actors.length) bad('churn: actors left behind')
  if (document.querySelectorAll('.actor').length) bad('churn: canvases left behind')
  report.errors = window.__errors.slice(0, 20)
  return JSON.stringify(report)
})()
