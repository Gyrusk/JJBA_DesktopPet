// Runs inside the real desktop layer (PET_STEPS "jsq"). Dialogue and fullscreen checks:
// every character's scenes resolve with no leftovers; scenes really play as bubbles; group scenes,
// Stand meetings, ability reactions and app remarks work; audience mode benches, seats and restores.
(async () => {
  const P = window.__pet, W = P.world, T = P.talk
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const rep = { problems: [], samples: [], counts: { pairs: 0, handWritten: 0, generic: 0, lines: 0, stand: 0, group: 0 } }
  const bad = (m) => { if (rep.problems.length < 60) rep.problems.push(m) }
  const checkLine = (where, t) => { rep.counts.lines++; if (!t || /\{|\}|undefined|null|NaN/.test(t)) bad(`${where}: "${t}"`) }
  async function setRoster(ids) {
    await window.pet.roster('group', ids, true)
    for (let k = 0; k < 200; k++) { await sleep(50); if (P.actors.filter((a) => !a.removed).length === ids.length && P.actors.every((a) => a.removed || a.alpha >= 0.99)) break }
    await sleep(200)
  }
  const ids = W.pets.map((p) => p.id)
  // 1) every character meets several others; every resulting scene fills in cleanly
  for (let b = 0; b < ids.length; b += 12) {
    await setRoster(ids.slice(b, b + 12))
    const live = P.actors.filter((a) => !a.removed)
    for (const a of live) { a.nextThink = 1e15; a.cfg.mode = 'stay' }
    for (const a of live) for (const o of live) {
      if (a === o) continue
      const sc = T.sceneFor(a, o)
      if (!sc) { bad(`no scene ${a.lore.key}/${o.lore.key}`); continue }
      rep.counts.pairs++
      if (sc.s.id.startsWith('g-')) rep.counts.generic++; else rep.counts.handWritten++
      const lines = T.sceneText(sc)
      lines.forEach(([, t]) => checkLine(sc.s.id, t))
      if (rep.samples.length < 14 && !sc.s.id.startsWith('g-') && Math.random() < 0.08) rep.samples.push(lines.map(([w, t]) => w + ': ' + t).join(' | '))
      const st = T.standMeeting(a, o)
      if (st) { rep.counts.stand++; T.sceneText(st).forEach(([, t]) => checkLine('stand', t)) }
    }
    const g = T.groupSceneFor(live.slice(0, 5))
    if (g) { rep.counts.group++; T.sceneText(g).forEach(([, t]) => checkLine('group', t)) } else bad('no group scene in batch ' + b)
    for (const a of live) for (const ctx of ['g', 't', 'r', 'i', 'h', 'w', 's', 'v', 'f']) checkLine(a.lore.key + ':' + ctx, T.voice(a, ctx))
  }
  // 2) a scene really plays, bubble by bubble, and the visit ends afterwards
  const pick = (k) => W.pets.find((p) => p.id.endsWith('/' + k)).id
  await setRoster([pick('dio'), pick('jotaro'), pick('mista'), pick('giorno'), pick('kira')])
  const [dio, jo] = P.actors
  for (const a of P.actors) { a.nextThink = 1e15; a.cfg.mode = 'stay' }
  const shown = []
  const orig = HTMLElement.prototype.append
  const seen = new Set()
  const sc = T.sceneFor(dio, jo)
  rep.dioJotaro = T.sceneText(sc).map(([w, t]) => w + ': ' + t)
  T.playScene(sc)
  for (let k = 0; k < 40; k++) { P.simulate(0.5); await sleep(5); for (const el of document.querySelectorAll('.bubble')) if (!seen.has(el.textContent)) { seen.add(el.textContent); shown.push(el.textContent) } }
  rep.bubblesShown = shown.length
  if (shown.length < 3) bad('scene played only ' + shown.length + ' bubbles')
  // 3) app remarks: pretend code editor is in front
  W.app = 'code'
  let remark = null
  for (let k = 0; k < 20 && !remark; k++) { const a = P.actors[k % P.actors.length]; remark = T.soloLine(a); if (!remark) P.simulate(100) }
  rep.codeRemark = remark && remark.text
  if (!remark) bad('no app remark for code')
  W.app = ''
  // 4) ability reactions: a time stop, then the others speak
  const before = document.querySelectorAll('.bubble').length
  dio.cool = {}; P.useAbility(dio)
  P.simulate(8)
  await sleep(50)
  rep.afterTimestopBubbles = [...document.querySelectorAll('.bubble')].map((e) => e.textContent)
  // 5) audience mode: everyone fades, up to 3 sit in the corner, then all come back where they were
  for (const a of P.actors) a.nextThink = 0, a.cfg.mode = 'auto'
  P.simulate(2)
  const pos0 = P.actors.map((a) => Math.round(a.x))
  T.setAudience({ kind: 'video' })
  P.simulate(3); await sleep(50)
  const vis = P.actors.filter((a) => a.alpha > 0.9), hid = P.actors.filter((a) => a.alpha < 0.05)
  const floorBottom = Math.max(...W.geometry.floors.map((f) => f.y))
  rep.audience = { visible: vis.length, hidden: hid.length, tasks: vis.map((a) => a.task && a.task.name), states: vis.map((a) => a.state), xs: vis.map((a) => Math.round(a.x)), ys: vis.map((a) => Math.round(a.y)), floorY: floorBottom, H: W.H }
  if (vis.length < 1 || vis.length > 3) bad('audience visible ' + vis.length)
  if (vis.some((a) => a.task?.name !== 'audience')) bad('audience task missing')
  P.simulate(300) // five minutes of watching
  rep.audienceAfter5min = { stillThere: P.actors.filter((a) => a.alpha > 0.9).length, chats: P.actors.filter((a) => a.task?.name === 'visit').length }
  T.setAudience(null)
  P.simulate(3); await sleep(50)
  const pos1 = P.actors.map((a) => Math.round(a.x))
  rep.restored = { visible: P.actors.filter((a) => a.alpha > 0.99).length, of: P.actors.length, moved: pos0.map((x, k) => Math.abs(x - pos1[k])), inAudience: T.inAudience() }
  if (rep.restored.visible !== P.actors.length) bad('not everyone came back')
  // 6) a few social minutes on their own: no errors, chats happen
  let visits = 0
  for (let k = 0; k < 120; k++) { P.simulate(5); visits += P.actors.filter((a) => a.task?.name === 'visit').length ? 1 : 0 }
  rep.visitTicks = visits
  rep.errors = window.__errors.slice(0, 10)
  return JSON.stringify(rep)
})()
