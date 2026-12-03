import { useEffect, useRef, useState, type FormEvent } from 'react'
import DisclosureSummary from './DisclosureSummary'
import { ApiError, authHeaders, request, type Credential } from './api'

type Turn = { role: 'user' | 'assistant'; text: string }

function questionError(cause: unknown): string {
  if (cause instanceof ApiError) {
    if (cause.network) return 'The repair service is unreachable. Try sending your question again when it reconnects.'
    if (cause.status === 401 || cause.status === 403) return 'This tab no longer has access to the report. Start a new investigation to ask another question.'
    if (cause.status === 429 && cause.retryAfterSeconds) return `Please try again in ${cause.retryAfterSeconds} seconds.`
  }
  return cause instanceof Error ? cause.message : 'Unable to reach Kiro. Please try again.'
}

export default function ResultChat({ credential }: { credential: Credential }) {
  const [turns, setTurns] = useState<Turn[]>([])
  const [draft, setDraft] = useState('')
  const [pending, setPending] = useState('')
  const [error, setError] = useState('')
  const controller = useRef<AbortController | null>(null)
  const log = useRef<HTMLDivElement>(null)
  useEffect(() => () => controller.current?.abort(), [])
  useEffect(() => { if (log.current) log.current.scrollTop = log.current.scrollHeight }, [turns, pending])

  async function ask(text: string) {
    const question = text.trim()
    if (!question || controller.current) return
    const ac = new AbortController()
    controller.current = ac
    setPending(question)
    setDraft('')
    setError('')
    try {
      const result = await request(`/api/jobs/${encodeURIComponent(credential.jobId)}/chat`, {
        method: 'POST',
        headers: { ...authHeaders(credential.token), 'Content-Type': 'application/json' },
        body: JSON.stringify({ question, history: turns.slice(-4).map(t => ({...t,text:t.text.slice(0,500)})) }),
        signal: ac.signal,
      })
      if (!result || typeof result !== 'object' || !('answer' in result) || typeof result.answer !== 'string' || !result.answer.trim()) {
        throw new Error('The answer was empty. Please try again.')
      }
      const answer = result.answer
      setTurns(previous => [...previous.slice(-38), {role:'user',text:question}, {role:'assistant',text:answer}])
    } catch (cause) {
      if (!ac.signal.aborted) {
        setDraft(question)
        setError(questionError(cause))
      }
    } finally {
      if (!ac.signal.aborted) setPending('')
      controller.current = null
    }
  }
  function submit(event: FormEvent) { event.preventDefault(); void ask(draft) }
  return <details className="ws-card ws-chat">
    <DisclosureSummary>Ask about this result</DisclosureSummary>
    <p className="ws-hint">Kiro receives your question and details from this report.</p>
    {!turns.length && !pending && <div className="ws-prompts">
      {['What happened?', 'Which tests ran?', 'What should I do next?'].map(q =>
        <button key={q} className="ws-button ws-button--quiet" type="button" onClick={() => void ask(q)}>{q}</button>)}
    </div>}
    <div ref={log} className="ws-chat-log" role="log" aria-label="Case conversation" aria-live="polite">
      {turns.map((turn,i) => <p key={i} className={'ws-turn ws-turn--'+turn.role}><b>{turn.role === 'user' ? 'You' : 'Kiro'}</b>{turn.text}</p>)}
      {pending && <><p className="ws-turn ws-turn--user"><b>You</b>{pending}</p><p className="ws-hint" role="status">Reading the case…</p></>}
    </div>
    <form onSubmit={submit} className="ws-chat-form">
      <label htmlFor="ws-question">Your question</label>
      <div><input id="ws-question" value={draft} onChange={e => setDraft(e.target.value)} readOnly={!!pending}
        maxLength={500} placeholder="Ask about the failure, patch, or test results…" autoComplete="off" />
      <button type="submit" className="ws-button" disabled={!!pending || !draft.trim()}>Send</button></div>
    </form>
    {error && <p className="ws-error" role="alert">{error}</p>}
  </details>
}
