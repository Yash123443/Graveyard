import { useEffect, useRef, useState } from 'react'
import type { BenchState } from './render-bench'

export default function BenchInstrument({ role, active }: BenchState) {
  const host = useRef<HTMLDivElement>(null)
  const state = useRef({ role, active })
  const wake = useRef<(() => void) | undefined>(undefined)
  const [ready, setReady] = useState(false)
  useEffect(() => {
    state.current = { role, active }
    wake.current?.()
  }, [role, active])
  useEffect(() => {
    const node = host.current
    if (!node) return
    let cancelled = false
    let release: (() => void) | undefined
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return
      observer.disconnect()
      void import('./render-bench').then(({mountBench}) => {
        if (cancelled) return
        const bench = mountBench(node, () => state.current, () => setReady(false))
        release = bench.dispose
        wake.current = bench.wake
        setReady(true)
      }).catch(() => { if (!cancelled) setReady(false) })
    })
    observer.observe(node)
    return () => {
      cancelled = true
      observer.disconnect()
      release?.()
      wake.current = undefined
    }
  }, [])
  return <div className="instrument" aria-hidden="true" data-renderer={ready ? 'webgl' : 'css'} data-active={active}>
    <div className="instrument-fallback">
      <div className="bench-lantern"><i /><b /><span /></div>
      <div className="bench-burette"><i /><b /><span /></div>
      <div className="bench-surface" />
    </div>
    <div className="instrument-host" ref={host} />
  </div>
}
