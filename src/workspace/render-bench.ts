import * as THREE from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { buildBench } from './bench-scene'

export type BenchRole = 'analyst' | 'fixer' | 'tester'
export type BenchState = { role: BenchRole, active: boolean }

export function mountBench(host: HTMLDivElement, read: () => BenchState, fallback: () => void) {
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'low-power' })
  const canvas = renderer.domElement
  const scene = new THREE.Scene()
  const camera = new THREE.OrthographicCamera(-3, 3, 2, -2, .1, 35)
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
  let environment: THREE.WebGLRenderTarget | undefined
  let update: ReturnType<typeof buildBench>['update']
  let inView = true
  let frame = 0
  let lastTime = -100
  let disposed = false

  function render(time: number) {
    frame = 0
    if (disposed || !inView || document.hidden) return
    if (time - lastTime >= 40 || motion.matches) {
      const {role, active} = read()
      update(time / 1000, role, active, motion.matches)
      renderer.render(scene, camera)
      lastTime = time
    }
    if (!motion.matches) wake()
  }
  function wake() {
    if (!disposed && !frame && inView && !document.hidden) frame = requestAnimationFrame(render)
  }
  function resize() {
    const {clientWidth: w, clientHeight: h} = host
    if (!w || !h || disposed) return
    const aspect = w / h
    const height = Math.max(3.62, 5.43 / aspect)
    camera.left = -height * aspect / 2
    camera.right = -camera.left
    camera.top = height / 2
    camera.bottom = -camera.top
    camera.updateProjectionMatrix()
    renderer.setSize(w, h, false)
    wake()
  }
  const size = new ResizeObserver(resize)
  const visibility = new IntersectionObserver(entries => {
    inView = entries[0]?.isIntersecting ?? false
    wake()
  })
  function lost(event: Event) {
    event.preventDefault()
    dispose()
    fallback()
  }
  function dispose() {
    if (disposed) return
    disposed = true
    cancelAnimationFrame(frame)
    size.disconnect()
    visibility.disconnect()
    motion.removeEventListener('change', wake)
    document.removeEventListener('visibilitychange', wake)
    canvas.removeEventListener('webglcontextlost', lost)
    const geometries = new Set<THREE.BufferGeometry>()
    const materials = new Set<THREE.Material>()
    scene.traverse(object => {
      if (object instanceof THREE.Mesh) {
        geometries.add(object.geometry)
        for (const m of Array.isArray(object.material) ? object.material : [object.material]) materials.add(m)
        if (object instanceof THREE.InstancedMesh) object.dispose()
      }
    })
    geometries.forEach(g => g.dispose())
    materials.forEach(m => m.dispose())
    environment?.dispose()
    renderer.dispose()
    renderer.forceContextLoss()
    canvas.remove()
  }
  try {
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.35))
    renderer.setClearColor(0, 0)
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.25
    // Procedural studio reflections give the copper and glass visible edges.
    const room = new RoomEnvironment()
    const pmrem = new THREE.PMREMGenerator(renderer)
    try { environment = pmrem.fromScene(room, .035, .1, 30, { size: 64 }) }
    finally { room.dispose(); pmrem.dispose() }
    scene.environment = environment.texture
    scene.environmentIntensity = .75
    camera.position.set(1.9, 2.4, 7.2)
    camera.lookAt(0, 1.26, 0)
    update = buildBench(scene).update
    host.append(canvas)
    size.observe(host)
    visibility.observe(host)
    canvas.addEventListener('webglcontextlost', lost)
    document.addEventListener('visibilitychange', wake)
    motion.addEventListener('change', wake)
    resize()
    return { dispose, wake }
  } catch (error) {
    dispose()
    throw error
  }
}
