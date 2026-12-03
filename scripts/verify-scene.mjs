import assert from 'node:assert/strict'
import { readFile, writeFile, mkdir, mkdtemp, unlink, rmdir } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import path from 'node:path'
import ts from 'typescript'
import * as THREE from 'three'
import gsap from 'gsap'
import { verifyGravePlacements } from './verify-grave-placements.cjs'

// Exercise real scene geometry in Node; only the canvas gradient texture needs a stub.
const cache = path.resolve('node_modules/.tmp')
await mkdir(cache, { recursive: true })
const temporary = await mkdtemp(path.join(cache, 'scene-check-'))
const generated = []
async function compile(sourcePath, outputName, replace = text => text) {
  const source = replace(await readFile(sourcePath, 'utf8'))
  const output = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText
  const file = path.join(temporary, outputName)
  await writeFile(file, output); generated.push(file)
  return import(pathToFileURL(file).href)
}
try {
  await verifyGravePlacements()
  console.log('Grave bases, soil and moss keep their placements across loading renders.')
  const { ritualCameraDistance } = await compile('src/animations/ritualFraming.ts', 'framing.mjs')
  for (const aspect of [0.45, 0.56, 0.75, 1, 1.78, 2.2]) {
    const distance = ritualCameraDistance(aspect)
    assert.ok(distance >= 14.5 && Number.isFinite(distance))
    assert.ok(distance * Math.tan(53 * Math.PI / 360) * aspect >= 6.4 - 0.00001, 'All three souls fit the horizontal field of view')
  }
  const sceneSource = await readFile('src/scenes/GraveyardScene.tsx', 'utf8')
  const overlaySource = await readFile('src/components/OpeningOverlay.tsx', 'utf8')
  assert.ok(!sceneSource.includes('MourningApparition') && !overlaySource.includes('scare-control'), 'Jumpscare must not remain in the experience')
  console.log('Responsive ritual framing and jumpscare removal passed.')
  const { isVerifiedRepair, setWorkspaceOutcome, getRepairResult } = await compile('src/integrations/repairResult.ts', 'repair-result.mjs')
  assert.equal(isVerifiedRepair(null), false, 'Missing data must never show a revival')
  const verified = { finalStatus: 'success', buildResult: 'passed', testResult: 'passed', verificationResult: 'passed' }
  assert.equal(isVerifiedRepair(verified), true)
  for (const key of ['buildResult', 'testResult', 'verificationResult']) {
    assert.equal(isVerifiedRepair({ ...verified, [key]: 'not-run' }), false)
    assert.equal(isVerifiedRepair({ ...verified, [key]: 'failed' }), false)
  }
  console.log('Revival requires verified repair, build, and test success.')
  const repoUrl = 'https://github.com/example/fixture'
  const patchedStages = ['build', 'test'].map(stage => ({ stage, status: 'passed' }))
  const caseResult = { verified: true, outcome: 'repair-verified', patchedStages }
  setWorkspaceOutcome(caseResult, repoUrl)
  assert.equal(getRepairResult().repositoryName, 'example/fixture')
  assert.equal(isVerifiedRepair(getRepairResult()), true)
  setWorkspaceOutcome({ ...caseResult, patchedStages: patchedStages.slice(0, 1) }, repoUrl)
  assert.equal(isVerifiedRepair(getRepairResult()), false, 'A missing test cannot trigger the revival')
  setWorkspaceOutcome({ ...caseResult, verified: false, outcome: 'patch-failed-verification' }, repoUrl)
  assert.equal(getRepairResult().finalStatus, 'failed')
  for (const outcome of ['passing', 'source-inspected', 'infrastructure-failed']) {
    setWorkspaceOutcome(caseResult, repoUrl)
    setWorkspaceOutcome({ ...caseResult, verified: false, outcome }, repoUrl)
    assert.equal(getRepairResult(), null, 'An unrelated case must clear a previous revival')
  }
  setWorkspaceOutcome(caseResult, repoUrl)
  setWorkspaceOutcome(null, undefined)
  assert.equal(getRepairResult(), null, 'Opening a new case must clear the old outcome')
  console.log('Workspace results, incomplete checks and fresh cases select the correct cemetery ending.')
  const { advanceGraveReading, GRAVE_READING_SECONDS } = await compile('src/animations/graveEncounter.ts', 'encounter.mjs')
  assert.equal(advanceGraveReading(5, 16, 1, 0, 0.05), 0, 'Leaving the clearing resets reading')
  assert.equal(advanceGraveReading(5, 11, 0.2, 0, 0.05), 5, 'Looking away pauses reading')
  assert.equal(advanceGraveReading(5, 11, 1, 3, 0.05), 5, 'Walking past cannot trigger the ritual')
  assert.equal(advanceGraveReading(0, 11, 1, 0, 5), 0.05, 'A stalled frame cannot skip reading')
  for (const fps of [30, 60, 120]) {
    let elapsed = 0
    for (let frame = 0; frame < fps * 13; frame++) elapsed = advanceGraveReading(elapsed, 11.5, 1, 0, 1 / fps)
    assert.equal(elapsed, GRAVE_READING_SECONDS, 'Ritual starts after reading at a comfortable distance')
  }
  console.log('Reading distance, gaze, movement, and frame pacing passed.')
  await compile('src/utils/atmosphereSettings.ts', 'atmosphereSettings.mjs')
  const { createCobwebGeometry } = await compile('src/utils/cobwebGeometry.ts', 'cobweb.mjs', source => source.replace("'./atmosphereSettings'", "'./atmosphereSettings.mjs'"))
  const web = createCobwebGeometry(7, 1.6), repeat = createCobwebGeometry(7, 1.6), different = createCobwebGeometry(8, 1.6)
  assert.deepEqual(web.attributes.position.array, repeat.attributes.position.array, 'Web placement must be stable across reloads')
  assert.notDeepEqual(web.attributes.position.array, different.attributes.position.array, 'Trees should not all carry identical webs')
  assert.ok(Array.from(web.attributes.position.array).every(Number.isFinite))
  assert.equal(web.attributes.position.count, web.attributes.color.count)
  assert.ok(web.attributes.position.count < 3500, 'Silk geometry must remain lightweight')
  web.dispose(); repeat.dispose(); different.dispose()
  console.log('Cobweb variation, stable geometry, and silk budget passed.')
  const { ritualPower } = await compile('src/animations/ritualPower.ts', 'ritual.mjs')
  for (let i = 0; i < 3; i++) {
    assert.equal(ritualPower(i, 0, 0, 'pending', false), 0, 'Magic must not appear before the encounter')
    assert.ok(ritualPower(i, i * 0.24 + 0.16, 0, 'pending', false) > 0.5, 'Each soul must cast during its own phase')
    assert.ok(ritualPower(i, 0.99, 0, 'pending', false) > 0.9, 'All souls must join the combined ritual')
    assert.equal(ritualPower(i, 1, 0.3, 'failure', true), 0, 'An unverified repair must release its magic')
    assert.ok(ritualPower(i, 1, 0.4, 'success', true) > 0.5, 'Verified success must sustain the convergence')
    assert.equal(ritualPower(i, 1, 1, 'success', true), 0, 'Finished magic must disappear')
    for (let step = 0; step <= 100; step++) {
      const power = ritualPower(i, 1, step / 100, 'success', true)
      assert.ok(Number.isFinite(power) && power >= 0 && power <= 1)
    }
  }
  console.log('Individual casting, combined ritual, and success/failure fades passed.')
  const { soulCue, SOUL_STARTS, advanceStoryProgress } = await compile('src/animations/soulChoreography.ts', 'choreography.mjs')
  // Advance the actual GSAP timelines with a deterministic clock; this test needs no audio device.
  globalThis.window = Object.assign(new EventTarget(), { matchMedia: () => ({ matches: false }) })
  const journey = await compile('src/animations/sequence.ts', 'journey.mjs', source => source
    .replaceAll('import.meta.env.DEV', 'false')
    .replace("'./soulChoreography'", "'./choreography.mjs'")
    .replace("'../integrations/repairResult'", "'./repair-result.mjs'")
    .replace(/^import .* from '\.\.\/audio\/audioManager'$/m, 'const fadeAmbience = () => {}, getCreakDuration = () => 3, playGateCreak = () => {}, stopGateCreak = () => {}, swellAmbience = () => {}'))
  function advanceClock(seconds) {
    const start = gsap.globalTimeline.time()
    for (let i = 1; i <= seconds * 60; i++) gsap.globalTimeline.time(start + i / 60, false)
  }
  journey.playIntro({ title: null, tagline: null, supporting: null, cue: null, chrome: null })
  journey.startGuidedTour()
  advanceClock(6)
  assert.equal(journey.seq.introDone, true)
  assert.equal(journey.seq.reveal.moon, 1, 'Choosing the tour must finish the moonlight reveal')
  assert.equal(journey.seq.gateOpen, 1, 'Guided entry opens the gate')
  journey.startFinalGraveStory()
  journey.skipToEnding()
  advanceClock(3)
  assert.equal(journey.seq.ending.outcome, 'invitation')
  assert.equal(journey.seq.ending.progress, 1, 'A first visit promptly offers a new case')
  setWorkspaceOutcome(caseResult, repoUrl)
  assert.equal(journey.seq.ending.outcome, 'success', 'A measured result can arrive after the invitation')
  journey.resetExperience()
  advanceClock(3)
  assert.equal(journey.seq.ending.started, false)
  assert.equal(journey.seq.ending.progress, 0)
  assert.equal(journey.seq.gateOpen, 0, 'Leaving the route clears old gate and ending animations')
  setWorkspaceOutcome(null, undefined)
  delete globalThis.window
  gsap.ticker.sleep()
  console.log('Guided entry, fresh-case invitation, late verification and route reset passed.')
  for (const start of SOUL_STARTS) {
    for (let i = 0; i <= 240; i++) {
      const cue = soulCue(start + i / 1000, start)
      if (cue.caption > 0.1) assert.ok(cue.entrance > 0.5, 'Caption must not precede the visible soul')
    }
    assert.equal(soulCue(start - 0.01, start).caption, 0)
    assert.equal(soulCue(start + 0.24, start).caption, 0)
  }
  const progressAt = fps => {
    let progress = 0
    for (let i = 0; i < fps * 12; i++) progress = advanceStoryProgress(progress, 1 / fps)
    return progress
  }
  assert.ok(Math.abs(progressAt(30) - progressAt(120)) < 1e-10, 'Story speed must be frame-rate independent')
  assert.ok(advanceStoryProgress(0.2, 10) - 0.2 < 0.002, 'A stall must not skip dialogue')
  const { newGhostEncounter, updateGhostEncounter } = await compile('src/objects/ghostEncounter.ts', 'ghost.mjs')
  const ghost = newGhostEncounter()
  for (let i = 0; i < 210; i++) updateGhostEncounter(ghost, 1 / 60, 15, 0.8, true, 0)
  assert.ok(ghost.opacity > 0.4, 'Ghost should briefly peek at a safe distance')
  for (let i = 0; i < 60; i++) updateGhostEncounter(ghost, 1 / 60, 15 - i * 0.025, 0.8, true, 0)
  assert.equal(ghost.gone, true, 'An approaching observer must banish the ghost')
  for (let i = 0; i < 1200; i++) updateGhostEncounter(ghost, 1 / 60, 20, 0.8, true, 0)
  assert.ok(ghost.gone && ghost.opacity < 0.005, 'Returning to the tree must not restore a banished ghost')
  const closeGhost = newGhostEncounter()
  updateGhostEncounter(closeGhost, 1 / 60, 6, 1, true, 0)
  assert.ok(closeGhost.gone && closeGhost.opacity === 0, 'Ghost must never remain visible at close range')
  const watchedGhost = newGhostEncounter()
  for (let i = 0; i < 240; i++) updateGhostEncounter(watchedGhost, 1 / 60, 15, 1, true, 0)
  assert.equal(watchedGhost.gone, true, 'Deliberate inspection must banish the ghost')
  console.log('Caption timing, frame pacing, and ghost encounter checks passed.')
  const { batchStaticMeshes } = await compile('src/utils/batchStaticMeshes.ts', 'batch.mjs')
  const material = new THREE.MeshStandardMaterial()
  const parent = new THREE.Group(); parent.position.set(7, 2, -4); parent.rotation.y = 0.7
  const nested = new THREE.Group(); nested.position.set(1, 2, 3); parent.add(nested)
  for (let i = 0; i < 4; i++) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 2, 1), material)
    mesh.position.set(i, i * 0.4, 0); mesh.rotation.z = i * 0.3; nested.add(mesh)
  }
  const animated = new THREE.Group(); parent.add(animated)
  const animatedMesh = new THREE.Mesh(new THREE.SphereGeometry(0.2), material); animated.add(animatedMesh)
  const before = new THREE.Box3().setFromObject(parent)
  batchStaticMeshes(parent, new Set([animated]))
  const after = new THREE.Box3().setFromObject(parent)
  assert.ok(before.min.distanceTo(after.min) < 1e-5 && before.max.distanceTo(after.max) < 1e-5, 'Batching must preserve world bounds')
  assert.equal(animatedMesh.parent, animated, 'Animated subtrees must remain intact')
  assert.equal(parent.children.filter(child => child.isMesh).length, 1, 'Static meshes should share one material batch')

  globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ({ createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} }) }) }
  const { createWitchSoul } = await compile('src/objects/analyst/createWitchSoul.ts', 'soul.mjs', source => source.replace("'../../utils/batchStaticMeshes'", "'./batch.mjs'"))
  for (const variant of ['analyst', 'fixer', 'tester']) {
    const holder = new THREE.Group(), actor = createWitchSoul(holder, { variant, scale: 1.58 })
    let meshes = 0, triangles = 0, disposed = 0
    actor.group.traverse(node => {
      if (!node.isMesh) return
      meshes++; triangles += (node.geometry.index?.count ?? node.geometry.attributes.position.count) / 3
      assert.ok(Array.from(node.geometry.attributes.position.array).every(Number.isFinite), `${variant}: finite vertices`)
      node.geometry.addEventListener('dispose', () => disposed++)
    })
    assert.ok(meshes <= 20, `${variant}: mesh budget exceeded (${meshes})`)
    assert.ok(triangles < 40000, `${variant}: triangle budget exceeded (${triangles})`)
    actor.set(0, 0); assert.equal(actor.group.visible, false)
    actor.set(12, 1); assert.equal(actor.group.visible, true)
    actor.group.traverse(node => { if (node.isMesh) assert.ok(node.material.opacity >= 0 && node.material.opacity <= 1) })
    actor.set(12, 2, 1, 0); assert.equal(actor.group.visible, false)
    actor.set(12, 3); assert.equal(actor.group.visible, true)
    actor.dispose(); assert.equal(holder.children.length, 0); assert.equal(disposed, meshes)
    console.log(`${variant}: ${meshes} mesh batches, ${triangles} triangles; fade and disposal passed`)
  }
  console.log('Static batching preserves transforms and excludes animated subtrees.')
} finally {
  for (const file of generated) await unlink(file)
  await rmdir(temporary)
}
