---
title: Testing and gates
summary: What `pnpm verify` runs, how unit, integration and Playwright tests are split, and the hooks and CI that enforce them.
area: Operate
order: 31
---

## What it does

Every change passes the same gates before it ships: lint, type checks, tests and builds. Server
tests prove access rules and persistence against a real Postgres. Browser tests prove the screens
with the API stubbed. Billing tests never touch Stripe.

## How it works

### `pnpm verify`

The root `package.json` defines:

```text
verify = pnpm lint && pnpm check-types && pnpm test && pnpm build
```

| Step | Runs | What it covers |
| --- | --- | --- |
| `pnpm lint` | `biome check .` | Lint, formatting and import order for the whole repo. |
| `pnpm check-types` | `turbo run check-types` | `tsc --noEmit` in every workspace, dependencies first. |
| `pnpm test` | `turbo run test` | Server tests (`tsx --test tests/**/*.test.ts`) and web tests (`vitest run`). |
| `pnpm build` | `turbo run build` | `tsdown` for the server, `tsc --noEmit && vite build` for the web app, `tsc --noEmit` for `@repo/db`. |

In `turbo.json`, `test` depends on `^build`, is never cached, and passes `TEST_DATABASE_URL`
through to the tests.

### Unit and integration tests

- Server unit tests in `apps/server/tests/unit/` need no database. They cover contracts, env
  parsing, client addresses, providers, pages, experiments, affiliates and billing.
- Server integration tests in `apps/server/tests/integration/` build the real app with
  `createApp` and call it with `app.request`. Each is declared with
  `skip: !process.env.TEST_DATABASE_URL`, so they skip silently when the variable is unset.
- Web unit tests in `apps/web/tests/*.test.ts(x)` run in Vitest with jsdom
  (`apps/web/vitest.config.ts`, setup in `apps/web/tests/setup.ts`).

### Billing tests

Billing tests never call Stripe. The integration test passes a fake `gateway` (a
`BillingGateway`) to `createBilling` and records the customers, checkouts and portals it asks for.
Webhook events come from JSON fixtures in `apps/server/tests/fixtures/stripe/`, with
`{{suffix}}`, `{{organizationId}}` and `{{userId}}` filled in, signed by a local `sign()` helper
that computes Stripe's v1 HMAC-SHA256 over `<timestamp>.<body>`, and posted to
`/api/billing/webhook`. A unit test checks the webhook refuses unsigned, forged and unconfigured
deliveries.

### End-to-end tests

Playwright specs live in `apps/web/tests/e2e/`. `apps/web/playwright.config.ts` runs two
projects, `desktop` (Desktop Chrome) and `mobile` (iPhone 13), against
`http://127.0.0.1:${WEB_PORT || 4300}`. Its `webServer` runs `pnpm dev` in `apps/web` (Vite only,
no API) and reuses a running server outside CI.

There is no API behind the e2e run. Each test stubs the calls the page makes with `page.route`,
for example `**/api/auth/get-session*` for the session (with `role: "admin"` for admin screens)
and `**/api/admin/overview` for the admin shell. Signed-in session stubs need `onboardedAt` set,
or the app sends the run to `/onboarding`. Pages inside the app shell also call `stubShell(page)`
from `tests/e2e/shell.ts` first, which answers the organisation, device-session, passkey and
linked-account lists the shell reads. The specs record page errors and console errors in
`beforeEach` and fail in `afterEach` if any occurred.

### Biome and lefthook

`biome.json` uses the recommended rules, 2-space indent and organised imports, and ignores
`**/drizzle/meta`, `**/routeTree.gen.ts` and `pnpm-lock.yaml`. `lefthook.yml` runs
`biome check --staged` on pre-commit and `pnpm check-types` on pre-push. `pnpm install` installs
the hooks through the `prepare` script.

### CI

`.github/workflows/ci.yml` starts Postgres 17, sets `DATABASE_URL` and `TEST_DATABASE_URL`, runs
`pnpm db:migrate`, `pnpm verify`, installs Chromium and WebKit, then runs `pnpm test:e2e`.

## Where it lives

- `package.json`: `verify`, `lint`, `check:fix`, `test`, `test:e2e` scripts.
- `turbo.json`: task graph for `check-types`, `test` and `build`.
- `apps/server/tests/unit/`: database-free server tests.
- `apps/server/tests/integration/`: account, admin, affiliates, billing and experiments against Postgres.
- `apps/server/tests/fixtures/stripe/`: Stripe event payloads for the webhook.
- `apps/web/tests/`: Vitest component and library tests.
- `apps/web/tests/e2e/`: Playwright specs (`admin`, `affiliates`, `auth`, `billing`, `experiments`).
- `apps/web/playwright.config.ts`, `apps/web/vitest.config.ts`: test runners.
- `biome.json`, `lefthook.yml`: lint and git hooks.
- `.github/workflows/ci.yml`: the CI pipeline.

## Change it

### Run the integration tests locally

1. Create a disposable database: `docker compose exec postgres createdb -U starter starter_test`.
2. Migrate it: `DATABASE_URL=postgresql://starter:starter@localhost:5433/starter_test pnpm db:migrate`.
3. Run `TEST_DATABASE_URL=postgresql://starter:starter@localhost:5433/starter_test pnpm test`.

### Add a server integration test

1. Add `apps/server/tests/integration/<area>.test.ts` using `node:test` and `node:assert/strict`.
2. Declare the test with `{ skip: !process.env.TEST_DATABASE_URL }`.
3. Build the env with `readEnvironment({ DATABASE_URL: process.env.TEST_DATABASE_URL, ... })` and
   the app with `createApp`. Use unique emails and ids per run so tests can share a database.

### Test a new Stripe event

1. Add a fixture JSON to `apps/server/tests/fixtures/stripe/` with the placeholders above.
2. Sign it with the `sign()` helper in `apps/server/tests/integration/billing.test.ts` and post it
   to `/api/billing/webhook`.
3. Assert on the database rows, not on Stripe.

### Add an e2e test for an admin page

1. Add or extend a spec in `apps/web/tests/e2e/`.
2. Stub the session with `role: "admin"`, `**/api/admin/overview`, `**/api/admin/pages` and every
   other `/api/...` call the page makes.
3. Keep the page-error and console-error checks from the existing specs.

### Run e2e on another port

1. Run `WEB_PORT=4310 pnpm test:e2e`. Vite and Playwright both read `WEB_PORT`.
2. Install browsers once: `pnpm --filter @repo/web exec playwright install chromium webkit`.

## Rules

- Run `pnpm verify` before handing work back.
- Tests never call Stripe. Use the event fixtures and signed payloads.
- Use `TEST_DATABASE_URL` for database tests, pointing at a disposable, migrated database. Never
  your development or production database.
- Every admin page e2e test stubs `/api/admin/pages`, and every other `/api/...` route it calls.
- Authorization is proven in server integration tests. e2e tests only prove the screens.
- Do not change `turbo.json` without reading the installed Turborepo docs first.

## Check it

- `pnpm verify`: all gates. A failure names the step.
- `pnpm check:fix`: apply Biome's safe fixes.
- `TEST_DATABASE_URL=... pnpm --filter @repo/server test`: server tests only. Integration tests
  print as skipped when the variable is missing.
- `pnpm --filter @repo/web test`: Vitest only.
- `pnpm test:e2e`: Playwright. On failure, traces are kept (`trace: "retain-on-failure"`); open
  them with `pnpm --filter @repo/web exec playwright show-trace <trace.zip>`.
