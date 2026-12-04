# Product steering

## Purpose

GRAVEYARD is a 3D cemetery that leads visitors into Repository Autopsy, a GitHub repair workspace. For Kiroween 2026, the Costume Contest entry uses the cemetery, keeper roles, and autopsy report to help visitors follow a real repair.

## Experience

- Preserve the React and Three.js cemetery, including the gate, camera, stories, and audio controls.
- The finale and the direct `#/workspace` route lead to the same repair workspace.
- The workspace asks for consent before creating a job. It shows service availability, recent job stages, the recorded outcome, and the evidence available for each keeper.
- Job access stays scoped to the owner. The job token is held in session storage.
- The hosted site invites judges to choose **Use demo repository**. Azure runs the pinned public fixture and Vercel serves the experience.

## Roles and outcomes

- **Analyst:** Kiro reviews bounded evidence from the failing build and explains the likely cause.
- **Fixer:** Kiro proposes a bounded change. The proposal is evaluated in a disposable copy.
- **Tester:** Docker runs the build and original tests and supplies the observed result.
- The result chatbot answers from the finished report. The final report can offer a verified diff for download.

Only show **Repair verified** when the backend has confirmed the patched build and original tests. Show when a build, install, or check was skipped and give the recorded reason. Keep walkthroughs aligned with the deployed capabilities. Local compatibility experiments and unsupported setups are described in the [usage record](../KIRO_USAGE.md) and [development notes](../../backend/DEVELOPMENT.md).
