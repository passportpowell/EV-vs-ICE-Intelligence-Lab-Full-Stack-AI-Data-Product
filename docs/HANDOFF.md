# Current Handoff
<!-- Current state only. Replace at milestones and record session history in SHARED_NOTES.md. -->
- Project: EV vs ICE Intelligence Lab
- Updated by: Codex / GPT-6.2 Sol / medium
- Updated at: 2026-12-01T22:15Z
- Root: .
- Branch: main
- Repair base HEAD: `16af61980e1b76ba056de9201c50b6f59ad24a70`
- Repair base tree: `290247b8026beed6720af7817ad6633c67f42fe7`
- Workspace baseline: local `workflow-repair` change-review snapshot before the fast-forward.
- Status: Shared audit failure and deployment-check origin corrected. Awaiting GitHub validation of the repair.
- Routing: JEV (`llm-gemini`) recommended inline. Executed inline with the current Codex runtime.
- Capabilities: base bug-diagnosis and checkpoint workflow, Vibe Security dependency review, GitHub Actions logs.

## Current state

- The release includes a searchable vehicle picker, persistent vehicle pair across dashboard tabs, pair-specific energy figures, and a fast charging snapshot.
- The curated catalogue has 204 trims and five scenarios. It was generated on 30 November 2026 at 20:32 UTC. Current VCA download candidates did not produce a usable CSV.
- Production canonical origin is [ev-vs-ice.passportpowell.com](https://ev-vs-ice.passportpowell.com/). The [Vercel alias](https://ev-vs-ice-intelligence-lab-full-sta.vercel.app/) also serves the updated health response.
- Charging can fall back to 12 example stations when the upstream directory is unavailable. The dashboard labels those examples as unverified.
- To serve a private preview, bind the app to loopback, build with `NEXT_PUBLIC_TAILSCALE_URL` set to the configured preview URL, and run `tailscale serve --bg --https=<port> http://127.0.0.1:<port>`.

## Workflow repair

- CI and Refresh data both failed the blocking npm audit on cross-spawn 7.0.6. Updated the lockfile to 7.1.2. The audit thresholds remain in effect.
- Deployment check now targets the canonical production domain. Reproduced the alias mismatch and verified the custom origin directly.

## Verification

- Passed on the release: GitHub [CI](https://github.com/passportpowell/EV-vs-ICE-Intelligence-Lab-Full-Stack-AI-Data-Product/actions/runs/46509656203), [E2E](https://github.com/passportpowell/EV-vs-ICE-Intelligence-Lab-Full-Stack-AI-Data-Product/actions/runs/46509656206), and [CodeQL](https://github.com/passportpowell/EV-vs-ICE-Intelligence-Lab-Full-Stack-AI-Data-Product/actions/runs/46509656175).
- Passed: `node scripts/check-deployment.mjs https://ev-vs-ice.passportpowell.com` verified canonical, health, robots and 15 of 207 sitemap URLs.
- Failed: automated [Deployment check](https://github.com/passportpowell/EV-vs-ICE-Intelligence-Lab-Full-Stack-AI-Data-Product/actions/runs/46509918001) compared custom-domain canonical and sitemap URLs against the Vercel alias.
- Local release checks passed previously: lint, production build, 43 unit tests, 11 browser tests, three Python tests, and a clean npm audit.

## Next steps

1. Confirm CI, Refresh data and Deployment check pass on the repair revision.
2. When catalogue expansion is in scope, source UK trim data and merge it while preserving existing trim IDs and comparison links.

## Scope and pointers

- Local skill files, project instruction changes and the build cache remain outside the repair commit.
- [Active work](ACTIVE.md) · [Project summary](../PROJECT_SUMMARY.md) · [Session log](../SHARED_NOTES.md)
