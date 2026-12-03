import * as THREE from 'three'

type Materials = { iron: THREE.Material; straw: THREE.Material; cloth: THREE.Material }
const up = new THREE.Vector3(0, 1, 0)
const turn = Math.PI * 2

// Three strips across the leaf give the dried blade a raised midrib and curled tip.
function blade(base: THREE.Vector3, angle: number, length: number, width: number, droop: number) {
  const forward = new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle))
  const cross = new THREE.Vector3(-forward.z, 0, forward.x)
  const vertices: number[] = []
  const indices: number[] = []
  for (let row = 0; row <= 4; row++) {
    const t = row / 4
    const center = base.clone().addScaledVector(forward, length * (.18 * t + .82 * t * t))
    center.y += length * (1.4 * t - droop * t * t)
    const halfWidth = width * Math.sin(Math.PI * (.03 + .97 * t))
    for (const side of [-1, 0, 1]) {
      vertices.push(center.x + cross.x * side * halfWidth,
        center.y + (side === 0 ? .42 * halfWidth : 0), center.z + cross.z * side * halfWidth)
    }
    if (row < 4) for (let strip = 0; strip < 2; strip++) {
      const a = row * 3 + strip
      indices.push(a, a + 1, a + 3, a + 1, a + 4, a + 3)
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  return geometry
}

/** A stone-footed sheaf with mourning ribbons and, on alternate posts, a little passing bell. */
export function addHarvestTalisman(root: THREE.Group, x: number, y: number, z: number, side: number, variant: number, materials: Materials) {
  const group = new THREE.Group()
  group.position.set(x, y, z)
  group.rotation.y = (side < 0 ? Math.PI : 0) + .25 * Math.sin(variant * 1.7)
  root.add(group)
  const add = (geometry: THREE.BufferGeometry, material: THREE.Material) => {
    const mesh = new THREE.Mesh(geometry, material)
    group.add(mesh)
    return mesh
  }
  const rod = (from: THREE.Vector3, to: THREE.Vector3, base: number, tip: number, material: THREE.Material) => {
    const delta = to.clone().sub(from)
    const mesh = add(new THREE.CylinderGeometry(tip, base, delta.length(), 5, 1, true), material)
    mesh.position.copy(from).lerp(to, .5)
    mesh.quaternion.setFromUnitVectors(up, delta.normalize())
  }
  for (let stalk = 0; stalk < 4; stalk++) {
    const angle = stalk * 2.4 + variant * .31
    const stem = (t: number) => {
      const spread = .025 + .095 * Math.pow(t, 4)
      return new THREE.Vector3(.16 - .05 * Math.sin(Math.PI * t) + spread * Math.cos(angle),
        .218 + t * (1.21 + .09 * Math.sin(variant + 2 * stalk)), spread * Math.sin(angle))
    }
    rod(stem(0), stem(.63), .019, .013, materials.straw)
    rod(stem(.63), stem(1), .013, .004, materials.straw)
    for (let leaf = 0; leaf < 3; leaf++) {
      const yaw = .92 * Math.sin(angle + leaf * 2.3) + (leaf % 2 ? .6 : -.6)
      add(blade(stem(.19 + leaf * .24), yaw, .28 + .04 * Math.sin(angle), .043, 1.05 + leaf * .16), materials.straw)
    }
    const tip = stem(1)
    for (let spike = -1; spike <= 1; spike++) {
      const end = tip.clone().add(new THREE.Vector3(spike * .065, .105 - Math.abs(spike) * .035, .022))
      rod(tip, end, .009, .002, materials.straw)
    }
  }
  // Both wraps encircle the stalks and post. The fabric falls from the outer knot.
  for (const height of [.72, 1.02]) {
    const tie = add(new THREE.TorusGeometry(.117, .012, 4, 16), materials.straw)
    tie.position.set(.045, height, 0)
    tie.rotation.set(Math.PI / 2, .1, 0)
    tie.scale.set(1.2, .85, 1)
  }
  for (const sign of [-1, 1]) {
    const ribbon = add(blade(new THREE.Vector3(), sign * .5, .30 + .045 * sign, .035, .75), materials.cloth)
    ribbon.position.set(.18, 1.02, sign * .022)
    ribbon.rotation.z = -1.89
  }
  if (variant % 2 === 0) return
  const anchor = new THREE.Vector3(0, 1.73, .23)
  rod(new THREE.Vector3(0, 1.69, .05), anchor, .015, .01, materials.iron)
  rod(new THREE.Vector3(0, 1.52, .05), anchor, .009, .008, materials.iron)
  const crown = anchor.clone().addScaledVector(up, -.065)
  rod(anchor, crown, .008, .008, materials.iron)
  const profile = [[.051,-.115],[.078,-.16],[.089,-.16],[.089,-.15],[.068,-.135],[.051,-.08],[.045,-.025],[.012,0]]
  add(new THREE.LatheGeometry(profile.map(([r, h]) => new THREE.Vector2(r, h)), 12), materials.iron).position.copy(crown)
  const clapper = crown.clone().addScaledVector(up, -.16)
  rod(crown, clapper, .005, .006, materials.iron)
  add(new THREE.IcosahedronGeometry(.019, 0), materials.iron).position.copy(clapper)
}
