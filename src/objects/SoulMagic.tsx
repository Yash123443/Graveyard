import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { seq } from '../animations/sequence';
import { ritualPower } from '../animations/ritualPower';
import { soulImpactStrength, soulSpellColors, soulSpellOrigins } from '../animations/soulSpellOrigins';
import { createFogTexture } from '../utils/proceduralTextures';
import { groundHeight } from './Ground';
import { playSoulCast } from '../audio/audioManager';

const KIND_MIST = 0;
const KIND_CORE = 1;
const KIND_SPARK = 2;
const KIND_SPLASH = 3;
const KIND_CHARGE = 4;

/** Points per packet slot (two alternating slots so packets can overlap). */
const MIST_PER_SLOT = 17;
const CORE_PER_SLOT = 1;
const SPARK_PER_SLOT = 11;
const SPLASH_PER_SLOT = 8; // 1 halo + 7 swirling embers
const SLOT_COUNT = 2;
const CHARGE_COUNT = 12; // 1 hand glow + 11 inbound motes
const POINTS_PER_SOUL =
  SLOT_COUNT * (MIST_PER_SLOT + CORE_PER_SLOT + SPARK_PER_SLOT + SPLASH_PER_SLOT) + CHARGE_COUNT; // 86

const POWER_OFF = 0.002;
const MAX_DELTA = 0.05;
const SOIL_LIFT = 0.2;

const FIRST_LAUNCH = 0.12;
const FLIGHT_SECONDS = 1.0;
const PULSE_PERIOD = 1.1;

const IVORY = new THREE.Color('#fff3d6');
const AMBER = new THREE.Color('#ffa344');

interface SoulSpec {
  readonly tint: string;
  readonly deep: string;
  /** Soil impact point offset from the grave front centre (x, z). */
  readonly impactX: number;
  readonly impactZ: number;
  /** bendA, bendB, liftA, liftB in meters (scaled by route length). */
  readonly route: readonly [number, number, number, number];
  readonly twist: number;
  readonly seed: number;
}

const SOUL_SPECS: readonly SoulSpec[] = [
  // Cyan: high sweeping arc with a left-hand corkscrew
  { tint: soulSpellColors[0], deep: '#146a8c', impactX: -0.42, impactZ: -80.6, route: [2.4, 0.9, 3.4, 1.7], twist: 1.6, seed: 0.0 },
  // Amber: low flat sweep that swings out and back, reverse twist
  { tint: soulSpellColors[1], deep: '#a8420f', impactX: 0.0, impactZ: -80.72, route: [-1.8, -2.2, 1.0, 1.2], twist: -2.2, seed: 1.7 },
  // Violet: S-curve that crosses the line between hand and grave
  { tint: soulSpellColors[2], deep: '#5f2aa8', impactX: 0.42, impactZ: -80.6, route: [2.6, -2.3, 2.2, 1.4], twist: 2.8, seed: 3.4 },
];

// Shared seeded geometry

/** Small deterministic PRNG (mulberry32). */
function createSeededRandom(seedValue: number): () => number {
  let state = seedValue >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface PointBuffers {
  readonly position: Float32Array;
  readonly seeds: Float32Array;
  readonly kinds: Float32Array;
  readonly slots: Float32Array;
  readonly lags: Float32Array;
}

/** Writes one point: random seed vec4 (angle, radius, size, tint), kind, slot, lag. */
function writePoint(
  buffers: PointBuffers,
  index: number,
  kind: number,
  slot: number,
  lag: number,
  rand: () => number,
): void {
  const s = index * 4;
  buffers.seeds[s] = rand();
  buffers.seeds[s + 1] = rand();
  buffers.seeds[s + 2] = rand();
  buffers.seeds[s + 3] = rand();
  buffers.kinds[index] = kind;
  buffers.slots[index] = slot;
  buffers.lags[index] = lag;
}

/** Builds the single geometry shared by all three souls. Positions are computed on the GPU. */
function buildSoulGeometry(): THREE.BufferGeometry {
  const buffers: PointBuffers = {
    position: new Float32Array(POINTS_PER_SOUL * 3),
    seeds: new Float32Array(POINTS_PER_SOUL * 4),
    kinds: new Float32Array(POINTS_PER_SOUL),
    slots: new Float32Array(POINTS_PER_SOUL),
    lags: new Float32Array(POINTS_PER_SOUL),
  };
  const rand = createSeededRandom(0x51ed270b);
  let cursor = 0;

  for (let slot = 0; slot < SLOT_COUNT; slot++) {
    for (let j = 0; j < MIST_PER_SLOT; j++) {
      const lag = j === 0 ? 0.02 : Math.pow(rand(), 1.25) * 0.95;
      writePoint(buffers, cursor++, KIND_MIST, slot, lag, rand);
    }
    for (let j = 0; j < CORE_PER_SLOT; j++) {
      writePoint(buffers, cursor++, KIND_CORE, slot, 0, rand);
    }
    for (let j = 0; j < SPARK_PER_SLOT; j++) {
      writePoint(buffers, cursor++, KIND_SPARK, slot, 0.08 + 0.92 * rand(), rand);
    }
    for (let j = 0; j < SPLASH_PER_SLOT; j++) {
      const lag = j === 0 ? 0 : 0.2 + 0.8 * rand(); // lag 0 marks the halo
      writePoint(buffers, cursor++, KIND_SPLASH, slot, lag, rand);
    }
  }
  for (let j = 0; j < CHARGE_COUNT; j++) {
    const lag = j === 0 ? 0 : 0.3 + 0.7 * rand(); // lag 0 marks the hand glow
    writePoint(buffers, cursor++, KIND_CHARGE, 0, lag, rand);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(buffers.position, 3));
  geometry.setAttribute('aSeed', new THREE.BufferAttribute(buffers.seeds, 4));
  geometry.setAttribute('aKind', new THREE.BufferAttribute(buffers.kinds, 1));
  geometry.setAttribute('aSlot', new THREE.BufferAttribute(buffers.slots, 1));
  geometry.setAttribute('aLag', new THREE.BufferAttribute(buffers.lags, 1));
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, -80), 80);
  return geometry;
}

// Shaders (GLSL ES 1.00 with Three built-ins)

const VERTEX_SHADER = /* glsl */ `
uniform vec3 uOrigin;
uniform vec3 uTarget;
uniform float uTime;
uniform float uPower;
uniform float uViewH;
uniform float uPixelRatio;
uniform vec4 uRoute;
uniform float uTwist;
uniform float uSoulSeed;

attribute vec4 aSeed;
attribute float aKind;
attribute float aSlot;
attribute float aLag;

varying float vShape;
varying float vAlpha;
varying vec4 vSeed;
varying vec2 vRot;

const float TAU = 6.2831853;
const float FIRST = ${FIRST_LAUNCH.toFixed(2)};
const float PERIOD = ${PULSE_PERIOD.toFixed(2)};
const float TRAVEL = ${FLIGHT_SECONDS.toFixed(2)};
const float TRAIL = 0.38;
const float SPLASH = 0.95;

// Triangle wave in cosine phase, used for angular billow.
float tri(float x) {
  return abs(fract(x / TAU) - 0.5) * 4.0 - 1.0;
}

vec3 bezier(vec3 a, vec3 b, vec3 c, vec3 d, float u) {
  float v = 1.0 - u;
  return a * v * v * v + 3.0 * b * v * v * u + 3.0 * c * v * u * u + d * u * u * u;
}

vec3 bezierTangent(vec3 a, vec3 b, vec3 c, vec3 d, float u) {
  float v = 1.0 - u;
  return 3.0 * (b - a) * v * v + 6.0 * (c - b) * v * u + 3.0 * (d - c) * u * u;
}

void main() {
  float ang = aSeed.x * TAU;
  vRot = vec2(cos(ang), sin(ang));
  vSeed = aSeed;
  vShape = 0.0;
  vAlpha = 0.0;

  // Curved route: cubic bezier from hand to soil with per-soul lateral bends
  vec3 dirV = uTarget - uOrigin;
  float dist = max(length(dirV), 0.5);
  vec3 sideV = normalize(cross(dirV, vec3(0.0, 1.0, 0.0)) + vec3(0.0001, 0.0, 0.0001));
  float rs = clamp(dist * 0.12, 0.45, 1.5);
  vec3 c1 = uOrigin + dirV * 0.28 + sideV * (uRoute.x * rs) + vec3(0.0, uRoute.z * rs, 0.0);
  vec3 c2 = uTarget - dirV * 0.30 + sideV * (uRoute.y * rs) + vec3(0.0, uRoute.w * rs, 0.0);

  // Packet timing: packet n leaves at FIRST + n * PERIOD, arrives TRAVEL later
  float tt = uTime - FIRST;
  float nCur = floor(tt / PERIOD);
  float nPk = nCur - abs(mod(nCur, 2.0) - aSlot);
  float live = step(-0.5, nPk);
  float age = tt - nPk * PERIOD;
  float p = age / TRAVEL;
  float power = clamp(uPower, 0.0, 1.0);

  vec3 pos = uOrigin;
  float size = 0.2;
  float alpha = 0.0;
  vec2 bounds = vec2(6.0, 60.0);

  if (aKind < 2.5) {
    // Packet head (core), trailing mist and spark tails along the same route
    float isCore = step(0.5, aKind) * (1.0 - step(1.5, aKind));
    float isSpark = step(1.5, aKind);
    float q = p - aLag * TRAIL * (1.0 + 0.25 * isSpark);
    float qc = clamp(q, 0.0, 1.0);

    vec3 pathP = bezier(uOrigin, c1, c2, uTarget, qc);
    vec3 dirT = normalize(bezierTangent(uOrigin, c1, c2, uTarget, qc) + vec3(0.0001));
    vec3 n1 = normalize(cross(dirT, vec3(0.0, 1.0, 0.0)) + vec3(0.0001, 0.0, 0.0001));
    vec3 n2 = cross(n1, dirT);

    // Billow radius: opens mid-flight, narrows to a point at the soil
    float env = pow(max(sin(3.14159 * qc), 0.0), 0.85);
    float narrow = 1.0 - 0.85 * smoothstep(0.7, 1.0, qc);
    float spread = (0.45 + 0.8 * aLag) * (0.4 + 0.8 * aSeed.y);
    float baseR = mix(0.42, 0.3, isSpark) * spread;
    float radius = mix(baseR, 0.04, isCore) * (0.12 + 0.88 * env) * narrow;

    // Angular corkscrew around the curve
    float phi = aSeed.x * TAU + uSoulSeed * 2.1 + qc * uTwist * TAU + uTime * (1.4 + aSeed.y * 2.2);
    vec3 off = n1 * mix(cos(phi), tri(phi), 0.55) + n2 * mix(sin(phi), tri(phi - 1.5708), 0.55) * 0.7;
    pos = pathP + off * radius;
    pos.y = max(pos.y, uTarget.y);

    // Visible only once emitted from the hand; fades only after reaching the soil
    float settle = mix(0.14, 0.05, isCore);
    float fadeIn = smoothstep(0.0, 0.06, q);
    float fadeOut = 1.0 - smoothstep(1.0, 1.0 + settle, q);
    float vis = live * fadeIn * fadeOut;
    float flick = 0.75 + 0.25 * sin(uTime * (18.0 + aSeed.w * 14.0) + aSeed.x * TAU);

    if (isCore > 0.5) {
      size = (0.14 + 0.12 * aSeed.z) * (1.0 + 0.12 * sin(uTime * 14.0 + aSeed.x * TAU));
      vShape = 1.0;
      bounds = vec2(6.0, 64.0);
      alpha = vis;
    } else if (isSpark > 0.5) {
      size = (0.05 + 0.07 * aSeed.z) * (1.0 - 0.35 * aLag);
      vShape = 2.0;
      bounds = vec2(2.5, 26.0);
      alpha = vis * flick;
    } else {
      size = (0.6 + 0.5 * aSeed.z) * mix(1.0, 0.72, smoothstep(0.8, 1.1, q));
      vShape = 0.0;
      bounds = vec2(10.0, 210.0);
      alpha = vis * 0.8 * mix(1.0, 0.6, aLag);
    }
  } else if (aKind < 3.5) {
    // Contact splash: halo plus swirling embers after the packet lands
    float s = age - TRAVEL;
    float sc = clamp(s / SPLASH, 0.0, 1.0);
    float hit = live * step(0.0, s) * (1.0 - step(SPLASH, s));
    if (aLag < 0.01) {
      pos = uTarget + vec3(0.0, 0.14, 0.0);
      size = mix(0.45, 1.0, 1.0 - pow(1.0 - sc, 2.0));
      vShape = 0.0;
      bounds = vec2(14.0, 240.0);
      alpha = hit * smoothstep(0.0, 0.05, sc) * pow(1.0 - sc, 1.6) * 0.9;
    } else {
      float dirSign = aSeed.w > 0.5 ? 1.0 : -1.0;
      float swirl = aSeed.x * TAU + sc * (3.5 + aSeed.y * 3.5) * dirSign + uSoulSeed;
      float reach = (0.12 + 0.5 * aSeed.y) * (1.0 - pow(1.0 - min(sc * 1.6, 1.0), 2.0));
      float lift = sin(min(sc * 1.3, 1.0) * 3.14159) * (0.18 + 0.35 * aSeed.z);
      pos = uTarget + vec3(cos(swirl) * reach, 0.04 + lift, sin(swirl) * reach * 0.7);
      size = 0.05 + 0.07 * aSeed.z;
      vShape = 2.0;
      bounds = vec2(2.5, 26.0);
      alpha = hit * smoothstep(0.0, 0.05, sc) * (1.0 - smoothstep(0.55, 1.0, sc));
    }
  } else {
    // Hand charge: present from the first frame, pulses at each release
    float ramp = clamp(uTime * 9.0 + 0.35, 0.0, 1.0);
    float pulse = exp(-9.0 * fract((uTime - FIRST) / PERIOD));
    if (aLag < 0.01) {
      pos = uOrigin;
      size = 0.5 + 0.35 * pulse;
      vShape = 0.0;
      bounds = vec2(10.0, 150.0);
      alpha = ramp * (0.45 + 0.4 * pulse);
    } else {
      float ph = fract(uTime / PERIOD + aSeed.w);
      float r = 0.62 * pow(1.0 - ph, 1.3) * (0.5 + aSeed.y * 0.7);
      float a2 = aSeed.x * TAU + ph * 5.5 + uSoulSeed;
      pos = uOrigin + vec3(cos(a2) * r, sin(a2 * 0.7 + aSeed.z * 3.0) * r * 0.7, sin(a2) * r);
      size = 0.12 + 0.1 * aSeed.z;
      vShape = 1.0;
      bounds = vec2(5.0, 40.0);
      alpha = ramp * smoothstep(0.0, 0.12, ph) * (1.0 - smoothstep(0.8, 1.0, ph)) * (0.6 + 0.5 * pulse);
    }
  }

  alpha *= power;
  vAlpha = alpha;

  vec4 mv = modelViewMatrix * vec4(pos, 1.0);
  if (alpha < 0.002 || mv.z > -0.1) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    gl_PointSize = 0.0;
    return;
  }
  gl_Position = projectionMatrix * mv;

  // World size to pixels from physical viewport height and projection scale
  float px = size * uViewH * 0.5 * projectionMatrix[1][1] / (-mv.z);
  gl_PointSize = clamp(px, bounds.x * uPixelRatio, bounds.y * uPixelRatio);
}
`;

const FRAGMENT_SHADER = /* glsl */ `
uniform sampler2D uMap;
uniform vec3 uTint;
uniform vec3 uDeep;
uniform vec3 uWarm;
uniform vec3 uPale;
uniform vec3 uIvory;

varying float vShape;
varying float vAlpha;
varying vec4 vSeed;
varying vec2 vRot;

void main() {
  vec2 pc = gl_PointCoord - vec2(0.5);
  vec2 uv = vec2(pc.x * vRot.x - pc.y * vRot.y, pc.x * vRot.y + pc.y * vRot.x) + vec2(0.5);
  vec4 texel = texture2D(uMap, uv);

  float r2 = dot(pc, pc) * 4.0;
  float edge = 1.0 - smoothstep(0.45, 1.0, r2);
  float soft = exp(-r2 * 3.0);

  // Cloud samples are weak (alpha ~0.06-0.4), so boost then shape with a soft core
  float cloud = texel.a * (0.35 + 0.65 * texel.r);
  float mistShape = clamp(cloud * 2.6, 0.0, 1.0) * edge * (0.35 + 0.65 * soft);

  // Mist: deep colored rim, brighter tinted interior
  float body = smoothstep(0.1, 0.8, mistShape);
  vec3 mistCol = mix(uDeep, uTint, body * 0.8);
  float mistA = mistShape * 0.55;

  // Mote: near-ivory center nestled in tinted glow and deep plume
  float core = exp(-r2 * 30.0);
  float glow = exp(-r2 * 6.0);
  vec3 moteCol = uDeep * mistShape * 0.9 + uTint * glow * 0.85 + uIvory * core * 0.8;
  float moteA = clamp(glow * 0.8 + mistShape * 0.45, 0.0, 1.0);

  // Spark: warm to pale, tight with a faint halo
  float spk = exp(-r2 * 20.0);
  float sg = exp(-r2 * 5.0);
  vec3 sparkCol = mix(uWarm, uPale, vSeed.w) * (spk + 0.4 * sg);
  float sparkA = clamp(spk + sg * 0.35, 0.0, 1.0);

  float isMist = 1.0 - step(0.5, vShape);
  float isMote = step(0.5, vShape) * (1.0 - step(1.5, vShape));
  float isSpark = step(1.5, vShape);

  vec3 rgb = mistCol * isMist + moteCol * isMote + sparkCol * isSpark;
  float a = (mistA * isMist + moteA * isMote + sparkA * isSpark) * vAlpha;
  if (a < 0.004) discard;

  gl_FragColor = vec4(min(rgb, vec3(1.0)), min(a, 1.0));
  #include <colorspace_fragment>
}
`;

// Per-soul material and rig

interface SoulRig {
  readonly points: THREE.Points;
  readonly material: THREE.ShaderMaterial;
  readonly uniforms: ReturnType<typeof createSoulUniforms>;
  /** Seconds since this cast started (0 while power is off). */
  time: number;
  castArmed: boolean;
}

interface SoulMagicRig {
  readonly group: THREE.Group;
  readonly geometry: THREE.BufferGeometry;
  readonly map: THREE.Texture;
  readonly souls: SoulRig[];
}

function createSoulUniforms(spec: SoulSpec, map: THREE.Texture, soilY: number, origin: THREE.Vector3) {
  const tint = new THREE.Color(spec.tint);
  return {
    uMap: { value: map },
    uTime: { value: 0 },
    uPower: { value: 0 },
    uViewH: { value: 1080 },
    uPixelRatio: { value: 1 },
    uOrigin: { value: origin.clone() },
    uTarget: { value: new THREE.Vector3(spec.impactX, soilY, spec.impactZ) },
    uRoute: { value: new THREE.Vector4(spec.route[0], spec.route[1], spec.route[2], spec.route[3]) },
    uTwist: { value: spec.twist },
    uSoulSeed: { value: spec.seed },
    uTint: { value: tint },
    uDeep: { value: new THREE.Color(spec.deep) },
    uWarm: { value: tint.clone().lerp(AMBER, 0.55) },
    uPale: { value: tint.clone().lerp(IVORY, 0.7) },
    uIvory: { value: IVORY.clone() },
  };
}

function createSoulMagicRig(): SoulMagicRig {
  const geometry = buildSoulGeometry();
  const map = createFogTexture(90, 64);
  const soilY = groundHeight(0, -83) + SOIL_LIFT;
  const group = new THREE.Group();
  group.name = 'SoulMagic';
  const souls: SoulRig[] = [];

  for (let i = 0; i < SOUL_SPECS.length; i++) {
    const spec = SOUL_SPECS[i];
    if (!spec) continue;
    const uniforms = createSoulUniforms(spec, map, soilY, soulSpellOrigins[i]);
    const material = new THREE.ShaderMaterial({
      uniforms,
      vertexShader: VERTEX_SHADER,
      fragmentShader: FRAGMENT_SHADER,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthTest: true,
      depthWrite: false,
      toneMapped: false,
    });
    const points = new THREE.Points(geometry, material);
    points.name = `SoulMagic-${i}`;
    points.frustumCulled = false;
    points.renderOrder = 12;
    points.visible = false;
    group.add(points);
    souls.push({ points, material, uniforms, time: 0, castArmed: false });
  }
  return { group, geometry, map, souls };
}

function disposeSoulMagicRig(rig: SoulMagicRig): void {
  for (let i = 0; i < rig.souls.length; i++) {
    const soul = rig.souls[i];
    if (soul) soul.material.dispose();
  }

  rig.geometry.dispose();
  rig.map.dispose();
}

export function SoulMagic() {
  const rig = useMemo(createSoulMagicRig, []);

  useEffect(() => {
    // Re-entering a tab mid-cast should resume silently.
    function onVisibilityChange() {
      if (document.hidden) rig.souls.forEach(soul => { soul.castArmed = false; });
    }
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      soulImpactStrength.fill(0);
      disposeSoulMagicRig(rig);
    };
  }, [rig]);

  useFrame((state, delta) => {
    if (document.hidden) return;
    const dt = Math.min(delta, MAX_DELTA);
    const viewH = state.size.height * state.gl.getPixelRatio();
    const pixelRatio = state.gl.getPixelRatio();

    for (let i = 0; i < rig.souls.length; i++) {
      const soul = rig.souls[i];
      if (!soul) continue;

      const power = ritualPower(
        i,
        seq.exploration.storyProgress,
        seq.ending.progress,
        seq.ending.outcome,
        seq.ending.started,
      );

      if (power < 0.02) soul.castArmed = true;
      if (soul.castArmed && power >= 0.14) {
        playSoulCast(i);
        soul.castArmed = false;
      }

      // Power off: hide and restart the cast clock.
      if (power < POWER_OFF) {
        soul.time = 0;
        soulImpactStrength[i] = 0;
        soul.points.visible = false;
        continue;
      }

      soul.time += dt;
      const sinceArrival = soul.time - FIRST_LAUNCH - FLIGHT_SECONDS;
      const phase = sinceArrival % PULSE_PERIOD;
      soulImpactStrength[i] = sinceArrival < 0 ? 0 : power * (1 - Math.exp(-phase * 30)) * Math.exp(-phase * 4.5);
      const u = soul.uniforms;
      const origin = soulSpellOrigins[i];
      u.uOrigin.value.copy(origin);
      u.uTime.value = soul.time;
      u.uPower.value = power;
      u.uViewH.value = viewH;
      u.uPixelRatio.value = pixelRatio;
      soul.points.visible = true;
    }
  });

  return <primitive object={rig.group} />;
}
