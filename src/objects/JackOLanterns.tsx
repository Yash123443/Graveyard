import { useFrame } from '@react-three/fiber'
import { useLayoutEffect, useRef } from 'react'
import * as THREE from 'three'
import { groundHeight } from './Ground'
import { seq } from '../animations/sequence'

type Spot = readonly [number, number, number]
type Pt = readonly [number, number]
interface Mouth { hw: number; y: number; bend: number; skew: number; top: number[]; bot: number[] }
interface Face { eyes: Pt[][]; mouth: Mouth }

const W = 512, H = 256, R = 0.62, YS = 0.85, DIMPLE = 0.09, WSEG = 40, HSEG = 14
const FX = W * 0.25, FY = H * 0.56 // canvas point that maps to +Z, slightly below the equator
const faceVariant = (i: number) => (i + Math.floor(i / 4)) % FACES.length
const mirror = (p: Pt[]): Pt[] => p.map(([x, y]) => [-x + 2, y + 1])
const worriedEye: Pt[] = [[-34, -8], [-30, -22], [-8, -34], [-9, -18], [-19, -14], [-23, -4]]

// Face offsets are in canvas pixels. 1.42 px is about 1 degree, so |x| < 48 stays inside +-34 degrees.
const FACES: Face[] = [
  { // crooked toothy grin
    eyes: [[[-35, -20], [-10, -30], [-14, -6]], [[9, -32], [33, -16], [17, -5]]],
    mouth: { hw: 39, y: 20, bend: 14, skew: 6, top: [1, 2, 4], bot: [3] },
  },
  { // narrow notched worried eyes
    eyes: [worriedEye, mirror(worriedEye)],
    mouth: { hw: 24, y: 24, bend: -8, skew: -3, top: [1, 4], bot: [2, 3] },
  },
]

const rng = (a: number) => () => {
  a = (a + 0x6d2b79f5) | 0
  let t = Math.imul(a ^ (a >>> 15), 1 | a)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

function mouthPoints(m: Mouth): Pt[] {
  const yAt = (x: number) => m.y - m.bend * (x / m.hw) ** 2 + m.skew * (x / m.hw)
  const up: Pt[] = [], lo: Pt[] = []
  for (let i = 0; i < 6; i++) {
    const a = -m.hw + (i * m.hw) / 3, b = a + m.hw / 3
    const d = m.top.includes(i) ? 7 : 0, e = m.bot.includes(i) ? -7 : 0
    up.push([a, yAt(a) - 9], [a, yAt(a) - 9 + d], [b, yAt(b) - 9 + d], [b, yAt(b) - 9])
    lo.push([a, yAt(a) + 11], [a, yAt(a) + 11 + e], [b, yAt(b) + 11 + e], [b, yAt(b) + 11])
  }
  return [...up, ...lo.reverse()]
}

function trace(c: CanvasRenderingContext2D, pts: Pt[]) {
  c.beginPath()
  pts.forEach(([x, y], i) => (i ? c.lineTo(FX + x, FY + y) : c.moveTo(FX + x, FY + y)))
  c.closePath()
}

function paint(f: Face, seed: number) {
  const rnd = rng(seed)
  const mk = () => Object.assign(document.createElement('canvas'), { width: W, height: H })
  const a = mk(), e = mk(), g = a.getContext('2d')!, h = e.getContext('2d')!
  g.fillStyle = '#b84b14'; g.fillRect(0, 0, W, H)
  const vg = g.createLinearGradient(0, 0, 0, H)
  vg.addColorStop(0, 'rgba(40,18,4,.55)'); vg.addColorStop(0.25, 'rgba(0,0,0,0)')
  vg.addColorStop(0.6, 'rgba(255,170,60,.08)'); vg.addColorStop(1, 'rgba(30,12,3,.6)')
  g.fillStyle = vg; g.fillRect(0, 0, W, H)
  for (let k = 0; k <= 10; k++) { // darker tint along the 10 creases
    const x = (k * W) / 10, rg = g.createLinearGradient(x - W / 20, 0, x + W / 20, 0)
    rg.addColorStop(0, 'rgba(60,20,4,0)'); rg.addColorStop(0.5, 'rgba(60,20,4,.42)'); rg.addColorStop(1, 'rgba(60,20,4,0)')
    g.fillStyle = rg; g.fillRect(x - W / 20, 0, W / 10, H)
  }
  const cols = ['120,50,10', '210,120,40', '150,110,30', '90,40,8', '200,90,20']
  for (let i = 0; i < 700; i++) { // skin mottles
    const r = 1 + rnd() * 5
    g.fillStyle = `rgba(${cols[(rnd() * 5) | 0]},${0.06 + rnd() * 0.12})`
    g.beginPath(); g.ellipse(rnd() * W, rnd() * H, r, r * (1 + rnd() * 2.5), 0, 0, 7); g.fill()
  }
  g.lineWidth = 0.8
  for (let i = 0; i < 160; i++) { // fine vertical grain
    const x = rnd() * W, y = rnd() * H
    g.strokeStyle = `rgba(255,190,90,${0.03 + rnd() * 0.06})`
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + (rnd() - 0.5) * 3, y + 10 + rnd() * 40); g.stroke()
  }
  h.fillStyle = '#000'; h.fillRect(0, 0, W, H)
  g.lineJoin = h.lineJoin = 'round'
  for (const pts of [...f.eyes, mouthPoints(f.mouth)]) {
    const cx = FX + pts.reduce((s, p) => s + p[0], 0) / pts.length
    const cy = FY + pts.reduce((s, p) => s + p[1], 0) / pts.length
    trace(g, pts)
    g.strokeStyle = 'rgba(222,150,70,.85)'; g.lineWidth = 9; g.stroke() // cut rind rim
    g.strokeStyle = 'rgba(70,24,4,.8)'; g.lineWidth = 4; g.stroke() // bevel shadow
    g.fillStyle = '#1d0a03'; g.fill() // dark inner lining
    trace(h, pts)
    const rg = h.createRadialGradient(cx, cy, 1, cx, cy, 34)
    rg.addColorStop(0, '#ffe3a6'); rg.addColorStop(0.45, '#f0a030'); rg.addColorStop(1, '#a8420a')
    h.fillStyle = rg
    h.fill()
    h.strokeStyle = '#552006'
    h.lineWidth = 3
    h.stroke()
  }
  const tex = (c: HTMLCanvasElement) => {
    const t = new THREE.CanvasTexture(c)
    t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4
    return t
  }
  return { map: tex(a), emit: tex(e) }
}

function shell(seed: number) {
  const g = new THREE.SphereGeometry(R, WSEG, HSEG), p = g.attributes.position
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), s = Math.hypot(x, z) / R, ph = Math.atan2(z, -x)
    const rib = 1 - 0.075 * s * (1 - Math.abs(Math.sin(5 * ph)) ** 0.6) // 10 creases
    const rad = rib * (1 - (0.07 * y) / R) * (1 + 0.045 * Math.sin(2 * ph + seed) + 0.03 * Math.sin(ph + seed * 2.1))
    const ny = y * YS * (1 + 0.04 * s * Math.sin(ph + seed * 1.3)) - Math.sign(y) * DIMPLE * Math.exp(-((s / 0.28) ** 2))
    p.setXYZ(i, x * rad, ny, z * rad)
  }
  g.computeVertexNormals()
  const n = g.attributes.normal, v = new THREE.Vector3()
  for (let iy = 0; iy <= HSEG; iy++) { // share normals across the UV seam
    const a = iy * (WSEG + 1), b = a + WSEG
    v.set(n.getX(a) + n.getX(b), n.getY(a) + n.getY(b), n.getZ(a) + n.getZ(b)).normalize()
    n.setXYZ(a, v.x, v.y, v.z); n.setXYZ(b, v.x, v.y, v.z)
  }
  g.computeBoundingBox()
  return g
}

function stemGeometry() {
  const seg = 10, rs = 8, pos: number[] = [], idx: number[] = []
  const T = new THREE.Vector3(), N = new THREE.Vector3(), B = new THREE.Vector3(), Z = new THREE.Vector3(0, 0, 1)
  for (let i = 0; i <= seg + 1; i++) { // last ring repeats the tip with radius 0 as a cap
    const t = Math.min(i, seg) / seg
    const cx = 0.02 * t + 0.16 * t * t, cy = 0.4 + 0.24 * t, cz = 0.035 * Math.sin(3 * t)
    T.set(0.02 + 0.32 * t, 0.24, 0.105 * Math.cos(3 * t)).normalize()
    N.crossVectors(T, Z).normalize(); B.crossVectors(T, N)
    const base = i > seg ? 0 : 0.052 * (1 + 1.1 * Math.exp(-t * 7)) * (1 - 0.3 * t)
    for (let j = 0; j <= rs; j++) {
      const a = (j / rs) * Math.PI * 2, r = base * (1 + 0.16 * Math.cos(5 * a + t * 2))
      const c = Math.cos(a) * r, s = Math.sin(a) * r
      pos.push(cx + N.x * c + B.x * s, cy + N.y * c + B.y * s, cz + N.z * c + B.z * s)
    }
  }
  for (let i = 0; i <= seg; i++) {
    for (let j = 0; j < rs; j++) {
      const a = i * (rs + 1) + j, b = a + rs + 1
      idx.push(a, a + 1, b, a + 1, b + 1, b)
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setIndex(idx); g.computeVertexNormals()
  return g
}

function buildRig(spots: ReadonlyArray<Spot>) {
  const counts = [0, 0]
  spots.forEach((_, i) => counts[faceVariant(i)]++)
  const mats = FACES.map((f, v) => {
    const { map, emit } = paint(f, 11 + v * 17)
    return new THREE.MeshStandardMaterial({
      map, bumpMap: map, bumpScale: 0.009, emissiveMap: emit,
      emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.78,
    })
  })
  const stemMat = new THREE.MeshStandardMaterial({ color: 0x5a4826, roughness: 0.92, metalness: 0 })
  const meshes = [
    new THREE.InstancedMesh(shell(1.3), mats[0], counts[0]),
    new THREE.InstancedMesh(shell(4.1), mats[1], counts[1]),
    new THREE.InstancedMesh(stemGeometry(), stemMat, spots.length),
  ]
  const group = new THREE.Group()
  group.add(...meshes)
  meshes[0].castShadow = meshes[1].castShadow = true
  group.visible = false
  const placement = new THREE.Object3D()
  const offset = [0, 0]
  spots.forEach(([x, z, yaw], index) => {
    const variant = faceVariant(index)
    const scale = 0.68 + (index % 4) * 0.1
    const shellMesh = meshes[variant]
    placement.position.set(x, groundHeight(x, z) - shellMesh.geometry.boundingBox!.min.y * scale - 0.02, z)
    placement.rotation.y = yaw
    placement.scale.setScalar(scale)
    placement.updateMatrix()
    shellMesh.setMatrixAt(offset[variant]++, placement.matrix)
    meshes[2].setMatrixAt(index, placement.matrix)
  })
  for (const mesh of meshes) {
    mesh.receiveShadow = true
    mesh.instanceMatrix.needsUpdate = true
    mesh.computeBoundingSphere()
  }
  return { group, meshes, mats }
}

function disposeRig(rig: ReturnType<typeof buildRig>) {
  for (const m of rig.meshes) {
    const mat = m.material as THREE.MeshStandardMaterial
    m.geometry.dispose(); mat.map?.dispose(); mat.emissiveMap?.dispose(); mat.dispose(); m.dispose()
  }
}

export function JackOLanterns({ spots }: { spots: ReadonlyArray<Spot> }) {
  const host = useRef<THREE.Group>(null)
  const resources = useRef<ReturnType<typeof buildRig> | null>(null)
  useLayoutEffect(() => {
    const parent = host.current
    if (!parent) return
    const rig = buildRig(spots)
    resources.current = rig
    parent.add(rig.group)
    return () => {
      resources.current = null
      parent.remove(rig.group)
      disposeRig(rig)
    }
  }, [spots])

  useFrame((state) => {
    const rig = resources.current
    if (!rig) return
    const r = Number(seq.reveal.light), t = state.clock.elapsedTime
    rig.group.visible = r > 0.002
    if (!rig.group.visible) return
    const k = 2.4 * r
    rig.mats[0].emissiveIntensity = k * (0.84 + 0.1 * Math.sin(t * 9.3) + 0.05 * Math.sin(t * 23.1 + 1.7) + 0.03 * Math.sin(t * 37.9))
    rig.mats[1].emissiveIntensity = k * (0.84 + 0.1 * Math.sin(t * 8.1 + 2.4) + 0.05 * Math.sin(t * 19.7 + 0.6) + 0.03 * Math.sin(t * 41.3))
  })

  return <group ref={host} />
}
