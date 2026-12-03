import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useRef } from 'react'

const PIXEL_BUDGET = 1_300_000
const SHADOW_INTERVAL = 1 / 12

function maxPixelRatio(width: number, height: number) {
  return Math.min(window.devicePixelRatio || 1, 1.25, Math.sqrt(PIXEL_BUDGET / Math.max(1, width * height)))
}

/** Keep the camera fluid; slower GPUs spend fewer pixels and fewer passes on shadow maps. */
export function AdaptiveRendering() {
  const get = useThree(state => state.get)
  const surface = useThree(state => state.size)
  const sample = useRef({ elapsed: 0, frames: 0, warmup: 1, fastWindows: 0, shadow: 0 })

  useEffect(() => {
    const state = get()
    const ceiling = maxPixelRatio(surface.width, surface.height)
    if (state.viewport.dpr > ceiling) state.setDpr(ceiling)
  }, [get, surface.width, surface.height])

  useEffect(() => {
    const state = get()
    const originalLoop = state.frameloop
    const shadowMap = state.gl.shadowMap
    const autoUpdate = shadowMap.autoUpdate
    shadowMap.autoUpdate = false
    shadowMap.needsUpdate = true

    // R3F resets its clock on setFrameloop; keep timed discoveries on their existing timeline.
    const setLoop = (loop: typeof originalLoop) => {
      const current = get()
      if (current.frameloop === loop) return
      const elapsed = current.clock.elapsedTime
      current.setFrameloop(loop)
      current.clock.elapsedTime = elapsed
    }
    const visibility = () => {
      setLoop(document.hidden ? 'never' : originalLoop)
      Object.assign(sample.current, { elapsed: 0, frames: 0, warmup: 1, fastWindows: 0, shadow: 0 })
      shadowMap.needsUpdate = true
    }
    document.addEventListener('visibilitychange', visibility)
    visibility()
    return () => {
      document.removeEventListener('visibilitychange', visibility)
      setLoop(originalLoop)
      shadowMap.autoUpdate = autoUpdate
      shadowMap.needsUpdate = true
    }
  }, [get])

  useFrame((state, delta) => {
    if (document.hidden || delta <= 0) return
    const timing = sample.current
    timing.shadow += delta
    if (timing.shadow >= SHADOW_INTERVAL) {
      state.gl.shadowMap.needsUpdate = true
      timing.shadow %= SHADOW_INTERVAL
    }
    if (timing.warmup > 0) { timing.warmup -= delta; return }
    timing.elapsed += delta
    timing.frames++
    if (timing.elapsed < 2) return
    const fps = timing.frames / timing.elapsed
    timing.elapsed = 0
    timing.frames = 0
    timing.fastWindows = fps > 57 ? timing.fastWindows + 1 : 0
    const ceiling = maxPixelRatio(state.size.width, state.size.height)
    const current = state.viewport.dpr
    const next = fps < 44 ? Math.max(Math.min(0.65, ceiling), current - 0.15)
      : timing.fastWindows >= 3 ? Math.min(ceiling, current + 0.1) : current
    if (Math.abs(current - next) > 0.001) {
      state.setDpr(next)
      timing.fastWindows = 0
      timing.warmup = 1
    }
  })
  return null
}
