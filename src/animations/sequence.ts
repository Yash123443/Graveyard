import gsap from 'gsap'
import { advanceStoryProgress } from './soulChoreography'
import { fadeAmbience, getCreakDuration, playGateCreak, stopGateCreak, swellAmbience } from '../audio/audioManager'
import { getRepairResult, isVerifiedRepair, RepairResult } from '../integrations/repairResult'

export const clamp01 = (v: number) => Math.min(1, Math.max(0, v))
export const smoothstep = (a: number, b: number, v: number) => {
  const t = clamp01((v - a) / (b - a))
  return t * t * (3 - 2 * t)
}
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t

/**
 * Single mutable store shared by the 3D scene and the DOM overlay.
 * It is deliberately NOT React state: values change every frame and are
 * read inside useFrame / requestAnimationFrame, so nothing re-renders.
 */
const createSequence = () => ({
  /** Scene 1 — each element fades up out of darkness in its own time. */
  reveal: { veil: 1, light: 0, moon: 0, clouds: 0, trees: 0, fog: 0, gate: 0, stars: 0 },
  introDone: false,
  guided: false,
  guidedWalk: { waypoint: 0, reading: 0, atFinalStop: false },
  /** Scene 2 — user scroll intent (target) and its GSAP-smoothed value. */
  scrollTarget: 0,
  scroll: 0,
  /** 0 closed → 1 fully open. Driven by a timed tween, synced to the creak. */
  gateOpen: 0,
  /** Camera progress actually applied (scroll limited by the gate). */
  cam: 0,
  /** Bat flocks launched so far (bats subscribe via this counter). */
  flock: { id: 0, a: false, b: false },
  halloween: { ghostsSeen: [false, false, false], gateBurst: false },
  pointer: { x: 0, y: 0 },
  roam: {
    x: 0, z: 0, yaw: 0, pitch: 0,
    targetX: 0, targetZ: 0, targetYaw: 0, targetPitch: 0,
    velocityX: 0, velocityZ: 0, entryBlend: 0, initialized: false,
    input: { forward: false, back: false, left: false, right: false, turnLeft: false, turnRight: false },
  },
  exploration: { nearGrave: -1, graveFocus: 0, nearMain: 0, readingSeconds: 0, entered: false, storyProgress: 0, storyStarted: false, obstacles: [] as { x: number; z: number; radius: number }[] },
  ending: {
    started: false,
    outcome: 'pending' as 'pending' | 'invitation' | 'success' | 'failure',
    progress: 0,
    gather: 0,
    cameraBack: 0,
    fogFade: 0,
    moonFade: 0,
  },
})
export const seq = createSequence()

if (import.meta.env.DEV) (window as unknown as { __seq: typeof seq; __gsap: typeof gsap }).__seq = seq
if (import.meta.env.DEV) (window as unknown as { __gsap: typeof gsap }).__gsap = gsap

let introTimeline: gsap.core.Timeline | null = null
let gateTween: gsap.core.Tween | null = null
let gateState: 'closed' | 'opening' | 'open' | 'closing' = 'closed'
let endingTimeline: gsap.core.Timeline | null = null
const introListeners = new Set<() => void>()
export const onIntroEvent = (fn: () => void) => {
  introListeners.add(fn)
  return () => introListeners.delete(fn)
}

function playEnding(result: RepairResult | null) {
  if (!seq.ending.started || (seq.ending.outcome !== 'pending' && !(result && seq.ending.outcome === 'invitation'))) return
  const success = isVerifiedRepair(result)
  seq.ending.outcome = result ? (success ? 'success' : 'failure') : 'invitation'
  endingTimeline?.kill()
  const e = seq.ending
  if (!result) {
    // Leave enough time for the three seals to land before opening the case file.
    endingTimeline = gsap.timeline()
      .to(e, { gather: .7, duration: 1.25, ease: 'sine.out' })
      .to(e, { progress: 1, duration: 1.4, ease: 'sine.inOut' }, 1.05)
    fadeAmbience(2.8)
    return
  }
  Object.assign(e, { progress: 0, gather: 0, cameraBack: 0, moonFade: 0, fogFade: 0 })
  fadeAmbience(14)
  endingTimeline = gsap.timeline()
  if (success) {
    // Three agents gather, release their colors in turn, and fuse into the grave.
    endingTimeline.to(e, { gather: 1, duration: 3.8, ease: 'power2.inOut' }, 0)
    endingTimeline.to(e, { progress: 0.22, duration: 3, ease: 'sine.inOut' }, 1)
    endingTimeline.to(e, { progress: 0.42, duration: 3.6, ease: 'power1.inOut' }, 3.2)
    endingTimeline.to(e, { progress: 0.58, duration: 2.6, ease: 'power2.inOut' }, 6.6)
    endingTimeline.to(e, { progress: 0.72, duration: 2.6, ease: 'power2.inOut' }, 9.2)
    endingTimeline.to(e, { progress: 0.86, duration: 2.8, ease: 'power3.in' }, 11.8)
    endingTimeline.to(e, { progress: 1, duration: 2.8, ease: 'power1.inOut' }, 14.6)
  } else {
    // Failure is quiet and explicit: no shaking, opening, or resurrection light.
    endingTimeline.to(e, { gather: 0.5, duration: 2.2, ease: 'power2.inOut' }, 0)
    endingTimeline.to(e, { progress: 0.24, duration: 4.2, ease: 'sine.inOut' }, 0)
    endingTimeline.to(e, { progress: 0.62, duration: 6, ease: 'sine.inOut' }, 4.2)
    endingTimeline.to(e, { progress: 1, duration: 7, ease: 'power1.inOut' }, 10.2)
  }
  endingTimeline.to(e, { cameraBack: 1, duration: 13, ease: 'sine.inOut' }, success ? 22 : 7)
  endingTimeline.to(e, { fogFade: 1, duration: 5, ease: 'sine.inOut' }, success ? 13 : 8)
  endingTimeline.to(e, { moonFade: 1, duration: 7, ease: 'sine.inOut' }, success ? 17 : 13)
}

function beginEnding() {
  if (seq.ending.started) return
  seq.ending.started = true
  seq.ending.outcome = 'pending'
  playEnding(getRepairResult())
}

if (typeof window !== 'undefined') {
  window.addEventListener('graveyard:repair-result-accepted', () => {
    playEnding(getRepairResult())
  })
}

/** Each visit starts at the gate. Stop only this tour's timelines and scroll target. */
export function resetExperience() {
  if (introTimeline) gsap.killTweensOf(introTimeline)
  introTimeline?.kill()
  gateTween?.kill()
  endingTimeline?.kill()
  gsap.killTweensOf(seq)
  introTimeline = null
  gateTween = null
  endingTimeline = null
  gateState = 'closed'
  Object.assign(seq, createSequence())
}

/* ------------------------------------------------------------------ */
/*  SCENE 1 — out of the darkness                                      */
/* ------------------------------------------------------------------ */

export function playIntro(dom: { title: HTMLElement | null; tagline: HTMLElement | null; supporting: HTMLElement | null; cue: HTMLElement | null; chrome: HTMLElement | null }) {
  const r = seq.reveal
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  const tl = gsap.timeline({ defaults: { ease: 'sine.inOut' } })
  introTimeline = tl

  // 0. almost total darkness — the veil lifts only a little
  tl.to(r, { veil: 0.68, duration: 0.85 }, 0)
  // 1. the gigantic moon surfaces first
  tl.to(r, { moon: 1, stars: 1, duration: 2.8, ease: 'power2.inOut' }, .15)
  // 2. clouds drift into the moonlight
  tl.to(r, { clouds: 1, duration: 3.1, ease: 'power1.inOut' }, .5)
  // moonlight begins to touch the world
  tl.to(r, { light: 1, duration: 3.6, ease: 'power1.inOut' }, .7)
  // 3. dead trees emerge as silhouettes
  tl.to(r, { trees: 1, duration: 2.8, ease: 'power1.inOut' }, 1.15)
  // 4. fog crawls across the ground
  tl.to(r, { fog: 1, duration: 3.2, ease: 'power1.inOut' }, 1.45)
  // 5. the rusted iron gate takes shape
  tl.to(r, { gate: 1, duration: 2.7, ease: 'power2.inOut' }, 1.8)
  tl.to(r, { veil: 0, duration: 3.2, ease: 'power1.inOut' }, .85)

  // typography
  if (dom.chrome) tl.fromTo(dom.chrome, { opacity: 0 }, { opacity: 1, duration: 1.2 }, 1)
  if (dom.title) {
    tl.fromTo(
      dom.title,
      { opacity: 0, letterSpacing: '0.42em' },
      { opacity: 1, letterSpacing: '0.34em', duration: 1.6, ease: 'power3.out' },
      .75,
    )
  }
  if (dom.tagline) tl.fromTo(dom.tagline, { opacity: 0, y: 8 }, { opacity: 1, y: 0, duration: 1.1 }, 1.45)
  if (dom.supporting) tl.fromTo(dom.supporting, { opacity: 0, y: 6 }, { opacity: 1, y: 0, duration: 1 }, 1.8)
  if (dom.cue) tl.fromTo(dom.cue, { opacity: 0 }, { opacity: 1, duration: .8 }, 2.25)
  tl.call(() => {
    seq.introDone = true
    introListeners.forEach(fn => fn())
    if (seq.scrollTarget > 0) glideScroll()
  }, [], 3.05)
  tl.timeScale(1.35)
  if (reduced) tl.progress(1)
  return tl
}

/** If the visitor scrolls impatiently during the intro, fast-forward it. */
export function hurryIntro() {
  if (introTimeline && !seq.introDone) {
    gsap.to(introTimeline, { timeScale: 4.5, duration: 0.6, overwrite: true })
  }
}

/* ------------------------------------------------------------------ */
/*  SCENE 2 — scroll driven journey                                    */
/* ------------------------------------------------------------------ */

const GATE_TRIGGER = 0.1
const GATE_RESET = 0.03
const FLOCK_A = 0.16
const FLOCK_B = 0.5

function openGate() {
  if (gateState === 'opening' || gateState === 'open') return
  gateState = 'opening'
  gateTween?.kill()
  const duration = Math.min(3.6, Math.max(2.8, getCreakDuration(3)))
  playGateCreak(duration)
  gateTween = gsap.to(seq, {
    gateOpen: 1,
    duration,
    ease: 'power1.inOut',
    onComplete: () => {
      gateState = 'open'
    },
  })
}

function closeGate() {
  if (gateState === 'closed' || gateState === 'closing') return
  gateState = 'closing'
  gateTween?.kill()
  stopGateCreak()
  gateTween = gsap.to(seq, {
    gateOpen: 0,
    duration: 4,
    ease: 'power2.inOut',
    onComplete: () => {
      gateState = 'closed'
    },
  })
}

function onScrollUpdate() {
  const s = seq.scroll
  if (s > GATE_TRIGGER) openGate()
  else if (s < GATE_RESET) closeGate()

  if (s > FLOCK_A && !seq.flock.a) {
    seq.flock.a = true
    seq.flock.id += 1
  }
  if (s > FLOCK_B && !seq.flock.b) {
    seq.flock.b = true
    seq.flock.id += 1
  }
  if (s < GATE_RESET) {
    seq.flock.a = false
    seq.flock.b = false
  }
  swellAmbience(0.85 + 0.15 * smoothstep(0.6, 1, s))
}

export function nudgeScroll(delta: number) {
  // The opening rail ends at the cemetery threshold. Once inside, input is
  // movement and never a shortcut to the final chapter.
  seq.scrollTarget = Math.min(0.54, clamp01(seq.scrollTarget + delta))
  if (!seq.introDone) {
    hurryIntro()
    return
  }
  glideScroll()
}

function glideScroll() {
  gsap.to(seq, {
    scroll: seq.scrollTarget,
    duration: 2.1,
    ease: 'power3.out',
    overwrite: 'auto',
    onUpdate: onScrollUpdate,
  })
}

export function startFinalGraveStory() {
  const exploration = seq.exploration
  if (exploration.storyStarted) return
  exploration.storyStarted = true
  Object.keys(seq.roam.input).forEach(key => { seq.roam.input[key as keyof typeof seq.roam.input] = false })
  seq.roam.velocityX = seq.roam.velocityZ = 0
}

/** The render clock owns both characters and captions; stalled/hidden frames cannot skip dialogue. */
export function advanceFinalGraveStory(delta: number) {
  if (!seq.exploration.storyStarted || seq.ending.started) return
  seq.exploration.storyProgress = advanceStoryProgress(seq.exploration.storyProgress, delta)
  if (seq.exploration.storyProgress >= 1) beginEnding()
}

export function startGuidedTour() {
  introTimeline?.progress(1)
  seq.guidedWalk = { waypoint: 0, reading: 0, atFinalStop: false }
  seq.guided = true
  nudgeScroll(1)
}

export function skipToEnding() {
  if (!seq.exploration.storyStarted || seq.ending.started) return
  seq.exploration.storyProgress = 1
  beginEnding()
}

export function moveRoam(dx: number, dz: number) {
  seq.guided = false
  if (seq.exploration.storyStarted) return
  const r = seq.roam
  const yaw = r.targetYaw
  // Touch controls add a short impulse in the same camera-relative basis as WASD.
  r.velocityX += dx * Math.cos(yaw) + dz * Math.sin(yaw)
  r.velocityZ += -dx * Math.sin(yaw) - dz * Math.cos(yaw)
}

export function turnRoam(yaw: number, pitch = 0) {
  seq.guided = false
  if (seq.exploration.storyStarted) return
  seq.roam.targetYaw += yaw
  seq.roam.targetPitch = Math.max(-1.15, Math.min(1.15, seq.roam.targetPitch + pitch))
}

/** Camera progress can never outrun the gate: it waits for the leaves to swing clear. */
export function cameraLimit() {
  return 0.52 + 0.48 * smoothstep(0.3, 0.82, seq.gateOpen)
}
