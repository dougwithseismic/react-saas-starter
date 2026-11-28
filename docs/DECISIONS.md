# Decisions

Settled choices. Add the user's new calls here with the date; don't relitigate these.

## How autopilot runs here

- **Status:** Running (since 2026-11-28).
- **Ship rights:** on 2026-11-28 the user said "push it all brother", and `main` was pushed to
  GitHub. Standing rights to push, merge and deploy without asking aren't confirmed: commit in
  the worktree, merge into `main` locally, and ask before the next push or any deploy.
  "Confirm ship rights" is under Needs you in `docs/BACKLOG.md`.
- **Base branch:** `main`. Claims are made in `docs/BACKLOG.md` on the base branch.
- **Deploy targets:** Railway project `react-saas-starter` (5e10994d-94a2-407d-b5b7-fba9ca0ad710),
  environment `production` (1ef231c6-3448-4b89-80f3-68bfd6a6d413), services `web`, `server` and
  `Postgres`. Pushes to `main` deploy `web` and `server` from GitHub; the result shows as commit
  statuses. The web URL is https://web-production-77fc9.up.railway.app. On 2026-11-28 `server`
  deploys had failed since 2026-11-01 with `ENOTFOUND postgres.railway.internal`, because the
  `Postgres` service had no running deployment (its volume is intact). Restarting it needs the
  user's OK. `README` documents the one-click Railway template.
- **The real surface:** the web app on :4300 and the API on :4301 locally (configs in
  `.claude/launch.json`), against Docker Postgres `saas-starter-pages-test` on 127.0.0.1:5499
  (`starter_dev`, `starter_test`). Check pages in the browser pane as text; hit the API with curl.
- **Test account:** a dev admin exists in `starter_dev` (admin access is the user `role`
  column); its credentials are not kept in the repo. Local servers on other ports share
  localhost cookies, so a side session's sign-in can sign the pane out.
- **Third-party services:** Stripe test mode only; tests never call Stripe (signed fixtures).

## Product

- A React SaaS starter: auth, organisations, billing, affiliates, an admin panel and a
  Framer-style page editor that edits the marketing site in place (PRDs 18–21).
- Experiments (PRD 22): page and section A/B and multi-armed tests built in the same editor,
  with goals (click, visit, sign-up, subscribe), fixed split or Thompson-sampling bandit, and
  results over time. Admins never count; bots get the control.

## Architecture and conventions

- See `AGENTS.md`: server routes in modules, DTOs in `packages/contracts`, schema and migrations
  in `packages/db`, Better Auth owns authentication, Stripe's webhook is the only writer of
  subscription state, TanStack Query owns remote data, navigable state in router URLs.
- Gate: `TEST_DATABASE_URL=postgresql://starter:starter@127.0.0.1:5499/starter_test pnpm verify`,
  plus `cd apps/web && npx playwright test tests/e2e` for UI changes.
- Charts use the dataviz reference palette as `--chart-1..8` tokens in `@repo/ui`.
- Commits: one feature per commit, explicit paths, plain messages, no co-author trailers.
