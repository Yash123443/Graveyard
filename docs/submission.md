# GRAVEYARD: Kiroween 2026 submission notes

Internal working document. Nothing here is submitted. Rules: https://kiroween.devpost.com/rules (re-read before submitting; this file summarizes them and could be out of date).

## Deadline

Official: **Dec 4, 2026, 2:00 pm Pacific = Dec 5, 2026, 3:30 am IST.** Set an earlier internal deadline (suggest at least 24 hours before) because the video upload and the repository check are the likely last-minute failures. The team's own internal deadline may differ from this.

## Requirements checklist

| Requirement | Status |
|---|---|
| Functional app URL or working test access | **Open.** Only a local Windows launcher exists (Docker, `kiro-cli`, local images). No hosted URL. Decide: provide a hosted instance, or provide test access instructions and say so plainly. Do not invent a URL. |
| Public GitHub source with root `.kiro/` tracked | **Release branch needs attention.** The [project repository](https://github.com/Yash123443/Graveyard) is public. Its default branch is `main`, which contains only `.gitattributes` at the checked ref. The working `backend` branch tracks nine `.kiro/` files. Give reviewers the finished source branch and verify it while signed out. |
| Detectable open-source LICENSE | **Missing.** No `LICENSE` file at the root. Team decision required; this document does not choose one. |
| Public YouTube video under 3 min | **Not recorded.** Only a plan below. |
| Category | Suggested: **Resurrection** (abandoned repositories brought back). Confirm against the rules page. |
| Kiro use write-up | Draft below. |

## Outstanding links and rights

- Hosted app URL or test-access method: not decided.
- Public source: [GRAVEYARD](https://github.com/Yash123443/Graveyard). Coordinate which branch becomes the submission branch before sharing the final link.
- LICENSE: team decision on which license, and whether all contributors agree.
- Asset rights review: `public/models`, `public/sounds`, `assets-source/` (including `dead-tree.glb`), fonts and any other third-party media need a recorded source and license or permission. Not reviewed here. Confirm each asset can be published under the chosen license, or exclude it.
- Demo fixture `Yash123443/graveyard-npm-repair-fixture`: confirm it is public, owned by the team, and licensed for the demo.
- YouTube video URL: none yet. Check any music or sound in the video against the rights review.
- Teammate (frontend) and any contributor consent to publication.

## Devpost description (paste-ready)

**Inspiration.** Thousands of useful repositories die the same way: the build breaks, nobody fixes it, and the project is buried. We wanted to make that loss visible, then see whether a repair could be proven rather than guessed.

**What it does.** GRAVEYARD opens in a 3D cemetery where each gravestone is an abandoned repository. At the finale you enter a real repair workspace. You paste a public GitHub repository, consent to sending its build file to Kiro, and watch live stages as the job runs. Kiro CLI acts as Analyst, diagnosing the failure from redacted build evidence, and as Fixer, proposing one bounded patch. A separate Tester, which is not Kiro, applies the patch to a disposable copy and runs the real install, build and tests offline in a Docker container with no network. Only if the patched copy builds and at least one test passes does the workspace show a verified repair and offer a `.diff` download. Your original repository is never modified.

**How we built it.** The frontend is React 19, Three.js and Vite. The backend is Fastify 5, TypeScript and SQLite (`node:sqlite`) with leased jobs, an SSE event feed and an owner-token API. A separate worker runs disposable, non-root Docker containers with dropped capabilities, resource limits and confirmed cleanup. We used Kiro CLI to implement backend and repair-workspace milestones. Kiro CLI also runs inside the product as the Analyst and Fixer.

**Challenges.** Safe dependency acquisition. We use a controlled registry-only phase through a single-host proxy, then run everything else with network `none`. We also had to keep failures honest: inconclusive checks are "not run", not failures, and a diagnosis is never presented as a repair.

**Accomplishments.** A real end-to-end repair of a pinned public fixture, verified by an independent offline Tester, with a downloadable diff. Fail-closed behavior when Docker, isolation or cleanup cannot be confirmed.

**What we learned.** Bound the agent's inputs and outputs, and verify with something that is not the agent.

**What's next.** Wider repository classes, applying a verified patch as a pull request, and hosted access.

**Honest scope.** Supports one narrow class of pinned public Node repositories (root build script `node FILE`, `node --test`, small lockfile v3, at most 100 files and 1 MiB). It is not a general repair service. Today it runs locally, not as a hosted deployment.

**Built with.** Kiro CLI, React, Three.js, Vite, TypeScript, Fastify, SQLite, Docker, Node.js.

## Kiro write-up

Sources: [.kiro/KIRO_USAGE.md](../.kiro/KIRO_USAGE.md), [.kiro/PROJECT.md](../.kiro/PROJECT.md), [.kiro/specs/backend-foundation/](../.kiro/specs/backend-foundation/) (requirements, design, tasks), [.kiro/steering/](../.kiro/steering/) (`product.md`, `tech.md`, `structure.md`).

**Kiro at development time.**
- Worked in bounded requests, one milestone at a time, with focused context and explicit "do not touch" lists (for example, backend only, no shell, no frontend). The usage record lists each request.
- Kiro wrote the backend foundation (Fastify app, config, SQLite migrations, token utilities, job routes, cancel, SSE events, lease primitives), the Docker sandbox adapter, node fixture and offline `npm ci` runners, the egress proxy and registry acquisition, the worker and result endpoint, the repair verifier, and the frontend repair workspace (router, API client, SSE parser, job hook, UI).
- The spec in `.kiro/specs/backend-foundation/` (requirements, design, tasks) was a Kiro-generated draft, condensed and revised. The three steering files were written by Kiro from the project record and design, and they fix the rules every later request had to respect: preserve the 3D scene, backend writes only under `backend/` and `.kiro/`, no Zod beside AJV, network `none` by default, fail closed.
- Many requests ran with no shell, so Kiro's output was compiled and tested by others, and the usage record keeps "written, not compiled or run" separate from externally verified results. External review applied corrections (for example the Fastify pin, error-handler types, the `json-file` log driver, the IPv4-only proxy fix). Those corrections are not attributed to Kiro.
- Division of labor stated in the repo: Kiro wrote the code; an external assistant (Codex) reviewed, ran the tests and ran the demo.
- Credit use was tracked as a snapshot, not a current balance (see the usage file).

**Kiro at run time.** With `GRAVEYARD_WORKER_AGENTS=kiro-v2`, the worker calls the logged-in `kiro-cli` as Analyst and Fixer. It sends only the declared script commands, redacted bounded stage output and the complete build entry file (at most 4 KiB). The Fixer output is a proposal for the complete root build entry file. Oversized proposals are rejected. The independent Tester decides the outcome.

**What Kiro did not do.** It does not verify its own patches, and it does not run repository code.

## Narrated shot list (target 2:40, hard cap 3:00)

Status: **planned, not recorded.** Before recording, do a full rehearsal and use the real run. Keep the real wait honest: speed up the footage with a visible on-screen note, or cut with a caption. Do not stage or fake results.

| Time | Shot | Narration |
|---|---|---|
| 0:00 to 0:15 | Cemetery intro: gate opens, camera moves among graves | "Every abandoned repository is a grave. This is GRAVEYARD." |
| 0:15 to 0:35 | Finale, click OPEN REPAIR WORKSPACE | "Behind the cinematics is a real repair workspace, built with Kiro CLI." |
| 0:35 to 0:55 | Workspace with Backend online. Paste the demo URL, tick consent | "I paste a public repository whose build is broken, and consent to send its build file to Kiro." |
| 0:55 to 1:35 | Live event feed: queued, cloning, analyzing, diagnosing | "Kiro, running as Analyst, reads bounded evidence and diagnoses the failure." |
| 1:35 to 2:05 | Repairing, building, testing, verifying | "Kiro, as Fixer, proposes one patch. A separate Tester, not Kiro, applies it to a disposable copy and runs the build and tests offline in Docker." |
| 2:05 to 2:25 | Verified repair with diff; click download; open the `.diff` | "Verified. The diff changes only the inverted guard. The original is untouched." |
| 2:25 to 2:40 | Optional: another URL is refused with the demo gate message. Then `.kiro/` folder | "Support is narrow and honest. Kiro built this from specs and steering, and runs inside it." |

## Recorded local test versus planned video

- **December 3, 2026 rehearsal.** The live workspace on port 3000 returned **Repair verified** for `yash123443/graveyard-npm-repair-fixture`. The original build exited with code 1. The proposed patch replaced one line in `build.js`; the patched build and one original test passed. The report offered the verified diff. The backend test run passed 1,565 tests with 20 skipped.
- **Recorded (written record, not video):** scripts/README.md logs a local Windows run on 2026-11-17 by Codex: launcher on ports 3010 and 3011, live Kiro repair of the pinned fixture verified, `.diff` downloaded, wrong-URL error shown, Ctrl+C cleanup. That is text evidence of a local run, not a hosted app and not a public video.
- **Planned:** the YouTube video above. It does not exist. Do not link or claim it until it is public.

## Rehearsal checklist

- [ ] Docker Desktop started (Linux containers) and `node:22-alpine` and `alpine/git:2.47.2` present locally.
- [ ] `kiro-cli` logged in and credits available (usage file notes throttling is possible).
- [ ] `pnpm install` done in the root and in `backend/`.
- [ ] `.\scripts\start-demo.ps1 -Check` exits 0.
- [ ] Full dry run: launch, submit the demo URL (try lowercase if the mixed-case form is rejected), see a verified repair, download the `.diff`, confirm it changes only the guard.
- [ ] For the unsupported-URL demonstration, choose **New investigation** and enter a different repository. Confirm the demo explains which repository it accepts.
- [ ] Ctrl+C cleanup finishes without errors.
- [ ] Time the run. If the live run is long, plan the speed-up or cut and its caption.
- [ ] Screen recorder, microphone and resolution checked. No tokens, credentials or personal paths on screen.
- [ ] Audio and music rights checked for the video.
- [ ] Total length under 3:00 after export.
- [ ] Upload to YouTube as public, verify playback while logged out.

## Before submitting

- [ ] LICENSE decision made and file added by the team.
- [ ] Asset rights review done.
- [ ] Public repository with `.kiro/` visible on GitHub and the license detected.
- [ ] Access method for judges decided and tested from a clean machine.
- [ ] Category chosen, write-up pasted, video link added.
- [ ] Re-read https://kiroween.devpost.com/rules for any change.
