# GRAVEYARD

**Every dead repo has a cause of death.**

GRAVEYARD turns a GitHub repair into a haunted investigation. Walk through an interactive 3D cemetery, discover its buried stories, then open a case in Repository Autopsy. The keepers follow the live investigation and reveal the diagnosis, proposed patch, and verification. The autopsy report lets you compare the original failure with the checks after the patch. [Kiroween 2026 Costume Contest](https://kiroween.devpost.com/rules)

## Try the live demo

- [Enter the cemetery](https://graveyard-nu-silk.vercel.app/)
- [Open the repair workspace](https://graveyard-nu-silk.vercel.app/#/workspace)

1. Choose **Use demo repository**, or paste `https://github.com/yash123443/graveyard-npm-repair-fixture`.
2. Review the consent and select **Start investigation**.
3. Open the **Analyst**, **Fixer**, and **Tester** findings in the report. Compare **Original** with **After patch** in the check ledger.
4. Use **Download verified patch** to save the diff, or ask the result chatbot **“What changed, and how was it verified?”**

The hosted demo uses a pinned public repository with a reproducible build failure. In the December 4 judging rehearsal, the original failed and the patched copy built, passed its original tests offline, and returned a downloadable diff. In a separate hosted rehearsal, the Kiro chatbot explained the finished result.

The hosted demo runs in your browser. Kiro CLI and Docker run on the backend, so visitors can use the demo without installing either.

## Design for the Costume Contest

The cemetery is the entry point. The investigation screen uses the keepers and the recent stage trail to show who is working and what the worker has measured. The final autopsy report keeps the before-and-after check ledger beside the keeper findings, so the theatrical presentation helps visitors follow an actual repair. Keyboard-selectable keeper controls and narrow-screen layouts support the same flow on smaller screens.

## How the keepers work

| Keeper | Implementation | Evidence |
|---|---|---|
| **Analyst** | Kiro CLI | Reads bounded source and redacted build evidence to explain the failure. |
| **Fixer** | Kiro CLI | Proposes a small, reviewable patch to the build entry file. |
| **Tester** | Independent Docker runner | Applies the proposed patch to a disposable copy and checks the build and original tests offline. |

The report separates the model’s diagnosis and proposed patch from the checks Docker actually ran. A **Repair verified** result requires evidence that the patched copy passed the build and its original tests. The original GitHub repository remains untouched. The hosted workspace is scoped to the [demo fixture at its pinned revision](https://github.com/yash123443/graveyard-npm-repair-fixture/tree/f3fe0aadbc7b62b28d583e21879ad8bb47f90751).

## How we used Kiro

Kiro CLI contributed to development and also runs inside the product. During development, we used Kiro for backend specifications, repair orchestration, focused tests, and workspace visuals. At runtime, Kiro powers the Analyst, Fixer, and result chatbot. The chatbot receives selected facts from the finished job so visitors can ask about the evidence in front of them.

See the [Kiro usage record](.kiro/KIRO_USAGE.md), [backend specification](.kiro/specs/backend-foundation/), and [steering files](.kiro/steering/) for how we used Kiro and what we verified.

## Deployment

| Layer | Where it runs |
|---|---|
| Cemetery and repair workspace | React, Three.js, and Vite on **Vercel**, deployed from `main`. |
| API and job results | Fastify and SQLite on an **Azure Ubuntu VM**. |
| Repair execution and result answers | Docker worker and signed-in Kiro CLI on the Azure VM. |

The browser uses the website’s `/api/*` routes. Vercel forwards them to the Azure HTTPS endpoint using [`vercel.json`](vercel.json). The service runs independently of a developer laptop.

Frontend changes deploy from GitHub through Vercel. Backend changes require updating the Azure checkout, recompiling, and restarting the demo service. The hosted launcher currently uses a temporary job database. Save any patch you need before restarting it.

## Run locally on Windows

Install Node.js 22.13+, pnpm, Docker Desktop with Linux containers, and Kiro CLI. From the repository root, sign in and run the setup:

```powershell
kiro-cli login
pnpm install
pnpm --dir backend install --ignore-workspace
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

Original GRAVEYARD code and documentation are available under the [MIT License](LICENSE). Bundled fonts include their own license notices. The dead-tree model, cemetery ambience, and gate-creak effect were generated with Manus. See [asset credits and licensing](docs/asset-credits.md) for the generation records and media inventory.
