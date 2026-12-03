import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react'
import DisclosureSummary from './DisclosureSummary'
import { checkHealth, looksLikeRepoUrl } from './api'
import { useRepairJob } from './useRepairJob'
import { buildResultModel } from './result'
import { setWorkspaceOutcome } from '../integrations/repairResult'
import ResultPanel, { reportHeading } from './ResultPanel'
import ResultChat from './ResultChat'
import KeeperRegister from './SpiritDeck'
import CemeteryFrieze from './CemeteryFrieze'
import CaseAtmosphere, { GroundMist } from './CaseAtmosphere'
import CaseOrnament from './CaseOrnament'
import HauntedTitle from './HauntedTitle'
import HauntedTrim from './HauntedTrim'
import HalloweenMark from './HalloweenMark'
import Procession from './Procession'
import './workspace.css'
import './sanctum.css'
import './harvest.css'
import './case-active.css'

const exampleUrl: string | undefined = import.meta.env.VITE_GRAVEYARD_DEMO_REPO
const exampleOnly = import.meta.env.VITE_GRAVEYARD_DEMO_PINNED_ONLY === '1'

const stageLabels: Record<string, string> = {
  queued: 'Waiting for a worker',
  running: 'Starting investigation',
  cloning: 'Retrieving the repository',
  analyzing: 'Inspecting the source',
  diagnosing: 'Reviewing the evidence',
  repairing: 'Preparing a patch',
  building: 'Running the build',
  testing: 'Checking test results',
  verifying: 'Verifying the result',
  done: 'Investigation finished',
  completed: 'Investigation finished',
  cancelled: 'Investigation cancelled',
  failed: 'Investigation stopped',
  'timed-out': 'Investigation timed out',
}

function ServiceStatus() {
  const [status, setStatus] = useState<'checking' | 'online' | 'offline'>('checking')
  useEffect(() => {
    const controller = new AbortController()
    async function check() {
      if (document.hidden) return
      try {
        await checkHealth(controller.signal)
        if (!controller.signal.aborted) setStatus('online')
      } catch {
        if (!controller.signal.aborted) setStatus('offline')
      }
    }
    void check()
    const timer = window.setInterval(check, 30000)
    document.addEventListener('visibilitychange', check)
    return () => {
      controller.abort()
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', check)
    }
  }, [])
  return <span className="ws-service" data-state={status} role="status">
    <HalloweenMark kind="pumpkin" />
    <i className="service-dot" aria-hidden="true" />
    {status === 'online' ? 'Service online' : status === 'offline' ? 'Service offline' : 'Connecting'}
  </span>
}

function IntakeForm({ isSubmitting, errorMessage, onSubmit, initialUrl }: {
  initialUrl: string
  isSubmitting: boolean
  errorMessage: string
  onSubmit: (url: string) => Promise<boolean>
}) {
  const uid = useId()
  const urlId = uid + '-url', consentId = uid + '-consent'
  const urlRef = useRef<HTMLInputElement>(null)
  const consentRef = useRef<HTMLInputElement>(null)
  const [url, setUrl] = useState(initialUrl)
  const [consent, setConsent] = useState(false)
  const [attempted, setAttempted] = useState(false)
  const trimmed = url.trim()
  const valid = looksLikeRepoUrl(trimmed)
  const matchesExample = !!exampleUrl && trimmed.replace(/\.git$/, '').toLowerCase() === exampleUrl.toLowerCase()
  const outsideDemo = exampleOnly && !!exampleUrl && valid && !matchesExample
  const showUrlError = attempted && (!valid || outsideDemo)

  function useExample() {
    if (!exampleUrl) return
    setUrl(exampleUrl)
    urlRef.current?.focus()
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (isSubmitting) return
    setAttempted(true)
    if (!valid || outsideDemo) return urlRef.current?.focus()
    if (!consent) return consentRef.current?.focus()
    void onSubmit(matchesExample ? exampleUrl : trimmed)
  }

  return (
    <form className="ws-intake" onSubmit={handleSubmit} noValidate aria-busy={isSubmitting}>
      <div className="ws-input-heading">
        <label htmlFor={urlId}>Public GitHub repository</label>
        {exampleUrl && <button className="ws-text-button" type="button" disabled={isSubmitting} onClick={useExample}>Use demo repository</button>}
      </div>
      <div className="ws-field-frame">
        <input ref={urlRef} id={urlId} className="ws-input" type="url" inputMode="url" placeholder="https://github.com/owner/repository"
          autoComplete="off" spellCheck={false} readOnly={isSubmitting} required value={url} onChange={event => setUrl(event.target.value)}
          aria-invalid={showUrlError} aria-describedby={[exampleOnly && 'ws-scope', showUrlError && 'ws-url-error'].filter(Boolean).join(' ') || undefined} />
        <HauntedTrim kind="input" />
      </div>
      {exampleOnly && <p id="ws-scope" className="ws-hint">This demo accepts the example repository.</p>}
      {showUrlError && <p id="ws-url-error" className="ws-error" role="alert">{outsideDemo ? 'Choose “Use demo repository” to load the supported URL.' : 'Enter a public repository URL in the format shown above.'}</p>}
      <div className="ws-authorization">
        <div className="ws-check">
          <input ref={consentRef} id={consentId} type="checkbox" required checked={consent} disabled={isSubmitting}
            onChange={event => setConsent(event.target.checked)} aria-invalid={attempted && !consent} aria-describedby={attempted && !consent ? 'ws-consent-error' : undefined} />
          <label htmlFor={consentId}>I allow isolated checks and sharing relevant code or findings with Kiro for analysis.</label>
        </div>
        <button className="ws-button haunted-submit" type="submit" disabled={isSubmitting}>
          <HauntedTrim kind="action" />
          <span className="button-content">{isSubmitting ? 'Submitting…' : 'Start investigation'} <HalloweenMark kind="pumpkin" /></span>
        </button>
      </div>
      {attempted && !consent && <p id="ws-consent-error" className="ws-error" role="alert">Confirm permission to start the investigation.</p>}
      {errorMessage && <p className="ws-error" role="alert">{errorMessage}</p>}
      <details className="ws-intake-details">
        <DisclosureSummary>What gets checked and shared?</DisclosureSummary>
        <p>Graveyard inspects public source files. Supported projects can also be built and tested in an isolated copy. A repair is verified when the proposed patch passes the build and original tests in that copy.</p>
        <p>For eligible repairs, Kiro can receive failure evidence and relevant source. Optional inspection reviews share structured findings, including declared commands. Your original repository stays unchanged.</p>
      </details>
    </form>
  )
}

export default function Workspace() {
  const repo = useRepairJob()
  const { job } = repo
  const activeCase = repo.hasJob && !repo.terminal
  const [retryUrl, setRetryUrl] = useState('')
  const main = useRef<HTMLElement>(null)
  const previousJob = useRef(repo.hasJob)
  const model = useMemo(() => repo.result && buildResultModel(repo.result), [repo.result])
  useEffect(() => {
    setWorkspaceOutcome(model, job?.repoUrl)
  }, [model, job?.repoUrl])
  const stage = job && (job.status === 'queued' ? job.status : job.stage)
  const history = useMemo(() => {
    const rows: { id: number; label: string }[] = []
    for (const event of repo.events) {
      const label = stageLabels[event.type] ?? stageLabels[event.stage ?? ''] ?? stageLabels[event.status ?? '']
      if (label && rows.at(-1)?.label !== label) rows.push({ id: event.id, label })
    }
    return rows
  }, [repo.events])

  useEffect(() => {
    const previousTitle = document.title
    document.title = 'Repository Autopsy — Graveyard'
    return () => { document.title = previousTitle }
  }, [])
  useEffect(() => {
    if (repo.hasJob !== previousJob.current) {
      main.current?.focus()
      main.current?.closest('.ws-scroll')?.scrollTo({ top: 0 })
      previousJob.current = repo.hasJob
    }
  }, [repo.hasJob])

  return (
    <div className={activeCase ? 'ws-scroll ws-case-active' : 'ws-scroll'}>
      {activeCase && <CaseAtmosphere />}
      <button className="ws-skip" type="button" onClick={() => main.current?.focus()}>Skip to workspace</button>
      <header className="sanctum-bar">
        <div className="ws-bar-inner">
          {activeCase && <CaseOrnament kind="skull" />}
          <span className="sanctum-brand"><HalloweenMark kind="skull" />Graveyard</span>
          <HauntedTrim kind="header" />
          <div className="ws-navigation"><ServiceStatus /><a className="ws-back" href="#/"><span aria-hidden="true">←</span> Cemetery</a></div>
        </div>
      </header>
      <main ref={main} className="sanctum-main" tabIndex={-1} aria-label="Repair workspace">
        {repo.notice && <p className="ws-notice" role="alert">{repo.notice}</p>}
        {!repo.hasJob ? (
          <section className="sanctum-hero" aria-labelledby="ws-title">
            <header className="sanctum-content">
              <div className="folio-landscape" aria-hidden="true"><CemeteryFrieze /></div>
              <HauntedTrim kind="hero" />
              <div className="folio-heading">
                <p className="ws-kicker">Repair workspace</p>
                <HauntedTitle />
                <p className="sanctum-intro">Find where the build failed. Examine the patch and see whether it passes the original checks.</p>
              </div>
            </header>
            <section className="intake-bench" aria-labelledby="bench-title">
              <HauntedTrim kind="intake" />
              <h2 id="bench-title">Open an investigation</h2>
              <IntakeForm initialUrl={retryUrl} isSubmitting={repo.busy === 'submitting'} errorMessage={repo.submitError} onSubmit={repo.submit} />
            </section>
            <aside className="sanctum-spirits" aria-label="Investigation roles"><KeeperRegister /></aside>
          </section>
        ) : (
          <div className="ws-main">
            <header className="ws-case-head">
              <div className="folio-landscape" aria-hidden="true"><CemeteryFrieze variant={activeCase ? 'investigation' : 'intake'} /></div>
              <div className="folio-heading">
                <p className="ws-kicker">{repo.terminal ? 'Autopsy report' : 'Repository autopsy'}</p>
                {activeCase ? <h1 className="case-heading" aria-label="Open investigation">
                  <span className="case-title-open">O<span className="case-wax">p</span>en</span>{' '}
                  <span className="case-title-investigation">inve<span className="case-wax">s</span>tigation</span>
                </h1> : <h1 className={model?.verified ? 'case-verified' : undefined}>{model ? reportHeading(model) : 'Case report'}</h1>}
                {job?.repoUrl && <p className="case-repo">{job.repoUrl.replace(/^https:\/\/github\.com\//, '')}</p>}
              </div>
              {(repo.terminal || (!job && repo.notice)) && <button className="ws-button ws-button--quiet" type="button" onClick={() => {
                setRetryUrl(model?.infrastructure ? job?.repoUrl ?? '' : '')
                repo.forget()
              }}>New investigation</button>}
            </header>
            <div className="case-spread">
              <div className="case-evidence">
                {(repo.stream === 'reconnecting' || repo.streamMessage) && <p className="ws-notice" role="status">{repo.streamMessage || 'Reconnecting to live updates…'}</p>}
                {repo.stream === 'stopped' && !repo.terminal && <button className="ws-button ws-button--quiet" type="button" onClick={repo.reconnect}>Reconnect to updates</button>}
                {!repo.terminal && <section className="ws-card ws-progress" aria-label="Investigation progress">
                  <CaseOrnament kind="evidence" />
                  <div className="ws-progress-line" role="status">
                    <HalloweenMark kind="pumpkin" />
                    <h2>{stage ? stageLabels[stage] ?? stage : 'Loading investigation…'}</h2>
                  </div>
                  <Procession history={history} />
                  {job?.status === 'queued' && <button className="ws-text-button" type="button" disabled={repo.busy !== 'idle'} onClick={() => void repo.cancel()}>{repo.busy === 'cancelling' ? 'Cancelling…' : 'Cancel queued investigation'}</button>}
                </section>}
                {repo.terminal && <section className="ws-card ws-report" aria-label="Investigation outcome" aria-busy={repo.resultState === 'loading'}>
                  {repo.resultState === 'error' ? <>
                    <p className="ws-error" role="alert">{repo.resultError}</p>
                    <button className="ws-button ws-button--quiet" type="button" onClick={repo.reloadResult}>Retry report</button>
                  </> : model && repo.jobId ? <ResultPanel key={repo.jobId} model={model} jobId={repo.jobId} /> : <p className="ws-muted" role="status">Loading report…</p>}
                </section>}
                {model && repo.credential && repo.result?.terminal && <ResultChat key={repo.jobId} credential={repo.credential} />}
                {history.length > 0 && <div className="case-history-wrap">
                  {activeCase && <GroundMist />}
                  <details className="ws-card ws-history">
                    <DisclosureSummary>Investigation history</DisclosureSummary>
                    <ol className="ws-events">
                      {history.map(row => <li key={row.id}>{row.label}</li>)}
                    </ol>
                  </details>
                  {activeCase && <CaseOrnament kind="history" />}
                </div>}
              </div>
            </div>
            <aside className="case-spirits" aria-label="Explore the keepers’ findings">
              <KeeperRegister stage={repo.terminal ? null : stage} model={model} active={!repo.terminal && Boolean(job && job.status !== 'queued')} compact />
            </aside>
          </div>
        )}
      </main>
    </div>
  )
}
