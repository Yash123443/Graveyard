import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react'
import { checkHealth, looksLikeRepoUrl } from './api'
import { useRepairJob, type StreamState } from './useRepairJob'
import { buildResultModel } from './result'
import ResultPanel from './ResultPanel'
import ResultChat from './ResultChat'
import './workspace.css'
import './sanctum.css'

const STAGES = ['queued', 'cloning', 'analyzing', 'diagnosing', 'repairing', 'building', 'testing', 'verifying', 'done'] as const

const ROLES = [
  { name: 'Analyst', tone: 'analyst', stages: ['analyzing', 'diagnosing'], duty: 'Investigates the repository and locates the cause.' },
  { name: 'Fixer', tone: 'fixer', stages: ['repairing'], duty: 'Proposes one bounded patch. It is never applied to your repository.' },
  { name: 'Tester', tone: 'tester', stages: ['building', 'testing', 'verifying'], duty: 'Builds and tests offline before anything is called repaired.' },
] as const

type Health = { state: 'checking' } | { state: 'online'; version: string } | { state: 'offline' }

function HealthBadge() {
  const [health, setHealth] = useState<Health>({ state: 'checking' })
  useEffect(() => {
    const ac = new AbortController()
    const probe = () => {
      checkHealth(ac.signal).then(
        ({ version }) => { if (!ac.signal.aborted) setHealth({ state: 'online', version }) },
        () => { if (!ac.signal.aborted) setHealth({ state: 'offline' }) },
      )
    }
    probe()
    const timer = window.setInterval(probe, 15000)
    return () => {
      ac.abort()
      window.clearInterval(timer)
    }
  }, [])
  const text = health.state === 'online' ? `Backend online · v${health.version}` : health.state === 'offline' ? 'Backend unreachable' : 'Checking backend…'
  return (
    <span className={`ws-badge ws-badge--${health.state}`} role="status">
      <i aria-hidden="true" />
      {text}
    </span>
  )
}

const streamText: Record<StreamState, string> = {
  idle: 'No live feed',
  connecting: 'Connecting to live feed…',
  live: 'Live feed connected',
  reconnecting: 'Live feed interrupted · retrying',
  closed: 'Feed closed · job finished',
  stopped: 'Live feed stopped',
}

export default function Workspace() {
  const repo = useRepairJob()
  const { job } = repo
  const [url, setUrl] = useState('')
  const [consent, setConsent] = useState(false)
  const [touched, setTouched] = useState(false)
  const [seal, setSeal] = useState(0)
  const main = useRef<HTMLElement>(null)
  const ids = { url: useId(), hint: useId(), consent: useId() }

  useEffect(() => {
    const previous = document.title
    document.title = 'Repair Workspace — GRAVEYARD'
    return () => { document.title = previous }
  }, [])

  const trimmed = url.trim()
  const urlValid = looksLikeRepoUrl(trimmed.replace(/\.git$/, ''))
  const canSubmit = urlValid && consent && repo.busy === 'idle' && !repo.hasJob

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault()
    setTouched(true)
    if (!canSubmit) return
    if (await repo.submit(trimmed)) {
      setSeal(n => n + 1)
      setUrl('')
      setConsent(false)
      setTouched(false)
    }
  }

  const running = job?.status === 'running'
  const activeStage = job ? STAGES.findIndex((s) => s === job.stage) : -1
  const resultModel = useMemo(() => (repo.result ? buildResultModel(repo.result) : null), [repo.result])
  const resultAtTop = resultModel !== null &&
    (resultModel.projectSummary !== null || repo.result?.result?.runMode === 'tracewise-pilot' || repo.result?.result?.sourceKind === 'github-unpinned-build')

  return (
    <div className="ws-scroll">
      <button type="button" className="ws-skip" onClick={() => main.current?.focus()}>Skip to workspace</button>
      <header className="sanctum-bar">
        <a className="sanctum-brand" href={window.location.pathname}><svg aria-hidden="true" viewBox="0 0 32 36" width="29" height="33" fill="none" stroke="currentColor" strokeWidth="1.4"><path d="M5 19C0 1 29-2 28 15c0 4-1 6-4 8l-1 6-4 1-1 3h-6l-1-4-4-1v-6z"/><path fill="currentColor" d="m7 15 6 2-1 4-4-1zm12 2 6-3-1 6-4 1zm-4 7 2-4 2 4z"/><path d="m13 27 1 4m4-4v4M18 3l-3 5 3 2-2 3"/></svg><span>Graveyard</span></a>
        <nav className="ws-nav" aria-label="Workspace"><HealthBadge /><a className="ws-link" href={window.location.pathname}>Cemetery ↗</a></nav>
      </header>
      <main ref={main} tabIndex={-1} className="sanctum-main" aria-label="Repair workspace">
        <div className="sanctum-hero" data-ready={urlValid} data-sending={repo.busy === 'submitting'}>
          <div className="harvest-fog" aria-hidden="true" />
          <div className="harvest-flight" aria-hidden="true"><i/><i/><i/></div>
          <div className="sanctum-light" aria-hidden="true" />
          <div className="sanctum-dust" aria-hidden="true">{Array.from({length: 18}, (_, i) => <i key={i} style={{left: ((i * 37 + 11) % 100) + '%', top: ((i * 23 + 7) % 100) + '%', animationDelay: (-i * .83) + 's'}} />)}</div>
          {seal > 0 && <div key={seal} aria-hidden="true" className="sanctum-blessing" onAnimationEnd={() => setSeal(0)}><i/><i/><i/></div>}
          <div className="sanctum-content">
            <p className="sanctum-label">Repository repair workspace</p>
            <h1>The Resurrection<br/><em>Chamber</em></h1>
            <p className="sanctum-intro">Unearth what broke your repository. Send the spirits a GitHub link to begin the investigation.</p>
          <section className="sanctum-form" aria-labelledby="ws-submit-title">
            <h2 id="ws-submit-title" className="sanctum-label">Open a case</h2>
            <form onSubmit={onSubmit} noValidate>
              <label htmlFor={ids.url}>Public GitHub repository URL</label>
              <div className="sanctum-field"><span aria-hidden="true">⌘</span><input
                id={ids.url}
                type="url"
                inputMode="url"
                autoComplete="off"
                spellCheck={false}
                placeholder="https://github.com/owner/repo"
                value={url}
                disabled={repo.hasJob}
                aria-invalid={touched && !urlValid}
                aria-describedby={ids.hint}
                onChange={(e) => setUrl(e.target.value)}
              /></div>
              <p id={ids.hint} className={touched && !urlValid ? 'ws-hint ws-hint--error' : 'ws-hint'}>
                {touched && !urlValid ? 'Enter a URL like https://github.com/owner/repo.' : 'Public repositories only. No GitHub login is needed.'}
              </p>
              <div className="ws-check">
                <input id={ids.consent} type="checkbox" checked={consent} disabled={repo.hasJob} onChange={(e) => setConsent(e.target.checked)} />
                <label htmlFor={ids.consent}>
                  Allow inspection, isolated builds and tests, and optional Kiro review of the limited facts described below.
                </label>
              </div>
              <button className="ws-button" type="submit" disabled={repo.hasJob || repo.busy !== 'idle'}>
                {repo.busy === 'submitting' ? 'Submitting…' : 'Open investigation   →'}
              </button>
              {touched && !consent && <p className="ws-hint ws-hint--error" role="alert">Consent is required before submitting.</p>}
              {repo.hasJob && <p className="ws-hint">A job is already open in this tab. Finish or forget it to open another.</p>}
              {repo.submitError && <p className="ws-error" role="alert">{repo.submitError}</p>}
            </form>
        <details className="ws-notice"><summary>What GRAVEYARD can check</summary><p>
          Jobs are only evaluated if the operator started the opt-in worker; without it a queued job
          stays queued until you cancel it. Depending on the worker settings, a public link can receive a source inspection
          or an offline build and test run. A patch is called a repair only after it
          passed install, build and the original tests offline in a disposable copy, and nothing is ever applied to your repository.
          If the operator also turned on the optional Kiro review of unpinned inspections, one request goes to Kiro with only bounded
          structured facts: the file count, the detected project kind, audit counts, sanitized policy findings, and the declared
          build, test and install-hook commands as untrusted text. No repository file is sent. Kiro&apos;s overview is advisory and is
          shown apart from the measured facts.</p></details>
          </section>
          </div>
        </div>
        <div className="ws-main">
        {repo.hasJob && <div className="ws-grid">
          <section className="ws-card" aria-labelledby="ws-job-title">
            <h2 id="ws-job-title">Current job</h2>
            {!repo.hasJob && <p className="ws-muted">No job in this tab.</p>}
            {repo.hasJob && !job && !repo.notice && <p className="ws-muted" role="status">Loading job details…</p>}
            {job && (
              <dl className="ws-facts">
                <div><dt>Repository</dt><dd>{job.repoUrl}</dd></div>
                <div><dt>Status</dt><dd><span className={`ws-status ws-status--${job.status}`}>{job.status}</span></dd></div>
                <div><dt>Stage</dt><dd>{job.stage}</dd></div>
                <div><dt>Created</dt><dd><time dateTime={job.createdAt}>{new Date(job.createdAt).toLocaleString()}</time></dd></div>
                <div><dt>Updated</dt><dd><time dateTime={job.updatedAt}>{new Date(job.updatedAt).toLocaleString()}</time></dd></div>
              </dl>
            )}
            {repo.notice && <p className="ws-error" role="alert">{repo.notice}</p>}
            {repo.result?.outcome === 'source-inspected' && (
              <p className="ws-verdict ws-verdict--neutral" role="status">
                <strong>Inspection complete.</strong> This is a read-only report. Nothing was built, run or repaired. See the result below.
              </p>
            )}
            {repo.hasJob && (
              <div className="ws-actions">
                {repo.result?.terminal && <button type="button" className="ws-button" onClick={() => document.getElementById("ws-question")?.focus()}>Ask about this result</button>}
                {job?.status === 'queued' && (
                  <button className="ws-button ws-button--danger" type="button" disabled={repo.busy !== 'idle'} onClick={() => void repo.cancel()}>
                    {repo.busy === 'cancelling' ? 'Cancelling…' : 'Cancel queued job'}
                  </button>
                )}
                {(repo.terminal || (!job && repo.notice)) && (
                  <button className="ws-button ws-button--quiet" type="button" onClick={repo.forget}>{repo.result?.outcome === 'source-inspected' ? 'Clear report from this tab' : 'Clear job from this tab'}</button>
                )}
              </div>
            )}
            {repo.hasJob && job?.status === 'queued' && <p className="ws-hint">Cancel it before clearing: the access token exists only in this tab.</p>}
          </section>
        </div>}

        {resultAtTop && resultModel && repo.jobId && (
          <section className="ws-card" aria-labelledby="ws-result-title">
            <h2 id="ws-result-title">{resultModel.projectSummary ? 'Inspection report' : 'Build and test result'}</h2>
            <><ResultPanel model={resultModel} jobId={repo.jobId} />{repo.credential && repo.result?.terminal && <ResultChat key={repo.jobId} credential={repo.credential} />}</>
          </section>
        )}

        {repo.hasJob && <section className="ws-card" aria-labelledby="ws-stage-title">
          <h2 id="ws-stage-title">Stage timeline</h2>
          <ol className="ws-stages">
            {STAGES.map((stage, index) => {
              const current = index === activeStage
              return (
                <li key={stage} className={current ? 'is-current' : ''} aria-current={current ? 'step' : undefined}>
                  <span>{stage}</span>
                  {current && <small>{job?.status ?? ''}</small>}
                </li>
              )
            })}
          </ol>
          <p className="ws-hint">Only the stage reported by the backend is marked. Nothing is inferred or simulated.</p>
        </section>}

        <section className="ws-card sanctum-agents" aria-labelledby="ws-roles-title">
          <h2 id="ws-roles-title">The three spirits</h2>
          <ul className="ws-roles">
            {ROLES.map((role) => {
              const active = running && (role.stages as readonly string[]).includes(job?.stage ?? '')
              return (
                <li key={role.name} className={`ws-role ws-role--${role.tone}${active ? ' is-active' : ''}`}>
                  <i className="spirit-portrait" aria-hidden="true" /><b>{role.name}</b>
                  <span>{active ? 'Active' : 'Dormant'}</span>
                  <p>{role.duty}</p>
                </li>
              )
            })}
          </ul>
        </section>

        {repo.hasJob && <div className="ws-grid">
          <section className="ws-card" aria-labelledby="ws-events-title">
            <h2 id="ws-events-title">Event log</h2>
            <p className="ws-feed" role="status">
              {streamText[repo.stream]}
              {repo.stream === 'stopped' && <button className="ws-link ws-link--button" type="button" onClick={repo.reconnect}>Reconnect</button>}
            </p>
            {repo.streamMessage && <p className="ws-error" role="alert">{repo.streamMessage}</p>}
            {repo.events.length === 0 ? (
              <p className="ws-muted">No events received.</p>
            ) : (
              <ol className="ws-events" aria-label="Job events in order">
                {repo.events.map((e) => (
                  <li key={e.id}><span>#{e.id}</span><b>{e.type}</b>{e.status && <em>{e.status}</em>}</li>
                ))}
              </ol>
            )}
          </section>
        </div>}

        {repo.hasJob && !resultAtTop && <section className="ws-card" aria-labelledby="ws-result-title" aria-busy={repo.resultState === 'loading'}>
          <h2 id="ws-result-title">Result</h2>
          {!repo.hasJob && <p className="ws-muted">No job in this tab.</p>}
          {repo.hasJob && job && !repo.terminal && <p className="ws-muted">The job has not finished. Its result appears here when it does.</p>}
          {repo.terminal && repo.resultState === 'loading' && <p className="ws-muted" role="status">Loading result…</p>}
          {repo.resultState === 'error' && (
            <div>
              <p className="ws-error" role="alert">{repo.resultError}</p>
              <div className="ws-actions">
                {repo.result?.terminal && <button type="button" className="ws-button" onClick={() => document.getElementById("ws-question")?.focus()}>Ask about this result</button>}
                <button className="ws-button ws-button--quiet" type="button" onClick={repo.reloadResult}>Try again</button>
              </div>
            </div>
          )}
          {resultModel && repo.jobId && <><ResultPanel model={resultModel} jobId={repo.jobId} />{repo.credential && repo.result?.terminal && <ResultChat key={repo.jobId} credential={repo.credential} />}</>}
        </section>}
        </div>
      </main>
    </div>
  )
}
