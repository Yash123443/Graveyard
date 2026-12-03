import { useState } from 'react'
import DisclosureSummary from './DisclosureSummary'
import CheckLedger from './CheckLedger'
import { diffFileName, type ResultModel } from './result'

/** Saves plain text through a client-side Blob. Nothing is uploaded; the URL is revoked right away. */
function saveTextFile(name: string, text: string): boolean {
  try {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = name
    link.rel = 'noopener'
    document.body.appendChild(link)
    link.click()
    link.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    return true
  } catch {
    return false
  }
}

function Findings({ items, label }: { items: string[]; label: string }) {
  if (items.length === 0) return null
  const rest = items.slice(4)
  return <>
    <ul className="ws-findings" aria-label={label}>
      {items.slice(0, 4).map((item, index) => <li key={index}>{item}</li>)}
    </ul>
    {rest.length > 0 && <details className="ws-report-details">
      <DisclosureSummary>{rest.length} more {rest.length === 1 ? 'finding' : 'findings'}</DisclosureSummary>
      <ul className="ws-findings">{rest.map((item, index) => <li key={index}>{item}</li>)}</ul>
    </details>}
  </>
}

function InspectionReport({ model }: { model: ResultModel }) {
  const project = model.projectSummary
  if (project === null) return null
  const isSite = project.kind === 'static-site'
  const siteProblems = model.siteClassification?.problems ?? []
  const siteCount = model.siteClassification?.problemCount
  const review = model.kiroReview

  return (
    <div className="ws-result">
      <div className="ws-verdict ws-verdict--neutral" role="status">
        <p>{project.headline}. {isSite ? 'Browser behavior remains untested.' : 'Build and tests were skipped.'}</p>
      </div>
      {isSite && siteCount != null && <p>{siteCount === 0 ? 'All checked local references resolved.' : `${siteCount} ${siteCount === 1 ? 'issue' : 'issues'} found in the checked local references.`}</p>}
      <Findings items={siteProblems} label="Website issues" />
      {project.kind === 'npm-project' && model.inspection?.rootChecksPassed === false && (
        <p>{model.findings[0] ?? 'The repository did not meet the requirements for an isolated npm build.'}</p>
      )}
      {review && (
        <div className="ws-substage">
          <h3>Kiro’s explanation</h3>
          <p>{review.status === 'ok' ? review.overview : review.reason}</p>
          {review.nextChecks.length > 0 && (
            <details className="ws-report-details">
              <DisclosureSummary>What Kiro suggests checking next</DisclosureSummary>
              <ul className="ws-findings">
                {review.nextChecks.map((check, index) => <li key={index}>{check}</li>)}
              </ul>
            </details>
          )}
        </div>
      )}
      <details className="ws-report-details">
        <DisclosureSummary>Inspection details and skipped checks</DisclosureSummary>
        {model.inspection?.commit && <p className="ws-hint">Commit {model.inspection.commit}</p>}
        <ul className="ws-findings">
          {[...project.details, ...model.findings, ...model.notes].map((detail, index) => <li key={index}>{detail}</li>)}
        </ul>
        <dl className="ws-facts">
          {project.checks.map((check) => (
            <div key={check.label}><dt>{check.label}</dt><dd>{check.reason}</dd></div>
          ))}
        </dl>
      </details>
    </div>
  )
}

function lostRepositoryConnection(model: ResultModel) {
  return model.outcome === 'infrastructure-failed'
    && /network-unavailable: proxy container is not running/i.test(model.infrastructure ?? '')
}

export function reportHeading(model: ResultModel) {
  if (model.projectSummary) return model.projectSummary.kind === 'static-site' ? 'Website reference check' : 'Source inspection'
  return lostRepositoryConnection(model) ? 'Couldn’t reach GitHub' : model.headline
}

export default function ResultPanel({ model, jobId }: { model: ResultModel; jobId: string }) {
  const [saveError, setSaveError] = useState('')
  const [saved, setSaved] = useState(false)
  const v = model.verification
  if (model.projectSummary) return <InspectionReport model={model} />

  const onSave = () => {
    if (model.verifiedDiff === null) return
    const files = model.proposal?.files ?? []
    const target = files.length === 1 ? files[0] : null
    const ok = saveTextFile(diffFileName(jobId, target), model.verifiedDiff)
    setSaved(ok)
    setSaveError(ok ? '' : 'This browser blocked the download. Select the diff below and copy it instead.')
  }

  return (
    <div className="ws-result">
      <div className="ws-brief">
        <div className="ws-brief-copy">
          <div className={`ws-verdict ws-verdict--${model.tone}`} role="status">
            <p>{lostRepositoryConnection(model) ? 'The connection stopped before the repository could be checked. Start a new investigation to try again.' : model.summary}</p>
          </div>
          {model.verified && model.proposal?.files.length === 1 && <p className="case-patch-file">
            <code>{model.proposal.files[0]}</code>
            {model.proposal.added != null && <span aria-label={`${model.proposal.added} lines added`}>+{model.proposal.added}</span>}
            {model.proposal.removed != null && <span aria-label={`${model.proposal.removed} lines removed`}>−{model.proposal.removed}</span>}
          </p>}

          {model.verifiedDiff !== null && (
            <div className="ws-actions">
              <button className="ws-button" type="button" onClick={onSave}>Download verified patch <span aria-hidden="true">↓</span></button>
              {saved && <span className="ws-hint" role="status">Download requested.</span>}
            </div>
          )}
          {saveError && <p className="ws-error" role="alert">{saveError}</p>}
        </div>
        <CheckLedger original={model.baselineStages} patched={model.patchedStages} />
      </div>

      {model.infrastructure && <details className="ws-report-details">
        <DisclosureSummary>Technical details</DisclosureSummary>
        <p className="ws-hint">{model.infrastructure}</p>
      </details>}
      {model.staticAudit && (
        <div className="ws-substage">
          <h3>Static site audit findings <small>read-only</small></h3>
          {model.staticAudit.scope && (
            <p className="ws-hint"><b>Audit scope:</b> {model.staticAudit.scope}</p>
          )}
          {model.staticAudit.problems.length > 0 || (model.staticAudit.total !== null && model.staticAudit.total > 0) ? (
            <>
              <p>
                {model.staticAudit.total !== null
                  ? `${model.staticAudit.total} ${model.staticAudit.total === 1 ? 'issue' : 'issues'} found`
                  : 'Issues found'}
                {model.staticAudit.omitted > 0 && ` (${model.staticAudit.omitted} not listed)`}:
              </p>
              <Findings items={model.staticAudit.problems} label="Static site audit findings" />
            </>
          ) : model.staticAudit.total === 0 ? (
            <p className="ws-muted">The audit found no issues within the scope above.</p>
          ) : (
            <p className="ws-muted">Finding details are unavailable.</p>
          )}
        </div>
      )}
      {model.inspection && (
        <div className="ws-substage">
          <h3>Source inspection <small>read-only, nothing run</small></h3>
          <dl className="ws-facts">
            <div><dt>Resolved commit</dt><dd>{model.inspection.commit ?? 'not recorded'}</dd></div>
            {model.siteClassification === null && (
              <div><dt>Profile checked</dt><dd>{model.inspection.profile === 'npm-scripts' ? 'npm scripts (package.json scripts.build and scripts.test)' : 'root build.mjs'}</dd></div>
            )}
            {model.inspection.rootChecksPassed !== null && (
              <div>
                <dt>Root file checks</dt>
                <dd>{model.inspection.rootChecksPassed ? 'passed (preliminary, not a build or test result)' : 'did not pass (see findings)'}</dd>
              </div>
            )}
          </dl>
        </div>
      )}
      {model.siteClassification && (
        <div className="ws-substage">
          <h3>Classification <small>read-only, nothing run</small></h3>
          <p><b>{model.siteClassification.label}</b></p>
          {model.siteClassification.scope && <p className="ws-hint"><b>Check scope:</b> {model.siteClassification.scope}</p>}
          {model.siteClassification.recognized && model.siteClassification.problemCount !== null && (
            <p>
              {model.siteClassification.problemCount === 0
                ? 'No missing local references were found within that scope.'
                : `${model.siteClassification.problemCount} ${model.siteClassification.problemCount === 1 ? 'issue' : 'issues'} found within that scope.`}
            </p>
          )}
          <Findings items={model.siteClassification.problems} label="Static site findings" />
          {!model.siteClassification.recognized && model.siteClassification.hints.length > 0 && (
            <p className="ws-hint">The listing shows {model.siteClassification.hints.join(', ')}. The project may live in a subdirectory, which is not inspected.</p>
          )}
        </div>
      )}
      {model.findings.length > 0 && (
        <details className="ws-report-details">
          <DisclosureSummary>Findings ({model.findings.length})</DisclosureSummary>
          <ul className="ws-findings" aria-label="Findings">{model.findings.map((f, i) => <li key={i}>{f}</li>)}</ul>
        </details>
      )}


      {model.diagnosis && (
        <details className="ws-report-details">
          <DisclosureSummary>Kiro diagnosis</DisclosureSummary>
          <p>{model.diagnosis.summary}</p>
          {model.diagnosis.rootCause !== model.diagnosis.summary && <p className="ws-muted">{model.diagnosis.rootCause}</p>}
          <p className="ws-hint">{model.diagnosis.category} · {model.diagnosis.confidence} confidence</p>
          {model.diagnosis.files.length > 0 && <p className="ws-hint">Files: {model.diagnosis.files.join(', ')}</p>}
        </details>
      )}

      {v && (
        <details className="ws-report-details">
          <DisclosureSummary>Verification details</DisclosureSummary>
          <dl className="ws-facts">
            <div><dt>Result</dt><dd>{v.status === 'verified' && !model.verified ? 'Unconfirmed' : v.status.replaceAll('-', ' ')}{v.reason ? ` (${v.reason.replaceAll('-', ' ')})` : ''}</dd></div>
            {v.measuredMs !== null && <div><dt>Measured</dt><dd>{(v.measuredMs / 1000).toFixed(1)} s total on the host</dd></div>}
            {v.pipelineMs !== null && <div><dt>Container</dt><dd>{(v.pipelineMs / 1000).toFixed(1)} s</dd></div>}
          </dl>
          {v.detail && <p className="ws-muted">{v.detail}</p>}
        </details>
      )}

      {model.proposal && (
        <details className="ws-report-details">
          <DisclosureSummary>{model.verified ? 'Preview verified patch' : 'Preview unverified patch proposal'}</DisclosureSummary>
          {model.proposal.summary && <p>{model.proposal.summary}</p>}
          <p className="ws-hint">
            {model.proposal.files.join(', ')}
            {model.proposal.added !== null && model.proposal.removed !== null && ` · +${model.proposal.added} −${model.proposal.removed}`}
          </p>
          <pre className="ws-diff" tabIndex={0} aria-label="Unified diff">{model.proposal.diff}</pre>
        </details>
      )}
      {model.notes.length > 0 && (
        <details className="ws-report-details">
          <DisclosureSummary>Run notes</DisclosureSummary>
          <ul className="ws-notes">{model.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>
        </details>
      )}
    </div>
  )
}
