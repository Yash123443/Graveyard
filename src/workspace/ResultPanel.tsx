import { useState } from 'react'
import { diffFileName, type ResultModel, type StageRow } from './result'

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

function Stages({ title, rows }: { title: string; rows: StageRow[] }) {
  if (rows.length === 0) return null
  return (
    <div className="ws-substage">
      <h3>{title}</h3>
      <ol className="ws-runstages">
        {rows.map((row) => (
          <li key={row.stage} className={`ws-runstage ws-runstage--${row.status}`}>
            <b>{row.stage}</b>
            <span>{row.status}</span>
            {row.exitCode !== null && row.exitCode !== 0 && <em>exit {row.exitCode}</em>}
            {row.durationMs !== null && <small>{Math.round(row.durationMs)} ms</small>}
          </li>
        ))}
      </ol>
    </div>
  )
}

function InspectionReport({ model }: { model: ResultModel }) {
  const project = model.projectSummary
  if (project === null) return null
  const isSite = project.kind === 'static-site'
  const npmBlocked = project.kind === 'npm-project' && model.inspection?.rootChecksPassed === false
  const siteProblems = model.siteClassification?.problems ?? []
  const review = model.kiroReview

  return (
    <div className="ws-result">
      <p className="ws-verdict ws-verdict--neutral" role="status">
        <strong>{isSite ? 'Website files checked' : 'Inspection complete · build and tests skipped'}</strong>
      </p>
      <div className="ws-substage">
        <h3>What happened</h3>
        <p>{isSite
          ? 'GRAVEYARD checked that links and images point to files in the repository. The website still needs to be opened and tested in a browser.'
          : 'GRAVEYARD read the project files. It did not install dependencies, build the project, or run its tests.'}</p>
        {siteProblems.length > 0 && (
          <ul className="ws-findings" aria-label="Website issues">
            {siteProblems.map((problem, index) => <li key={index}>{problem}</li>)}
          </ul>
        )}
      </div>
      <div className="ws-substage">
        <h3>{isSite ? 'Why npm tests were skipped' : 'Why the project didn’t run'}</h3>
        <p>{isSite
          ? 'This is a static website with no npm build or test command.'
          : npmBlocked
            ? 'This project needs an install setup that GRAVEYARD doesn’t support yet. The build and tests depend on that install.'
            : project.checks[0]?.reason ?? 'This submission used read-only inspection mode.'}</p>
      </div>
      {review && (
        <div className="ws-substage">
          <h3>Kiro’s explanation</h3>
          <p>{review.status === 'ok' ? review.overview : review.reason}</p>
          {review.nextChecks.length > 0 && (
            <details className="ws-report-details">
              <summary>What Kiro suggests checking next</summary>
              <ul className="ws-findings">
                {review.nextChecks.map((check, index) => <li key={index}>{check}</li>)}
              </ul>
            </details>
          )}
        </div>
      )}
      <details className="ws-report-details">
        <summary>Technical details</summary>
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
      <p className={`ws-verdict ws-verdict--${model.tone}`} role="status">
        <strong>{model.headline}</strong>
      </p>
      <p>{model.summary}</p>

      {model.infrastructure && <p className="ws-hint">{model.infrastructure}</p>}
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
              <ul className="ws-findings" aria-label="Static site audit findings">
                {model.staticAudit.problems.map((p, i) => <li key={`${i}-${p}`}>{p}</li>)}
              </ul>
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
          {model.siteClassification.problems.length > 0 && (
            <ul className="ws-findings" aria-label="Static site findings">
              {model.siteClassification.problems.map((p, i) => <li key={`${i}-${p}`}>{p}</li>)}
            </ul>
          )}
          {!model.siteClassification.recognized && model.siteClassification.hints.length > 0 && (
            <p className="ws-hint">The listing shows {model.siteClassification.hints.join(', ')}. The project may live in a subdirectory, which is not inspected.</p>
          )}
        </div>
      )}
      {model.findings.length > 0 && (
        <ul className="ws-findings" aria-label="Findings">
          {model.findings.map((f) => <li key={f}>{f}</li>)}
        </ul>
      )}

      <Stages title="Original run (offline, network none)" rows={model.baselineStages} />
      <Stages title="Patched disposable copy (offline, network none)" rows={model.patchedStages} />

      {model.diagnosis && (
        <div className="ws-substage">
          <h3>Diagnosis <small>model-authored, not proven</small></h3>
          <p><b>{model.diagnosis.category}</b> · confidence {model.diagnosis.confidence}</p>
          <p>{model.diagnosis.summary}</p>
          <p className="ws-muted">{model.diagnosis.rootCause}</p>
          {model.diagnosis.files.length > 0 && <p className="ws-hint">Files: {model.diagnosis.files.join(', ')}</p>}
        </div>
      )}

      {v && (
        <div className="ws-substage">
          <h3>Verification <small>measured separately</small></h3>
          <dl className="ws-facts">
            <div><dt>Result</dt><dd>{v.status}{v.reason ? ` (${v.reason})` : ''}</dd></div>
            {v.measuredMs !== null && <div><dt>Measured</dt><dd>{(v.measuredMs / 1000).toFixed(1)} s total on the host</dd></div>}
            {v.pipelineMs !== null && <div><dt>Container</dt><dd>{(v.pipelineMs / 1000).toFixed(1)} s</dd></div>}
          </dl>
          {v.detail && <p className="ws-muted">{v.detail}</p>}
        </div>
      )}

      {model.proposal && (
        <div className="ws-substage">
          <h3>
            {model.verified ? 'Verified diff' : 'Patch proposal'}{' '}
            <small>
              {model.verified
                ? 'applied to a disposable copy only'
                : model.outcome === 'patch-failed-verification'
                  ? 'verification failed in a disposable copy, not applied'
                  : 'unverified, not applied'}
            </small>
          </h3>
          {model.proposal.summary && <p>{model.proposal.summary}</p>}
          <p className="ws-hint">
            {model.proposal.files.join(', ')}
            {model.proposal.added !== null && model.proposal.removed !== null && ` · +${model.proposal.added} −${model.proposal.removed}`}
          </p>
          <pre className="ws-diff" tabIndex={0} aria-label="Unified diff">{model.proposal.diff}</pre>
        </div>
      )}

      {model.verifiedDiff !== null && (
        <div className="ws-actions">
          <button className="ws-button" type="button" onClick={onSave}>Save verified diff</button>
          <span className="ws-hint" role="status">
            {saved ? 'Saved as plain text.' : 'Plain text. Apply it yourself, then re-run your own tests.'}
          </span>
        </div>
      )}
      {saveError && <p className="ws-error" role="alert">{saveError}</p>}

      {model.notes.length > 0 && (
        <ul className="ws-notes" aria-label="Notes">
          {model.notes.map((n) => <li key={n}>{n}</li>)}
        </ul>
      )}
    </div>
  )
}
