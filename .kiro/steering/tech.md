# Technical steering

## Stack and deployment

- Frontend is React 19, Three.js, Vite, and TypeScript. The browser uses same-origin `/api` routes. The hosted frontend forwards these to the Azure backend through `vercel.json`.
- Backend is a separate Node.js 22.13+ TypeScript package with Fastify 5 and SQLite via `node:sqlite`. Use Fastify JSON Schema and AJV for request validation.
- Use pnpm 10.12.1. See the [Windows launcher guide](../../scripts/README.md) for Docker and Kiro prerequisites.
- The API and worker share a local database. Versioned migrations, busy handling, fencing, and lease expiry protect job transitions. Use cleanup proof for the exact execution before recovery.

## Execution

- Fetch only through the controlled GitHub acquisition path. The hosted demo uses a pinned full commit SHA. Local public intake can resolve the submitted repository to a fixed revision and report what was checked.
- Use separate disposable, non-root containers with dropped capabilities, resource limits, timeouts, and confirmed cleanup. Acquiring dependencies requires controlled registry access. Builds and tests use network isolation.
- Install from validated lockfiles with lifecycle hooks disabled. A supported nested npm layout has its own validated child manifest and lockfile. Broader advisory lockfile assessment can report a download plan before the corresponding installer is available.
- Protect job tokens and secrets. Keep bearer credentials out of URLs, logs, and events. Use owner authorization and no-store responses for job data.
- Reject unconfirmed isolation, cleanup, or verification. Infrastructure errors belong in job metadata. The original repository remains untouched.

## Kiro and verification

- The hosted Analyst and Fixer use bounded repository evidence and produce a diagnosis and a proposal. The report chatbot receives selected result facts. The Tester depends on measured Docker results.
- Keep project files and subprocess output untrusted. Model output cannot override container configuration or execution policy.
- Preserve observed build and test outcomes, including skipped steps. Include a downloadable diff only for a verified repair.
- Record which work Kiro authored and which checks the team or Codex ran. The [development record](../../backend/DEVELOPMENT.md) carries the detailed history.
