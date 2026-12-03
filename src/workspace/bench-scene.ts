import * as THREE from 'three';

type Role = 'analyst' | 'fixer' | 'tester';

// Assumes the caller's renderer uses ACESFilmic/AgX tone mapping with sRGB output
// (linear lighting, physically based light units, no shadow maps).
const SHELF = 0.1, PLATE = 0.175, SURF = 0.325, TIP = 1.17, GX = 1.05, R = 0.775;
const GROW = 0.55, FALL = 0.78, DROP_K = 0.17;

const CARVE_GLSL = /* glsl */ `
varying vec3 vPumpkinP;
float tri(float t){ return abs(fract(t) - .5) * 2.; }
float edge(vec2 p, vec2 a, vec2 b){ return (b.x-a.x)*(p.y-a.y) - (b.y-a.y)*(p.x-a.x); }
bool inTri(vec2 p, vec2 a, vec2 b, vec2 c){
  float d1 = edge(p,a,b), d2 = edge(p,b,c), d3 = edge(p,c,a);
  return (d1>=0.&&d2>=0.&&d3>=0.) || (d1<=0.&&d2<=0.&&d3<=0.);
}
bool carved(vec3 q){
  if (q.z < .2) return false;                       // front only, back stays solid
  vec2 p = q.xy, m = vec2(abs(q.x), q.y);
  if (inTri(m, vec2(.09,.15), vec2(.47,.31), vec2(.17,.30))) return true;   // slim slanted eyes
  float h = (.5 - abs(p.x)) * .26;                  // narrow mouth tapering to both ends
  if (h > 0.) {
    float c = -.2 + .06 * p.x;
    float up = c + h * (.35 + .65 * tri(p.x * 7.));
    float lo = c - h * (.35 + .65 * tri(p.x * 7. + .5));
    if (p.y < up && p.y > lo) return true;         // jagged teeth
  }
  return false;
}`;

export function buildBench(scene: THREE.Scene) {
  const root = new THREE.Group();
  scene.add(root);

  // ---------- helpers ----------
  const std = (color: string, metalness: number, roughness: number, extra: THREE.MeshStandardMaterialParameters = {}) =>
    new THREE.MeshStandardMaterial({ color, metalness, roughness, ...extra });
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0, parent: THREE.Object3D = root) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  };
  const lathe = (pts: number[][], seg = 28) =>
    new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), seg);
  const flat = (m: THREE.Mesh) => { m.rotation.x = -Math.PI / 2; return m; };

  const discGeo = new THREE.PlaneGeometry(1, 1);
  const disc = (x: number, y: number, z: number, r: number, color: string, a: number, additive: boolean) => {
    const mat = new THREE.ShaderMaterial({
      uniforms: { uA: { value: a }, uC: { value: new THREE.Color(color) } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: 'varying vec2 vUv; uniform float uA; uniform vec3 uC; void main(){ gl_FragColor = vec4(uC, uA*(1.-smoothstep(.15,1.,length(vUv-.5)*2.))); }',
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    const m = flat(add(discGeo, mat, x, y, z));
    m.scale.setScalar(r * 2);
    m.renderOrder = 1;
    return mat;
  };

  // ---------- materials (rough metals keep specular matte and clamped) ----------
  const iron = std('#232624', 0.85, 0.62), oxide = std('#3a2d25', 0.55, 0.8);
  const bronze = std('#7d5428', 0.9, 0.5), brass = std('#a47c38', 0.92, 0.44);
  const copper = std('#ad572d', 0.66, 0.43, { vertexColors: true });
  const stemMat = std('#3a2412', 0, 0.9);
  const glass = new THREE.MeshPhysicalMaterial({
    color: '#dfece6', metalness: 0, roughness: 0.18, transparent: true, opacity: 0.22,
    specularIntensity: 0.5, side: THREE.DoubleSide, depthWrite: false,
  });
  const liquid = std('#a6ff1a', 0, 0.15, { emissive: '#4f9f00', emissiveIntensity: 0.5 });
  const meniscusMat = std('#3f8c00', 0, 0.3, { emissive: '#1d4a00', emissiveIntensity: 0.6, side: THREE.DoubleSide });
  const dropMat = std('#b6ff1f', 0, 0.12, { emissive: '#6fcf00', emissiveIntensity: 0.9 });

  // ---------- shelf ----------
  add(new THREE.BoxGeometry(4.75, 0.16, 1.92), iron, 0, SHELF - 0.08, 0);
  add(new THREE.BoxGeometry(4.48, 0.10, 1.72), oxide, 0, -0.11, 0);
  add(new THREE.BoxGeometry(4.75, 0.022, 0.018), bronze, 0, SHELF - 0.05, 0.96);

  // ---------- pumpkin lantern ----------
  const pump = new THREE.Group();
  pump.position.set(-1.05, 0.78, 0);
  pump.rotation.y = 0.3;
  root.add(pump);

  const shellGeo = new THREE.SphereGeometry(R, 72, 48);
  const pos = shellGeo.attributes.position as THREE.BufferAttribute;
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const ny = y / R, rad = Math.hypot(x, z) / R, phi = Math.atan2(z, x);
    const lobe = Math.cos(11 * phi);
    const s = 1 + 0.082 * lobe + 0.012 * Math.sin(3 * phi + 4 * ny);        // 12 lobes + irregularity
    const dimple = Math.exp(-(rad * rad) / 0.03);
    pos.setXYZ(i, x * s, y * 0.86 - Math.sign(y) * 0.12 * dimple, z * s);   // flattened, dimpled poles
    const c = (0.6 + 0.4 * (lobe * 0.5 + 0.5)) * (1 - 0.35 * Math.pow(Math.abs(ny), 6));
    col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = c;                        // darker in grooves
  }
  shellGeo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  shellGeo.computeVertexNormals();

  copper.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPumpkinP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPumpkinP = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + CARVE_GLSL)
      .replace('void main() {', 'void main() {\n if (carved(vPumpkinP)) discard;');
  };
  add(shellGeo, copper, 0, 0, 0, pump);

  const coreBase = new THREE.Color('#ff8a1f');
  const coreMat = new THREE.MeshBasicMaterial({ color: coreBase.clone() });
  add(new THREE.SphereGeometry(0.6, 24, 16), coreMat, 0, 0, 0, pump).scale.set(1, 0.85, 1);

  const stemCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.5, 0), new THREE.Vector3(-0.01, 0.64, 0.01), new THREE.Vector3(0.03, 0.72, 0),
    new THREE.Vector3(0.11, 0.78, -0.01), new THREE.Vector3(0.2, 0.77, 0),
  ]);
  add(new THREE.TubeGeometry(stemCurve, 14, 0.06, 8), stemMat, 0, 0, 0, pump);
  add(new THREE.SphereGeometry(0.06, 8, 6), stemMat, 0.2, 0.77, 0, pump);
  flat(add(new THREE.TorusGeometry(0.2, 0.04, 8, 24), bronze, 0, 0.56, 0, pump));               // collar
  flat(add(new THREE.TorusGeometry(0.46, 0.035, 8, 32), bronze, 0, -0.6, 0, pump));             // lower collar
  add(new THREE.CylinderGeometry(0.5, 0.56, 0.1, 28), iron, 0, -0.63, 0, pump);                 // candle hearth
  add(new THREE.TorusGeometry(0.66, 0.016, 8, 40, Math.PI), bronze, 0, 0.25, 0, pump);          // wire handle

  disc(-1.05, SHELF + 0.002, 0, 0.95, '#000000', 0.8, false);          // painted contact shadow
  const spill = disc(-1.05, SHELF + 0.004, 0.3, 1.15, '#ff7a12', 0.2, true);

  // ---------- burette apparatus ----------
  add(new THREE.BoxGeometry(1.6, 0.05, 0.8), brass, 1.35, PLATE - 0.025, 0);
  const footGeo = new THREE.SphereGeometry(0.05, 10, 8);
  for (const [fx, fz] of [[0.65, -0.3], [0.65, 0.3], [2.05, -0.3], [2.05, 0.3]])
    add(footGeo, iron, fx, SHELF + 0.02, fz).scale.y = 0.6;
  disc(GX, PLATE + 0.002, 0, 0.62, '#000000', 0.6, false);
  const pool = disc(GX, PLATE + 0.004, 0, 0.78, '#8dff1a', 0.12, true);   // green bounce on brass

  add(new THREE.CylinderGeometry(0.03, 0.03, 2.8, 12), brass, 1.75, 1.55, 0);                // rod
  add(new THREE.CylinderGeometry(0.1, 0.12, 0.05, 16), brass, 1.75, PLATE + 0.025, 0);
  const ringGeo = new THREE.TorusGeometry(0.192, 0.016, 8, 28);
  for (const y of [1.8, 2.4]) {
    flat(add(ringGeo, brass, GX, y, 0));
    add(new THREE.BoxGeometry(0.64, 0.03, 0.04), brass, 1.49, y, 0);
  }

  const tube = [[0.04, 1.43], [0.04, 1.46], [0.188, 1.55], [0.188, 2.75]];
  add(lathe(tube, 24), glass, GX, 0, 0).renderOrder = 2;
  add(lathe([[0, 1.43], [0.03, 1.43], [0.03, 1.46], [0.17, 1.55], [0.17, 2.25], [0, 2.25]], 20), liquid, GX, 0, 0);
  add(lathe([[0, 2.225], [0.08, 2.235], [0.14, 2.255], [0.172, 2.275], [0.16, 2.276], [0, 2.24]], 20), meniscusMat, GX, 0, 0);
  add(new THREE.CylinderGeometry(0.20, 0.20, 0.08, 20), brass, GX, 2.79, 0);               // cap
  add(new THREE.SphereGeometry(0.055, 12, 8), brass, GX, 2.86, 0);

  const marks = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.006, 0.01), bronze, 24);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < 24; i++) {
    const w = i % 5 === 0 ? 0.06 : 0.035;
    dummy.position.set(GX + 0.02 + w / 2, 1.6 + i * 0.0275, 0.187);
    dummy.scale.set(w, 1, 1);
    dummy.updateMatrix();
    marks.setMatrixAt(i, dummy.matrix);
  }
  root.add(marks);

  add(new THREE.CylinderGeometry(0.06, 0.06, 0.24, 16), brass, GX, 1.43, 0)
    .rotation.set(0, 0, Math.PI / 2);                                                          // stopcock body
  const leverPivot = new THREE.Group();
  leverPivot.position.set(GX, 1.43, 0.0);
  root.add(leverPivot);
  add(new THREE.BoxGeometry(0.2, 0.03, 0.04), brass, 0.14, 0, 0.07, leverPivot);
  add(new THREE.SphereGeometry(0.04, 10, 8), bronze, 0.26, 0, 0.07, leverPivot);
  add(new THREE.CylinderGeometry(0.05, 0.012, 0.21, 16), brass, GX, 1.275, 0);               // tapering nozzle

  // catch vessel + liquid + ripples
  const bowl = lathe([[0, 0], [0.2, 0], [0.23, 0.025], [0.35, 0.1], [0.47, 0.2], [0.5, 0.26],
    [0.485, 0.26], [0.45, 0.2], [0.33, 0.1], [0.2, 0.045], [0, 0.04]], 36);
  add(bowl, glass, GX, PLATE, 0).renderOrder = 2;
  add(new THREE.CylinderGeometry(0.385, 0.3, 0.11, 32), liquid, GX, PLATE + 0.095, 0);
  const ringGeo2 = new THREE.RingGeometry(0.82, 1, 40);
  const mkRipple = () => {
    const m = new THREE.MeshBasicMaterial({ color: '#d4ff4a', transparent: true, depthWrite: false, side: THREE.DoubleSide });
    const mesh = flat(add(ringGeo2, m, GX, SURF + 0.003, 0));
    mesh.visible = false;
    mesh.renderOrder = 3;
    return { mesh, m };
  };
  const rip1 = mkRipple(), rip2 = mkRipple();

  // pear-shaped drop (tip up, unit height, centered)
  const dp: number[][] = [];
  for (let i = 0; i <= 14; i++) {
    const a = (i / 14) * Math.PI, t = (1 - Math.cos(a)) / 2;
    dp.push([Math.sin(a) * 0.5 * (1.15 - 0.75 * t), t - 0.5]);
  }
  const drop = add(lathe(dp, 16), dropMat, GX, TIP, 0);
  drop.renderOrder = 4;

  // ---------- lights ----------
  scene.add(new THREE.HemisphereLight('#3a4a44', '#0b0c0b', 0.25));
  const key = new THREE.DirectionalLight('#ffe9cf', 2.4); key.position.set(-2.5, 4.5, 3.5); scene.add(key);
  const rim = new THREE.DirectionalLight('#9fc7b4', 1.6); rim.position.set(4, 3, -4); scene.add(rim);
  const fill = new THREE.DirectionalLight('#5b6f68', 0.35); fill.position.set(4, 0.8, 5); scene.add(fill);
  const amber = new THREE.PointLight('#ff8a2a', 2.2, 4.5, 2); amber.position.set(-0.8, 0.5, 1.1); scene.add(amber);
  const bounce = new THREE.PointLight('#8dff1a', 0.3, 2.2, 2); bounce.position.set(GX, 0.5, 0.4); scene.add(bounce);
  const tubeGlow = new THREE.PointLight('#a6ff1a', 0.5, 1.6, 2); tubeGlow.position.set(GX, 1.9, 0.15); scene.add(tubeGlow);

  // ---------- animation state ----------
  let last = -1, phase = 0.68, act = 0, lever = -0.6;
  const yStart = TIP - 0.5 * DROP_K * 1.65;

  return {
    update(time: number, role: Role, active: boolean, reduced: boolean): void {
      const dt = last < 0 ? 0 : Math.min(0.1, Math.max(0, time - last));
      last = time;
      const on = active && !reduced;
      const rate = on ? (role === 'analyst' ? 0.5 : role === 'fixer' ? 0.66 : 0.82) : 0.26;
      phase = reduced ? 0.71 : (phase + dt * rate) % 1;     // reduced: fixed suspended bead
      act = reduced ? 0 : act + ((on ? 1 : 0) - act) * Math.min(1, dt * 3);

      // drop: grow at nozzle, detach, fall with acceleration, ripple on contact
      let r = -1;
      if (phase < GROW) {
        const g = phase / GROW, sm = g * g * (3 - 2 * g), k = DROP_K * (0.2 + 0.8 * sm);
        const sy = 1.3 + 0.35 * g ** 4;
        drop.visible = true;
        drop.scale.set(k, k * sy, k);
        drop.position.y = TIP - 0.5 * k * sy;
      } else if (phase < FALL) {
        const f = (phase - GROW) / (FALL - GROW), sy = 1.65 - 0.25 * f;
        drop.visible = true;
        drop.scale.set(DROP_K, DROP_K * sy, DROP_K);
        drop.position.y = THREE.MathUtils.lerp(yStart, SURF + 0.5 * DROP_K * sy, f * f);
      } else {
        drop.visible = false;
        r = (phase - FALL) / (1 - FALL);
      }

      let pulse = 0;
      const rv = r >= 0 && !reduced;
      rip1.mesh.visible = rv;
      rip2.mesh.visible = rv && r > 0.2;
      if (rv) {
        pulse = (1 - r) * (1 - r);
        rip1.mesh.scale.setScalar(0.03 + 0.34 * (1 - (1 - r) * (1 - r)));
        rip1.m.opacity = 0.95 * (1 - r) ** 1.3;
        if (r > 0.2) {
          const r2 = (r - 0.2) / 0.8;
          rip2.mesh.scale.setScalar(0.03 + 0.3 * r2 * (2 - r2));
          rip2.m.opacity = 0.7 * (1 - r2) ** 1.3;
        }
      }
      bounce.intensity = 0.3 + 1.7 * pulse;
      pool.uniforms.uA.value = 0.12 + 0.5 * pulse;
      tubeGlow.intensity = 0.5 + 0.4 * act;
      liquid.emissiveIntensity = 0.5 + 0.3 * act;

      // stopcock lever opens while active
      const target = on ? -0.2 : -0.6;
      lever = reduced ? target : lever + (target - lever) * Math.min(1, dt * 6);
      leverPivot.rotation.z = lever;

      // pumpkin ember flicker (steady when reduced)
      const fl = reduced ? 0 : Math.sin(time * 9.1) * 0.5 + Math.sin(time * 13.7 + 1.3) * 0.3 + Math.sin(time * 3.3) * 0.2;
      amber.intensity = (2.1 + 0.8 * act) * (1 + 0.08 * fl);
      coreMat.color.copy(coreBase).multiplyScalar(1 + 0.1 * act + 0.07 * fl);
      spill.uniforms.uA.value = 0.2 + 0.06 * act + 0.02 * fl;
    },
  };
}
