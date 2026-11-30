# Current Handoff
<!-- Current state only. Replace at milestones and record session history in SHARED_NOTES.md. -->
- Project: EV vs ICE Intelligence Lab
- Updated by: Codex / GPT-6.2 Sol / medium
- Updated at: 2026-11-30T20:56Z
- Root: .
- Branch: main
- Release HEAD: `74a2aabe7f1a1603f46f4a58b5bdebb085504f47` (before this documentation update)
- Release tree: `a3772472e908684a9e7b750d688084b964b73594`
- Workspace ID at entry: `a3772472e908684a9e7b750d688084b964b73594/81364e2ff5b4634f61ad9efb6b3174e7551b1f47`
- Status: Release live. Deployment workflow origin needs alignment.
- Routing: deterministic handover and Git verification, inline. JEV was skipped for the documentation follow-up.
- Capabilities: base bundle handoff template, project continuity rules, Git and GitHub Actions verification.

## Current state

- The release includes a searchable vehicle picker, persistent vehicle pair across dashboard tabs, pair-specific energy figures, and a fast charging snapshot.
- The curated catalogue has 204 trims and five scenarios. It was generated on 30 November 2026 at 20:32 UTC. Current VCA download candidates did not produce a usable CSV.
- Production canonical origin is [ev-vs-ice.passportpowell.com](https://ev-vs-ice.passportpowell.com/). The [Vercel alias](https://ev-vs-ice-intelligence-lab-full-sta.vercel.app/) also serves the updated health response.
- Charging can fall back to 12 example stations when the upstream directory is unavailable. The dashboard labels those examples as unverified.
- To serve a private preview, bind the app to loopback, build with `NEXT_PUBLIC_TAILSCALE_URL` set to the configured preview URL, and run `tailscale serve --bg --https=<port> http://127.0.0.1:<port>`.

## Verification

- Passed on the release: GitHub [CI](https://github.com/passportpowell/EV-vs-ICE-Intelligence-Lab-Full-Stack-AI-Data-Product/actions/runs/46509656203), [E2E](https://github.com/passportpowell/EV-vs-ICE-Intelligence-Lab-Full-Stack-AI-Data-Product/actions/runs/46509656206), and [CodeQL](https://github.com/passportpowell/EV-vs-ICE-Intelligence-Lab-Full-Stack-AI-Data-Product/actions/runs/46509656175).
- Passed: `node scripts/check-deployment.mjs https://ev-vs-ice.passportpowell.com` verified canonical, health, robots and 15 of 207 sitemap URLs.
- Failed: automated [Deployment check](https://github.com/passportpowell/EV-vs-ICE-Intelligence-Lab-Full-Stack-AI-Data-Product/actions/runs/46509918001) compared custom-domain canonical and sitemap URLs against the Vercel alias.
- Local release checks passed previously: lint, production build, 43 unit tests, 11 browser tests, three Python tests, and a clean npm audit.

## Next steps

1. Align `.github/workflows/deploy-check.yml` with the production canonical origin and verify the next deployment check.
2. When catalogue expansion is in scope, source UK trim data and merge it while preserving existing trim IDs and comparison links.

## Scope and pointers

- This handover publishes the notes only. Local skill files, project instruction changes and build cache remain outside the notes commit.
- [Active work](ACTIVE.md) · [Project summary](../PROJECT_SUMMARY.md) · [Session log](../SHARED_NOTES.md)
