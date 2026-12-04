# GRAVEYARD at Kiroween 2026

**Category** — Costume Contest

**Submission deadline** — December 4 at 2:00 p.m. PST, or December 5 at 3:30 a.m. IST. [Official rules](https://kiroween.devpost.com/rules)

## Submission checklist

| Requirement | Evidence and status |
| --- | --- |
| Working application and judge access | The [hosted workspace](https://graveyard-nu-silk.vercel.app/#/workspace) returned a verified repair and a downloadable diff on December 4. Choose **Use demo repository**, accept the consent notice, and start the investigation. The hosted demo accepts the pinned example. |
| Public GitHub source | The [public repository](https://github.com/Yash123443/Graveyard) serves main. GitHub reported the repository as public and returned the root tree without authentication. |
| Open-source license | GitHub detects MIT on the project. The [license file](../LICENSE) covers original code and documentation. Media rights are checked separately. |
| Root Kiro directory | GitHub returned the root .kiro directory. The repository tracks [specs](../.kiro/specs/backend-foundation/), [steering](../.kiro/steering/), and the [usage record](../.kiro/KIRO_USAGE.md). The local ignore rules do not exclude these files. |
| Category and written description | Costume Contest. The Devpost text below describes the deployed experience and the verified workflow. |
| Kiro write-up | Ready to paste below. The dated usage record documents the work Kiro did and the checks performed afterward. |
| Public YouTube demo | Pending. Upload a public video showing the app working, aim for under three minutes, and add its link to Devpost. Confirm playback while signed out. |
| Media credits | The original Manus task records generation of the tree, ambience, and gate creak. The [asset ledger](asset-credits.md) records the evidence, published Manus policy, and remaining artwork whose source is unverified. |
| Demo fixture | The [fixture](https://github.com/yash123443/graveyard-npm-repair-fixture/tree/f3fe0aadbc7b62b28d583e21879ad8bb47f90751) is public. GitHub reports no standalone license for it. The project’s MIT license is in the main GRAVEYARD repository. Confirm the team’s permission to use and distribute the fixture separately. |
| Entrant and team details | Confirm who submits for the team and complete the Devpost eligibility fields. The earliest commit found locally is dated November 1, inside the submission window. The team should confirm the work began during that window and disclose any pre-existing work used. |
| Optional bonuses | Enter bonuses only if the team meets their separate requirements. The blog is optional for Costume Contest. |

The judging rehearsal used the hosted release. The local public-repository experiments are documented in the usage record and development notes. Describe the features a judge can exercise from the submitted link.

## Devpost description

**Inspiration.** An abandoned repository leaves a story behind. We wanted visitors to walk through those stories and investigate a broken build for themselves.

**What it does.** Explore a 3D cemetery, then enter Repository Autopsy and open an investigation. The keepers reveal the diagnosis, patch proposal, and test results as the job progresses. In the final report, the before-and-after ledger shows where the original build failed and which checks passed on the patched copy. Visitors can download the verified diff or ask the result chatbot what changed.

**Why the costume matters.** The cemetery sets up the investigation. The keeper controls let visitors explore the evidence by role, and the autopsy report turns build and test output into a readable case file. The same flow works with keyboard navigation and on narrow screens.

**How we built it.** React, Three.js, and Vite power the cemetery and workspace. Fastify and SQLite handle jobs, and Docker verifies patch proposals with the original tests. Vercel serves the website and an Azure VM runs the backend and Kiro CLI.

**Try it.** Open the [hosted workspace](https://graveyard-nu-silk.vercel.app/#/workspace) and choose **Use demo repository**. Our hosted rehearsal reproduced the build failure, verified a patch in a disposable copy, and returned the diff.

**Asset credits.** The dead-tree model, cemetery ambience, and gate creak were generated with Manus. [Asset credits and licensing](https://github.com/Yash123443/Graveyard/blob/main/docs/asset-credits.md)

## Devpost Kiro write-up

We used Kiro CLI to develop the backend specification, implement the repair workflow in stages, and write focused regression tests. On the frontend, Kiro built the initial repair workspace, the live investigation feed, and the routing between the cemetery and the workspace. Requirements, design, and tasks gave Kiro context about the repair workflow. Steering files recorded the product scope, repository layout, and Docker execution rules. The usage record documents Kiro’s contributions, integration work, independent testing, and deployment.

In the live app, Kiro CLI powers the Analyst, Fixer, and result chatbot. The Analyst explains the failing build from bounded evidence. The Fixer proposes a small change. Docker then applies the proposal to a disposable copy and runs the build and original tests. Only a verified result exposes the patch for download. The chatbot answers questions from selected facts in the completed report.

[Development and runtime evidence](../.kiro/KIRO_USAGE.md)

## Video outline

| Time | Show |
| --- | --- |
| 0:00–0:30 | Enter the cemetery, move through the scene, and open Repository Autopsy. |
| 0:30–0:55 | Choose the hosted demo repository and start a real investigation. |
| 0:55–1:40 | Show the live progress and the keepers' roles. Label any edited wait. |
| 1:40–2:20 | Show the failed original build, the passing build and tests after the patch, and the diff. |
| 2:20–2:45 | Ask the chatbot what changed and show where Kiro specs, steering, and usage are documented. |

Before exporting, confirm the audio and artwork are cleared for use and keep tokens or personal account details out of view.
