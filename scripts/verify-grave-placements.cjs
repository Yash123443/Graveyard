const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const path = require('node:path')
const React = require('react')
const fiber = require('@react-three/fiber')
const THREE = require('three')
const ts = require('typescript')

/** Exercise the real Fiber reconciler without creating a WebGL context or loading scene assets. */
async function verifyGravePlacements() {
  const load = (file, imports = {}) => {
    const source = readFileSync(path.join(__dirname, '../src', file), 'utf8')
    const { outputText } = ts.transpileModule(source, {
      compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    })
    const exports = {}
    new Function('exports', 'require', outputText)(exports, key => imports[key] ?? require(key))
    return exports
  }
  const textureSet = () => ({ map: new THREE.Texture(), bumpMap: new THREE.Texture() })
  const graveStories = load('objects/graveStories.ts')
  const imports = {
    './Ground': { groundHeight: () => 0 },
    './CemeteryDressing': { dressingObstacles: [] },
    './DeadTreeCluster': { deadTreeCollision: [] },
    './graveStories': graveStories,
    '../animations/guidedWalk': load('animations/guidedWalk.ts', { '../objects/graveStories': graveStories }),
    '../utils/proceduralTextures': { createStoneTextures: textureSet, createRustTextures: textureSet, createFogTexture: () => new THREE.Texture() },
    '../animations/sequence': { seq: { exploration: {} } },
    // These modules drive animation and sound; this test only commits scene objects.
    '../audio/audioManager': {}, '../animations/graveEncounter': {}, './graveProximity': {},
  }
  const component = load('objects/ScatteredGraves.tsx', imports)
  const previousDocument = globalThis.document
  const previousAct = globalThis.IS_REACT_ACT_ENVIRONMENT
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  globalThis.document = { createElement: () => ({ getContext: () => ({
    clearRect() {}, fillText() {}, measureText: text => ({ width: text.length * 10 }),
  }) }) }
  fiber.extend(THREE)
  const scene = new THREE.Scene()
  const root = fiber.createRoot({ width: 100, height: 100 })
  try {
    await root.configure({
      scene, frameloop: 'never', dpr: 1, size: { width: 100, height: 100, top: 0, left: 0 },
      gl: { render() {}, setPixelRatio() {}, setSize() {}, xr: { addEventListener() {}, removeEventListener() {} } },
    })
    const render = () => React.act(async () => { root.render(React.createElement(component.ScatteredGraves)) })
    const snapshot = () => {
      const batches = []
      scene.traverse(mesh => {
        if (!mesh.isInstancedMesh) return
        for (let i = 0; i < mesh.count; i++) {
          const matrix = new THREE.Matrix4()
          mesh.getMatrixAt(i, matrix)
          assert.ok(Math.hypot(matrix.elements[12], matrix.elements[14]) > 5, 'Grave geometry moved to the entrance')
        }
        batches.push({ id: mesh.uuid, transforms: Array.from(mesh.instanceMatrix.array) })
      })
      return batches
    }
    await render()
    const initial = snapshot()
    assert.ok(initial.length > 0, 'Expected populated grave batches')
    for (let i = 0; i < 3; i++) {
      await render()
      assert.deepEqual(snapshot(), initial, 'Loading updates must preserve grave meshes and placements')
    }
  } finally {
    await React.act(async () => { root.unmount() })
    if (previousDocument === undefined) delete globalThis.document
    else globalThis.document = previousDocument
    if (previousAct === undefined) delete globalThis.IS_REACT_ACT_ENVIRONMENT
    else globalThis.IS_REACT_ACT_ENVIRONMENT = previousAct
  }
}

module.exports = { verifyGravePlacements }
