/** Typed client for the GRAVEYARD backend (same-origin `/api`, proxied by Vite). */

export const TERMINAL_STATUSES: readonly string[] = ['completed', 'failed', 'cancelled', 'timed-out']
export const TERMINAL_EVENTS: readonly string[] = ['completed', 'failed', 'cancelled', 'timed-out']

export interface JobMeta {
  jobId: string
  repoUrl: string
  stage: string
  status: string
  createdAt: string
  updatedAt: string
}

export interface Credential {
  jobId: string
  token: string
}

export class ApiError extends Error {
  readonly status: number
  /** True when no HTTP response was received at all. */
  readonly network: boolean
  readonly retryAfterSeconds: number | undefined
  constructor(status: number, message: string, network = false, retryAfterSeconds?: number) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.network = network
    this.retryAfterSeconds = retryAfterSeconds
  }
}

/** Only network failures and 5xx are worth retrying automatically. */
export const isTransient = (error: unknown) => error instanceof ApiError && (error.network || error.status >= 500)

const TOKEN_RE = /^[0-9a-f]{64}$/

export const isValidToken = (value: unknown): value is string => typeof value === 'string' && TOKEN_RE.test(value)
export function looksLikeRepoUrl(value: string): boolean {
  const prefix = 'https://github.com/'
  if (value.length > 1024 || /\s/.test(value) || !value.startsWith(prefix)) return false
  const parts = value.slice(prefix.length).replace(/\.git$/, '').split('/')
  if (parts.length !== 2) return false
  const [owner, repo] = parts
  return /^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(owner) && /^[A-Za-z0-9_.-]+$/.test(repo) && repo !== '.' && repo !== '..'
}

export const authHeaders = (token: string): Record<string, string> => ({ Authorization: `Bearer ${token}` })

export const eventsUrl = (jobId: string) => `/api/jobs/${encodeURIComponent(jobId)}/events`

export async function errorFrom(res: Response): Promise<ApiError> {
  let message = `Request failed (${res.status})`
  try {
    const body: unknown = await res.json()
    if (body && typeof body === 'object' && typeof (body as { message?: unknown }).message === 'string') {
      message = (body as { message: string }).message
    }
  } catch {
    // Non-JSON error body: keep the generic message.
  }
  const retry = Number(res.headers.get('Retry-After'))
  return new ApiError(res.status, message, false, Number.isFinite(retry) && retry > 0 ? retry : undefined)
}

export const isAbort = (error: unknown) => error instanceof DOMException && error.name === 'AbortError'

export async function request(path: string, init: RequestInit = {}): Promise<unknown> {
  let res: Response
  try {
    res = await fetch(path, { ...init, cache: 'no-store' })
  } catch (error) {
    if (isAbort(error)) throw error
    throw new ApiError(0, 'Could not reach the backend.', true)
  }
  if (!res.ok) throw await errorFrom(res)
  try {
    return await res.json()
  } catch (error) {
    if (isAbort(error)) throw error
    throw new ApiError(res.status, 'The backend returned an unreadable response.')
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object'

export function parseJobMeta(value: unknown): JobMeta {
  if (isRecord(value)) {
    const { jobId, repoUrl, stage, status, createdAt, updatedAt } = value
    if (
      typeof jobId === 'string' && typeof repoUrl === 'string' && typeof stage === 'string' &&
      typeof status === 'string' && typeof createdAt === 'string' && typeof updatedAt === 'string'
    ) {
      return { jobId, repoUrl, stage, status, createdAt, updatedAt }
    }
  }
  throw new ApiError(200, 'The backend returned unexpected job metadata.')
}

export async function checkHealth(signal: AbortSignal): Promise<{ version: string }> {
  const body = await request('/api/health', { signal })
  if (isRecord(body) && body.status === 'ok') return { version: typeof body.version === 'string' ? body.version : 'unknown' }
  throw new ApiError(200, 'Unexpected health response.')
}

export async function createJob(repoUrl: string, signal?: AbortSignal): Promise<Credential> {
  const body = await request('/api/jobs', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ repoUrl, consent: true }),
    signal,
  })
  if (isRecord(body) && typeof body.jobId === 'string' && isValidToken(body.token)) {
    return { jobId: body.jobId, token: body.token }
  }
  throw new ApiError(200, 'The backend returned an unexpected job response.')
}

export async function getJob(cred: Credential, signal?: AbortSignal): Promise<JobMeta> {
  return parseJobMeta(await request(`/api/jobs/${encodeURIComponent(cred.jobId)}`, { headers: authHeaders(cred.token), signal }))
}

export async function cancelJob(cred: Credential, signal?: AbortSignal): Promise<JobMeta> {
  return parseJobMeta(
    await request(`/api/jobs/${encodeURIComponent(cred.jobId)}/cancel`, { method: 'POST', headers: authHeaders(cred.token), signal }),
  )
}

/** What `GET /api/jobs/:id/result` returns (backend result-view.ts). Only fields the workspace needs are typed. */
export interface ResultView {
  jobId: string
  status: string
  stage: string
  terminal: boolean
  outcome: string
  summary: string
  repair: { verified: boolean; patchApplied: boolean; patchProposed: boolean; diagnosed: boolean }
  verifiedDiff: string | null
  result: Record<string, unknown> | null
  infrastructure: { kind: string; message: string } | null
}

export function parseResultView(value: unknown): ResultView {
  if (isRecord(value)) {
    const { jobId, status, stage, terminal, outcome, summary, repair, verifiedDiff, result, infrastructure } = value
    if (
      typeof jobId === 'string' && typeof status === 'string' && typeof stage === 'string' && typeof terminal === 'boolean' &&
      typeof outcome === 'string' && typeof summary === 'string' && isRecord(repair)
    ) {
      const infra =
        isRecord(infrastructure) && typeof infrastructure.kind === 'string' && typeof infrastructure.message === 'string'
          ? { kind: infrastructure.kind, message: infrastructure.message }
          : null
      return {
        jobId, status, stage, terminal, outcome, summary,
        repair: {
          verified: repair.verified === true,
          patchApplied: repair.patchApplied === true,
          patchProposed: repair.patchProposed === true,
          diagnosed: repair.diagnosed === true,
        },
        verifiedDiff: typeof verifiedDiff === 'string' ? verifiedDiff : null,
        result: isRecord(result) ? result : null,
        infrastructure: infra,
      }
    }
  }
  throw new ApiError(200, 'The backend returned an unexpected result.')
}

export async function getResult(cred: Credential, signal?: AbortSignal): Promise<ResultView> {
  return parseResultView(await request(`/api/jobs/${encodeURIComponent(cred.jobId)}/result`, { headers: authHeaders(cred.token), signal }))
}

/** Plain-language message for a failed request. Never includes credentials. */
export function describeError(error: unknown): string {
  if (!(error instanceof ApiError)) return 'Something unexpected went wrong.'
  if (error.network) return 'The backend is unreachable. Check that it is running, then try again.'
  switch (error.status) {
    case 401:
    case 403:
      return 'The saved job credential was not accepted by the backend.'
    case 409:
      return 'The job can no longer be cancelled; it is not queued.'
    case 413:
      return 'The request was too large.'
    case 422:
      return 'The backend rejected the request. Use a public https://github.com/owner/repo URL and confirm consent.'
    case 429:
      return error.retryAfterSeconds
        ? `The backend is busy. Try again in about ${error.retryAfterSeconds} seconds.`
        : 'The backend is rate-limiting requests. Try again shortly.'
    case 503:
      return error.message.includes('repository gateways')
        ? 'The connection to the repository is unavailable. Try again shortly.'
        : 'The repair service is temporarily unavailable. Try again shortly.'
    default:
      return error.status >= 500 ? 'The backend reported a server error. Try again shortly.' : error.message
  }
}
