# GRAVEYARD

**Every dead repo has a cause of death.**

GRAVEYARD is a 3D cemetery that leads into a live GitHub repair workspace. Walk through the gates, discover the stories buried in the grounds, then open an investigation and see whether a broken build can be brought back.

## Try the live demo

- [Enter the cemetery](https://graveyard-nu-silk.vercel.app/)
- [Open the repair workspace](https://graveyard-nu-silk.vercel.app/#/workspace)

1. Choose **Use demo repository**, or paste `https://github.com/yash123443/graveyard-npm-repair-fixture`.
2. Review the consent and select **Start investigation**.
3. Open the **Analyst**, **Fixer**, and **Tester** findings in the report. Compare **Original** with **After patch** in the check ledger.
4. Use **Download verified patch** to save the diff, or ask the result chatbot **“What changed, and how was it verified?”**

The hosted demo uses a pinned public repository with a reproducible build failure. In our hosted rehearsal, the original build failed, the patched copy built successfully and passed its original tests, and the Kiro chatbot explained the result. One public run reached the verified report in about **23 seconds**. Run times and model responses can vary.

## How the keepers work

| Keeper | Implementation | Evidence |
|---|---|---|
| **Analyst** | Kiro CLI | Reads bounded source and redacted build evidence to explain the failure. |
| **Fixer** | Kiro CLI | Proposes a small, reviewable patch to the build entry file. |
| **Tester** | Independent Docker runner | Applies the proposed patch to a disposable copy and checks the build and original tests offline. |

The report separates the model’s diagnosis and proposed patch from the checks Docker actually ran. A **Repair verified** result requires evidence that the patched copy passed the build and its original tests. The original GitHub repository remains untouched. The hosted workspace is scoped to the [demo fixture at its pinned revision](https://github.com/yash123443/graveyard-npm-repair-fixture/tree/f3fe0aadbc7b62b28d583e21879ad8bb47f90751).

## How we used Kiro

Kiro CLI contributed to development and also runs inside the product. During development, we used Kiro for backend specifications, repair orchestration, focused tests, and workspace visuals. At runtime, Kiro powers the Analyst, Fixer, and result chatbot. The chatbot receives selected facts from the finished job so visitors can ask about the evidence in front of them.

The [Kiro usage record](.kiro/KIRO_USAGE.md) records Kiro requests and contributions by milestone, the difference between development and runtime usage, and what was verified. The [specifications and steering files](.kiro/) are available alongside the source.

## Deployment

| Layer | Where it runs |
|---|---|
| Cemetery and repair workspace | React, Three.js, and Vite on **Vercel**, deployed from `main`. |
| API and job results | Fastify and SQLite on an **Azure Ubuntu VM**. |
| Repair execution and result answers | Docker worker and signed-in Kiro CLI on the Azure VM. |

The browser uses the website’s `/api/*` routes. Vercel forwards them to the Azure HTTPS endpoint using [`vercel.json`](vercel.json). The service runs independently of a developer laptop.

Frontend changes deploy from GitHub through Vercel. Backend changes require updating the Azure checkout, recompiling, and restarting the demo service. The hosted launcher currently uses a temporary job database. Save any patch you need before restarting it.

## Run locally on Windows

Install Node.js 22.13+, pnpm, Docker Desktop with Linux containers, and Kiro CLI. Sign in to Kiro before running a live repair. Install dependencies in the repository root and in `backend/`, then pull the two images:

```powershell
docker pull node:22-alpine
docker pull alpine/git:2.47.2
.\scripts\start-demo.ps1 -Check
.\scripts\start-demo.ps1
```

The launcher prints the local site and workspace URLs. Press **Ctrl+C** in that terminal to stop the demo. See the [launcher guide](scripts/README.md) and [backend development notes](backend/DEVELOPMENT.md) for prerequisites, configuration, and verification commands.

## Repository map

| Path | Purpose |
|---|---|
| `src/` | The 3D cemetery, routing, and repair workspace |
| `public/` | Artwork, models, fonts, and sound |
| `backend/` | API, job storage, repair worker, and verification |
| `scripts/` | Local launch and verification scripts |
| `.kiro/` | Usage record, project notes, specs, and steering |

## License

Original GRAVEYARD code and documentation are available under the [MIT License](LICENSE). Third-party packages and assets carry their own terms.
