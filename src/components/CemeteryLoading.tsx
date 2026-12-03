import { GateEtching } from './GateEtching'
import '../styles/cemetery-loading.css'

/** Shared by both the code download and the first rendered cemetery frame. */
export function CemeteryLoading({ progress, ready = false, slow = false }: {
  progress?: number
  ready?: boolean
  slow?: boolean
}) {
  const pct = progress === undefined ? undefined : Math.min(100, Math.max(0, Math.round(progress)))
  const stage = slow ? 'Still preparing the cemetery' : pct === undefined || pct < 35 ? 'Gathering the mist' : pct < 75 ? 'Lighting the lanterns' : 'Opening the gates'
  return <div className={`loading-screen ${ready ? 'is-complete' : ''}`} aria-hidden={ready} inert={ready}>
    <div className="loading-screen__inner">
      <GateEtching />
      <p className="loading-screen__wordmark">Graveyard</p>
      <div className="loading-readout">
        <div className="loading-screen__meta"><span role="status">{stage}</span>{pct !== undefined && <span className="loading-value">{pct}%</span>}</div>
        <div className="loading-meter" role="progressbar" aria-label="Loading the cemetery" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
          <span className="loading-meter__fill" style={pct === undefined ? undefined : { transform: `scaleX(${pct / 100})` }} />
        </div>
      </div>
      <a className="loading-workspace" href="#/workspace">Open repair workspace <span aria-hidden="true">↗</span></a>
    </div>
  </div>
}
