import { useProgress } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { useEffect, useState } from 'react'
import { CemeteryLoading } from './CemeteryLoading'

/** Mounted inside the same Suspense boundary as the complete scene. */
export function SceneReady({ onReady }: { onReady: () => void }) {
  useFrame(onReady)
  return null
}

export function LoadingScreen({ ready }: { ready: boolean }) {
  const progress = useProgress(state => state.progress)
  const [slow, setSlow] = useState(false)
  const [dismissed, setDismissed] = useState(false)
  useEffect(() => {
    // Release the engraving once its exit has finished; the camera starts immediately.
    const timer = ready
      ? window.setTimeout(() => setDismissed(true), 560)
      : window.setTimeout(() => setSlow(true), 12000)
    return () => window.clearTimeout(timer)
  }, [ready])
  return dismissed && ready ? null : <CemeteryLoading ready={ready} progress={progress} slow={slow} />
}
