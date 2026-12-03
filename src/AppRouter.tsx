import { Component, lazy, Suspense, useSyncExternalStore, type ReactNode } from 'react'
import { CemeteryLoading } from './components/CemeteryLoading'

// Each route is its own chunk: the workspace never loads Three.js or audio code,
// and the intro keeps its existing behaviour.
const IntroRoute = lazy(() => import('./IntroRoute'))
const Workspace = lazy(() => import('./workspace/Workspace'))

type Route = 'intro' | 'workspace'

const subscribe = (notify: () => void) => {
  window.addEventListener('hashchange', notify)
  return () => window.removeEventListener('hashchange', notify)
}
const currentRoute = (): Route => (/^#\/workspace\/?$/.test(window.location.hash) ? 'workspace' : 'intro')

/** Rendered outside the Canvas and pointer lock; keyboard users reach it first. */
function SkipIntro() {
  return <a className="skip-intro halloween-button halloween-button--compact" href="#/workspace"><span className="halloween-button__label">Skip intro and open repair workspace</span></a>
}

class IntroErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  render() {
    if (!this.state.failed) return this.props.children
    return (
      <main className="intro-fallback">
        <h1>The cemetery couldn’t load</h1>
        <a className="intro-workspace-link halloween-button" href="#/workspace"><span className="halloween-button__label">Open repair workspace</span></a>
      </main>
    )
  }
}

export default function AppRouter() {
  const route = useSyncExternalStore(subscribe, currentRoute)
  if (route === 'workspace') {
    return (
      <Suspense fallback={<p className="route-loading" role="status">Opening workspace…</p>}>
        <Workspace />
      </Suspense>
    )
  }
  return (
    <>
      <SkipIntro />
      <IntroErrorBoundary>
        <Suspense fallback={<CemeteryLoading />}><IntroRoute /></Suspense>
      </IntroErrorBoundary>
    </>
  )
}
