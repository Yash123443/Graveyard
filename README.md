# GRAVEYARD

GRAVEYARD turns an abandoned GitHub repository into a gravestone, then tries to bring it back. It has two parts.

1. **Cinematic cemetery.** A React / Three.js scene (gate, camera, stories, audio, characters). It is an intro. It repairs nothing.
2. **Repair workspace** (`#/workspace`). A separate, non-3D UI connected to a real backend. You submit a repository URL with explicit consent, watch a live event feed, and receive a verified repair as a downloadable `.diff`.

The intro's finale links to the workspace. There is no OAuth. The job token lives in `sessionStorage` only.

> **Status.** This runs locally on Windows. There is no hosted deployment and no recorded video yet. See [docs/submission.md](docs/submission.md) for what is still outstanding.
> **License.** GRAVEYARD’s original code and documentation are available under the [MIT License](LICENSE). Third-party packages, fonts, models, audio, and other media retain their own terms.

## How a repair works

| Role | Runs as | Job |
|---|---|---|
| Analyst | Kiro CLI (`kiro-cli`), at runtime | Reads bounded, redacted build evidence and diagnoses the failure |
| Fixer | Kiro CLI, at runtime | Proposes one bounded single-file patch. Oversized proposals are rejected, not truncated |
| Tester | Independent offline runner (not Kiro) | Applies the patch in memory to a disposable copy, then runs the real install, build and test in a Docker container with network `none` |

A repair is reported as verified only when the Tester observed a passing build and at least one passing test on the patched copy, with confirmed container cleanup. The original repository is never modified (`repair.patchApplied` stays false).

Kiro CLI was also the development tool: Kiro wrote the backend and workspace code from the specs and steering in [.kiro/](.kiro/). See [.kiro/KIRO_USAGE.md](.kiro/KIRO_USAGE.md).

## Deploy the frontend to Vercel

Import the repository with `main` as the production branch and the repository root as the project root. Use the **Vite** preset, build command `pnpm build`, and output directory `dist`.

Vercel serves the cemetery and workspace interface. The full repair flow needs a separate host running the Fastify API and Docker worker with Kiro CLI. Before offering repairs from Vercel, route the site's `/api/*` requests to that host, including rewriting `/api/health` to the backend's `/health` route. The local Vite proxy is used during development.

## Run the demo (Windows)

Details and the full behavior description: [scripts/README.md](scripts/README.md).

**Prerequisites**

- Windows with Docker Desktop running (Linux containers).
- `kiro-cli` installed and logged in. The launcher cannot check the login.
- Node >= 22.13 and `pnpm install` already run in the repository root and in `backend/` (the launcher itself does not use pnpm; the repo pins pnpm 10.12.1).
- Local Docker images `node:22-alpine` and `alpine/git:2.47.2`. The launcher never pulls them.
- Outbound access to github.com and registry.npmjs.org from Docker.

**Commands**, from the repository root:

```powershell
.\scripts\start-demo.ps1 -Check   # read-only readiness check, starts nothing
.\scripts\start-demo.ps1          # launch on port 3010
.\scripts\start-demo.ps1 -Port 3020   # optional port, 1024-65535
```

Open the printed main site at `http://127.0.0.1:3010/`, choose **Open repair workspace**, then **Use demo repository**. Review the consent and start the investigation. The report shows the original checks and the checks after the patch. Download the verified diff or open **Ask about this result** to ask Kiro about the run. Stop with Ctrl+C and wait for cleanup.

Submitting a job sends the fixture's bounded build-entry source (the one build file, at most 4 KiB, plus redacted build output) to live Kiro.

## Public demo repository

`https://github.com/Yash123443/graveyard-npm-repair-fixture`

The default launcher accepts this repository at commit `f3fe0aadbc7b62b28d583e21879ad8bb47f90751`. Its example button fills the URL for you.

The fixture has an inverted guard in its build script. The verified repair changes only that guard.

## Actual support

This is a narrow, bounded demo, not a general repair service.

- Only an operator-pinned public GitHub repository at a full 40-character SHA. No branch, tag or HEAD resolution in the demo.
- Root `package.json` with `scripts.build` of the form `node FILE` and `scripts.test` of `node --test` or `node --test FILE`.
- Small lockfile v3, no pre/post hooks, at most 100 files and 1 MiB, and a build that actually fails.
- One patch class: the complete root build entry file.
- Anything else ends as `unsupported-repository` or `repository-failing`. Nothing outside the class is executed.
- A verified repair is not guaranteed even inside the class. Another repository is untested and unverified.

Not implemented: arbitrary-repository acquisition, applying a patch to a real repository, a patch endpoint, API-managed worker supervision, a hosted deployment.

## What was measured

Recorded in [scripts/README.md](scripts/README.md) (Codex, 2026-11-17, one local Windows machine): the launcher ran on ports 3010 and 3011; with live Kiro the pinned fixture repair was verified; the browser downloaded a `.diff` changing only the inverted guard; a wrong URL showed a clear error and created no job; Ctrl+C cleaned up. Earlier backend results (162 tests at the 2026-11-11 baseline, later suites, real-Docker runs) are logged in [.kiro/PROJECT.md](.kiro/PROJECT.md) and [backend/DEVELOPMENT.md](backend/DEVELOPMENT.md). Those logs, not this README, are the source of truth for verification status.

## Repository map

| Path | Purpose |
|---|---|
| `src/` | Frontend: 3D intro, `AppRouter.tsx`, `workspace/` |
| `public/` | Models and sounds |
| `scripts/` | Launcher and verification scripts |
| `backend/` | Fastify 5 / TypeScript / `node:sqlite` API and worker |
| `.kiro/` | Project record, Kiro usage, specs, steering |

## Frontend checks

```powershell
node scripts/verify-workspace.mjs
node scripts/verify-scene.mjs
```
