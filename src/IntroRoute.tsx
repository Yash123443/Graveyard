import { useEffect } from 'react'
import App from './App'
import { resetExperience } from './animations/sequence'
import { mountIntroAudio } from './audio/audioManager'

/** Hosts the unchanged intro and releases pointer lock, audio and held keys when the route is left. */
export default function IntroRoute() {
  useEffect(() => {
    const releaseAudio = mountIntroAudio()
    return () => {
      if (document.pointerLockElement) document.exitPointerLock()
      releaseAudio()
      resetExperience()
    }
  }, [])
  return <App />
}
