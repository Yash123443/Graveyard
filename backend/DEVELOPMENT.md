# Backend development record

Project owner: Yash. Branch: backend.

## 2026-12-04 (later): npm-modern-v1 lock planning and larger reads

Kiro CLI with Claude Opus 5.5 wrote the planner. Codex wired the assessment into the public npm worker and verified it against TRACEWISE. The planner selected 49 root and 54 frontend downloads for Linux x64 with musl. The modern path is advisory. TRACEWISE builds still use the prepared image.

**Planner (`npm-modern-lock.ts`, pure).** `planModernLock(packageJson, lock, { target, includeDev, limits? })` evaluates one npm directory for one explicit target platform (`NODE_ALPINE_X64` = linux/x64/musl, the `node:22-alpine` sandbox). Accepted: lockfile v3 only, scoped and nested `node_modules` keys (depth <= 8), `resolved` exactly the canonical `https://registry.npmjs.org/<name>/-/<unscoped>-<version>.tgz`, exactly one canonical sha512 integrity, known npm entry fields only, range or dist-tag specs only, root maps equal to package.json. `os`/`cpu`/`libc` follow npm-install-checks' `checkPlatform`. A mismatched optional package is skipped, a mismatched required one is refused, and nothing is aliased or rewritten. Edges are resolved with node's lookup rule; the optional-only subtree of a skipped package is skipped; required edges into skipped packages, missing dependencies and extraneous entries are refused. `hasInstallScript` on an installed package is listed in `installScriptsNotRun` (the install always uses `--ignore-scripts`); on a skipped package it is ignored (the `fsevents` marker on Linux). Hard ceilings: package.json 64 KiB, lock 1 MiB, 1500 packages, 200 deps per map, tarball 32 MiB and 512 MiB in total (the last two are for the downloader that does not exist yet). Refusals carry at most 40 findings, at most 5 per code, plus a count for every code. The output plan lists the installs and the distinct downloads by URL. `verifyPlannedTarball` checks one downloaded tarball (planned URL, size, gzip magic, SHA-512 equal to the lock).

**Larger reads (`github-source.ts`).** `readRootFiles(executor, info, { lockfileBytes })` raises the cap for the root and nested `package-lock.json` only (64 KiB to 1 MiB). With the option, every blob read must hash (`gitBlobId`, SHA-1 of `blob <n>\0<bytes>`) to the id `git ls-tree` listed, otherwise the file is unusable. The public npm build mode enables the larger reads for its advisory assessment.

**Advisory findings (`npm-nested-policy.ts`).** The worker adds a `modern-profile-assessed` finding per npm directory when the existing installer declines a repository. Each finding reports the download plan size or the reason planning failed. The assessment targets Linux x64 with musl. The execution policy still controls whether the worker installs dependencies.

**Not done (blockers for running TRACEWISE).** (1) A registry acquisition for the plan. The current one exports the cache as a single base64 JSON line (128 KiB, 8 MiB in dev mode), and its cache verifier accepts at most 8 flat unscoped packages (`tarballKey` builds unscoped URLs only). A real frontend needs tens of MB, so the follow-up must stream tarballs one by one, check each with `verifyPlannedTarball`, and build the cacache on the host. The network-phase container must not run project code. (2) Larger snapshot and tmpfs bounds for the source tree (100 files / 1 MiB now). (3) Install-count checks in the driver for skipped optional packages (`added N` must equal `installs.length`; unobserved). (4) The config variable and wiring for (1) through (3). The cacache key and metadata layout for scoped packages has not been observed.

**Tests.** `src/test/npm-modern-lock.test.ts`: helpers (URLs, canonical integrity, platform semantics, target validation), a Vite-like frontend planned for musl, glibc and arm64, the dev-omitted install set, nested duplicates, per-code refusals, bounded findings, limits, a lock larger than 64 KiB, the tarball check, byte-identity reads (legacy cap kept, substituted blob refused, nested large lock), and the advisory findings. Not run.

```powershell
cd backend
pnpm exec tsc -p tsconfig.json
pnpm exec tsc -p tsconfig.test.json
node --test dist-test/test/npm-modern-lock.test.js dist-test/test/npm-nested.test.js dist-test/test/github-runner.test.js
```

## 2026-12-04: project detection and root + child npm installs

Implemented by Kiro CLI with Claude Opus 5.5. Codex compiled and tested the changes separately. An offline Docker fixture installed the root and `Frontend` packages, built, passed its test and confirmed staging and container cleanup. The real TRACEWISE commit was identified as an unsupported repository without its prepared image. The report cited the frontend lockfile size and platform-specific and optional dependencies in the root lockfile.

**Switch.** No new variable. It is part of the existing npm-scripts mode (`GRAVEYARD_GITHUB_NPM_SCRIPTS=1`) and needs configured registry egress. With the mode off, behaviour is unchanged.

**Detection (`project-detect.ts`).** `git-acquisition.ts` now also collects marker paths (root files and files one directory deep, at most 64, never below `node_modules`) from the same validated `ls-tree -r` listing and passes them to the hook as `HandoffInfo.layout`. Detection uses presence only plus the root package.json text. It reports npm, pnpm, Yarn (classic or Berry), Bun, workspaces (`package.json` workspaces, `pnpm-workspace.yaml`, lerna, nx, turbo), other languages (Python, Go, Rust, Java, Ruby, PHP, Elixir, Swift, CMake, Deno, .NET), the declared `scripts.build`/`scripts.test`, install hooks and the nested hook. Unsupported and source-inspected results gain `projectDetection` when a layout exists. A refused npm-scripts plan gets detection findings in front (`package-manager-not-supported`, `workspaces-not-supported`, `install-hook-not-supported`, `nested-install-unsupported`). Detection never makes a repository runnable.

**pnpm and Yarn are detected, not run.** The host verifies only npm cacache exports against package-lock integrities (`npm-registry-cache.ts`). pnpm needs its own store and usually a corepack download of pnpm; Yarn needs its own cache format (Berry also corepack and plugins). Running them would need unverified caches or wider egress. `yarn-classic-policy.ts` stays unwired.

**Root + child layout (`npm-nested-policy.ts`).** Only a root `scripts.postinstall` of exactly `npm --prefix <dir> install` or `npm --prefix <dir> ci` (one plain directory name, never `node_modules`, no extra flags or whitespace) is recognized. That is the TRACEWISE hook `npm --prefix Frontend install`. The hook is never executed. `github-source.ts` reads `<dir>/package.json` and `<dir>/package-lock.json` as raw blobs with the same 64 KiB cap. Root and child are validated independently with the existing gates: the root with only that postinstall removed (any other install script still refuses), the child with its own install scripts refused and no pre/post hook of any declared script. A root with no dependencies and a lock with only its root entry is accepted as "nothing to install". All per-directory bounds are unchanged (at most 8 flat unscoped registry packages, 64 KiB lock, sha512 integrity, no platform-filtered packages).

**Execution.** `GithubJobRunner.runNestedNpmScripts` acquires the root (`<uuid>-npm:<n>`, the job's run directory) and the child (`<uuid>-npmn:<n>`, its own `run-job-<sha256(id)>` directory) strictly one after the other through the unchanged `NpmRegistryAcquisition` (`runAcquisitionsThenOffline` in `registry-pipeline.ts`). The child acquisition gets the child's sanitized manifest only. The snapshot must hold the child files byte for byte and no `<dir>/.npmrc` or `<dir>/npm-shrinkwrap.json`. `NpmScriptsPipeline` mounts the child cache read-only at `/npm-cache-nested` and stages a fixed plan file plus the child manifest. The driver runs `npm ci --offline --ignore-scripts` in the root (skipped for an empty root) and then in `<dir>`, within the one 40 s install budget, checks each `added N packages` against its lock, restores both original manifests for the build, and protects both lockfiles and manifests before the tests. Network `none`, uid, capabilities, memory, pids, time and output bounds are unchanged. No agent or repair verification runs for this layout. Results add `nestedInstall`.

**Cleanup.** The child run directory is removed before the result is recorded; if that fails the job fails as infrastructure. The same 1 GiB free-space guard as public builds applies before it is created. `cleanup()` now also proves the `-npmn` acquisition container absent and removes its run directory, whatever the current plan, so recovery stays deterministic.

**Tests.** `src/test/npm-nested.test.ts` (fakes only): hook recognition, layout collection, pnpm/Yarn/workspaces/non-Node findings, nested plan happy path and empty root, missing/unusable/unsafe child locks, the 8-package bound per directory, child and root hooks, driver install order and caches, count mismatch, tampered child files, plan-file refusals, pipeline pre-flight, the acquisition gate, snapshot binding, runner wiring and recovery. One existing `readRootFiles` test in `github-runner.test.ts` was updated because the child blobs are now read.

**TRACEWISE gap.** TRACEWISE (`76a170d2415cc2bab41874d2781a5b237266d7eb`) has the recognized hook, so it now reaches this path, but it is expected to be reported as `unsupported-repository` with `nested-policy-rejected` or `dependency-policy-rejected` findings, not run. A Vite/React frontend lock normally has hundreds of packages, scoped and nested `node_modules` paths, platform-filtered optional packages (esbuild, rollup) and a lock over 64 KiB; each exceeds the existing operator gate, the 64-file/128 KiB (8 MiB dev) acquisition export, the 8-package cache verifier and the 100-file/1 MiB snapshot. Widening those is a separate, security-relevant change (cache verifier for scoped and nested paths, a platform-selection rule for optional packages, larger export and tmpfs bounds) and was not done. The operator seed-image pilot (`tracewise-pilot.ts`) is unchanged.

**Verify.**

```powershell
cd backend
pnpm exec tsc -p tsconfig.json
pnpm exec tsc -p tsconfig.test.json
node --test dist-test/test/npm-nested.test.js dist-test/test/npm-scripts.test.js dist-test/test/github-runner.test.js dist-test/test/git-acquisition.test.js
pnpm test
```

Real repositories (needs the existing GitHub flow, registry egress and `GRAVEYARD_GITHUB_NPM_SCRIPTS=1`): pin TRACEWISE at the commit above and confirm the stored result lists the exact gate findings for `Frontend/`; pin a small public repo whose root postinstall is `npm --prefix <dir> install` with at most 8 flat packages per directory and confirm `nestedInstall`, two registry acquisitions (`-npm` and `-npmn`) and `verified` or `repository-failing`; pin a pnpm and a Yarn repository and confirm `package-manager-not-supported` with nothing acquired. After each job, `docker ps -a --filter label=graveyard.npm-acquisition-id` must be empty and the runs root must contain no `run-job-*` directory.

## 2026-11-19: opt-in TypeScript build and test

Kiro CLI implemented the shared opt-in dependency policy, worker wiring, and regression tests. Codex added a bounded 8 MiB cache handoff for lockfiles with dev-only packages, direct Node invocation for simple `tsc` scripts on the existing `noexec` work volume, and the browser demo harness wiring. See the README for the enabled profile and its limits.

- Both TypeScript builds and 354 focused tests passed.
- The live registry harness fetched and integrity-checked `typescript@5.9.3` from npm. The handoff contained 4,378,149 bytes and the local sample passed network-disabled install, `tsc -p tsconfig.json`, and `node --test test.mjs`.
- The existing pinned public repair fixture returned `repair-verified` with live Kiro through the local Workspace API while the dev-dependency option was enabled. The TypeScript sample was local, so this run does not demonstrate public TypeScript repair.

## 2026-11-16: opt-in verified Kiro repair for the pinned npm-scripts profile (written, NOT compiled or run)

Written without a shell, git or any command; nothing here has been compiled or tested, so every statement below describes intended behaviour only. Record external results here once an operator has run `tsc -p tsconfig.json`, `tsc -p tsconfig.test.json` and the suite.

**Switch.** No new variable. It needs the existing `GRAVEYARD_GITHUB_NPM_SCRIPTS=1` (pinned repositories only) AND the existing explicit agent setup (`GRAVEYARD_WORKER_AGENTS=kiro-v2|kiro-v3`). With agents off, or for unpinned and static flows, behaviour is unchanged and no source leaves the host.

**Scope (`npm-scripts-repair.ts`, `build-entry.ts`).** Repair is considered only when the baseline of the unmodified snapshot failed at the build stage (nonzero `npm run build` exit) with prepare and install observed passed, the test stage not run, and cleanup plus staging removal confirmed for exactly the baseline execution id; and `scripts.build` is exactly `node FILE` or `node ./FILE`, FILE a safe root-level `.mjs`/`.cjs`/`.js` name (no directory, extra dots, dotfile, or `test`/`spec` in the name). Anything else keeps the earlier result with an added fixed `repairEligibility` note and no model contact.

**Evidence.** Bounded redacted stage evidence, the two declared script commands (kind `manifest`, no path) and the complete build entry as the only file item. The file is sent only if it is at most 4096 bytes, has no control characters or CR, ends in a newline and is unchanged by secret redaction. Otherwise only the Analyst runs and the Fixer is skipped (`fixer.status: "not-attempted"`, `repairEligibility.skipped: "build-source-unsuitable"`). The original used to apply is re-read from the host snapshot and must equal the text the agents saw; a truncated or redacted original is never applied.

**Apply and verify.** `applyBuildPatch(original, diff, target = "build.mjs")` in `repair-verifier.ts` was generalised (legacy callers unchanged) and re-validates a single-path diff against exact context in memory. The patched file goes into an audited copy of the snapshot: a fresh `run-<hex>` directory under the same run directory, regular files and directories only (no symlinks), exclusive creates, snapshot export bounds, all other files byte-identical, re-read and hash-compared before anything runs. The baseline snapshot is only read. The existing `NpmScriptsPipeline` then runs prepare/install/build/original tests offline with the SAME verified cache directory and the execution id `<job>-fix:<n>`. The copy is removed on every path (`removeRunDir`).

**Verdicts.** `verified` only for pipeline success, Tester `passed`, all four stages observed passed, confirmed container cleanup, removed staging and a removed copy. Observed failure is `tested-failing`. Refusals are `not-attempted` with a fixed reason. A run without a verdict but with confirmed cleanup is `not-attempted` / `verification-inconclusive` (baseline result and advisory outcomes are kept). Unconfirmed cleanup, an unremovable copy, a wrong execution id or an abort fails or aborts the job (no result); `GithubJobRunner.cleanup()` additionally proves `<job>-fix:<n>` absent when this mode and agents are configured, so retries wait for that proof.

**Result gate (`result-view.ts`).** `verificationHolds` now dispatches on `patchClass`: `root-build-mjs-only` (legacy logic untouched) and `npm-scripts-build-entry`, which re-checks `runMode`, the single `targetPath`, the diff headers and sha256, `fixer.files`, file hashes, `distinctExecutionId`, `sameCache`, baseline failed at build with prepare/install passed, cleanup flags and (for verified) all four patched stages. Failing any check downgrades to `failing-with-patch-proposal`.

**Tests.** `src/test/npm-scripts-repair.test.ts` (fakes only): success, out-of-scope proposal, no-patch, unsuitable source, tested failure, inconclusive run, unconfirmed cleanup, wrong execution id, abort, agents off, ineligible failures, verifier refusals (stale evidence, hunk mismatch, symlink, no-op/empty, bad ids), cleanup of the repair id, and result-gate tamper cases.

**Gaps.** Not compiled, not run, no real Docker, GitHub or live Kiro run. The in-container driver, snapshot copy and `removeRunDir` bounds (500 entries) were reasoned about, not measured. The workspace UI still saves a verified diff under its existing filename logic and was not changed; the result carries `verification.targetPath` for a later UI change. A passing re-run is not a review of the patch.

## 2026-11-06 — foundation milestone

One bounded Kiro CLI implementation request read the backend requirements/design and created the package, TypeScript configuration, Fastify app, environment validation, server startup/shutdown, 16 tests, environment example and README. Kiro was instructed to write only under backend/ and not run shell commands or modify the frontend.

Review revisions: upgraded Kiro's Fastify 5.4.0 pin to 5.12.8 after the dependency audit reported vulnerabilities; adapted the error handler for unknown error types and generic client messages; removed deprecated logging configuration; ignored compiled test artifacts; clarified isolated installation and simplified the test command. Dependency installation generated backend/pnpm-lock.yaml with pnpm 10.12.1.

Verification: backend TypeScript build passed; 16 tests passed on Node 26.7.0; production dependency audit reported no known vulnerabilities. A temporary localhost server returned HTTP 200 with the expected health JSON. These checks establish only the foundation, not repository diagnosis or repair.

---

## 2026-11-07 — job persistence milestone (initial)

One bounded Kiro CLI request implemented: node:sqlite db module, token utilities, URL validator, jobs repository, POST/GET route handlers, DATABASE_PATH config, app wiring, and tests. See files listed in the correction entry below.

---

## 2026-11-07 — job persistence milestone corrections

A second bounded Kiro CLI request applied corrections following external review of the initial implementation. The test suite had not yet been executed; failures were identified by review, not by a run.

### Corrections applied by Kiro

**app.ts**
- Added `ajv.customOptions: { coerceTypes: false, removeAdditional: false }`.  Without this, Fastify's default AJV instance coerces `"true"` to `true` (passing the boolean consent schema) and silently strips extra properties.
- Added `bodyLimit: 8192` (8 KiB).  Requests exceeding this limit receive 413.
- Added `logger.redact: ["req.headers.authorization"]` so the raw Bearer token never appears in logs.
- Removed incorrect claim that node:sqlite was stabilised on Node.js 22.13.0; the API is experimental on Node.js 22.x.

**db.ts**
- `openDatabase` now closes the handle and re-throws if any pragma or migration step fails, so callers never receive a partially-initialised database.
- `migrate_v1` now uses explicit `BEGIN` / `COMMIT` / `ROLLBACK` statements (not `db.exec` multi-statement) so a migration failure rolls back cleanly.
- `runMigrations` now throws if the on-disk `user_version` exceeds `CURRENT_SCHEMA_VERSION`, preventing a newer-build database from being silently opened by an older build.

**routes/jobs.ts**
- Added an `onRequest` hook that sets `Cache-Control: no-store` on every `/api/jobs*` response, including error replies produced by Fastify before the handler runs (schema validation failures, body-limit errors).
- Replaced the previous ad-hoc Authorization checks with a strict regex `/^Bearer [0-9a-f]{64}$/`.  Any header that does not match (missing, wrong scheme, wrong length, uppercase hex, non-hex) returns 401.
- Both "wrong token on a real job" and "unknown job ID with a well-formed token" now return 403 with an identical body.  When the job is not found, a constant-time comparison against a static dummy hash is performed, so timing cannot distinguish the two cases.  Removed previous false claim that a 404 is safe because the caller "proved" something.

**url.ts**
- Repository segment now uses `/^[A-Za-z0-9_.-]+$/` to permit dots (e.g. `user.github.io`, `my.project`).  The exact strings `.` and `..` are rejected explicitly.  The `./` and `..` substring guards still reject dot-segment traversal sequences.
- Owner segment retains `/^[A-Za-z0-9][A-Za-z0-9_-]*$/` (no dots; GitHub enforces this for org/user names).  Must also start with alphanumeric to reject leading-hyphen names.

**.env.example**
- Added `DATABASE_PATH` entry with default value and comment.

**jobs.test.ts** (full rewrite to remove `require()` calls in ESM and add missing cases)
- All imports are top-level ESM; removed inline `require()` closures that were incorrect in an ESM module.
- Uses production `createJob` (imported from `../jobs.js`) for all direct-DB tests; no duplicate SQL implementation.
- Auth tests reflect corrected model: 401 for malformed header; 403 for both wrong-token on real job and well-formed token on unknown job; test verifies identical response bodies for both 403 cases.
- Added: oversized body → 413; dotted repo name accepted; close/reopen app with original token → 200; future schema version rejection; atomic rollback test using a trigger on `job_events`.

### Tests pending re-execution

The corrected test suite compiles to `dist-test/test/*.js`.  Tests must be run locally via `pnpm test` on Node.js ≥ 22.13.0.  Results are not available in this record; Kiro was instructed not to run shell commands.  Human review and a local test run are required before merging.

---

## 2026-11-07 — cancel endpoint and cleanup (Kiro authored)

A bounded Kiro CLI request applied the following changes.  All edits are Kiro-authored; external review and a local test run are required before merging.  Last externally verified baseline: 101 tests passed.

### Changes

**src/jobs.ts**
- Added `cancelJob(db, jobId)`: conditional UPDATE `status = 'queued' → 'cancelled'` and INSERT of a `cancelled` event in a single atomic transaction.  Returns `{ outcome: "cancelled" | "conflict", job }`.  The `stage` column is deliberately unchanged.  Rollback covers both the UPDATE and the event INSERT; trigger-induced event failures leave status as `queued`.

**src/routes/jobs.ts**
- Added `POST /api/jobs/:id/cancel` route with identical Bearer auth to GET (401 malformed, 403 wrong/unknown token).  200 returns updated metadata; 409 when `cancelJob` returns conflict (already cancelled, terminal, or running).  Covered by the shared `Cache-Control: no-store` hook.

**src/app.ts**
- Fixed `setErrorHandler`: AJV schema validation errors (statusCode 400 with a `validation` array) are now mapped to 422.  Body-size errors (413 from Fastify's `bodyLimit`) pass through unchanged.

**src/url.ts**
- Removed the raw substring dot-segment guard (`raw.includes('./') || raw.includes('..')`).  Exact dot-segment rejection (`.` and `..` as repo names) is handled at the segment-validation step.  Traversal sequences like `/../` or `/owner/..` are caught by the segment count check or the exact-name check without a raw scan, allowing normal dotted names such as `user.github.io`.

**src/test/jobs.test.ts**
- Added cancel test suites: owner cancellation (200, stage unchanged, updatedAt updated, GET reflects cancelled, no token_hash exposure), auth cases (401/403 no mutation, Cache-Control), 409 conflict cases (repeat cancel, no duplicate event, response shape, Cache-Control), and DB-level persistence / trigger-rollback tests for `cancelJob`.
- Added import for `cancelJob as dbCancelJob` from `../jobs.js`.

**README.md / DEVELOPMENT.md**
- Endpoint table and docs updated to include `POST /api/jobs/:id/cancel`.
- Cancel moved out of the "not yet implemented" section.
- DEVELOPMENT.md updated with this entry.



---

## 2026-11-11 — lease primitives and SSE events: final status

Docs-only update; no source edits.

### Implemented (Kiro-authored; externally reviewed and tested)

- Schema v2 additive migration and lease/recovery library primitives in `src/leases.ts` (atomic claim, heartbeat, fencing, cleanup-confirmed requeue, `listRecoveryRequired`, `expireQueuedDeadlines`), with tests in `src/test/leases.test.ts`.
- `GET /api/jobs/:id/events` SSE endpoint (`src/routes/events.ts`, event helpers in `src/jobs.ts`, options in `src/app.ts`) with tests in `src/test/events.test.ts`.

### External verification (2026-11-11)

- Frontend production build passed after merge `8996b9f` (`origin/UI` at `b426aef`).
- Backend: both `tsc` builds pass; 162 tests, 0 failures, including real HTTP SSE tests: replay, live, cancel, stream cap, shutdown, heartbeat, backpressure.
- Docker 29.9.2 running. UI on 127.0.0.1:3000; backend starting on 3002.
- Earlier entries stating tests were not executed are historical and unchanged.

### Not implemented

Execution worker/loop, automatic cleanup and restart-recovery coordinator, sandbox runner, real agents, result/patch endpoints, frontend–backend connection. Nothing in the running server calls the lease primitives yet.



---

## 2026-11-14 — external verification: frontend workspace and backend

Docs-only update; no source or dependency edits. Results recorded from the user's external checks.

### Verified

- Frontend TypeScript + Vite production build passed.
- `scripts/verify-workspace.mjs` passed parser and error-classification checks.
- Local Vite proxy real smoke passed: health, job create, metadata read, cancel, SSE replay. The event response contained no token.
- Backend `tsc` production and test configurations pass.
- Full backend suite: 162 tests, 0 failures. Run outside the sandbox because the sandbox restricts ephemeral localhost ports.
- Workspace and API launched locally on ports 3000 and 3002.

### Not verified

Browser visual interaction. Local browser automation was disabled, so the workspace UI has not been checked visually or interactively.

### Still outstanding

Execution worker, sandbox runner, result endpoint, patch endpoint, frontend visual test. Earlier entries stating that checks were not executed are historical and unchanged.




---

## 2026-11-14 — execution worker foundation (written, NOT executed)

One Kiro CLI request. No shell was available, so `tsc` and the tests were **not run**. Everything below is unverified until built and tested externally.

### Added

- `src/runner.ts`: `JobRunner` interface (`run`, `cleanup`) and `UnavailableRunner`, which fails closed with `infrastructure-unavailable` and can prove cleanup only for executions it refused itself in the same process.
- `src/worker.ts`: `JobWorker` with `runOnce`, `recoverOnce`, `shutdown`; injected clock and timers; heartbeat, deadline and shutdown abort via `AbortSignal`; all outcomes gated on valid cleanup proof.
- `src/leases.ts` (additive): `finishLeasedJob`, `fenceOwnLease`, `recordCleanupUnconfirmed`, `listRecoveryTargets`, `executionIdFor`; two new `InfraError` kinds. Existing functions and schema (v2) unchanged.
- `src/test/worker.test.ts`: fake runner, manual clock and timers. Covers exclusivity, stale-worker fencing, heartbeat, lease expiry, deadline, shutdown, cleanup failures (false, wrong id, empty evidence, throw, no object, timeout), recovery without proof, fail-closed production runner, no fake success, transactional rollback, tokens absent from events.

### Not done

No sandbox, no process entry point or poll loop, no running-job cancellation, no result/patch data. The server does not use the worker. Pending: run `pnpm test` and fix any compile or test failures.




---

## 2026-11-14 — Docker fixture sandbox adapter (written, NOT executed)

One Kiro CLI request. Kiro wrote the files below. No shell commands were run: no `tsc`, no tests, no Docker. Nothing in this entry is verified. Pending: `pnpm test`, then fix any compile or test failures.

### Added

- `src/docker-sandbox.ts`: `DockerFixtureSandbox` (`execute`, `cleanup`), injectable `ProcessExecutor`, and `spawnExecutor` (child_process, `shell: false`, stdin closed, minimal environment without `DOCKER_HOST`, bounded output, timeout and abort kill).
- `src/test/docker-sandbox.test.ts`: tests against a mocked docker CLI.

No dependency, frontend, server, worker or runner changes. The adapter does not implement `JobRunner` and is not instantiated anywhere.

### Behaviour (by design, per the code)

- Command IDs map to argv arrays fixed at construction; images come from an allowlist and use `--pull never`; fixtures are single directories under a configured root, validated by name and `realpath`, mounted read-only at `/fixture`.
- Flow: `docker version` (fail closed) → `create` with `--network none`, `--user 65532:65532`, `--cap-drop ALL`, `--security-opt no-new-privileges`, `--read-only`, bounded `/tmp` tmpfs, memory/swap/cpu/pids limits, identifying labels → `inspect` and compare with the intent (not started on mismatch) → `start --attach` with timeout, abort and output cap → explicit `rm`, then `inspect` and a label query as cleanup proof (`CleanupProof` shape from `runner.ts`).
- Cleanup refuses to remove a container whose labels do not match the execution id.

### Tested (mock only, once run)

Argument arrays, absence of shell/privileged/volume/socket/env arguments, isolation violations from tampered inspect output, timeout, abort, Docker unavailable, cleanup failures, and request/config validation. The mock reproduces what a correct `docker inspect` should return; it does not prove Docker enforces these settings.

### Limitations

- Not production safe and not a security review. Controlled local fixtures only; not for arbitrary GitHub repositories.
- Not run against a real Docker daemon. Actual `docker inspect` field formats (for example `Entrypoint`, `SecurityOpt`, mount `Source` on Docker Desktop/Windows) are assumed and may need adjustment; a mismatch makes the adapter refuse to start, not run unsafely.
- Docker defaults for seccomp/AppArmor, no user-namespace remapping, no rootless check, daemon trusted, host kernel shared.
- The exit code comes from `docker start --attach`; a Docker-level failure can be indistinguishable from a container exit code.
- Disk use beyond the tmpfs and log options, and image contents, are not limited or scanned. Images must be prepared locally by the operator; the adapter never pulls.
- `execute` and `cleanup` for one execution id are not serialised against each other.
- `spawnExecutor` is not covered by the tests.
- No network phase, no dependency installation, no result artifacts, no wiring to `JobWorker`.

---

## 2026-11-14 — Docker sandbox: fix after real Docker fixture failure (rerun pending)

### Observed (real Docker 29.9.2, as reported by the operator)

The real fixture test failed at `docker start`: with Docker's default local logging driver, `--log-opt max-file=1` is rejected ("compression cannot be enabled when max file count is 1"). Cleanup was confirmed in that run (container removed, label query empty).

### Changed (`src/docker-sandbox.ts`, `src/test/docker-sandbox.test.ts` only)

- `create` now passes `--log-driver json-file --log-opt max-size=64k --log-opt max-file=1`. The inspect check requires `HostConfig.LogConfig.Type === "json-file"` and `Config` to be exactly `max-size=64k`, `max-file=1`; anything else is an `isolation-violation` and the container is not started.
- A nonzero `docker start` exit code is re-checked with `docker inspect`. It is reported as `exited` only if `State.Running` is false, `State.Error` is empty, `StartedAt` is set, and `State.ExitCode` equals the exit code. Otherwise (never started, daemon error, state unreadable) the result is `unavailable`, not a fixture failure. Cleanup runs in every case.
- Fixture mount `Source` from inspect must equal the realpath-resolved fixture directory exactly (strict string comparison; a Docker Desktop/Windows path format difference will fail closed).
- `/tmp` tmpfs options must include `noexec`, `nosuid`, `nodev` and `size=<tmpfsMb>m`, and must not include `exec`, `suid`, `dev` or `ro`.
- Mock tests added or extended for each of these. Mock tests were not run in this change.

### Status

Nothing was executed in this change: no `tsc`, no tests, no Docker. Superseded by the external verification entry below.

---

## 2026-11-14 — Docker sandbox: external real-Docker verification

Docs-only update; no source edits. Recorded from the user's external checks; Kiro ran no commands.

### Verified

- Docker Desktop 29.9.2; official `alpine:3.21` pulled locally.
- Controlled echo fixture: exit code 0, output `fixture-ok`, network `none`, cleanup confirmed.
- Controlled read-only bind mount of `backend/src/test`: listing succeeded, cleanup confirmed.
- Test compile passed; 91 mock sandbox tests passed.
- The earlier real failure (log options rejected by the default logging driver) was fixed by passing `--log-driver json-file` explicitly.

### Not established

- This is not proof the sandbox is production-safe or safe for arbitrary repositories. Only two controlled local fixtures ran.
- No worker integration, no clone or acquisition, no agent runtime. The adapter is not a `JobRunner` and is not used by the server.
- Timeout and cancel behaviour, and resource limits, have not been tested against real Docker.

### Next steps

1. Controlled build/test fixture.
2. Real Docker tests for timeout and cancel.
3. Secure acquisition design.

The "written, NOT executed" notes in the two preceding Docker entries are historical and left unedited.


---

## 2026-11-14 — real Docker timeout/cancel fixtures (reported, docs only)

Recorded from the user's external run; Kiro ran no commands and changed no source for this fact.

- Real Docker timeout fixture: the container was stopped and container cleanup was confirmed.
- Real Docker cancel fixture: the container was stopped and container cleanup was confirmed.

Limits: two controlled local fixtures only, against `DockerFixtureSandbox` (network `none`). This does not cover acquisition, a network, resource-limit enforcement under load, or arbitrary repositories. The exact commands and output were not supplied to Kiro.

---

## 2026-11-14 — safe public GitHub acquisition foundations (written, NOT executed)

One Kiro request. No shell was used: no `tsc`, no tests, no Docker, no git, no network. **Nothing here is verified.** Tests pending external run (`pnpm test`); expect to fix compile or test errors.

### Result

Safe acquisition **cannot be enabled yet** because no controlled egress proxy exists and none was invented. The code provides the policy, the adapter and an always-failing default guard, so acquisition is disabled and fails closed until real infrastructure is attested.

### Added (no dependencies, no server/worker/frontend changes, no live jobs)

- `src/acquisition-policy.ts` (pure, no I/O):
  - Source identity: canonical URL from `url.ts` plus a full lowercase 40-hex SHA. Branches, tags, short SHAs and option-like strings are rejected.
  - `EgressGuard` interface and `UnavailableEgressGuard` (always `verified:false`). Attestation validation: dedicated network name (not `bridge`/`host`/`none`/`default`/etc.), `http://host:port` proxy without credentials, allowlist exactly `["github.com"]`, non-empty evidence.
  - Bounded limits with range and consistency checks: depth, memory, cpu, pids, disk (tmpfs size), file count, total bytes, tree-listing bytes, output bytes, step/total/control timeouts.
  - Git hardening as `-c` arguments and environment: no hooks, prompts, credential helpers, system/global config; only HTTPS; no submodule recursion; LFS smudge/process disabled; no redirects; `core.symlinks=false`; `transfer.fsckObjects`.
  - Tree policy applied to `git ls-tree -r -l -z` output before checkout: rejects symlinks, unknown modes, absolute/`..`/backslash/control-character paths, `.git` components, case-colliding paths, too many files, oversize; gitlinks (submodules) are counted and skipped.
- `src/git-acquisition.ts`: `GitAcquisition.acquire` / `cleanup`, using only the injected `ProcessExecutor` (argument arrays, no shell). Flow: validate → egress attestation (fail closed) → `docker version` → `docker network inspect` must show `Internal: true` → create (attested network, non-root, `--cap-drop ALL`, read-only root, no binds/ports/devices/Docker socket, no host env, tmpfs-only `/work` and `/tmp`, memory/swap/cpu/pids limits, `--pull never`) → read back with `docker inspect` and compare, no start on mismatch → start → `docker exec git` steps (init, shallow fetch of the SHA, identity check, tree listing and policy check, checkout, final HEAD check) → force-remove and prove absence by inspect and label query. Honours `AbortSignal` between and during steps, and a total deadline.
- `src/test/acquisition-policy.test.ts`, `src/test/git-acquisition.test.ts`: mocked docker CLI only.

### What is and is not verifiable

- The only network property this code checks itself is that the Docker network is `Internal`. It does **not** and cannot check that the proxy restricts traffic to github.com, blocks private/metadata addresses, or is the only reachable endpoint. That is the `EgressGuard`'s claim, made by infrastructure that does not exist yet. Nothing here claims a secured network, and the default bridge is refused by name and by the inspect read-back.
- A successful result proves a verified commit and tree manifest inside a tmpfs that is destroyed with the container. There is no export step, so nothing yet hands source to a build runner.
- `docker exec` timeout/abort kills the CLI client only; the git process stops when the container is force-removed in cleanup.
- Requirements on the operator image: it must contain `git` and `sleep`, is allowlisted and never pulled. Not built or tested.
- Not covered: DNS inside the network, proxy TLS behaviour, Docker/Windows inspect field differences for the new tmpfs and network checks (a mismatch fails closed), seccomp/AppArmor beyond defaults, daemon trust, concurrent `acquire`/`cleanup` for one id.

### Next steps

1. Run `pnpm test`; fix any compile or test failures.
2. Build the egress proxy infrastructure outside this repo's code path: an `Internal` Docker network, a dual-homed proxy permitting CONNECT to `github.com:443` only and denying private, link-local, metadata and loopback destinations; implement an `EgressGuard` that actively tests those properties and attests them.
3. Prepare a minimal git image (`git`, `sleep`, no other tooling) and run real fixtures against a local test repository first, then one known public repository, with the guard in place.
4. Design the export step (tar from the container with path/size verification) feeding a build/test fixture.
5. Only then implement `JobRunner` integration and enable jobs.


---

## 2026-11-14 — controlled egress proxy core (written, NOT executed)

One Kiro request. No shell was used: no `tsc`, no tests, no Docker, no real network or DNS. **Nothing here is verified.** Pending: `pnpm test`; expect to fix compile or test errors. The tests open 127.0.0.1 ephemeral ports, so they must run outside the sandbox that restricts them.

### Added (no dependencies, no frontend, no server/worker/acquisition wiring)

- `src/egress-proxy.ts`: `EgressProxy` (Node `http` server using the `connect` event), pure helpers `classifyIp`, `validateBindHost`, `validateConnectAuthority`, `validateConnectRequest`, `checkEgressProxyLimits`, and default `systemResolver` / `directConnector`.
- `src/test/egress-proxy.test.ts`: adversarial tests with injected resolver and connector against a local echo upstream.

### Behaviour (by design, per the code)

- Binds only to a configured private or loopback IP literal. There is no default; `0.0.0.0`, `::`, public addresses and host names throw at construction.
- Accepts only `CONNECT github.com:443` (HTTP/1.1) with the authority equal to that exact string. Other methods get 405. Absolute-form targets, paths, credentials, other ports or hosts, IP literals, case variants and malformed authorities are rejected before any DNS or connect. Rejections never echo client text.
- Rejects `Proxy-Authorization`, `Authorization`, `Content-Length`, `Transfer-Encoding`, `Upgrade`, `Expect`, duplicate or mismatched `Host`, control, DEL or non-ASCII bytes in headers, oversized or too many headers, and bytes sent before the 200 reply.
- Resolves only the fixed name `github.com`. If any answer is not public unicast the request is refused (loopback, private, CGNAT, link-local and 169.254.169.254 metadata, multicast, reserved, documentation, and IPv6 outside 2000::/3 including mapped, compatible, NAT64, 6to4, Teredo). The connector receives one validated IP literal and never a name, which pins the address against DNS rebinding. Each CONNECT resolves again.
- After a bare `200 Connection Established` the bytes are relayed untouched (TLS passthrough). No redirect handling, no header or credential forwarding.
- Bounds: concurrent connections, bytes per tunnel (both directions), header size and count, header-read, DNS, connect and idle time, tunnel duration. `close()` aborts pending DNS/connects, ends tunnels and destroys sockets.

### Not done, not claimed

- No Docker network, no attestation, no `EgressGuard` that uses this proxy. `UnavailableEgressGuard` is still the only guard, so default egress stays unavailable and acquisition stays disabled. Nothing instantiates `EgressProxy`.
- Nothing proves a container can reach only this proxy. Client authentication is the network binding only; there is no per-client rate limit.
- The system resolver is trusted for which public IP `github.com` maps to. A poisoned resolver that returns an attacker's public address is not detected here; the client's TLS verification is the control.
- Not run against real github.com, real DNS or real git. Not production ready; not a security review.

### Next steps

1. Run `pnpm test`; fix any compile or test failures.
2. Run the proxy against real github.com on a host, with real `git` through `http.proxy`.
3. Build the Internal Docker network and dual-homed proxy deployment, and an `EgressGuard` that actively tests isolation before attesting.



---

## 2026-11-14 — opt-in Docker egress topology harness (written, NOT executed)

One Kiro request. No shell was used: no `tsc`, no tests, no Docker. **Nothing here is verified.** Pending: build, then one external run. No production code, dependency, frontend, server, worker or guard changes. `UnavailableEgressGuard` is still the only guard.

### Added

- `src/test/manual-egress-check.ts`. It is skipped unless `GRAVEYARD_MANUAL_EGRESS=1`, so `pnpm test` (which globs `dist-test/test/*.js`) reports it as skipped and never touches Docker.

### What it builds (names carry a random per-run id and a `graveyard.manual-egress=<id>` label)

- An `--internal` bridge network with a random `10.200-239.x.0/24` subnet. A subnet collision makes `network create` fail, which stops the run.
- Proxy container from the existing `node:22-alpine` (`--pull never`): internal network at a fixed `.2` address plus the default `bridge` for upstream. It runs the compiled `EgressProxy`, bound to its internal address on port 3128. The app files (`egress-proxy.js`, `acquisition-policy.js`, `url.js`, a `package.json` with `"type":"module"`, a small `run.mjs`) are copied to a fresh temp directory and mounted read-only.
- Client container from `alpine:3.21`: internal network only, `sleep`.
- Both containers: non-root, `--cap-drop ALL`, `no-new-privileges`, read-only root, tmpfs `/tmp`, memory, cpu and pids limits.

### Checks (from inside the client, via `docker exec`, argument arrays, no shell)

1. Positive control: client opens TCP to the proxy.
2. Direct TCP/443 to `1.1.1.1` and `8.8.8.8` fails.
3. `CONNECT example.com:443`, `169.254.169.254:80` and `10.0.0.1:443` each return 403.
4. `CONNECT github.com:443` returns 200. This needs the proxy container to resolve and reach github.com over the default bridge, so it depends on the host's real network.

### Fail-closed conditions

Docker unreachable; `node:22-alpine` or `alpine:3.21` not present locally (never pulled); compiled files missing; network not reported `Internal`; client or proxy attached to networks other than intended (checked before start); proxy not running (logs are printed); client cannot reach the proxy; overall 90 s deadline; per-command timeouts. On any of these the run prints `FAIL-CLOSED` and states that no claim is made.

### Node in the proxy container

The proxy container uses the official `node:22-alpine` image, which includes Node, and runs `node /app/run.mjs` directly. No host Node is mounted and `GRAVEYARD_EGRESS_NODE_DIR` is no longer used. The client uses `alpine:3.21`. Both images must already exist locally (both containers use `--pull never`); the harness checks for them first and fails closed if either is missing.

Both containers set `--log-driver json-file --log-opt max-size=64k --log-opt max-file=1`, to avoid problems with Docker's `local` default log driver.

### Cleanup

Only resources the run attempted to create are touched. Each is removed (`rm -f`, `network rm`) only after its label equals the run id, then checked for absence. Remaining resources are listed with the run id. The temp directory is deleted. SIGINT triggers the same cleanup. A cleanup problem fails the test.

### Run (outside the restricted sandbox)

```powershell
pnpm run build:test
$env:GRAVEYARD_MANUAL_EGRESS = "1"
node --test dist-test/test/manual-egress-check.js
```

### What a pass does not establish

- That `--internal` blocks every escape path (IPv6, DNS, host gateway, other published services, Docker Desktop VM routes). Only two public IPs on port 443 are probed.
- That the proxy is the only reachable endpoint, or that proxy/client attachments stay fixed after the check.
- That the proxy is safe against a hostile client, or that the topology is safe on another host.
- An `EgressGuard` or attestation. The harness does not produce one. Turning its checks into a guard is a later, separate step.

Record the external result (pass, fail, or fail-closed message) in this file and in `.kiro/PROJECT.md`.

## 2026-11-14 — egress proxy: real Docker finding and IPv4-only resolution

External real Docker integration result (Kiro ran no commands): direct egress from the container was blocked, disallowed targets were blocked, the GitHub request through the proxy failed, and container cleanup was confirmed. Failure cause: `github.com` resolved to public IPv4 `135.235.149.144` and NAT64-synthesized IPv6 `64:ff9b::4ba:9dc0`; the proxy rejected the mixed set with `blocked-address`. Fail-closed behaviour was correct.

Edits by Kiro (unverified, not compiled, not run):
- `systemResolver` uses `dns.promises.lookup(host, { all: true, family: 4 })`.
- The proxy rejects any non-IPv4 answer with 403 `non-ipv4-address` and still validates every address with `classifyIp`. The first validated IPv4 is pinned and given to the connector as an IP literal. No IP validation was relaxed; NAT64 addresses are never accepted.
- `EgressResolver` interface unchanged.
- Tests in `egress-proxy.test.ts`: removed the IPv6 fallback test and the v6+v4 happy path; added rejection of v4+v6, the observed NAT64 pair, v6-only, public v4 mixed with private/loopback/metadata v4 in both orders, and IPv4 pinning with multiple answers.

Pending: external `tsc -p tsconfig.json`, `tsc -p tsconfig.test.json`, `node --test dist-test/test/*.js`, and a Docker re-run to see whether the GitHub request now succeeds. The proxy is still unwired and acquisition stays disabled. No network permissions were added.

## 2026-11-15 — archive handoff into node fixture build/test (combined test PENDING external verification)

Written by Kiro without running any tool. Not compiled, not run.

- `src/archive-handoff.ts`: `extractArchiveIntoFixture(archive, runDir, name, limits, expect)` requires a real (non-symlink) `run-<12 hex>` directory and a strict fixture name, creates `<runDir>/<name>` non-recursively (an existing directory is refused), extracts with `extractTar` through `ConfinedDirSink` (relative-path re-check, resolve prefix check, parent must be a real directory, exclusive create, modes 0644/0755), then compares the archive commit comment, file count and byte total with the expectation and audits the tree with `lstat` (`auditTree`: no symlinks or special files, bounded depth and entries). It never throws; on failure after creation it returns the directory so the caller can run `removeRunDir`. `buildGitArchiveTar` builds a tar in `git archive` layout (pax global header with `comment=<sha>`, directory entries, files). It is not produced by git.
- `src/test/archive-handoff.test.ts`: real filesystem under `os.tmpdir()`, no Docker. Covers all four fixture kinds, exact manifest/commit/audit, existing-target refusal, commit/count/byte mismatches, bad run directories and names, symlink run directory (skipped if symlinks are not permitted), traversal archive, byte limit, and `removeRunDir` removing the exact tree.
- `src/test/manual-archive-build-check.ts`: opt-in (`GRAVEYARD_MANUAL_ARCHIVE_BUILD=1`, local `node:22-alpine`, never pulled). For each of pass / fail-test / fail-build / no-tests it extracts the generated archive into a fresh directory, runs `NodeFixtureRunner.verify` (network `none`, read-only `/fixture` mount, isolation read back from `docker inspect` before start; `isolation-violation` is reported as a problem), and expects passed/passed, passed/failed, failed/not-run, passed/not-run. A tampered archive (wrong commit) must be refused with no container. It requires confirmed cleanup for every stage, queries `docker ps -a` by each exact `graveyard.execution-id` label and by name prefix `graveyard-archfix-<run id>`, and removes the run directory with `removeRunDir`.

Scope limits: archives are generated locally, not by `git archive`, and no network clone is tested in this combined test. The real-clone handoff is covered only by the separate narrow result below. No untrusted repository, no `npm install`, no live job, no worker wiring. The read-only mount and network `none` are enforced and checked by the existing sandbox inspect step; this harness does not re-inspect the container independently.

Run (outside the restricted sandbox):

```powershell
pnpm run build:test
$env:GRAVEYARD_MANUAL_ARCHIVE_BUILD = "1"
node --test dist-test/test/manual-archive-build-check.js
```

Pending external: `tsc -p tsconfig.json`, `tsc -p tsconfig.test.json`, the full suite, and the opt-in run. Record results here and in `.kiro/PROJECT.md`.

### Real clone handoff into NodeFixtureRunner (manual-clone-check.ts) — PENDING

Written by Kiro without running any tool. Previously measured externally (not by Kiro): the real-clone harness on octocat/Hello-World at `7fd1a60b01f91b314f59955a4e4d4e80d8edf11d`, 1 file / 13 bytes, cleanup confirmed. Current change, unverified: `manual-clone-check.ts` now extracts the real `git archive` via `extractArchiveIntoFixture` (validation before writes; commit, file and byte expectations from the ls-tree manifest) into `backend/.tmp-fixtures/run-<hex>/clone`, then for that known URL and SHA only (and only if 1 file / 13 bytes and no `build.mjs`) calls `NodeFixtureRunner.verify` on the original files. Expected: build `not-run`/`no-build-script`, test `not-run`, overall `not-run`, no container, no leftover by `graveyard.execution-id` label; `removeRunDir` removes the exact run directory. This is not a build success; a real pass is demonstrated only by `manual-archive-build-check.ts` with controlled generated fixtures. The harness's narrow attestation (internal network, proxy attachments, example.com refusal probe) is not proof of isolation. The audit in `extractArchiveIntoFixture` caps at 1000 entries and depth 8, so larger repositories fail closed.

Run (outside the restricted sandbox; images must exist locally, nothing is pulled):

```powershell
pnpm run build:test
$env:GRAVEYARD_MANUAL_CLONE = "1"
$env:GRAVEYARD_CLONE_REPO_URL = "https://github.com/octocat/Hello-World"
$env:GRAVEYARD_CLONE_COMMIT = "7fd1a60b01f91b314f59955a4e4d4e80d8edf11d"
$env:GRAVEYARD_CLONE_IMAGE = "graveyard-git-fixture:local"
node --test dist-test/test/manual-clone-check.js
```

---

## 2026-11-15 — controlled real-clone harness and safe handoff (externally verified, narrow)

Status update (external, 2026-11-15; supersedes the "UNVERIFIED" text below, kept as history): the opt-in real-clone harness cloned `octocat/Hello-World` at SHA `7fd1a60b01f91b314f59955a4e4d4e80d8edf11d`, extracted 1 file / 13 bytes via the tar handoff, and cleanup was confirmed. The full suite and 60 focused tests passed. This is narrow: one tiny public repository, not production proof. Kiro ran no commands for this update.

Original status: written by Kiro without running any tool. Acquisition stays disabled in production (`UnavailableEgressGuard`); nothing is wired into the server or worker.

Added or changed:
- `src/tar-extract.ts`: validate-first tar extractor for `git archive` output. Accepts only regular files, directories and one pax global header. Rejects symlinks, hard links, devices, per-entry pax, GNU long names, unsafe or case-colliding paths, file/dir conflicts, base-256 sizes, bad checksums, trailing data. Bounds archive bytes, file count and content bytes. Nothing is written unless the whole archive validates. Modes are reduced to 0644/0755.
- `src/git-acquisition.ts`: new optional `afterCheckout` hook (`HandoffInfo`), run after the final HEAD check and before cleanup. A throw becomes `failed` at step `handoff`; cleanup still runs. Production code never sets it.
- `src/test/manual-clone-check.ts`: opt-in harness (`GRAVEYARD_MANUAL_CLONE=1`). Needs `GRAVEYARD_CLONE_REPO_URL` and `GRAVEYARD_CLONE_COMMIT` (exact 40-hex SHA of a known public fixture); image from `GRAVEYARD_CLONE_IMAGE`, default `alpine/git:2.47.2`, never pulled. Builds the internal network and proxy container like `manual-egress-check.ts` (topology code is copied, not shared). Its guard exists only in that file and attests only after the harness saw the network Internal, the proxy attached to exactly bridge + internal, and a 403 for `example.com:443`. The acquisition container has no mounts. Handoff runs `docker exec ... git archive` with argument arrays, a byte cap and timeout, extracts into a fresh `mkdtemp` directory with exclusive-create, requires file count and bytes to equal the `ls-tree` manifest and the archive commit comment to equal the requested SHA, audits the output with `lstat`, then deletes it. The proxy container bind-mounts one temp directory (four compiled files, read-only).
- Tests (mocked, in-memory): `src/test/tar-extract.test.ts`, plus two hook tests appended to `git-acquisition.test.ts`.

Run (outside the restricted sandbox):

```powershell
pnpm run build:test
$env:GRAVEYARD_MANUAL_CLONE = "1"
$env:GRAVEYARD_CLONE_REPO_URL = "https://github.com/<owner>/<repo>"
$env:GRAVEYARD_CLONE_COMMIT = "<full 40-hex sha>"
node --test dist-test/test/manual-clone-check.js
```

Not established: that any of this compiles or passes; real `git archive` output compatibility (fixtures with `export-ignore`/`export-subst` or paths over 100 bytes fail closed by design); proxy allowlist enforcement beyond one probe; isolation beyond `--internal`; a production export path. There is still no handoff to a runner. Record external results here and in `.kiro/PROJECT.md`.



---

## 2026-11-15 — controlled Node fixture build/test runner and opt-in harness (externally verified)

### External verification result (2026-11-15)

Recorded from the user's external checks. Kiro ran no commands for this update (docs-only, no source edits, no shell). This supersedes the earlier "written, NOT executed / unverified" status below, which is kept as history.

- `tsc -p tsconfig.json` and `tsc -p tsconfig.test.json` both pass.
- 66 focused mock tests pass.
- The full backend test suite passed (count not supplied to Kiro).
- Real Docker 29.9.2 with local `node:22-alpine` passed four controlled cases via the opt-in harness:
  - `pass`: build passed, then 2 tests passed.
  - `fail-test`: build passed, failing test detected as failed.
  - `fail-build`: build failed, test stage skipped (not-run).
  - `no-tests`: build passed, missing tests reported as not-run.
- Container cleanup was confirmed for every stage, and the temporary fixtures were removed.
- The real Docker test was initially paused, then the user unpaused it.
- Authorship: runner, fixtures and tests by Kiro; review and test execution external.

Not established by this result: any `npm install` or dependency acquisition, untrusted or arbitrary repositories (hostile fixture code can still forge its own output), acquisition handoff into a build, `JobWorker`/`JobRunner` wiring, or a production result. Nothing is wired to the server, worker or jobs. The real-clone harness and tar handoff and the egress proxy IPv4-only edits remain separately recorded and are not covered by this entry.

Next steps (supersede the list at the end of this section): integrate the acquisition handoff into a controlled build, then secure dependency acquisition, then the worker.

### Original record (written before the external run)

One Kiro request, edits only (no shell, no dependencies, no frontend). At the time of writing nothing had been compiled or run.

Scope: controlled generated fixtures only. Not wired to the server, worker, `JobRunner` or any job. It does not make arbitrary repositories safe to run.

### Added

- `src/node-fixture-runner.ts`: `NodeFixtureRunner` over `DockerFixtureSandbox` (unchanged). Fixed registry, selected by stage name only:
  - build: `node /fixture/build.mjs /tmp/out`
  - test: `node --test --test-reporter=tap` (cwd `/fixture`)
  No shell, no npm, no install. Image `node:22-alpine`, allowlisted, never pulled. Network `none`, non-root, caps dropped, read-only root, fixture mounted read-only at `/fixture`, writable bounded noexec tmpfs `/tmp` (16 MB), limits 256 MB / 1 cpu / 64 pids / 60 s / 64 KB output per stream.
  - Each stage runs in its own fresh container, so `/tmp` output does not survive. The fixture's tests rebuild into `/tmp/graveyard-test-out` themselves (deterministic build+test in one container).
  - `runStage(stage, {executionId, fixture, timeoutMs?, signal?})` and `verify({idPrefix, fixture, ...})` (build as `<prefix>:1`, test as `<prefix>:2`; test is skipped unless the build passed or if the signal aborted between stages).
- Status rules (pure functions `classifyBuild`, `classifyTest`, `parseBuildMarker`, `parseTapCounts`):
  - `passed` needs exit 0, untruncated output, machine-checked evidence and confirmed container cleanup. Build: a `GRAVEYARD_BUILD_OK files=<n> bytes=<n>` line (n >= 1) at line start. Test: TAP summary with `tests`, `pass`, `fail`, `cancelled`; `fail` and `cancelled` zero, `pass >= 1`, `pass <= tests`.
  - `failed`: nonzero exit, or any failed/cancelled count (even with exit 0).
  - `not-run`: no `build.mjs` (checked host-side, nothing started); zero tests (missing tests); all tests skipped/todo; missing or inconsistent summary; missing build marker; truncated output with exit 0; timeout; cancellation; Docker unavailable; isolation mismatch (container not started); rejected request; a would-be pass whose cleanup was not confirmed (`cleanup-unconfirmed`). A nonzero exit with truncated output is still `failed`.
  - Overall run: `failed` if any stage failed, `passed` only if both passed, else `not-run`.
  - Result carries sanitised (printable ASCII) 2000-character stdout/stderr tails, counts, exit code, truncation flag and the sandbox `CleanupProof`.
- `src/fixture-workspace.ts`: `ensureOwnedParent` (`backend/.tmp-fixtures`, gitignored; refuses a symlink), `createRunDir` (`run-<12 hex>`, non-recursive mkdir), `writeFixture` (strict name and path segment patterns, bounded file count and size, exclusive create), `removeRunDir` (target must be a real directory named `run-<12 hex>` directly under the owned parent; lstat walk unlinks files and symlinks themselves, bounded depth and entries; no recursive `rm`; never throws).
- `src/node-fixture-files.ts`: four generated fixtures (`pass`, `fail-test`, `fail-build`, `no-tests`). Node built-ins only, no `package.json` dependencies or scripts, no network or child-process use.
- `src/test/node-fixture-runner.test.ts` (mocked docker CLI): registry and create arguments, build/test status mapping, truncated output, timeout, cancellation (signal reaches `docker start`, pre-aborted creates nothing), Docker unavailable, isolation mismatch, rejected inputs, cleanup proof (unconfirmed downgrades a pass, failure stays failure, thrown start still cleans up), `verify` sequencing.
- `src/test/fixture-workspace.test.ts`: real filesystem under `os.tmpdir()` only: path validation, exclusive create, removal refusals (wrong name/location, symlink), fixture content sanity. Symlink tests skip if symlinks cannot be created.
- `src/test/manual-node-fixture-check.ts`: opt-in harness, skipped unless `GRAVEYARD_MANUAL_NODE_FIXTURE=1`. Requires a reachable daemon and a local `node:22-alpine`. Generates the four fixtures under `backend/.tmp-fixtures/run-<hex>`, runs `verify` on each, compares with the expected statuses (pass: passed/passed; fail-test: passed/failed; fail-build: failed/not-run; no-tests: passed/not-run), requires confirmed cleanup for every stage, checks `docker ps -a` for leftovers, removes the directory with `removeRunDir`. Any mismatch fails the test.
- `backend/.gitignore`: added `.tmp-fixtures/`.

Run (outside the restricted sandbox):

```powershell
pnpm run build:test
$env:GRAVEYARD_MANUAL_NODE_FIXTURE = "1"
node --test dist-test/test/manual-node-fixture-check.js
```

### Assumptions that real runs may contradict (all fail closed as not-run or isolation-violation)

- `node --test --test-reporter=tap` on `node:22-alpine` prints `# tests/pass/fail/cancelled` summary lines at line start, and exits 0 with `# tests 0` when no test files exist.
- `node --test` runs and `import()` from `/tmp` work under the noexec tmpfs, read-only root, uid 65532 and the 64-pid, 256 MB limits.
- Docker Desktop reports the bind-mount `Source` in the same form as the host path passed to `--mount` (otherwise the adapter reports an isolation violation), and file sharing covers `backend/.tmp-fixtures`.

### Not established

- (Historical, superseded by the external verification result at the top of this section for the four controlled fixtures.) Mocked tests prove the mapping logic only; real Docker and Node behaviour is now evidenced only for those four fixtures.
- Fixture code controls its own output, so a hostile fixture could forge the marker or TAP summary. This is acceptable only for controlled fixtures and is a reason arbitrary repositories remain out of scope.
- No dependency installation, no network phase, no acquisition handoff, no `JobRunner` integration, no agent runtime. Cleanup proof is only as good as `docker inspect` and the label query.

### Next steps

Superseded: steps 1 and 2 are done (see the external verification result above). Remaining: integrate the acquisition handoff into a controlled build, then secure dependency acquisition, then the worker.

## 2026-11-15: external verification of real GitHub acquisition (docs only)

Kiro ran no commands and changed no source. Results are reported by the user from external runs. This supersedes earlier "pending" and "unverified" statements for the egress proxy IPv4 fix, acquisition and controlled runner; those entries are left as history.

- `octocat/Hello-World` at exact SHA `7fd1a60b01f91b314f59955a4e4d4e80d8edf11d` was acquired via the proxy. The validated handoff held one file of 13 bytes.
- The controlled `NodeFixtureRunner` reported no build script and tests not run (no failure). No runner container was created.
- Acquisition cleanup was confirmed and the temp directory removed.
- Full test suite passed. Test TypeScript compilation passed.
- Earlier controlled generated archive to Docker build/test suites passed for success, fail, missing and tampered cases.

Not verified: real GitHub build success, live jobs, dependency installation, a deployed egress guard. Acquisition stays disabled by default because the default `EgressGuard` never attests.

Authorship: Kiro wrote the code; an external assistant reviewed and tested it.



---

## 2026-11-15 — controlled offline `npm ci` foundation for test fixtures (written, NOT executed)

One Kiro request, edits only. No shell was used: no `tsc`, no tests, no Docker, no npm, no network. **Nothing here is verified.** Pending external: `tsc -p tsconfig.json`, `tsc -p tsconfig.test.json`, the full suite (existing sandbox and node-fixture tests must still pass after the additive sandbox change), then the opt-in harness. Expect to fix compile or test errors. No dependency, frontend, server, worker, job or `JobRunner` changes; no live repository is touched and nothing is claimed about arbitrary repositories.

### Added

- `src/npm-lock-policy.ts` (pure, no I/O): `checkNpmFixture(packageJsonText, lockText)`. A preliminary allowlist, not production security. Accepts only lockfileVersion 2 or 3 with at most 200 `packages` entries, each a plain `node_modules/...` key with a strict semver version, `resolved` exactly `https://registry.npmjs.org/<name>/-/<file>-<version>.tgz` and one 64-byte `sha512-` integrity. Rejects git/http/file/link/tarball/alias specs, workspaces, `overrides`/`resolutions`/`packageManager`/`pnpm`, bundled dependencies, install-time scripts (root `preinstall`/`install`/`postinstall`/`prepare`, entry `hasInstallScript`), `link`, `inBundle`, aliases, `os`/`cpu`/`libc` filters (they make the expected package count unknowable), size overruns (16 KiB / 512 KiB) and malformed JSON. A bounded walk applies the same rules to a legacy v2 `dependencies` tree.
- `src/npm-install-runner.ts`: `NpmInstallRunner.install({executionId, fixture, timeoutMs?, signal?})`, never throws. Host-side steps run before any process exists: request validation, fixture resolved inside `fixturesRoot`, `package.json` and `package-lock.json` read as regular files (symlinks refused, size capped), policy check. Only those two validated byte strings plus an empty `node_modules` mount point are copied into a fresh directory under `stagingRoot`; nothing else from the source directory is copied, so a stray `.npmrc` or `.git` never reaches the container.
  - Fixed argv, no shell, nothing from the request: `npm ci --offline --ignore-scripts --no-audit --no-fund --no-update-notifier --logs-max=0 --cache /npm-cache --userconfig /fixture/.npm-user-config --globalconfig /fixture/.npm-global-config`. The two config files are distinct, empty, runner-created files in the read-only staged directory (the earlier `/dev/null` for both made npm exit 1 with `double-loading config`). Neither is `.npmrc`, no host config is copied, and `removeStaged` refuses to delete them if non-empty. UNVERIFIED until rerun externally: `tsc` builds, `node --test`, and the real Docker fixture.
  - Container (through `DockerFixtureSandbox`): network `none`, non-root `65532:65532`, caps dropped, read-only root, `--pull never`, no environment variables, memory 512 MB, 128 pids, 90 s, 64 KB output per stream, isolation read back from `docker inspect` before start. The staged directory is the read-only `/fixture`; `/fixture/node_modules` and `/tmp` are 64 MB `noexec` tmpfs mounts (the install lives in memory and disappears with the container); the operator's cache is a read-only bind at `/npm-cache`.
  - Status is independent of build/test status: `success` needs exit 0, untruncated output, npm's own `added N packages` line with N equal to the lock's package count, confirmed container cleanup and removed staging. `failure` is a nonzero npm exit (for example an offline cache miss). `not-run` covers no `package.json`, no lockfile, policy rejection, missing or invalid cache or roots, timeout, cancel (before or during), Docker unavailable, isolation mismatch, truncated or missing or mismatched summary, unconfirmed container cleanup and unremoved staging. Timeout and cancel are never failures or successes.
- `src/docker-sandbox.ts` (additive, defaults unchanged): optional construction-time `readonlyBinds` and `extraTmpfs` (validated targets, no duplicates or reserved `/tmp` and `/fixture`, tmpfs size 1 to 256 MB). The inspect read-back now requires exactly the expected tmpfs set with `noexec,nosuid,nodev,size=` and exactly the expected bind mounts (read-only, exact source). Without extras the behaviour is the same as before; the tmpfs violation messages are now phrased per mount.
- `src/test/npm-lock-policy.test.ts`: accepted inputs and about 70 rejection cases (pure).
- `src/test/npm-install-runner.test.ts`: mocked docker CLI with real temporary directories. Covers the fixed argv and create arguments (no env, ports, volumes, source directory never mounted), staged contents, success, failure, each not-run reason, isolation tampering of the new tmpfs and cache mounts, cleanup and staging-removal downgrades, host-side rejections that must not contact Docker, collision refusal, and sandbox extra validation.
- `src/test/manual-npm-install-check.ts`: opt-in (`GRAVEYARD_MANUAL_NPM_INSTALL=1`).

### Why the real test needs operator input

A passing install needs a lockfile with real registry `resolved` URLs and real sha512 integrity values, and a cache holding exactly those tarballs. Kiro cannot produce these without the registry and did not invent them. A locally built tarball would not have a registry `resolved` URL and would be rejected by the policy. So the opt-in harness fails closed unless the operator supplies `GRAVEYARD_NPM_FIXTURE_DIR` (a small `package.json` + `package-lock.json`) and `GRAVEYARD_NPM_CACHE_DIR` (a cache prepopulated for exactly that lockfile, prepared outside this harness). The harness mounts the cache read-only, generates its own negative fixtures (an uncached registry-form package, a git-resolved lock, a missing lockfile, a pre-aborted request), and checks confirmed cleanup, an empty staging directory and an independent `docker ps -a`. Run (outside the restricted sandbox):

```powershell
pnpm run build:test
$env:GRAVEYARD_MANUAL_NPM_INSTALL = "1"
$env:GRAVEYARD_NPM_FIXTURE_DIR = "C:\path\to\fixture"
$env:GRAVEYARD_NPM_CACHE_DIR = "C:\path\to\npm-cache"
node --test dist-test/test/manual-npm-install-check.js
```

### Assumptions that real runs may contradict (all fail closed as failure or not-run, never success)

- npm prints `added N package(s) in <time>` at the start of a line with `--no-audit --no-fund`.
- `npm ci` empties a tmpfs mounted at `node_modules` instead of trying to remove the mount point.
- A read-only cache is enough for an offline install with `--logs-max=0` (npm may still try to write inside the cache).
- Docker can mount a tmpfs inside a read-only bind mount when the mount point exists in the source; Docker Desktop reports bind sources in the host form.
- The image `node:22-alpine` provides `npm` on `PATH` for uid 65532.

### Not established

- That any of this compiles or passes. The mock tests prove mapping logic only.
- That the policy is complete or secure: it does not check what the packages contain, that an integrity hash matches a registry, or how npm resolves edge cases. It is preliminary and not production security.
- Success rests on npm's own stdout. The installed tree is not inspected (it lives in a tmpfs that is destroyed with the container), and a hostile package cannot be ruled out of printing at line start, so this is for controlled fixtures only.
- No build or test runs against the installed modules, no `JobRunner` or worker integration, no acquisition handoff into an install, no network phase, no dependency acquisition from a registry. Nothing uses `NpmInstallRunner` outside the tests.
- Pending: record external results here and in `.kiro/PROJECT.md`.


---

## 2026-11-15 — offline `npm ci` for a controlled fixture: external verification (docs only)

Kiro ran no commands and changed no source. Results are reported by the user from external runs. This supersedes the "written, NOT executed" status of the offline `npm ci` entry above (including its "UNVERIFIED until rerun externally" note on the config fix); that entry is left as history.

### Verified

- Test TypeScript compilation passed.
- The full backend test suite passed (count not supplied to Kiro).
- Real Docker 29.9.2 with local `node:22-alpine`, via the opt-in harness `manual-npm-install-check.ts`:
  - Controlled `is-number@7.0.0` fixture: offline `npm ci` succeeded, 1 of 1 packages.
  - Uncached package: failed correctly with `ENOTCACHED`.
  - Git-dependency lockfile: rejected by the lock policy.
  - No lockfile: not-run.
  - Pre-aborted request: not-run.
  - Cleanup was confirmed for every container and every staging directory.
- The first real run failed with a duplicate npm config error because `/dev/null` was used for both the user and global config. The fix uses distinct, empty, runner-created config files; the passing run includes it.

### Limits

- The npm cache was prepopulated outside the sandbox for the test. Real registry acquisition remains unimplemented; there is no controlled registry-only network phase.
- The installed `node_modules` lived in a tmpfs and was discarded with the container. It cannot be handed to a build yet.
- One small controlled fixture. The lock policy is preliminary. Not production safe, not evidence for arbitrary or untrusted repositories.
- Nothing is wired to the server, `JobWorker`, `JobRunner` or jobs. No live worker, no real agents.

Authorship: Kiro wrote the code and tests; an external assistant reviewed and ran them.

### Next steps

1. Design controlled registry-only dependency acquisition (no unrestricted egress).
2. Hand an installed dependency tree to the build/test runner.
3. Worker integration.


---

## 2026-11-15 — integrated controlled fixture pipeline: host orchestration (written, NOT executed)

Kiro made file edits only. No shell command, `tsc`, test, Docker or npm was run, and no frontend or dependency file was touched. Everything below is **unverified** until an operator runs it and logs the result here and in `.kiro/PROJECT.md`.

### What was added

- `src/controlled-pipeline.ts`: `ControlledPipeline`, a host class for CONTROLLED fixtures only (not a `JobRunner`, not wired to the server, worker or jobs, not for user projects or live jobs).
  - Host checks before any container: fixture name and path inside `fixturesRoot`; `package.json`, `package-lock.json` and `build.mjs` read as capped regular files (symlinks refused), optional `test.mjs`; `checkNpmFixture` (the existing lock policy) on package.json + lockfile; the compiled driver read from `fixture-pipeline-driver.js` (optionally pinned with `expectedDriverSha256`).
  - Staging: exactly those files plus the driver (staged as `fixture-pipeline-driver.mjs`) into a fresh directory. A stray `.npmrc` or `.git` never reaches the container. The directory is removed afterwards, and only if it holds exactly the expected files.
  - Container (existing `DockerFixtureSandbox`): network none, uid 65532, caps dropped, no-new-privileges, read-only root, `--pull never`. Staged dir read-only at `/fixture`, operator npm cache read-only at `/npm-cache`, `/work` and `/tmp` bounded noexec tmpfs (64 MiB each). 512 MiB memory, 128 pids, 120 s, 128 KiB output. Isolation is read back with `docker inspect` before start; cleanup is proven by inspect and a label query.
  - Fixed command: `node /fixture/fixture-pipeline-driver.mjs`. No request input reaches the argv.
- `src/fixture-pipeline-driver.ts` (changed): added the container entry point. When the file itself is run it executes the pipeline and writes exactly one JSON line `{"protocol","status","stages"}` to stdout, nothing to stderr. Exit 0 passed, 1 failed or cancelled, 70 internal error. Importing the module does not run anything. Stage timeouts were set to 60/20/20 s so the sum stays under the container limit. Tails on the wire are 1024 characters.
- `src/fixture-pipeline-driver.ts` (bug fix found while reading): the driver passed the same empty file as `--userconfig` and `--globalconfig`. The earlier `npm ci` runner verification showed npm rejects that ("double-loading config"). The driver now creates two distinct empty files (`.empty-npmrc`, `.empty-npmrc-global`) and `fixture-pipeline-driver.test.ts` was updated. Without this the integrated install stage would have failed on a real run.
- `src/controlled-pipeline-fixtures.ts`: generated trusted `build.mjs` / `test.mjs` for kinds `pass`, `fail-build`, `fail-test`, `no-tests`. They need only `is-number`; no network, child process or install script.
- `src/test/controlled-pipeline.test.ts`: mock-Docker tests.
- `src/test/manual-controlled-pipeline-check.ts`: opt-in real Docker harness.

### Verdict rules

- **success**: container exit 0, untruncated output, empty stderr, strictly valid protocol line (exact keys, four stages in fixed order, consistent statuses, exit code consistent with status), all stages passed (test may be `not-run` only if the host staged no `test.mjs`), npm's `added N packages` in the install tail equal to the lock package count, confirmed container cleanup, staging removed.
- **failure**: valid protocol, first failing stage is install, build or test with reason `exit-code`, cleanup confirmed, staging removed.
- **not-run**: everything else. This includes policy rejection, missing inputs or driver, Docker unavailable, isolation mismatch, timeout, cancel, truncated or malformed output, any stage timeout, output limit, spawn error or prepare refusal inside the container, summary mismatch, and unconfirmed cleanup (which also downgrades a failure).

### Opt-in harness

`GRAVEYARD_MANUAL_CONTROLLED_PIPELINE=1`, plus operator-supplied `GRAVEYARD_NPM_FIXTURE_DIR` (is-number@7.0.0 `package.json` + `package-lock.json`) and `GRAVEYARD_NPM_CACHE_DIR` (prepopulated cache). It fails closed without them and needs `pnpm run build:test` first so the compiled driver exists in `dist-test/`. Cases: pass, no-tests, fail-build, fail-test, cache-miss (expect `install-failed`), git-dep (policy rejected, no container), pre-aborted. It checks confirmed cleanup, an empty staging directory and an independent `docker ps -a`.

### Run

```
pnpm run build:test
node --test dist-test/test/controlled-pipeline.test.js dist-test/test/fixture-pipeline-driver.test.js
$env:GRAVEYARD_MANUAL_CONTROLLED_PIPELINE = "1"
$env:GRAVEYARD_NPM_FIXTURE_DIR = "C:\path\to\is-number7-fixture"
$env:GRAVEYARD_NPM_CACHE_DIR = "C:\path\to\npm-cache"
node --test dist-test/test/manual-controlled-pipeline-check.js
```

### Unverified assumptions (each fails closed if wrong)

- Code compiles under `tsc -p tsconfig.json` and `tsc -p tsconfig.test.json` (never compiled).
- The mock tests pass, including one test that runs the compiled driver as a subprocess and expects one valid failed report when `/fixture` is absent.
- Inside the container: npm and `node --test` work on noexec tmpfs as uid 65532 with a read-only root; `npm ci --offline` succeeds with a read-only cache; npm prints `added N packages in <time>`; 64 MiB for `/work` is enough; a single protocol line fits the output cap.
- Strict protocol checks (empty stderr, exact line) may turn a harmless Docker or Node warning into `not-run`. That is the intended direction.

### Limits

- Controlled fixtures only. The installed tree and build output live in a tmpfs and vanish with the container. The lock policy is preliminary. Success rests on the driver's own report from inside the container; the host does not inspect the installed tree.
- Not production safe, not evidence for arbitrary or untrusted repositories. Not wired to the server, `JobWorker`, `JobRunner` or any job. No registry acquisition, no real agents.

### Next steps

1. External `tsc` (both configs), full suite, then the opt-in harness; record results here and in `.kiro/PROJECT.md`.
2. Only after that, consider controlled registry-only acquisition and worker integration.



---

## 2026-11-15 — integrated controlled fixture pipeline: external verification (docs only)

Kiro ran no commands and changed no source (no shell). Results are reported by the user from external runs. This supersedes the "written, NOT executed" and "unverified" status of the integrated controlled fixture pipeline entry above, including its pending `tsc`, full suite and opt-in run; that entry is left as history.

### Verified

- Test TypeScript build passed.
- Focused tests passed and the full backend suite passed (counts not supplied to Kiro).
- Real Docker 29.9.2 with local `node:22-alpine`, offline cached `is-number@7.0.0` fixture, via `manual-controlled-pipeline-check.ts`:
  - success: install, build and test succeeded;
  - no-tests: correctly not-run (`tests-not-run`), not a success;
  - failed build and failed test: reported as failures;
  - cache miss: reported as a failure;
  - git dependency: rejected by the lock policy;
  - pre-aborted request: not-run.
- Cleanup was proven.
- The original no-tests success bug was corrected before the final verification; the passing results include that correction.

### Limits

- Controlled generated fixtures only. The npm cache was prepopulated outside the sandbox; no registry download exists.
- No live jobs, no repository acquisition integration, no runtime agents. Not wired to the server, `JobWorker`, `JobRunner` or jobs.
- The lock policy is preliminary. Not production safe, not evidence for arbitrary or untrusted repositories.

Authorship: Kiro wrote the source; an external assistant reviewed and tested it.

### Next steps

1. Controlled registry-only dependency acquisition design (no unrestricted egress).
2. Integrate acquisition handoff with the pipeline.
3. Worker integration.




## 2026-11-15: controlled npm registry acquisition (written by Kiro, NOT compiled or run)

Kiro made file edits only: no shell, no dependency or frontend changes, nothing wired to the server, worker or any job. Goal: a real-Docker, opt-in path for the single fixed public fixture `is-number@7.0.0` (not arbitrary repositories), from registry download to the existing network-none build/test.

Written:
- `backend/src/egress-proxy.ts`: new optional `target` (closed set `github.com` default, `registry.npmjs.org`). The registry proxy applies exactly the GitHub proxy's rules to its one host: CONNECT only, exact `registry.npmjs.org:443`, exact request line and Host header, no credentials, IPv4-only resolution with every answer required public (private, link-local, metadata, loopback and mixed v4/v6 sets are refused), one pinned IP. GitHub behaviour and its tests are unchanged; the two now share one implementation.
- `backend/src/acquisition-policy.ts`: `validateEgressAttestation` takes an expected host list (default still `github.com`).
- `backend/src/npm-acquire-driver.ts`, `npm-registry-cache.ts`, `npm-registry-acquisition.ts`, `registry-pipeline.ts`: the acquisition container, the verified cache handoff, the host class and the composition with `ControlledPipeline`.
- Tests: `npm-registry-cache.test.ts`, `npm-acquire-driver.test.ts`, `npm-registry-acquisition.test.ts`, `registry-pipeline.test.ts`, and registry-target cases appended to `egress-proxy.test.ts`; opt-in harness `src/test/manual-registry-acquisition-check.ts`.

Design, in order:
1. The acquisition class never attests. It needs an injected `EgressGuard`; the default `UnavailableEgressGuard` never attests, so by default no container is created. The attestation must list exactly `registry.npmjs.org`, a dedicated network, and an `http://<private IPv4>:<port>` proxy.
2. `docker network inspect` must show that network as `Internal`, a bridge, IPv4-only, with the proxy address inside its subnet and not the gateway.
3. The container is on that network only (never the default bridge), non-root, all capabilities dropped, read-only root, bounded tmpfs/memory/pids/time/output, `--pull never`, no published ports, no extra mount besides the read-only staged directory, no credential or host environment variable. Isolation is read back from `docker inspect` before start (network, attachments, env, mounts, tmpfs, limits, labels).
4. The only command is the compiled driver: `npm ci --ignore-scripts --no-audit --no-fund` with the registry pinned to `https://registry.npmjs.org/`, the proxy on the command line, `strict-ssl=true`, two distinct empty npm configs, and the cache on a tmpfs.
5. Handoff: the container prints the cache files (base64, one JSON line). It never writes to a host mount. After container cleanup and staging removal are proven, the host parses strictly, requires npm's `added 1 package`, and verifies the cache: exact cacache paths only, SHA-512 of each content file equals its path, the tarball is present under exactly the hash the lockfile names, index lines carry their SHA-1 and bucket path equals SHA-256 of the key, keys limited to the expected registry URLs, no unreferenced or dangling entries, bounded counts and bytes. The host writes the files itself into a new directory (confined sink, exclusive create), audits it with lstat (no symlinks) and re-reads every file. A link cannot be handed over because the format cannot express one.
6. The existing `ControlledPipeline` (network `none`) then mounts that directory read-only and runs `npm ci --offline`, build and test. Overall success needs acquisition `acquired` and pipeline `success`.

If any step cannot be satisfied the result is a refusal (`network-unavailable`, `isolation-violation`, `install-failed`, `protocol-error`, `summary-mismatch`, `handoff-rejected`, `cleanup-unconfirmed`, ...). None of them is a verdict on the package.

Status: UNVERIFIED. Nothing was compiled or run. Unobserved assumptions that fail closed if wrong: npm's `--proxy/--https-proxy` behaviour and the `CONNECT` headers it sends (the strict proxy requires `Host: registry.npmjs.org:443`); npm's `added N packages in T` line; the cacache layout and index-line format assumed by the verifier; `npm ci` working with a tmpfs cache; node and npm on a noexec tmpfs as uid 65532; Docker Desktop reporting bind sources in host form. The `integrity` constant for `is-number@7.0.0` in `npm-registry-acquisition.ts` was written from memory (web access was unavailable); confirm it with `npm view is-number@7.0.0 dist.integrity`. A wrong value cannot make a run succeed.

What a future pass would and would not show: it would show that this fixed fixture was fetched through a registry-only proxy on an internal network during that run and built offline from a host-verified cache. It would not show that `--internal` blocks every escape path, that the proxy is safe on other hosts, anything about other packages or repositories, or that install scripts are sandbox-proof (they are disabled by flag and absent from the fixed lock).

Pending external: `pnpm exec tsc -p tsconfig.json`, `pnpm exec tsc -p tsconfig.test.json`, the full suite (existing GitHub proxy tests must still pass), then the opt-in run:
```
pnpm run build:test
$env:GRAVEYARD_MANUAL_REGISTRY_ACQUISITION = "1"
node --test dist-test/test/manual-registry-acquisition-check.js
```
It needs local `node:22-alpine` only. Record the output here and in `.kiro/PROJECT.md`.

What remains after this milestone, even if everything passes: acquisition of arbitrary repositories (git source plus lockfile resolution plus install in one flow), a real production `EgressGuard` (the harness issues a per-run attestation only for its own test), worker and job wiring, results and patch endpoints, real agents.




## 2026-11-15: controlled npm registry acquisition: external verification (docs only)

Kiro ran no commands and changed no source (no shell). Recorded from the user's external checks. This supersedes the "written by Kiro, NOT compiled or run" section above, which is left as history. Its pending items are resolved as below, including the pinned integrity, which was written from memory and is now confirmed.

Results:
- Test `tsc` passed.
- Focused registry and GitHub proxy tests passed.
- The full backend suite passed (counts not supplied to Kiro).
- `npm view is-number@7.0.0` confirmed the pinned sha512 integrity.
- Real Docker 29.9.2 with `node:22-alpine`, opt-in registry integration:
  - the default guard refused (never attests);
  - the isolated client could not reach 1.1.1.1 or 8.8.8.8 directly;
  - the proxy rejected github.com, example.com, private addresses, the metadata endpoint and a wrong port;
  - the proxy permitted registry.npmjs.org on port 443;
  - the fixed `is-number@7` fetch passed its integrity check;
  - 2 cache files (4404 bytes) were handed off;
  - offline install, build and test passed on the handed-off cache;
  - all labelled containers, the network and temp directories were confirmed cleaned up.

This resolves the earlier assumptions about npm's proxy flags, CONNECT headers and cache layout for this one fixture on this machine.

Authorship: Kiro wrote the source; an external assistant reviewed and ran the tests.

Limits:
- Controlled fixture only, on this machine. Not evidence for arbitrary repositories or general production isolation.
- No production `EgressGuard`. The default guard never attests, so acquisition stays disabled in the product.
- No worker integration. Nothing is wired to the server, `JobWorker`, `JobRunner` or any job. No real agents.

Next: a production `EgressGuard` design, then worker integration.




## 2026-11-15: operator multi-package lockfile v3 fixtures (written by Kiro, NOT compiled or run)

Kiro made file edits only: no shell, no dependency or frontend changes, nothing wired to the server, worker or any job. Default egress is unchanged (`UnavailableEgressGuard` never attests, so by default nothing is created). The fixed `is-number@7.0.0` path and its external verification above are unchanged and apply to the fixed path only.

What changed:
- `src/npm-operator-fixture.ts` (pure): `checkOperatorFixture(packageJsonText, lockText)`. Gate 1 is the existing `checkNpmFixture`, unmodified. Gate 2 accepts only: package.json <= 8 KiB with fields `name, version, private: true, description, license, dependencies` (so no scripts, workspaces, overrides, dev/optional/peer maps); lockfile <= 64 KiB (the driver's `MAX_INPUT_FILE_BYTES`, which the base policy's 512 KiB would exceed), `lockfileVersion` exactly 3, no legacy tree, keys limited to `name, version, lockfileVersion, requires, packages`; 1 to 8 packages (`MAX_OPERATOR_PACKAGES`, the cache verifier's cap), each `node_modules/<unscoped lowercase name>` with a plain x.y.z version and entry fields limited to `version, resolved, integrity, dependencies, license, engines, bin, funding, deprecated`; unique integrity values; at most 16 dependencies per map; the lock root equal to package.json; every listed dependency present and every entry reachable from the root. Dev, devOptional, optional and peer flags are rejected because the driver runs npm with `NODE_ENV=production` and such entries would not be installed, which would make the expected package count unknowable. Scoped, nested and prerelease packages are rejected because the cache verifier only supports unscoped names and plain versions. It returns the exact accepted texts, their sha256, and one `{ name, version, integrity }` per package sorted by name.
- `src/npm-registry-acquisition.ts`: `OPERATOR_FIXTURE_ID = "operator-lockfile-v3"` and `RegistryAcquisitionRequest.operatorFixture`. Rules: `FIXED_FIXTURE_ID` must not carry `operatorFixture`; `OPERATOR_FIXTURE_ID` requires exactly `{ packageJson, packageLock }` strings that pass `checkOperatorFixture`; otherwise `rejected`, decided before the attestation is requested and before any Docker call. The fixed path still compares the bytes with the constants. Staging, container creation arguments, isolation read-back, cleanup proof and staging removal are the same code for both modes (a test compares the `docker create` arguments). The handoff expectation is the full package list and `summary-mismatch` is raised unless npm's `added N packages` equals the lockfile's package count. Requests come from operator code; no HTTP route or job accepts a lockfile.
- `src/registry-pipeline.ts`: documentation only. The offline stage is not given the files; the caller must place the same two texts in the pipeline fixture directory.
- Harness `src/test/manual-registry-acquisition-check.ts`: with `GRAVEYARD_MANUAL_REGISTRY_FIXTURE_DIR` set to an absolute real directory holding `package.json` and `package-lock.json` (plain files, no symlinks, <= 64 KiB), the harness runs `checkOperatorFixture` before touching Docker (a rejection fails closed), then runs the same topology, probes and attestation as before, checks that a copy with a foreign `resolved` host is `rejected` with no container, and expects `packagesAdded` to equal the lockfile's package count. Without the variable the behaviour is exactly the fixed one.

Tests (all synthetic, mocked Docker, no network; the package names, versions and tarball bytes are invented and the helper computes integrity from those bytes): `src/test/npm-operator-fixture.test.ts` (acceptance of a three-package chain and of the fixed fixture, size and count bounds including exactly 8 versus 9, lockfile version 1/2/"3", legacy tree, unknown fields, dev/optional/peer, nested/scoped/traversal/workspace/alias keys, prerelease and build versions, foreign hosts, git/file/http specs, sha1 and multi-hash integrity, shared integrity, orphan and dangling entries, scripts, package.json overrides/workspaces/packageManager, root mismatch, BOM, `__proto__` keys, Object.prototype-named packages, control characters in messages, duplicate JSON keys); the `acquire: operator fixture` block in `npm-registry-acquisition.test.ts` (default guard never contacts Docker, nine policy mutations rejected without asking the guard, selector mismatches, exact staged bytes, count mismatch, same create arguments as the fixed fixture, isolation tampering, cleanup gates, real handoff accepts a consistent three-package cache and rejects swapped, missing and unlisted tarballs); one case in `registry-pipeline.test.ts`. Helper: `src/test/operator-fixture-helpers.ts`.

Status: UNVERIFIED. Nothing was compiled or run, so type errors or wrong expectations in the new tests are possible. Pending external:
```
pnpm exec tsc -p tsconfig.json
pnpm exec tsc -p tsconfig.test.json
pnpm run build:test
node --test dist-test/test/npm-operator-fixture.test.js dist-test/test/npm-registry-acquisition.test.js dist-test/test/registry-pipeline.test.js
node --test dist-test/test/*.js
$env:GRAVEYARD_MANUAL_REGISTRY_ACQUISITION = "1"
$env:GRAVEYARD_MANUAL_REGISTRY_FIXTURE_DIR = "C:\absolute\path\to\fixture"
node --test dist-test/test/manual-registry-acquisition-check.js
```
The last command needs local `node:22-alpine`, runs outside the restricted sandbox, and needs a small real lockfile (a few tiny unscoped packages) that the operator generates with `npm install --package-lock-only --ignore-scripts` and checks with `npm view <name>@<version> dist.integrity`. Record the outcome here and in `.kiro/PROJECT.md`.

Known limits and unobserved assumptions (all fail closed):
- The driver exports at most 64 files, 64 KiB per file and 128 KiB in total. Real tarballs larger than that are refused at export, so operator fixtures must use tiny packages.
- npm's cache for several packages must match the verifier's layout (one index entry per tarball URL, optional packument entries), and the offline `npm ci --offline` must accept it. Unobserved.
- The gate does not check that a version satisfies its range (npm ci does) or what a package contains, and it does not detect duplicate JSON keys (JSON.parse, npm and this module all keep the last value).
- Not covered: scoped or nested packages, arbitrary repositories, a production `EgressGuard`, worker or job wiring, real agents.




## 2026-11-15: operator multi-package lockfile v3 fixtures: external verification (docs only)

Kiro ran no commands and changed no source (no shell). Recorded from the user's external checks. This supersedes the "written by Kiro, NOT compiled or run" and "UNVERIFIED" status of the operator multi-package lockfile v3 entry above, including its pending `tsc`, full suite and opt-in run; that entry is left as history.

### Verified

- Test TypeScript compile passed.
- The full backend suite passed (count not supplied to Kiro).
- Real Docker 29.9.2, controlled operator lockfile v3 with two packages, `is-number@7.0.0` and `is-buffer@2.0.5`:
  - both packages were acquired through the registry-only proxy and their integrity was verified;
  - 4 cache files (7170 bytes) were handed off;
  - offline install, build and tests passed on that cache;
  - a hostile `resolved` URL was rejected before any container was created;
  - the default guard refused;
  - direct public IP probes and forbidden hosts were blocked;
  - cleanup was confirmed.

This resolves, for this two-package fixture, the earlier unobserved assumptions about multi-package cache layout, offline `npm ci --offline` acceptance and the export bounds.

Authorship: Kiro wrote the changes; an external assistant reviewed and tested them.

### Limits

- Limited controlled fixtures: flat unscoped packages, at most 8, lockfile v3 only.
- No arbitrary user repository, no production `EgressGuard`, no live worker. Nothing is wired to the server, `JobWorker`, `JobRunner` or jobs. The default guard still never attests, so acquisition stays disabled in the product.
- No claim about package contents, scoped or nested packages, or general production isolation.




---

## 2026-11-15: agent foundation (Analyst, Fixer, Tester): compile fix and focused tests (written by Kiro, NOT compiled or run)

Kiro had no working shell for this request (the shell tool was refused), so `tsc` and the tests were **not run**. Everything below is unverified until an operator runs it and logs the result here and in `.kiro/PROJECT.md`. Edits are under `backend/` and `.kiro/` only. No live wiring, no shell or dependency changes, no frontend.

Modules (existing, read again this session): `src/agent-contract.ts` (evidence bounding, marker extraction, closed-schema diagnosis and strict unified-diff validation), `src/kiro-agent.ts` (injectable adapter around `kiro-cli chat --no-interactive --trust-tools=`), `src/tester.ts` (verdict derived only from runner `StageResult`s). Nothing instantiates them outside tests; no job, worker or route uses them.

### Compile fix (`src/kiro-agent.ts`, TS2367)

The error was reported at line 503, which does not exist in the file as read (about 480 lines), so the exact line was not confirmed by a compiler. Cause by inspection: `invoke` returns early on `signal?.aborted === true`; after that TypeScript narrows `signal.aborted` to `false`, so the later post-`await` comparison `signal?.aborted === true` is a no-overlap comparison (TS2367). Fix: a helper `isAborted(signal)` reads the state through a function, and both checks use it (before start, and after the executor returns). The behaviour is unchanged. Unverified until `tsc` runs.

### Tests added

- `src/test/kiro-agent.test.ts` (fake executor and fake working directories; kiro-cli is never started):
  - Analyst: valid diagnosis; `unknown` becomes `no-result`; malformed outputs (not JSON, extra key, bad category, wrong role, unsupplied evidence id, unsupplied or unsafe file, overlong summary); missing, wrong-nonce and duplicate markers; output over 64 KiB; executor-reported truncation; invalid or too many evidence items and nonce collision without calling the executor.
  - Fixer: valid bounded patch (`proposalOnly`, context verified); `unknown` is `no-result`; malformed JSON and extra keys; an invalid input diagnosis and missing file evidence are rejected before the executor runs.
  - Dangerous patches, all rejected with a specific code and the working directory still removed: `.git`, `.github`, traversal, absolute path, unsupplied file, new, deleted and renamed files, git extended headers, context mismatch, hunk-count mismatch, control characters, oversize.
  - Invocation: argv carries `--no-interactive` and `--trust-tools=`, never a trust-all flag, and no evidence text (evidence is on stdin only); no `shell` option is passed; cwd is a fresh controlled directory (not `process.cwd()`), removed afterwards; files left in that directory cause `workspace-modified`; an unsafe directory (ancestor with `.kiro`/`.git`) fails closed without running; unstartable binary is `unavailable`; nonzero exit is `failed`. A source scan asserts the non-comment code contains no `trust-all-tools`, `shell: true` or `exec*`/`spawnSync` call.
  - Timeout and abort: executor timeout becomes `timed-out`; a pre-aborted signal never starts the executor; a signal that aborts during the call discards an otherwise valid result (the path the compile fix touches); executor `aborted` and signal forwarding; timeout configuration bounds.
  - Credentials: host `KIRO_API_KEY`, GitHub and `GRAVEYARD_*` variables are not forwarded; an explicit key reaches only the child environment, never argv or stdin; the key and token shapes are redacted from evidence before stdin; the key does not appear in any returned outcome even when the child's stderr and stdout contain it.
  - `spawnAgentProcess` with real `node` children (no kiro-cli): shell metacharacters arrive as literal arguments (shell:false), only the explicit environment is passed and stdin is delivered, timeout and abort kill the child, an output cap stops and flags the child, a missing binary rejects. This group starts real processes and is the most environment-sensitive part.
- `src/test/tester.test.ts` (pure): passed only with both stages observed passing; missing stages and missing tests (`no-tests-found`, `no-tests-executed`) are `not-run` with `tests-not-run`; a "passed" label with zero passing tests, no counts, unconfirmed or missing cleanup, truncation or a bad exit code is `not-run`; observed nonzero exit or failing counts are `failed`; timeout, abort, isolation and Docker problems are `not-run`; wrong-slot results are `stage-mismatch`; a failed stage outranks a not-run stage; free text and output tails never reach the report.

### Verification answers (by reading code and tests, not by running anything)

- No trust-all-tools: the argv builder emits `--trust-tools=` (empty list) and no other trust flag; a test asserts it and a source scan checks it.
- No execution by the agent modules: the adapter only spawns the injected executor with `kiro-cli`; patches are `proposalOnly` data; nothing applies a patch or runs repository code. The Tester has no process or I/O.
- No credentials in logs: the modules do not log. The key is passed only through the child environment, is redacted from evidence and from failure detail, and failure details are fixed strings.

### Not established

- That anything compiles or passes. The real `kiro-cli` headless behaviour (stdin handling, `--trust-tools=` semantics, the output format, whether the global Kiro configuration or hooks are read from the home directory) has not been observed. The v2 and v3 profiles use the same flags and any difference is unverified.
- The process is not sandboxed. It reads the operator's global Kiro configuration and sends evidence to Kiro's service, which is a data-egress decision for the operator.
- Validation shows output is well formed and consistent with supplied evidence. It does not show a diagnosis is true or a patch is correct; only independent build and test results do.
- Not wired to the server, worker, runner or any job. No patch-apply step exists.

### Pending external

```
pnpm exec tsc -p tsconfig.json
pnpm exec tsc -p tsconfig.test.json
pnpm run build:test
node --test dist-test/test/kiro-agent.test.js dist-test/test/tester.test.js
node --test dist-test/test/*.js
```
Fix any compile or test failures, then record the results here, in `.kiro/PROJECT.md` and in `.kiro/KIRO_USAGE.md`. An opt-in manual check of the real `kiro-cli` has not been written or run.





---

## 2026-11-15: integrated worker execution path: PipelineJobRunner (written by Kiro, NOT compiled or run)

Kiro had no working shell (the shell tool was refused), so `tsc` and the tests were **not run**. Everything below is unverified until an operator runs it and logs the result here and in `.kiro/PROJECT.md`. Edits are under `backend/` and `.kiro/` only. No frontend, dependency, git or `server.ts` changes.

### What was connected

Before this entry the pieces were separate: `JobWorker` drove a `JobRunner` that only had `UnavailableRunner`; the controlled pipeline, Tester and agents were not reachable from a job. Now a queued job can travel through all of them:

```
queued job -> JobWorker.runOnce (claim, lease, heartbeat, deadline)
  -> PipelineJobRunner.run
       resolve repoUrl in an operator catalog        (unknown URL: refused, nothing runs)
       stage "building"   ControlledPipeline.run     (network none, one container: npm ci --offline, build, test)
       stage "testing"    buildPipelineTesterReport  (pure; re-checks the observed evidence)
       on repository failure only, agents configured:
       stage "diagnosing" Analyst (bounded, redacted evidence)
       stage "repairing"  Fixer   (proposal only)
       one "result" event
  -> PipelineJobRunner.cleanup (Docker cleanup proof for the exact execution id)
  -> worker writes completed / failed / blocked
```

### Changes

- `src/leases.ts`: `JOB_STAGES`, `ProgressStage`, `recordLeasedStage` (updates `jobs.stage`, appends a `stage` event) and `recordLeasedResult` (appends one `result` event per attempt, at most `MAX_RESULT_BYTES` = 64 KiB serialized; larger payloads throw, they are never truncated). Both are fenced like `finishLeasedJob`: matching lease token, unexpired lease, deadline not passed, not in recovery; otherwise `accepted:false` with no side effects. No schema change: the result is persisted as an event only (readable through the existing SSE route; there is still no result endpoint).
- `src/runner.ts`: optional `RunContext.report` (`JobProgress`: `stage()`, `result()`). Optional so existing runners and tests are unaffected.
- `src/worker.ts`: builds `report` from the lease token, never throws, and returns `false` after any coordinator abort (shutdown, deadline, lease loss), so a runner cannot record anything once aborted. New `drainQueue(worker, { maxJobs })`: sequential, at most 1 to 100 jobs, stops at idle, busy, limit, or the first `blocked` / `lease-lost` job.
- `src/tester.ts`: `buildPipelineTesterReport(ControlledPipelineResult)`. `passed` or `failed` needs the pipeline's own matching `success` / `failure`, a parsed stage list, confirmed container cleanup, confirmed staging removal and untruncated output; otherwise `not-run` / `evidence-unconfirmed`. A failure needs an observed `exit-code` failure with a nonzero exit code; timeouts and other reasons are `inconclusive`. Missing tests are `no-tests` / `tests-not-run`. No container text enters the report.
- `src/pipeline-runner.ts` (new): `PipelineJobRunner`, `createCatalogResolver`, `readFixtureEvidence`, `buildEvidence`, `buildResultPayload`. Dependencies are injected: `resolve`, `pipeline` (`ControlledPipeline` satisfies it), `cleanupExecution` (`DockerFixtureSandbox.cleanup` shape), optional `agents` (`KiroAgentAdapter` satisfies it).
- `src/test/pipeline-runner.test.ts` (new): see below.

### Exact supported behaviour

Outcome mapping:

| Situation | Job status | Result event |
|---|---|---|
| Pipeline `success` and Tester `passed` | completed | verdict `verified` |
| Pipeline `failure` in install, build or test and Tester `failed` | completed | verdict `repository-failing`, Tester report, Analyst diagnosis and Fixer proposal if agents are configured |
| Build passed, fixture has no tests | completed | verdict `tests-not-run` (never `verified`) |
| Any other `not-run` (timeout, Docker unavailable, truncated, protocol error, unconfirmed cleanup or staging, ...) | failed, `infrastructure-unavailable`, reason code in metadata | none |
| URL not in the catalog, catalog entry invalid, resolver throws | failed, `infrastructure-unavailable` | none |
| No progress channel, pipeline throws, verdict and Tester disagree | failed, `infrastructure-unavailable` | none |
| Abort, lost lease, rejected write | worker rules apply (discarded, requeue only with cleanup proof) | none |
| Container cleanup not proven | blocked (fenced, `recovery_required`) | a `result` event may already exist, but the job never reaches `completed` |

"completed" means the worker finished its work and a result exists. It does not mean the repository was repaired. Infrastructure errors stay in job metadata and never in a repository diagnosis. Agent failures (no-result, rejected, timed-out, unavailable, raised) are recorded inside the result as data and do not fail the job. Analyst and Fixer fields are labelled `modelAuthored: true`; the Fixer proposal carries `proposalOnly: true` and `applied: false`.

The stage events report only what actually happened: `building` covers install, build and test together because they run in one container and cannot be separated live; `testing` is the Tester judging the observed stage list. `cloning`, `analyzing` and `verifying` are never emitted (nothing is cloned, and no patch is applied and re-verified). The stage on a requeued job is not reset between attempts.

Security properties kept: no repository code runs on the host (only the existing network-`none` container); the catalog is exact-match on the canonical URL and fixture names pass `^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$`; catalog files must be plain regular files at most 64 KiB, with `package.json` and `build.mjs` required, `test.mjs` optional, and nothing else read; evidence for agents is at most 6 files and 3500 bytes each, and the container's output tails are redacted by `prepareEvidence`; a pipeline verdict is accepted only with confirmed cleanup, staging removal and the same execution id; the worker's cleanup gate still applies after the runner returns; result events contain no lease or recovery token; the `ctx.report` writes are fenced.

### Tests (all injected: fake pipeline, fake cleanup, fake agents, real in-memory SQLite and real `JobWorker`)

`src/test/pipeline-runner.test.ts`:
- successful: pass verdict, stage events `building, testing`, job `completed` and stage `done`, one result event, execution id `<job>:1` passed to the pipeline and cleanup; agents not called on a pass; failing build with Analyst and Fixer (stage events add `diagnosing, repairing`, `proposalOnly`, `applied:false`); evidence content and bounds; failing build without agents; Analyst no-result skips the Fixer; agent raising and Fixer rejection recorded without failing the job; no-tests fixture is `tests-not-run`; no tokens in events.
- failed or refused: uncatalogued URL, throwing resolver, four invalid catalog entries, timed-out pipeline (no result, no agent call), claimed success with unconfirmed cleanup, with staging not removed, with another execution id, with truncated output, pipeline that throws (cleanup still requested, message does not leak the error), unconfirmed cleanup after a good result gives `blocked`, cleanup proof for another execution id, throwing cleanup, cleanup for an execution this process never ran.
- direct runner: no reporter, pre-aborted signal, abort during the pipeline discards the result, signal handed to the pipeline, rejected stage write and rejected result write.
- `recordLeasedStage` / `recordLeasedResult`: holder accepted, wrong token, expired lease, fenced lease, invalid stage names, one result per attempt, oversize refused, non-object refused.
- `drainQueue`: idle, limit, stops at blocked, invalid bounds.
- `buildPipelineTesterReport`: pass, failure, install failure, no tests, seven downgrade cases, non-success verdict, timeout inconclusive, no container text.
- `buildEvidence`, `readFixtureEvidence`, `createCatalogResolver` (real temp directory).

### Remaining gaps (not claimed)

- No arbitrary repository support. Only operator-prepared controlled fixtures in a catalog. The git acquisition and registry acquisition modules are not connected to the runner; the production `EgressGuard` does not exist, so acquisition stays disabled. A real repository would also need a lockfile, an offline cache and `build.mjs`, which the pipeline requires.
- Nothing starts a worker loop in `server.ts`; the production runner is still `UnavailableRunner`. An operator script must construct `ControlledPipeline`, `DockerFixtureSandbox` (for cleanup), the catalog and optionally `KiroAgentAdapter`, then call `drainQueue`. No such composition script or configuration exists.
- No patch apply and no repair verification. `repairing` means a proposal was requested. The `verifying` stage is unused.
- No result or patch endpoint; the result is readable only from the SSE `result` event.
- Staging is keyed by fixture name, so a leftover staging directory makes later runs of that fixture refuse (`staging-failed`, fail closed). Recovery cleanup proves containers only, not staging directories.
- The Tester judges stage results observed in one container; it has no test counts for the pipeline (they are not in the driver protocol).
- Real `kiro-cli` behaviour is still unobserved (see the agent foundation entry).

### Pending external

```
pnpm exec tsc -p tsconfig.json
pnpm exec tsc -p tsconfig.test.json
pnpm run build:test
node --test dist-test/test/pipeline-runner.test.js dist-test/test/worker.test.js dist-test/test/leases.test.js dist-test/test/tester.test.js
node --test dist-test/test/*.js
```
Likely trouble spots if the compile fails: `Promise.resolve` inference in the new test, `Array.isArray` narrowing on a readonly array in `validSource`, and the `report` closure in `worker.ts`. Record the results here, in `.kiro/PROJECT.md` and in `.kiro/KIRO_USAGE.md`.




---

## 2026-11-15: external verification of build, tests and a real Analyst call (docs only)

Kiro ran no commands and changed no source. Results are reported by the user from external runs. This supersedes the "NOT compiled or run" status of the agent foundation and integrated worker execution path entries above; those entries are left as history.

### Verified

- Production TypeScript compilation (`tsconfig.json`) passed.
- Test TypeScript compilation (`tsconfig.test.json`) passed.
- The full `node --test` suite passed on 2026-11-15. One isolated temporary-directory test may skip when the environment is empty.
- A real synthetic Analyst call using the logged-in Kiro CLI returned no-result (unknown diagnosis). This demonstrates that the invocation works. It is not evidence that the diagnosis is correct.

### Limits

- Tests use injected fakes (runner, pipeline, cleanup, agents). No end-to-end live worker run was performed.
- The pipeline remains limited to controlled fixtures. It is not wired to the server, and it does not apply repairs.
- Not shown: a real diagnosis or patch from the agents, arbitrary repositories, a production `EgressGuard`, result or patch endpoints.






---

## 2026-11-15: opt-in local worker process and durable result endpoint (written by Kiro, NOT compiled or run)

Kiro had no shell for this request (and was told not to run shell or git), so `tsc` and the tests were **not run**. Everything below is unverified until an operator builds and tests it and logs the result here and in `.kiro/PROJECT.md`. Edits are under `backend/` and `.kiro/` only. No frontend file, no dependency, no `server.ts` change, no schema change (schema stays v2).

### What was added

- `src/worker-config.ts`: `loadWorkerConfig`, `parseCatalog`, `isWorkerEnabled`. Pure validation of the environment and the operator catalog file (the file reader is injectable).
- `src/worker-service.ts`: `WorkerService`, a bounded polling loop around `JobWorker` (injected sleep, clock and logger).
- `src/worker-compose.ts`: `composeWorker`, which builds the real stack from a validated config, and `makeDockerPreflight`.
- `src/worker-process.ts`: `startWorker(env, deps)`, the testable start-up sequence.
- `src/worker-main.ts`: the process entry point (signals, logging, exit codes). `package.json` gained the script `"worker": "node --env-file=.env dist/worker-main.js"`. No dependency was added.
- `src/result-view.ts`: `presentResult`, the pure client-facing view of a job.
- `src/jobs.ts`: `getJobResultRecord` (read-only).
- `src/routes/jobs.ts`: `GET /api/jobs/:id/result`.
- Small edits: `drainQueue` now takes `Pick<JobWorker, "runOnce">` (same behaviour), and `FIXTURE_NAME_RE` is exported from `pipeline-runner.ts`.
- Tests: `worker-config.test.ts`, `worker-service.test.ts`, `worker-process.test.ts`, `job-result.test.ts`.
- `.env.example`: the worker variables, commented out. `README.md`: a "Local worker" section.

### The worker process: how it is opt-in and what it will run

The API server never starts a worker. The worker is a separate process (`dist/worker-main.js`) that does nothing unless `GRAVEYARD_WORKER_ENABLED` is exactly `1` (unset, `true`, `yes`, ` 1` and the like all mean disabled; exit code 2, nothing opened or read). Variables and ranges are documented in `src/worker-config.ts` and `.env.example`: `GRAVEYARD_FIXTURES_ROOT`, `GRAVEYARD_STAGING_ROOT`, `GRAVEYARD_NPM_CACHE_DIR` (absolute, existing, pairwise separate), `GRAVEYARD_FIXTURE_CATALOG` (absolute path of a JSON file), `DATABASE_PATH` (a file shared with the API; `:memory:` is refused), poll 250 to 60 000 ms (default 2000), recovery interval 5 000 to 600 000 ms (default 30 000), batch 1 to 20 (default 5), shutdown watchdog 1 000 to 120 000 ms (default 45 000), agents `off | kiro-v2 | kiro-v3` (default `off`).

The catalog maps canonical GitHub repository URLs to fixture directory names under the fixtures root, for example `{ "https://github.com/octocat/Hello-World": "hello-fixture" }`. Keys must already be in the canonical form `validateGithubUrl` produces; values must match the fixture-name pattern; at most 50 entries and 16 KiB. Each named directory must hold `package.json`, `package-lock.json` and `build.mjs` as plain files (optional `test.mjs`) and the lockfile must pass the existing lock policy at job time. A repository URL that is not a key is refused by `PipelineJobRunner`: the job fails as `infrastructure-unavailable`, nothing is cloned, fetched or run. There is no setting that enables arbitrary repositories.

Start-up order (`startWorker`): opt-in switch, configuration, then `composeWorker` checks that the three directories exist, that every catalog fixture has its files, and that the compiled `fixture-pipeline-driver.js` exists, all **before the database is opened**. A refusal exits 1 with every problem listed. Only then the database is opened and the loop starts.

Nothing runs on the host. The only child processes are `docker` (argument arrays, no shell, minimal environment, through the existing `spawnExecutor`) and, only if agents are enabled, `kiro-cli` with no tools trusted (through the existing adapter). Repository content executes only inside the existing network-`none` disposable container.

### Polling, availability and shutdown

- Each pass: recovery if `recoverMs` has elapsed (first pass at start; expired leases fenced, queued deadlines expired, cleanup proof requested for fenced jobs), then `drainQueue` with the batch bound. A full batch loops again immediately; an idle queue sleeps `pollMs`; a pass with an error backs off to `min(60 s, pollMs * 2^failures)` and resets after a clean pass. One job at a time (the `JobWorker` guarantee).
- Availability gate: before claiming, `docker version` must answer. While it does not, nothing is claimed, so queued jobs stay queued instead of being consumed and failed by an outage (logged once per change). This probes the daemon only, not image presence, not isolation. A daemon that disappears during a run still fails that run closed through the existing runner paths.
- A drain stops at the first `blocked` or `lease-lost` job and logs a warning; that job stays fenced for an operator.
- SIGINT, SIGTERM (and SIGBREAK on Windows): `WorkerService.stop()` wakes the loop, `JobWorker.shutdown()` aborts the active run, the job is requeued only with cleanup proof and otherwise fenced and blocked (existing rules), then the database is closed and the process exits 0. A second signal or the watchdog exits 1.

### Result endpoint

`GET /api/jobs/:id/result`, same Bearer contract as the other job routes (401 malformed, 403 wrong or unknown, identical 403 bodies, `Cache-Control: no-store`). The 200 body always has `jobId, status, stage, terminal, outcome, summary, repair, result, infrastructure`, built from fixed fields only (no token hash, lease token or recovery token is selected).

- `result` is the stored payload of the **final attempt**, and only for a job whose status is `completed`. A result event of an earlier attempt, or of a job that is running, blocked on cleanup, failed or timed out, is never exposed. The result is durable because it is a `job_events` row (and the status that gates it is a `jobs` row).
- Outcomes: `pending`, `passing`, `failing-with-patch-proposal`, `failing-with-diagnosis`, `failing-undiagnosed`, `tests-not-run`, `infrastructure-failed`, `timed-out`, `cancelled`, `completed-without-result`. `terminal` is true for completed, failed, cancelled and timed-out.
- Diagnosis and proposal are not repair. `repair.verified` and `repair.patchApplied` are the constant `false`; `repair.patchProposed` and `repair.diagnosed` are true only when the stored analyst or fixer entry has `status:"ok"`, `modelAuthored:true` and (for the fixer) `proposalOnly:true`, `applied:false`. `passing` means the **unmodified** operator-prepared fixture built and passed its tests; it says nothing about repair. `tests-not-run` is not a verification. `infrastructure` (kind, bounded message, attempt counts, time) is set for failed and timed-out jobs and is never a repository diagnosis.
- `completed` still means "the work finished and a result exists", not "repaired". The existing SSE stream also carries the `stage` and `result` events; the frontend was not changed.

### Tests written (all unrun)

- `worker-config.test.ts`: opt-in switch (ten disabled spellings, the catalog is not read while disabled), defaults and range edges, relative and NUL paths, `:memory:`, overlapping directories, out-of-range and non-integer numbers, bad agent mode / worker id / log level, all problems reported at once, unreadable or oversized catalog without echoing reader errors, catalog key canonicalisation, unsafe fixture names, entry limit, `__proto__`.
- `worker-service.test.ts` (fake worker, clock and sleep): recovery cadence, idle sleep, bounded batches, stop at a blocked job, availability gate (no claim, one warning, resume, throwing probe, recovery still runs), exponential backoff with cap and reset, recovery failure not preventing a drain, stop while sleeping and while a job runs (waits for the job to settle), idempotent stop, a stopped service never starts, option validation, real `systemSleep`.
- `worker-process.test.ts` (real Fastify app and the real composition on a shared temporary SQLite file; fake docker CLI, fake pipeline, fake cleanup, fake agents): disabled start, invalid config, missing directories / fixtures / driver refuse before the database is opened, unavailable Docker claims nothing and issues only `docker version`, a passing job end to end (execution id `<job>:1`, stage events `building, testing`, cleanup requested, owner reads `passing`, no token in the log), failing job with a patch proposal (`failing-with-patch-proposal`, `applied:false`, `verified:false`, pipeline run once), agents enabled with an unstartable `kiro-cli` (job completes, `failing-undiagnosed`), uncatalogued repository (failed, `infrastructure-failed`, pipeline never called), timed-out pipeline (failed, no result), unproven cleanup (job blocked, result hidden), stop mid-job (job requeued, loop ended, database closed).
- `job-result.test.ts` (real app, real lease functions): 401/403 behaviour including cross-job tokens, pending for queued, running and blocked jobs even when a result event exists, every outcome above, the attempt-mismatch case, durability across reopening the database, failed / timed-out / cancelled, no secrets in the body, and the pure `presentResult` invariants.

### What is live, and what is not

Live in code (once built and the worker is started by an operator with the opt-in variables): a separate worker process that polls the shared SQLite file, runs queued jobs whose URL is in the operator catalog through the existing offline pipeline in a network-`none` container, records stage and result events with fenced writes, settles every job only after cleanup proof, and the owner can read the durable outcome from `GET /api/jobs/:id/result`.

Not live, not claimed:
- Nothing has been compiled or run in this change, including the new tests. The earlier external verification (both `tsc` configs, full suite, one real Analyst call) predates this change and does not cover it.
- No end-to-end run with real Docker has happened: the new end-to-end tests fake the docker CLI and the pipeline. The pipeline, the sandbox and cleanup proof are covered only by their own earlier tests and manual harnesses.
- No arbitrary or untrusted repositories: no clone, no acquisition, no registry download in a job. The catalog fixtures and their offline npm cache are prepared by the operator. The production `EgressGuard` still does not exist.
- No patch application and no repair verification: `repair.verified` is always `false`. A fixer proposal is data. The `verifying` stage is still never emitted.
- The API server does not start or supervise the worker; there is no process manager, health endpoint or metrics for it. Logs are JSON lines on stderr.
- The frontend is unchanged. Its workspace text still says no worker or result endpoint exists, and it does not call `/result`. That text is now stale and needs a deliberate frontend change.
- The worker and API must run from the same `backend/` directory (or use the same absolute `DATABASE_PATH`) on one host, never a network filesystem.
- The availability gate checks only that `docker version` answers; a missing `node:22-alpine` image or a failed isolation read-back still fails each job closed (`infrastructure-unavailable`), consuming that job.
- Staging directories are keyed by fixture name, so a leftover directory from a crashed run makes later runs of that fixture refuse (`staging-failed`) until an operator removes it. Recovery proves containers only.
- With agents enabled (`kiro-v2` or `kiro-v3`), bounded redacted evidence leaves the machine for Kiro's service. The default is `off`. Real `kiro-cli` behaviour inside the worker has not been observed.

### Assumptions that may be wrong (each should fail loudly in tests or fail closed at run time)

- `worker-main.ts` uses top-level `await` (module `NodeNext`, target ES2022); it is compiled by both `tsc` configs but never imported by tests.
- `assert.ok(r.started, ...)` narrowing in `worker-process.test.ts`, and the `Extract<StartResult, ...>` types, may need small type adjustments.
- `confirmRecoveryCleanup` requeue semantics are relied on in `job-result.test.ts` (requeue after a first-attempt fence; `expireQueuedDeadlines` with a time one hour ahead) as read from `leases.ts`.
- The real `ControlledPipeline` is constructed in two tests with a fake docker CLI; if the temporary directory path contains characters the sandbox forbids, it becomes "unconfigured", which does not change those tests' expectations.
- The agents-enabled test relies on the adapter reporting an unstartable `kiro-cli` as a non-`ok` outcome (documented in the agent foundation entry) rather than throwing.

### Pending external

```
pnpm exec tsc -p tsconfig.json
pnpm exec tsc -p tsconfig.test.json
pnpm run build:test
node --test dist-test/test/worker-config.test.js dist-test/test/worker-service.test.js dist-test/test/worker-process.test.js dist-test/test/job-result.test.js
node --test dist-test/test/*.js
```
Fix any compile or test failures, then record the results here, in `.kiro/PROJECT.md` and in `.kiro/KIRO_USAGE.md`. A real-Docker run of the worker (a catalogued fixture with a prepopulated cache, with and without Docker running, and a stop during a job) has not been written as a harness and has not been performed; do it by hand and record it before relying on any of this. See `README.md`, "Local worker", for the operator steps.




---

## 2026-11-15: external verification of the worker process and result endpoint (docs only)

Kiro ran no commands and changed no source for this record. Results are reported by the user from external runs. This supersedes the "written, NOT compiled or run" status of the "opt-in local worker process and durable result endpoint" entry above; that entry is left as history.

### Verified

- Production TypeScript compilation (`tsconfig.json`) passed.
- Test TypeScript compilation (`tsconfig.test.json`) passed.
- 87 new focused tests passed (`worker-config`, `worker-service`, `worker-process`, `job-result`).
- The full backend suite passed (total count not supplied to Kiro).

### Limits

- These tests use mocked Docker: a recording fake docker CLI, a fake pipeline, a fake cleanup check and fake agents. They show the loop, authorization, fencing and result flow, not real container isolation.
- **No real-Docker run of the worker has been performed.** Nothing in this record claims one. See the next entry for the harness that can perform it.

---

## 2026-11-15: opt-in real-Docker worker end-to-end harness (written by Kiro, NOT compiled or run)

Kiro made file edits only: no shell, no `tsc`, no tests, no Docker. **Nothing here is verified and no real-Docker worker run has occurred.** Edits are under `backend/` only: `src/test/manual-worker-e2e-check.ts` (new), `worker-e2e.env` (new, one line), and one script in `package.json`. No production source, dependency, frontend or schema change.

### What the harness does

`src/test/manual-worker-e2e-check.ts` is skipped unless `GRAVEYARD_MANUAL_WORKER_E2E=1`, so `pnpm test` (which globs `dist-test/test/*.js`) reports it as skipped and never touches Docker. The single explicit command is `pnpm run test:worker-e2e`, which builds the test output and runs only this file with `--env-file=worker-e2e.env` (that file holds just the opt-in switch). It then:

1. Fails closed, before creating anything, unless: `GRAVEYARD_NPM_FIXTURE_DIR` and `GRAVEYARD_NPM_CACHE_DIR` are set (the same operator inputs as `manual-controlled-pipeline-check.ts`: an `is-number@7.0.0` `package.json` + `package-lock.json`, and a prepopulated offline npm cache), the cache is not under `backend/.tmp-fixtures`, the compiled `fixture-pipeline-driver.js` exists, `docker version` answers, and `node:22-alpine` exists locally. Docker is never faked and nothing is pulled.
2. Creates three `run-<hex>` directories under gitignored `backend/.tmp-fixtures`: database plus catalog, fixtures root (one `pass` fixture: operator package files plus the trusted generated `build.mjs`/`test.mjs` from `controlled-pipeline-fixtures.ts`), and staging root. The real `data/` database and any user data are never opened.
3. Starts the real API (`buildApp`) on `127.0.0.1` with an ephemeral port, on the temporary database.
4. Starts the real worker through `startWorker` with an explicit environment object, catalog `{ "https://github.com/graveyard-local/controlled-fixture": "pass" }` (a lookup key only, never contacted), agents `off`. No seam except the log sink is injected, so `spawnExecutor`, `ControlledPipeline` and the Docker cleanup proof are the real ones.
5. Creates a job with consent over HTTP, checks 401 without a token and 403 with another well-formed token, then polls `GET /api/jobs/:id/result` with the owner token every 500 ms for at most 240 s.
6. Expects: `status` completed, `stage` done, `outcome` passing, stored `verdict` verified, `repair.verified` and `repair.patchApplied` both `false`, no infrastructure record, `Cache-Control: no-store`, and no token in any result body or worker log.
7. Cleanup, in order: `worker.stop()` (a running job is aborted and settled only with cleanup proof), `app.close()`, an independent `docker ps -a` query by label `graveyard.execution-id` and by container name for both possible attempts (`<jobId>:1`, `<jobId>:2`), then `removeRunDir` for each temporary directory (exact-path, no recursive delete, refuses anything not a `run-<hex>` directory directly under the owned parent). Any leftover container or undeleted directory is a reported problem and fails the test.

### Run (outside the restricted sandbox; PowerShell, from `backend/`)

```powershell
$env:GRAVEYARD_NPM_FIXTURE_DIR = "C:\path\to\is-number7-fixture"
$env:GRAVEYARD_NPM_CACHE_DIR = "C:\path\to\npm-cache"
pnpm run test:worker-e2e
```

Docker Desktop must be running and `node:22-alpine` must be present locally. A fail-closed message (`FAIL-CLOSED: ...`) means a precondition was missing; the run then makes no claim about the worker.

### Assumptions that a first run may contradict

- `node --env-file=worker-e2e.env --test <file>` is accepted together on the installed Node version (Node 22.13+ supports both flags).
- The compiled driver is at `dist-test/fixture-pipeline-driver.js`, which is where `composeWorker` looks for it when running from `dist-test/test/`.
- Everything the controlled-pipeline harness assumed (npm output, noexec tmpfs, Docker Desktop bind-source form) still applies and fails closed.
- Type details in the harness (`Extract<StartResult, ...>`, `node:http` typings) were not compiled.

### Not covered even if it passes

One passing fixture on one machine. No failing-fixture, uncatalogued-URL, timeout, cancel, mid-job stop or Docker-outage case against real Docker. No agents, no acquisition, no arbitrary repository, no patch apply, no frontend. A pass shows that the real API, the real worker and real Docker produced a durable `passing` result for a controlled fixture; it is not a repair and not production proof.

### Next steps

1. Run `pnpm run test:worker-e2e` and record the output here and in `.kiro/PROJECT.md`. Until then, no real-Docker worker run is claimed.
2. Add real-Docker cases for a failing fixture, an uncatalogued URL and a stop during a job.



---

## 2026-11-15: real-Docker worker end-to-end run: external verification (docs only)

Kiro ran no commands and changed no source (no shell). Results are reported by the user from external runs. This supersedes the "NOT compiled or run" and "no real-Docker worker run has occurred" status of the "opt-in real-Docker worker end-to-end harness" entry and of the worker-process limits above. Those entries are left as history.

### Verified

- Environment: 2026-11-15, Docker Desktop server 29.9.2, local `node:22-alpine` image (never pulled).
- Before the harness: both TypeScript builds passed, 87 focused tests passed, and the full backend suite passed.
- The harness (`src/test/manual-worker-e2e-check.ts`, `pnpm run test:worker-e2e`) compiled and passed: 1 test passed.
- Composition: one controlled single-package offline `is-number@7.0.0` fixture, the real API on localhost, the real separate worker composition and real Docker, agents off.
- Observed outcome: job `completed`, stage `done`, outcome `passing`; `GET /api/jobs/:id/result` was read with the owner token; container cleanup was confirmed.

### Limits (not shown)

- Real GitHub cloning or any acquisition inside a job.
- Agents enabled on this job. Agents were off.
- Repair, patch application or verification (`repair.verified` and `repair.patchApplied` remain `false`). `passing` is the unmodified fixture passing its tests.
- Arbitrary or untrusted repositories, failing-fixture, uncatalogued-URL, timeout, cancel, mid-job stop and Docker-outage cases against real Docker, other machines, production safety.

Authorship: Kiro wrote the worker, result endpoint and harness source; an external assistant reviewed and ran them.

### Next steps

1. Real-Docker cases for a failing fixture, an uncatalogued URL and a stop during a job.
2. Frontend update for the now-stale "no worker or result endpoint" text, only as a deliberate frontend change.


---

## 2026-11-15: GitHub repository flow in the opt-in worker (written by Kiro; compiled and unit-tested externally, no real GitHub run)

> **Status update (2026-11-15, docs only):** the original text of this entry said nothing was compiled or run. That was true when Kiro wrote it and is now stale. The user reports that, in an external run after this entry was written, both `tsc` configurations compiled and the tests passed, including `src/test/github-runner.test.ts` (fake Docker and fake acquisition adapters). Kiro did not run anything and no counts were supplied, so none are recorded. **Still not done: any real-GitHub or real-Docker run of this flow.** The opt-in harness for that run, `src/test/manual-github-e2e-check.ts`, is described in "GitHub flow end-to-end harness" at the end of this file; it has been written and has not been run. The "(as written, unverified)" and "unverified assumptions" wording below refers to behaviour against real Docker and github.com.

Kiro used file read, search and edit tools only (no shell, no git, as instructed) and edited only under `backend/` and `.kiro/`. No frontend or scene file, no dependency, no `server.ts`, no schema change. When this entry was first written nothing had been compiled or run; see the status update above.

### Goal and shape

Before this change the worker could only run operator-prepared fixtures, and the git acquisition, registry acquisition and egress proxy were detached foundations that no running worker invoked. This slice connects them: the running worker (`worker-main.js`, via `composeWorker`) now takes jobs for **operator-pinned public GitHub commits** when the operator sets the `GRAVEYARD_GITHUB_*` variables. The default (no variables) is unchanged: fixtures only, and no guard ever attests.

### What was added or changed

| File | Change |
|---|---|
| `src/github-runner.ts` (new) | `GithubJobRunner`: pinned URL -> clone -> analyze -> (supported class and registry egress) registry acquisition -> offline pipeline -> Tester/agents. Everything else is delegated to the fixture `PipelineJobRunner`. Three-part cleanup proof (sandbox, git, registry). |
| `src/github-source.ts` (new) | The `afterCheckout` hook: reads four root files as raw git blobs inside the acquisition container (`ls-tree -z` with fixed names, then `cat-file blob <id>`), capped at 64 KiB each. The host never receives the repository. |
| `src/github-analysis.ts` (new) | Pure analysis of those files against the supported class (`checkOperatorFixture` plus a root `build.mjs`), with fixed-text findings and counted facts. |
| `src/egress-guard.ts` (new) | `OperatorEgressGuard`: attests an operator-provisioned topology after `docker inspect` checks and two probes run inside the proxy container. |
| `src/worker-config.ts` | Optional `GithubConfig` (`GRAVEYARD_GITHUB_*`, `GRAVEYARD_REGISTRY_EGRESS_*`), `parsePins`, strict validation (full 40-hex pins, private proxy IPv4, separate directories, distinct networks, no URL in both catalogs). `WorkerConfig.github` is optional so existing code and tests compile unchanged. |
| `src/worker-compose.ts` | Builds the guards, `GitAcquisition`, `NpmRegistryAcquisition`, `ControlledPipeline` per run and wraps the fixture runner in `GithubJobRunner` only when `config.github` is set. New startup checks (runs root, registry driver). Test seams: `githubSeams`. |
| `src/pipeline-runner.ts` | Additive: optional `ControlledSource.origin` (a `github-pinned` source changes `sourceKind`, adds `source`, and corrects the note) and optional `buildNote`. Fixture behaviour is unchanged. |
| `src/result-view.ts` | New verdict `unsupported-repository` -> outcome `unsupported-repository`; GitHub-specific summaries for `passing`/`failing-*` so the text no longer says "operator-prepared fixture". `repair.verified` and `repair.patchApplied` remain constant `false`. |
| `src/worker-main.ts`, `.env.example`, `README.md` | Startup log fields, commented variables, operator section. |
| `src/test/github-runner.test.ts` (new) | Analysis, root-file reader, runner through the real `JobWorker`, cleanup proofs, egress guard, configuration, and composition. |

### Exact behaviour (as written; compiled and unit-tested with fakes, not run against real Docker or GitHub)

1. A job whose canonical URL is a key of the pin catalog (and not in the fixture catalog) is handled by `GithubJobRunner`. Any other URL goes to the fixture runner, which refuses unknown repositories with `infrastructure-unavailable` (nothing fetched).
2. `cloning`: `GitAcquisition.acquire` with the pinned SHA. It needs the attestation of `OperatorEgressGuard` for `github.com` and an `Internal` Docker network, creates one hardened container (non-root, caps dropped, read-only root, tmpfs only, no mounts, `--pull never`), verifies its configuration with `docker inspect`, shallow-fetches the exact SHA, checks the tree listing (symlinks, unsafe or case-colliding paths, size and file limits) before checkout, then runs the hook, then always removes the container with proof.
3. `analyzing`: `analyzeRootFiles`. Outside the supported class -> the job completes with `unsupported-repository` and findings such as `no-build-script`, `no-package-lock`, `dependency-policy-rejected` (for example any `scripts`), `file-unusable`, `source-policy-rejected` (the tree policy refused the commit) or `dependency-acquisition-not-configured`. Nothing is built or run.
4. `building` and `testing`: supported class with registry egress configured -> the four files are written to a fresh `run-<hex>` directory under `GRAVEYARD_GITHUB_RUNS_ROOT`, then `runRegistryThenOffline`: registry acquisition (`npm ci --ignore-scripts` through the registry-only proxy, host-verified cache handoff bound to every lockfile integrity), then the existing network-`none` offline pipeline with that cache mounted read-only. `PipelineJobRunner` does the Tester verdict, optional agents and the single result event. A not-run or refused acquisition fails the job (no result) with the acquisition reason appended.
5. The run directory is removed by exact path before the runner returns. If removal fails, a would-be `completed` becomes a failure.
6. `cleanup(req)` requires three confirmed proofs for the execution (sandbox container, git acquisition container, registry acquisition container with id `<job>-npm:<attempt>`).

### What it does and does not claim

- It is a real path from a running worker to a pinned public GitHub commit. It compiles and its unit tests (fake Docker, fake adapters) pass, per the user's external run. It is not verified against reality: no real Docker, network or GitHub contact through this path has happened.
- The egress guard attests an **operator-provisioned** topology after narrow checks. It does not prove isolation (see `egress-guard.ts`). It is the only new thing that can attest; the default guard still never does, and the worker never builds the network or the proxy.
- Repository code executes only inside the existing network-`none` container (`node build.mjs`, `node --test test.mjs`), never on the host, and dependency install scripts are disabled by flag. Before this change that code was always operator-authored; now its author is whoever owns the pinned repository, and the sandbox hardening has not had a security review. Pin only repositories you would accept running in that sandbox.
- No repair: no patch is applied or verified. `repair.verified` and `repair.patchApplied` stay `false`.
- No branch or default-branch resolution: a job cannot choose a commit. A job for a pinned URL always gets the operator's commit.

### Narrow supported class and its consequence

A repository is runnable only if its root has a `package.json` passing the strict operator allowlist (no `scripts`, no workspaces, production dependencies only), a lockfileVersion 3 lock with at most 8 flat unscoped registry packages, and a `build.mjs`. Because `scripts` are not allowed, most real projects are reported `unsupported-repository` with the specific reason. Widening this needs a different, reviewed execution design (running npm scripts of untrusted code), which was deliberately not attempted.

### Known gaps and risks

- The fixture catalog and its fixtures root are still required by the worker even when only GitHub jobs are wanted (an unused one-entry catalog is enough).
- Unverified assumptions: the git image runs `git ls-tree`/`cat-file` via `docker exec` as uid 65532 in the tmpfs `/work` with the entrypoint cleared; `docker exec ... node -e` works in the operator's proxy container; `npm ci --offline` accepts the handed-over cache for a multi-package lock (earlier note); Docker Desktop bind-source forms for `<runs root>/run-x/cache` (earlier notes).
- `GitAcquisition` default limits apply (up to 20 000 files, 100 MiB, 256 MiB tmpfs). A large repository can be accepted by the tree policy and still take the full 300 s budget.
- A leftover staging directory from a crashed process is left in place; names are random per job so later runs are not blocked. Leftover run directories under the runs root need manual removal.
- Frontend: the workspace text saying no worker or result endpoint exists is still stale and does not call `/result`; deliberately unchanged.

### Commands (build and unit tests already passed externally; kept for reference)

```powershell
cd backend
pnpm run build
pnpm test                       # tsc -p tsconfig.test.json, then node --test dist-test/test/*.js
node --test dist-test/test/github-runner.test.js   # the focused file
```

The manual real run is `pnpm run test:github-e2e` (unsupported repository first, needs only the GitHub proxy; see "GitHub flow end-to-end harness" at the end of this file). A supported-repository run needs registry egress and has no harness yet. Record outcomes here and in `.kiro/PROJECT.md`.

### Next steps

1. Done externally (per the user): `tsc` for both configs and the test suite.
2. Manual real-Docker run, unsupported repository first (harness written, not run), then a supported one (no harness).
3. Decide whether to make the fixture catalog optional for GitHub-only operation, and whether to update the frontend workspace text.



---

## 2026-11-15: GitHub flow end-to-end harness (written by Kiro, NOT compiled or run)

Kiro made file edits only: no shell, no `tsc`, no tests, no Docker, no network. **The harness has not been compiled or run, and no real-GitHub run of the worker has occurred.** Edits are under `backend/` and `.kiro/` only: `src/test/manual-github-e2e-check.ts` (new), `github-e2e.env` (new, one line), one script in `package.json`, and documentation. No production source behaviour changed (only header comments in the GitHub-flow modules were corrected, see below).

### What the harness does

`src/test/manual-github-e2e-check.ts` is skipped unless `GRAVEYARD_MANUAL_GITHUB_E2E=1`, so `pnpm test` reports it as skipped and never touches Docker or the network. The single explicit command is `pnpm run test:github-e2e`, which builds the test output and runs only this file with `--env-file=github-e2e.env`. It targets exactly one repository, hard-coded: `https://github.com/octocat/Hello-World` at `7fd1a60b01f91b314f59955a4e4d4e80d8edf11d`. No inputs are required.

1. Fails closed before creating anything unless `docker version` answers, `node:22-alpine` and the git image (default `alpine/git:2.47.2`, override with `GRAVEYARD_GITHUB_E2E_GIT_IMAGE`) exist locally (never pulled), and the compiled `egress-proxy.js`, `acquisition-policy.js`, `url.js` and `fixture-pipeline-driver.js` exist in `dist-test`.
2. Builds the topology of `manual-clone-check.ts`, with random per-run names and the label `graveyard.manual-github-e2e=<run id>`: an `--internal` network on a random `10.2xx.x.0/24`, and one hardened proxy container running `EgressProxy` for target `github.com`, at `.10` on that network and on the default bridge, also labelled `graveyard.egress-proxy=github.com` (what `OperatorEgressGuard` requires). It checks `Internal`, the proxy's two attachments, a `listening` log line and a probe: `CONNECT example.com:443` must answer 403.
3. Creates five sibling `run-<hex>` directories under gitignored `backend/.tmp-fixtures`: database and catalogs, a placeholder fixtures root, staging, an **empty** npm cache directory and the GitHub runs root. The placeholder fixture (`package.json`, `package-lock.json`, `build.mjs`, keyed by an unrelated URL) exists only because the worker requires a fixture catalog; no job names it. The real `data/` database is never opened.
4. Starts the real API (`buildApp`, `127.0.0.1`, ephemeral port) and the real worker through `startWorker` with an explicit environment object: the GitHub catalog holds exactly the one pin, the egress variables point at the harness network and proxy, agents `off`, and **no `GRAVEYARD_REGISTRY_EGRESS_*` variables**. No seam except the log sink is injected, so `OperatorEgressGuard`, `GitAcquisition`, `readRootFiles` and the Docker cleanup proofs are the real ones. It refuses to continue if the composed config has registry egress, more than one pin, or agents on.
5. Creates the job with consent, checks 401 (no token) and 403 (another well-formed token), then polls `GET /api/jobs/:id/result` with the owner token for at most 360 s.
6. Expects `completed`, stage `done`, outcome and stored verdict `unsupported-repository`, `sourceKind` `github-pinned`, the pinned URL and commit in `source`, analysis `supported: false` with **exactly** the findings `no-build-script`, `no-package-json`, `no-package-lock` and every `facts.present` value `false`, `repair.verified`, `repair.patchApplied`, `repair.patchProposed` and `repair.diagnosed` all `false`, no infrastructure record, `Cache-Control: no-store`, and the token absent from every body and from the worker log.
7. Cleanup, in order: `worker.stop()`, `app.close()`, a query by label and by name for acquisition and sandbox containers of both possible execution ids (`<jobId>:1`, `<jobId>:2`; a leftover is reported and removed by full container id), removal of the proxy container and network only if the run label matches, removal of the temp app directory, then `removeRunDir` (exact path, no recursive delete) for each run directory. Any leftover or any failed expectation fails the test and prints the run id.

What never happens: no registry contact, no npm install, no agent, no build or test container (Hello-World is unsupported, so the pipeline is never started), no repository code on the host or in a container. The host reads only the root tree listing of the commit; none of the four named files exists, so no blob is read.

### Run (outside the restricted sandbox; PowerShell, from `backend/`)

```powershell
pnpm run test:github-e2e
```

Docker Desktop must be running, `node:22-alpine` and the git image must be present locally, and the Docker host needs outbound access to `github.com:443`. A `FAIL-CLOSED:` line means a precondition or setup step failed; the run then makes no claim about the worker, the proxy, Docker or GitHub.

### Assumptions that a first run may contradict

- `node --env-file=github-e2e.env --test <file>` is accepted together (Node 22.13+; the existing `test:worker-e2e` uses the same form and passed).
- `alpine/git` runs with the entrypoint cleared, `git ls-tree` works via `docker exec` as uid 65532 in `/work`, and Hello-World's single-file tree passes the acquisition tree policy (earlier `manual-clone-check.ts` runs measured 1 file, 13 bytes).
- Docker reports the harness proxy attached with exactly the configured address, so `OperatorEgressGuard` attests; its probe for `registry.npmjs.org:443` must also answer 403 from a `github.com`-only proxy.
- The canonical, case-preserved URL `https://github.com/octocat/Hello-World` is accepted by the acquisition policy and by github.com.
- Type details (`Extract<StartResult, ...>`, the `findings` array handling) were not compiled.

### Not covered even if it passes

One repository, one machine, one unsupported-repository outcome. No supported-repository run, registry acquisition, offline build or test, agents, failing git step, egress refusal, timeout, cancel or mid-job stop against real Docker. The proxy probe and the guard's checks are narrow spot checks, not proof of isolation. A pass would not be a repair and not production proof.

### Header comments corrected in the same change

`github-runner.ts`, `github-source.ts`, `github-analysis.ts`, `egress-guard.ts` and `worker-compose.ts` said "written without compiling or running anything". They now say that they compiled and passed unit tests externally and have not run against real Docker or GitHub. Comments only.

### Next steps

1. Run `pnpm run test:github-e2e` and record the exact output here and in `.kiro/PROJECT.md`. Until then, no real-GitHub worker run is claimed.
2. Only afterwards consider a supported-repository run (needs registry egress and a repository in the narrow class).

### 2026-11-16 live verification (Codex)

Docker Desktop 29.9.2 reproduced the original pre-start refusal. The local `alpine/git:2.47.2` image declares `/git`, which Docker reported in `Mounts` as an anonymous writable volume. The intended `/tmp` and `/work` mounts appeared in `HostConfig.Tmpfs`. The acquisition validator was kept intact.

From `backend/`, both TypeScript builds and all 113 focused Git acquisition and GitHub runner tests passed. The live check used the existing volume-free `graveyard-git-fixture:local` image. The compiled harness was invoked directly because the pnpm wrapper had previously hit a dependency-build policy error.

```powershell
$env:GRAVEYARD_GITHUB_E2E_GIT_IMAGE = "graveyard-git-fixture:local"
node --env-file=github-e2e.env --test --test-reporter=spec dist-test/test/manual-github-e2e-check.js
```

The pinned `octocat/Hello-World` job completed with `stage=done` and `outcome=unsupported-repository`. The authenticated result contained `no-build-script`, `no-package-json`, and `no-package-lock`. The harness passed and removed its temporary directories, and a separate Docker query found no harness-labeled containers or networks. Codex performed this verification. Supported-repository execution and repair remain pending.

### 2026-11-16 verification with the default Git image

Kiro added a 16 MiB tmpfs at `/git` with `noexec`, `nosuid` and `nodev` to override the image's anonymous volume. The worker checks the requested options in Docker's inspect response and continues to reject unexpected mounts. Codex compiled both TypeScript projects and passed 123 focused tests, then ran the compiled GitHub harness with the default `alpine/git:2.47.2` image on Docker Desktop 29.9.2. The owner received the expected unsupported result for the pinned Hello-World commit, and the harness confirmed cleanup.


## 2026-11-16 — verified local repair slice (written by Kiro, NOT compiled or run)

Source, tests and docs were written with read/search/edit tools only. Nothing was compiled, tested or run against Docker by Kiro.

Commands for the operator (in `backend/`):

- `pnpm exec tsc -p tsconfig.json` and `pnpm exec tsc -p tsconfig.test.json` must both exit 0.
- `pnpm test` (new: `src/test/repair-verifier.test.ts`; changed: `src/test/github-runner.test.ts` expects the `verifying` stage and a `not-attempted` verification for its fake proposal).
- Real Docker, opt-in, needs `GRAVEYARD_NPM_FIXTURE_DIR`, `GRAVEYARD_NPM_CACHE_DIR`, Docker and the local `node:22-alpine`: `pnpm run test:worker-e2e` (unchanged passing-fixture scenario) and `pnpm run test:worker-e2e:repair` (broken fixture, scripted Analyst/Fixer, expects `repair-verified`). The scripted agents go through the real contract validators; the live Kiro runtime is not tested.
- Repository root: `pnpm exec tsc -b` or the usual build, then `node scripts/verify-workspace.mjs` (result presentation checks added).

Design (see `.kiro/PROJECT.md` for the full entry): `src/repair-verifier.ts` verifies one proposal against a disposable copy. Patch class: only the complete original root `build.mjs`; `test.mjs`, `package.json` and the lockfile are copied byte for byte and the original `test.mjs` is required. `applyBuildPatch` re-validates with `parseUnifiedDiff` and applies in memory, re-checking each old line at its exact position. The copy lives in `run-<hex>` under the staging root (fixtures) or under the job's run directory (GitHub, reusing the baseline's verified read-only cache), runs through the existing offline `ControlledPipeline` with the baseline's execution id (only after confirmed baseline cleanup and staging removal, strictly serial), and is removed on every path. Outcomes: `verified`, `tested-failing`, `not-attempted(reason)`; inconclusive runs fail the job as infrastructure; abort records nothing.

Result: the stored payload gains `verification` only when verification was reached; older payloads are unchanged. `GET /api/jobs/:id/result` adds outcomes `repair-verified` and `patch-failed-verification`, `repair.verified` (true only for `repair-verified` after an independent re-check including the sha256 of the diff) and `verifiedDiff`. `repair.patchApplied` is the constant `false`: the original is never modified.

Risks and limits, all unverified: (1) the Docker mount of the clone under the staging root and the second container run under the same execution id have never run; (2) the result payload limit is 64 KiB, a 24 KiB diff plus the rest fits but a larger payload would make `recordLeasedResult` throw and the job end as aborted; (3) the catalog fixture's `package.json` and lockfile are re-read for the copy (not compared with what the baseline mounted); (4) a verified repair only means the fixture's own tests passed offline in the patched copy.

### 2026-11-16 repair verification on Docker Desktop

Codex built the backend and ran the two real worker scenarios on Docker Desktop 29.9.2, using the local `node:22-alpine` image and an offline `is-number@7.0.0` cache. The healthy fixture returned `passing`. The broken fixture returned `repair-verified` after the original build failed and the patched copy passed install, build and the unchanged tests. The owner result contained the exact verified diff, and the harness confirmed that the original files and temporary resource cleanup were intact. The broken fixture used scripted Analyst and Fixer responses and the real validators, worker, Docker and API. A live supported GitHub repair and a live Kiro proposal remain unverified.

Kiro also added exact new-side hunk coordinate validation and checks that the work copy of `test.mjs` still equals the read-only staged copy before the test process starts. This consistency check is for the controlled fixture pipeline.

## 2026-11-16 — Kiro adapter: request moved entirely to stdin

- Codex confirmed the defect against the installed CLI. With a positional input plus piped stdin, the CLI ignored the piped probe token. With the whole request piped on stdin, it returned the token. The real Docker harness had returned `unknown-diagnosis` before the fix.
- Change in `src/kiro-agent.ts`: `buildKiroArgs(cfg)` no longer takes or emits a prompt. argv is now only `chat --no-interactive --trust-tools= --wrap never [--agent X] [--model Y]`. stdin is the fixed role instructions (with the per-call nonce markers), a blank line, then the existing bounded, redacted evidence packet. Trust-none, no shell, controlled empty cwd, minimal env, nonce delimiters, size limits, timeout and strict output validation are unchanged.
- `src/test/kiro-agent.test.ts`: asserts the exact argv (no positional input), that instructions, markers and evidence are on stdin in that order and absent from argv, for both Analyst and Fixer.
- Both TypeScript builds and the backend test suite passed. The standalone live harness passed on Docker Desktop 29.9.2 with the signed-in Kiro CLI and the local single-package fixture. The job returned `repair-verified` after both agent responses passed validation and the patched copy passed its original tests. The exact verified diff was 237 bytes. The harness checked the original files, result ownership and resource cleanup. The live GitHub fixture path still needs a separate run.

## 2026-11-16: unpinned public GitHub intake, source inspection only (written by Kiro; NOT compiled, NOT run)

Written without any shell or test run, at the user's request. Everything below is unverified until external
results are logged here.

Files changed (backend only): `src/acquisition-policy.ts` (`gitSteps.fetchHead`, `gitSteps.resolveFetchHead`,
`validateRepoOnly`, `parseResolvedSha`), `src/git-acquisition.ts` (request field `resolveHead: true`, mutually
exclusive with `commit`; `acquired.resolvedFromHead`; `source-rejected.commit` in unpinned mode only),
`src/github-runner.ts` (`allowUnpinned`, `runUnpinned`, verdict `source-inspected`), `src/result-view.ts` (outcome
`source-inspected`, strict well-formedness check), `src/worker-config.ts` (`GRAVEYARD_GITHUB_ALLOW_UNPINNED`,
`GithubConfig.allowUnpinned`, optional pin catalog only with the flag), `src/worker-compose.ts` (passes the flag),
`README.md`, `.env.example`, `.kiro/KIRO_USAGE.md`, `.kiro/steering/tech.md`. Tests added (not run):
`src/test/git-acquisition.test.ts` ("unpinned HEAD intake"), `src/test/github-runner.test.ts` (config cases and
"unpinned intake" runner cases; the rig gained `allowUnpinned` and `pins` options).

Behaviour: pinned acquisition is unchanged (same git steps and arguments). Unpinned acquisition runs `git fetch
--depth=1 --no-tags -- <canonical url> HEAD` through the same hardened container, resolves `FETCH_HEAD^{commit}`, requires
exactly one lowercase 40-hex id and uses it for `ls-tree`, `checkout`, the HEAD check and the root-file handoff. The
runner never creates a run directory, registry acquisition, pipeline or agent call for an unpinned job.

Not verified: that `git fetch <url> HEAD` behaves as intended against real GitHub through the proxy (including
redirect refusal for renamed repositories), the exact `rev-parse` output on the real image, compile errors, and every
new test. Run `tsc -p tsconfig.json`, `tsc -p tsconfig.test.json` and `node --test dist-test/test/*.js`, then record results.


## 2026-11-16: opt-in npm scripts mode for pinned repositories (written by Kiro; NOT compiled, NOT run)

Written without any shell or test run, at the user's request. Everything below is unverified until external
results are logged here. The user will run the build and the tests.

Files added (backend only): `src/npm-scripts-policy.ts` (pure profile check and manifest sanitizer),
`src/npm-scripts-snapshot.ts` (bounded `git archive` export through the existing tar and archive handoff),
`src/npm-scripts-driver.ts` (trusted in-container driver, self-contained, same protocol as the fixture pipeline),
`src/npm-scripts-pipeline.ts` (host side over `DockerFixtureSandbox`, `classifyPipeline`), `src/npm-scripts-flow.ts`
(pure result building), `src/test/npm-scripts.test.ts` (focused regression tests). Files changed: `src/github-runner.ts`
(`npmScripts` option, `runNpmScripts`), `src/worker-config.ts` (`GRAVEYARD_GITHUB_NPM_SCRIPTS`, `GithubConfig.npmScripts`),
`src/worker-compose.ts` (wiring, startup check for `npm-scripts-driver.js`, `githubSeams.npmScripts` test seam),
`src/pipeline-runner.ts` (`projectPipeline` is now exported; nothing else), `README.md` ("npm scripts mode"), `.env.example`.
No UI, dependency or lockfile change. `result-view.ts`, the repair verifier, the Kiro adapter and the root `build.mjs`
flow are untouched.

Behaviour. Default off. With `GRAVEYARD_GITHUB_NPM_SCRIPTS=1` (requires the pin catalog and the registry egress
variables), a PINNED repository whose root `package.json` declares `scripts` is checked against a narrow profile
(`scripts.build` and `scripts.test`, no pre/post hooks of them, unchanged lock policy on the original manifest and
`checkOperatorFixture` on the manifest with only `scripts` removed, at most 100 files / 1 MiB / 160 entries / 5 levels).
Only a repository that passes has its tree exported. Dependencies are acquired from the sanitized manifest and the
unchanged lock through the existing registry proxy and cache verification; the offline network-none container then
runs `npm ci --offline --ignore-scripts`, restores the original `package.json`, and runs `npm run build` and
`npm run test` with `--ignore-scripts` (named scripts run, hooks and dependency lifecycle scripts do not). Before the test
stage package.json, the lockfile and test-like files must be byte-identical to the snapshot. Stored result: verdict
`verified` or `repository-failing`, `runMode: "npm-scripts"`, no Analyst, Fixer or verification record. The result API is
unchanged (`passing` or `failing-undiagnosed`, `repair.verified: false`). Kiro is not used in this mode.

Fences and cleanup. The sandbox container uses the same execution id label as the other pipelines, so the existing
cleanup proof covers it. The run directory (snapshot, driver, install manifest, cache) is removed with `removeRunDir`;
the snapshot bounds are chosen under that function's own depth (6) and entry (500) limits, and a removal failure turns a
completed run into an infrastructure failure, as before. The two files the host stages into the snapshot are removed
after the run and count as "staging removed" in the pipeline evidence.

Not verified: compile errors in any new file; every new test; that `npm run` honours `--ignore-scripts` as documented on
the pinned `node:22-alpine` npm; that npm accepts the handed-over cache for `npm ci --offline` with a multi-package lock
(also unverified for the build.mjs flow); that `git archive` output from the real `alpine/git` container passes the tar
extractor and the manifest comparison; the noexec `/work` tmpfs limit on scripts that run `node_modules/.bin` entries; and
real Docker and GitHub behaviour of any step. Run `tsc -p tsconfig.json`, `tsc -p tsconfig.test.json` and
`node --test dist-test/test/*.js`, then record the results here and in `.kiro/PROJECT.md`.



## 2026-11-16: read-only static site audit profile for pinned repositories (written by Kiro; NOT compiled, NOT run)

Written without any shell or test run, at the user's request. Everything below is unverified until external results are
logged here. Target that motivated it: `Yash123443/mumbai-tour` at `6d193fab40659cb5c568855f8294abf324adc4ea` (static
HTML/CSS/JS, no `package.json`, root `index.html`, image paths with spaces and escapes). Kiro did not clone, fetch or
modify that repository; nothing was committed or pushed.

Files added (backend only): `src/static-site-audit.ts` (tree parsing, reference resolution, HTML and CSS extraction, the
capped reader, the result payload), `src/test/static-site-audit.test.ts`. Files changed: `src/github-runner.ts`
(`readStaticSite` option, hook call, `finishStaticSite`), `src/worker-compose.ts` (wiring and the `githubSeams.readStaticSite`
test seam), `src/result-view.ts` (verdict and outcome `static-site-audited`, well-formedness check, summary),
`src/test/github-runner.test.ts` (one `describe` and a rig option), `README.md`. No UI, dependency, lockfile, config or
env-variable change. The npm-scripts and root `build.mjs` dispatch is unchanged.

Behaviour. In the acquisition `afterCheckout` hook, after the root files are read: if there is no `package.json` (and none
is present but unusable) the hook runs `git ls-tree -r -l -z --full-tree <commit>` through the same `docker exec` argument
array as `github-source.ts`, re-validates records and paths, requires the file count to equal the acquisition manifest, and
needs a regular root `index.html`; otherwise the normal path continues and the result is `unsupported-repository`. It then
reads capped regular `.html`/`.htm`/`.css` blobs with `git cat-file blob <id>`; no image or other blob is read and the host
gets no checkout, archive or copy. The runner uses the audit only after the acquisition cleanup proof is confirmed and the
acquired commit equals the pin (same checks as every other pinned path). Stored result: verdict `static-site-audited`,
`executed: false`, `repairAttempted: false`, findings under `analysis.findings` (UI-compatible), counts under `audit`.
Result API: outcome `static-site-audited`, `repair.verified: false`, `repair.patchApplied: false`; a stored record that is
not well formed is `completed-without-result`. The workspace UI was not edited and shows an unrecognised outcome with the
backend summary until it is updated.

Design choices to review. The profile is always on when the GitHub flow is configured (no new flag), because it is
read-only and adds no egress or container. Unpinned intake does not audit. Root-relative paths resolve from the repository
root. Directory and extensionless page links resolve through `index.html` or `.html` for pages only (GitHub Pages style);
a stricter host may differ. Per-file `<base href>` skips that file with a finding. Limits are in `STATIC_SITE_LIMITS`.

Not verified: compile errors in any new or changed file (strict flags, `exactOptionalPropertyTypes`, sticky regex use); every
new test, including expected finding order and counts written by hand; that the real `alpine/git` `ls-tree -l -z` output
and `cat-file blob` of the target repository match the fake executor's shape; behaviour on the actual `mumbai-tour`
commit; parser behaviour on malformed real-world HTML. Run `tsc -p tsconfig.json`, `tsc -p tsconfig.test.json` and
`node --test dist-test/test/*.js`, then record the results here and in `.kiro/PROJECT.md`.


## 2026-11-16: npm-scripts Kiro repair, verification hardening (written by Kiro, NOT compiled, NOT run)

File tools only: no shell, no git, no compiler, no tests, no Docker, no kiro-cli. Backend and `.kiro/` only.

**Why.** A `scripts.test` that does nothing (`echo ok`, `node build.js`, a `node --test` that discovers zero tests) could pass
every stage and still earn `repair-verified`. For the new `npm-scripts-build-entry` class only, that is closed in two places.

- **Test script (eligibility).** `build-entry.ts` `parseRepairTestScript`: `scripts.test` must be exactly `node --test` or
  `node --test FILE` with one safe, simple, root-level, test-like file name (`test.mjs` is the live harness form). No flags,
  reporter options, directories, globs, pipelines, `&&`, `;` or redirects. Outside it the baseline is `not-eligible`
  (`checkRepairEligibility` takes the test script as a fourth argument), no agent runs and no source is sent to Kiro.
  `verifyNpmScriptsRepair` also refuses with `test-script-not-supported` (new required input `testScript`).
- **TAP counts (verification).** For an otherwise passing patched copy, `parseTapCounts` (`node-fixture-runner.ts`, unchanged)
  runs on the patched test stage's stdout tail. `testCountsAcceptable` requires every count a non-negative integer, `tests >= 1`,
  `pass >= 1`, `fail = 0`, `cancelled = 0`, and `pass`, `skipped`, `todo` not above `tests`. Missing or failing counts record
  `not-attempted` / `tests-not-confirmed` and the outcome stays `failing-with-patch-proposal`. The verification record gains
  `testScript` and `testCounts`; `npmScriptsVerificationHolds` in `result-view.ts` re-checks both (the script for both
  statuses, the counts for `verified`) before `GET /api/jobs/:id/result` reports `repair-verified`.
- **Unchanged.** The legacy root `build.mjs` repair class and its measurements, the baseline gate, the container limits, the
  driver and the Docker, proxy and egress policy.

**Tests** (`src/test/npm-scripts-repair.test.ts`): script parser accept and refuse tables, count acceptance table, eligibility
refusals for `echo ok`, `node build.js`, a reporter flag, a directory and a chained command, the `node --test test.mjs` form,
runner and verifier cases for missing, empty, zero, failed, cancelled, inconsistent and indented-only TAP, and result-gate
tamper cases for removed or zeroed counts and no-op test scripts. The success fixture now carries a TAP summary in the test
stage tail; no assertion was weakened. **Not compiled or run after this change.**

**Harness.** `src/test/manual-npm-repair-e2e-check.ts` now logs accurately: Kiro receives only `build.js`, the declared build
and test commands and bounded, redacted stage evidence, not `package.json`, `package-lock.json` or `test.mjs`. It also asserts
the stored `testCounts`. Invocation (from `backend/`, outside the restricted sandbox):

```powershell
pnpm run build:test
$env:GRAVEYARD_MANUAL_NPM_REPAIR_E2E = "1"
$env:GRAVEYARD_NPM_FIXTURE_DIR = "C:\path\to\fixture"
$env:GRAVEYARD_NPM_CACHE_DIR = "C:\path\to\npm-cache"
$env:GRAVEYARD_WORKER_AGENTS = "kiro-v2"
node --test dist-test/test/manual-npm-repair-e2e-check.js
```

**Known intermediate verification (reported externally, before this hardening; Kiro observed none of it).** Backend and
frontend type checks passed. 246 focused tests passed. A real Kiro v2 and offline Docker repair passed for the controlled npm
`build.js` fixture with a prepopulated, locked cache, with Git acquisition and the registry handoff mocked. **A final rerun
(both `tsc` configurations, the suite and the live harness) is pending after this hardening;** none of it covers the code
changed here, and no real GitHub or registry contact is shown.


## 2026-11-17: measured results for the npm-scripts Kiro repair milestone (supersedes the pending-validation notes above)

Authorship and verification. Kiro CLI wrote the implementation. Codex performed the verification. The "NOT compiled, NOT run" and
"final rerun pending" statements in the 2026-11-16 npm-scripts entries describe the state before these runs and are superseded by
the measurements below (left unedited as history).

Measured on 2026-11-17 (reported by Codex):

- Production frontend Vite build passed.
- Backend `tsc -p tsconfig.json` and `tsc -p tsconfig.test.json` passed.
- 257 focused backend tests passed.
- Controlled fixture: Git acquisition and the registry handoff mocked, offline Docker real, Kiro CLI v2 real.
- First implementation, full live Analyst, Fixer and Tester: returned the exact one-file verified diff in about 70 s.
- Final version with the TAP count and protected-test hardening, real Docker with an injected known proposal: 1 test observed
  passed, and no leftover containers or staging directories.
- Final attempts with real Kiro did not reproduce a verified repair: two runs returned a diagnosis only, and one returned a
  valid-shaped proposal that stayed unverified.

Not shown and not claimed:

- The broad `node --test` suite was stopped after a process-launch suite failure. It did not complete, and no claim is made that
  the full suite passes.
- No run against a public npm repository has occurred. Git acquisition and the registry were mocked in every live run.
- Live Kiro repair is not reliable: one early success and three later non-verifying runs. Model output varies between runs.

Harness diagnostics (`src/test/manual-npm-repair-e2e-check.ts`). The harness now prints one `DIAG` line even when the run fails.
It lists only whitelisted keys (`status`, `code`, `outcome`, `failedStage`) of the recorded pipeline, analyst, fixer and
verification fields (including `verification.patched` and `verification.tester`), each only if the value is a short lowercase
code, plus the TAP counts as small integers. Anything else prints `?`. No source text, diff, diagnosis, evidence, command
output or credential is printed. This edit was not compiled or run.
