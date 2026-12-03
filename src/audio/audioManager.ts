import gsap from 'gsap'

export type AudioStatus = 'locked' | 'on' | 'muted' | 'retry'

const AMBIENT_VOLUME = 0.34
const CREAK_VOLUME = 0.48
const MUTE_KEY = 'graveyard:audio-muted'
const SOUL_SCALE = [0, 3, 7]
const listeners = new Set<() => void>()

function isMuted() {
  try { return localStorage.getItem(MUTE_KEY) === '1' } catch { return false }
}

let mounted = false
let status: AudioStatus = isMuted() ? 'muted' : 'locked'
let ambience: HTMLAudioElement | null = null
let creak: HTMLAudioElement | null = null
let effectContext: AudioContext | null = null
let effectMaster: GainNode | null = null
let ambienceGeneration = 0
let pending = false
let ending = false
let bedLevel = 1
let gateGeneration = 0
let gateStart: number | null = null
let gateSeconds = 3

export const getAudioStatus = () => status
export function subscribeAudio(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
function setStatus(next: AudioStatus) {
  if (status === next) return
  status = next
  listeners.forEach(listener => listener())
}
const active = () => mounted && !document.hidden && status !== 'muted'

function ensureMedia() {
  if (ambience) return
  ambience = new Audio('/sounds/ambient-graveyard.mp3')
  ambience.loop = true
  ambience.volume = 0
  creak = new Audio('/sounds/gate-creak.mp3')
  creak.preload = 'metadata'
  creak.volume = 0
}

function ensureEffects(): boolean | Promise<boolean> {
  if (!active()) return false
  try {
    if (!effectContext) {
      const Audio = window.AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      if (!Audio) return false
      effectContext = new Audio()
      effectMaster = effectContext.createGain()
      effectMaster.gain.value = 0.55
      effectMaster.connect(effectContext.destination)
    }
    const ctx = effectContext
    if (ctx.state !== 'running') return ctx.resume().then(() => ctx.state === 'running', () => false)
    return true
  } catch {
    // Browsers without synthesis still play the recorded atmosphere.
    return false
  }
}

function silence() {
  ++ambienceGeneration
  pending = false
  ++gateGeneration
  gateStart = null
  for (const media of [ambience, creak]) {
    if (!media) continue
    gsap.killTweensOf(media)
    media.pause()
    media.volume = 0
  }
  if (effectContext) {
    effectMaster?.disconnect()
    if (effectContext.state !== 'closed') void effectContext.close().catch(() => {})
    effectContext = null
    effectMaster = null
  }
}

/** Leaving the tab silences immediately. Returning resumes just the previously enabled bed. */
export function mountIntroAudio() {
  mounted = true
  ending = false
  bedLevel = 1
  setStatus(isMuted() ? 'muted' : 'locked')
  const restore = () => {
    if (!active() || status !== 'on') return
    ensureEffects()
    if (!ending) startAmbience()
  }
  const visibility = () => { if (document.hidden) silence(); else restore() }
  document.addEventListener('visibilitychange', visibility)
  window.addEventListener('pagehide', silence)
  window.addEventListener('pageshow', restore)
  return () => {
    document.removeEventListener('visibilitychange', visibility)
    window.removeEventListener('pagehide', silence)
    window.removeEventListener('pageshow', restore)
    mounted = false
    silence()
    for (const media of [ambience, creak]) {
      if (!media) continue
      media.removeAttribute('src')
      media.load()
    }
    ambience = null
    creak = null
    setStatus(isMuted() ? 'muted' : 'locked')
  }
}

function startAmbience() {
  const media = ambience
  if (!media || pending || !active() || ending) return
  const generation = ++ambienceGeneration
  pending = true
  void media.play().then(() => {
    if (generation !== ambienceGeneration || !active()) return
    pending = false
    setStatus('on')
    if (!ending) gsap.to(media, { volume: AMBIENT_VOLUME * bedLevel, duration: 2, overwrite: true })
    if (gateStart !== null) startCreak()
  }).catch(() => {
    if (generation !== ambienceGeneration) return
    pending = false
    setStatus('retry')
  })
}

export function unlockAudio(explicit = false) {
  if (!active() || (status === 'retry' && !explicit)) return
  if (pending) return
  ensureMedia()
  if (status === 'retry' && ambience?.error) ambience.load()
  const effectsReady = ensureEffects()
  if (status === 'on') return
  if (ending) {
    pending = true
    const generation = ++ambienceGeneration
    void Promise.resolve(effectsReady).then(running => {
      if (generation !== ambienceGeneration || !active()) return
      pending = false
      setStatus(running ? 'on' : 'retry')
    })
    return
  }
  // Issue play inside the original gesture even when synthesis resumes later.
  startAmbience()
}

export function toggleAudio() {
  if (!mounted || document.hidden) return
  const mute = status === 'on' || pending
  try { localStorage.setItem(MUTE_KEY, mute ? '1' : '0') } catch { /* Storage may be disabled. */ }
  if (mute) {
    setStatus('muted')
    silence()
  } else {
    setStatus('locked')
    unlockAudio(true)
  }
}

export function getCreakDuration(fallback = 8) {
  const seconds = creak?.duration
  return seconds && Number.isFinite(seconds) ? seconds : fallback
}

export function playGateCreak(seconds = 3) {
  if (!active()) return
  gateStart = performance.now()
  gateSeconds = seconds
  if (status === 'on') startCreak()
}

function startCreak() {
  const media = creak
  if (!media || gateStart === null) return
  const elapsed = (performance.now() - gateStart) / 1000
  const endTime = gateStart + gateSeconds * 1000
  gateStart = null
  if (elapsed >= gateSeconds || !active()) return
  const generation = ++gateGeneration
  gsap.killTweensOf(media)
  media.currentTime = elapsed
  media.volume = 0
  void media.play().then(() => {
    if (generation !== gateGeneration || !active()) return
    const remaining = Math.max(0, (endTime - performance.now()) / 1000)
    if (!remaining) { media.pause(); return }
    const fade = Math.min(0.45, remaining)
    media.volume = CREAK_VOLUME
    gsap.to(media, { volume: 0, delay: remaining - fade, duration: fade,
      onComplete: () => { if (generation === gateGeneration) media.pause() } })
  }).catch(() => {})
}

export function stopGateCreak(fadeSeconds = 0.4) {
  gateStart = null
  const generation = ++gateGeneration
  const media = creak
  if (!media) return
  gsap.killTweensOf(media)
  if (!media.paused) gsap.to(media, { volume: 0, duration: fadeSeconds,
    onComplete: () => { if (generation === gateGeneration) media.pause() } })
}

export function swellAmbience(level: number) {
  if (Math.abs(level - bedLevel) < 0.025) return
  bedLevel = level
  if (active() && status === 'on' && ambience && !ending) {
    gsap.to(ambience, { volume: AMBIENT_VOLUME * level, duration: 1.6, overwrite: true })
  }
}

export function fadeAmbience(duration = 12) {
  ending = true
  const media = ambience
  if (!media || !active()) return
  gsap.to(media, { volume: 0, duration, overwrite: true, onComplete: () => media.pause() })
}

/** A quiet, short low-tone shimmer when a grave inscription is discovered. */
export function playGraveDiscovery() {
  if (status !== 'on') return
  ensureEffects()
  if (!effectContext || !effectMaster || effectContext.state !== 'running') return
  const now = effectContext.currentTime
  const voice = (frequency: number, level: number) => {
    const osc = effectContext!.createOscillator()
    const gain = effectContext!.createGain()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(frequency, now)
    osc.frequency.exponentialRampToValueAtTime(frequency * 0.82, now + 1.15)
    gain.gain.setValueAtTime(0.0001, now)
    gain.gain.exponentialRampToValueAtTime(level, now + 0.16)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 1.35)
    osc.connect(gain)
    gain.connect(effectMaster!)
    osc.start(now)
    osc.stop(now + 1.4)
  }
  voice(74, 0.022)
  voice(111, 0.008)
}

/** Low, restrained pressure tone for the central grave's discovery beat. */
export function playMainGraveRumble() {
  if (status !== 'on') return
  ensureEffects()
  if (!effectContext || !effectMaster || effectContext.state !== 'running') return
  const now = effectContext.currentTime
  const osc = effectContext.createOscillator()
  const sub = effectContext.createOscillator()
  const filter = effectContext.createBiquadFilter()
  const gain = effectContext.createGain()
  osc.type = 'sine'
  sub.type = 'sine'
  osc.frequency.setValueAtTime(52, now)
  osc.frequency.exponentialRampToValueAtTime(43, now + 3.6)
  sub.frequency.setValueAtTime(26, now)
  sub.frequency.exponentialRampToValueAtTime(22, now + 3.6)
  filter.type = 'lowpass'
  filter.frequency.setValueAtTime(115, now)
  filter.Q.value = 0.8
  gain.gain.setValueAtTime(0.0001, now)
  gain.gain.exponentialRampToValueAtTime(0.038, now + 0.5)
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 4.1)
  osc.connect(filter); sub.connect(filter); filter.connect(gain); gain.connect(effectMaster)
  osc.start(now); sub.start(now)
  osc.stop(now + 4.2); sub.stop(now + 4.2)
}

/** A sparse synthesized feline cry, filtered and kept distant in the mix. */
export function playDistantCat() {
  if (status !== 'on') return
  ensureEffects()
  if (!effectContext || !effectMaster || effectContext.state !== 'running') return

  const now = effectContext.currentTime
  const pitch = 0.88 + Math.random() * 0.25
  const oscillator = effectContext.createOscillator()
  const formant = effectContext.createBiquadFilter()
  const envelope = effectContext.createGain()
  oscillator.type = 'sawtooth'
  oscillator.frequency.setValueAtTime(510 * pitch, now)
  oscillator.frequency.exponentialRampToValueAtTime(720 * pitch, now + 0.36)
  oscillator.frequency.exponentialRampToValueAtTime(390 * pitch, now + 1.38)
  formant.type = 'bandpass'
  formant.Q.value = 2.2
  formant.frequency.setValueAtTime(920, now)
  formant.frequency.exponentialRampToValueAtTime(640, now + 1.25)
  envelope.gain.setValueAtTime(0.0001, now)
  envelope.gain.exponentialRampToValueAtTime(0.026, now + 0.12)
  envelope.gain.setValueAtTime(0.017, now + 0.52)
  envelope.gain.exponentialRampToValueAtTime(0.0001, now + 1.52)
  oscillator.connect(formant)
  formant.connect(envelope)
  envelope.connect(effectMaster)
  oscillator.start(now)
  oscillator.stop(now + 1.56)
}

/** Restrained spectral fifth; pitch depends on the soul index. */
export function playSoulCast(index: number) {
  if (status !== 'on' || !active()) return
  ensureEffects()
  const ctx = effectContext
  const master = effectMaster
  if (!ctx || !master || ctx.state !== 'running') return
  const root = 196 * Math.pow(2, (SOUL_SCALE[index] ?? 0) / 12)
  const t = ctx.currentTime
  const voice = (type: OscillatorType, freq: number, level: number) => {
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = type
    osc.frequency.value = freq
    gain.gain.setValueAtTime(0.0001, t)
    gain.gain.exponentialRampToValueAtTime(level, t + 0.7)
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 1.4)
    osc.connect(gain)
    gain.connect(master)
    osc.onended = () => {
      osc.disconnect()
      gain.disconnect()
    }
    osc.start(t)
    osc.stop(t + 1.45)
  }
  voice('sine', root, 0.02)
  voice('triangle', root * 1.5, 0.009)
}
