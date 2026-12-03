import { Suspense, useCallback, useState } from 'react'
import { Canvas } from '@react-three/fiber'
import { ACESFilmicToneMapping, PCFSoftShadowMap, SRGBColorSpace } from 'three'
import { GraveyardScene } from './scenes/GraveyardScene'
import { LoadingScreen, SceneReady } from './components/LoadingScreen'
import { OpeningOverlay } from './components/OpeningOverlay'
import { useExperienceInput } from './hooks/useExperienceInput'
import { AdaptiveRendering } from './components/AdaptiveRendering'
import { ScenePreview } from './components/ScenePreview'

export default function App() {
  const [ready, setReady] = useState(false)
  const onLoaded = useCallback(() => setReady(true), [])
  useExperienceInput()

  return (
    <main className="experience-shell">
      <Canvas
        shadows={{ type: PCFSoftShadowMap }}
        dpr={1}
        camera={{ position: [0, 2.1, 37], fov: 46, near: 0.1, far: 700 }}
        gl={{ antialias: true, alpha: false, powerPreference: 'high-performance' }}
        onCreated={({ gl, scene }) => {
          gl.outputColorSpace = SRGBColorSpace
          gl.toneMapping = ACESFilmicToneMapping
          gl.toneMappingExposure = 1.2
          scene.background = null
        }}
      >
        <color attach="background" args={['#000000']} />
        <fogExp2 attach="fog" args={['#101922', 0.013]} />
        <AdaptiveRendering />
        <Suspense fallback={null}>
          <GraveyardScene />
          {!ready && <SceneReady onReady={onLoaded} />}
          {import.meta.env.DEV && <ScenePreview />}
        </Suspense>
      </Canvas>
      <OpeningOverlay ready={ready} />
      <LoadingScreen ready={ready} />
    </main>
  )
}
