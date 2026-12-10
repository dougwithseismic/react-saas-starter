---
title: Testing and gates
summary: What `pnpm verify` runs, how unit, integration and Playwright tests are split, the hooks and CI that enforce them, and how the feature demo clips are recorded and published.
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

The dev server draws every page in the browser, where production renders public pages on the
server. So a site page's first load cross-fades in with the app's page transition, which a
server-rendered page skips (`main.tsx`). While a transition plays, nothing on the page takes a
press. Playwright's clicks wait for it on their own, but a test that hit-tests by hand
(`elementFromPoint`) waits for the page's transitions to end first, as Feature spotting's cookie
banner test does with `watchTransitions`.

There is no API behind the e2e run. Each test stubs the calls the page makes with `page.route`,
for example `**/api/auth/get-session*` for the session (with `role: "admin"` for admin screens)
and `**/api/admin/overview` for the admin shell. Signed-in session stubs need `onboardedAt` set,
or the app sends the run to `/onboarding`. Pages inside the app shell also call `stubShell(page)`
from `tests/e2e/shell.ts` first, which answers the organisation, device-session, passkey and
linked-account lists the shell reads. The specs record page errors and console errors in
`beforeEach` and fail in `afterEach` if any occurred.

A test that opens a page only to have something to go back to waits for that page to render
before it moves on. Leaving a page while its loader still waits on a request cancels the
request, and WebKit reports the cancelled fetch as a page error ("… due to access control
checks"), so the `mobile` project fails now and then while `desktop` passes.

In the `mobile` project's WebKit, once a row that scrolls sideways inside the admin column has
been scrolled even a pixel, a press on one of its items lands on the row instead, and the item
never sees a click (Chromium, and the same row on a plain page, are fine). Playwright scrolls a
row sideways when it retries a press with forced alignment, for example after a page transition
took the first try. So in-page controls (views, sorts, filters) navigate with
`viewTransition: false`, as Admin → Analytics and the overlay filters do.

### Visual checks (PRD 108, part C2)

`pnpm test:visual` screenshots every workshop state (UI kit, site blocks, feature components) at
each of its widths and fails on any pixel that changed from its committed baseline in
`apps/web/tests/visual/baselines/<platform>/`. `pnpm test:visual --update` writes the baselines
that changed and deletes those no state draws; commit them with the change. Any other argument
goes to Playwright (`-g ui:Button`). It runs on its own config
(`apps/web/playwright.visual.config.ts`, Chromium only) against the dev server on `WEB_PORT`,
with the API stubbed, and isn't part of `pnpm verify`. Baselines are drawn on macOS, where the
merge gate runs. How it keeps each shot the same, and the skip list, are in
[the design workspace's handbook page](45-design-workspace.md).

### Demo clips (PRD 89)

Every feature can have a short demo clip, recorded from the product itself by a script, so a
clip is redone with one command when the screen changes. Two commands, run from the repository
root:

- **`pnpm demos:record [feature…]`** (`apps/web/tests/demos/record.ts`) records each feature's
  recipe (`recipes/`, a file per group; all of them when none is named) into `demos/out/<feature>/`, which is
  git-ignored. Each clip is an H.264 MP4 (`+faststart`) and a VP9 WebM, 1728 × 1080 at 30 fps, a
  JPEG poster, WebVTT captions (nothing is burned into the picture) and `manifest.json`
  (feature, title, description, docs slug, duration, size, files; `demoManifestSchema`).
- **`pnpm demos:publish [feature…] [--apply]`** (`apps/server/scripts/demos-publish.ts`) puts
  them in a site's media library and records what it published (production's clips in
  `demos/published.json`). Without `--apply` it only prints what it would do.

**Recording.** `record.ts` builds the web app and the server (`--no-build` reuses the last
build), then `stack.ts`:

1. resets the database in `DEMOS_RECORD_DATABASE_URL` (its own variable: publishing never reads
   it) and stages it with `apps/server/scripts/demos-stage.ts`. Since it drops the database,
   staging refuses one that isn't on this machine (`localhost`, `127.0.0.1` or `::1`), one
   without `demo` in its name, and the one `apps/server/.env` or the root `.env` gives the app
   as `DATABASE_URL`. It runs migrations, then adds the site template and answers, two
   accounts (Avery Chen, an admin, and Jordan Ellis, a viewer, `@northwind.example`, with random
   passwords that are never printed), and the demo organisation's sample data
   (`planSampleData`/`applySampleData`, a month of sample agent activity among it) with Jordan's
   sessions in it, the newsletter's first issue (so the montage's `/newsletter` isn't empty),
   and the community's sample spaces and posts, posted by Avery. Then
   `demos-stage-biz.ts` adds what the Grow, Sell, Teach and Run clips show: the template's
   glossary, sample products and course, Avery in Northwind Studio, subscriptions made by
   feeding sample Stripe events to the webhook's handler (Stripe is never called), single
   sign-on, audit history, 90 days of analytics, subscribers and enquiries, a finished headline
   test, an agent's waiting proposal and a webhook's delivery log (to an `.example` address,
   for an event the clips never fire, so nothing is sent);
2. starts the built server (`node dist/index.mjs`) with `NODE_ENV=production` and an environment
   built from nothing: no `.env`, no bucket, Stripe or email, a random `BETTER_AUTH_SECRET`, a
   temporary `MEDIA_DIR`, and `ADMIN_PASSKEY_STEP_UP=off`. Its log goes to
   `demos/out/.logs/server.log`;
3. serves the site as `https://starter.withseismic.com` (`demosProductionSite`, the address the
   clips show, in referral links and all) through `proxy.ts`, which routes like
   `deploy/Caddyfile` (the API's paths to the server, built files from `apps/web/dist`,
   everything else server-rendered) over HTTPS on `DEMOS_WEB_PORT`, with a certificate `openssl`
   makes for the run, which Chromium trusts by its key's hash
   (`--ignore-certificate-errors-spki-list`). Nothing can reach production: Chromium maps `starter.withseismic.com`, and
   only it, to the front door (`--host-resolver-rules`) and every other `withseismic.com` name to
   nowhere, and the server is started with a lookup guard that fails any `withseismic.com` name.

Each recipe then runs in Chromium at 1440 × 900 with a device scale factor of 2, `en-US` and
`Europe/London`, signed in by cookie as its account (`as: "admin" | "demo"`), so no password is
typed on camera. `Recorder` (`recorder.ts`) takes the browser's screencast over CDP, every frame
with its time. `Director` (`director.ts`) does what a person would: a drawn cursor glides to
what it presses on an eased arc and ripples where it clicks, typing goes at a human pace, scrolls
are smooth, and `caption`, `hold` and `poster` mark the timeline. Page loads and waits happen
`offCamera`. Every wobble comes from a generator seeded with the feature's name, so a clip
records the same way each time.

`timeline.ts` (pure, unit-tested) cuts the recording: time off camera goes and any still stretch
over 4 seconds is held for 4, so a clip never sits on a frame where nothing happens. ffmpeg then
writes each frame for exactly its time (the concat demuxer), at 30 fps, downscaled with lanczos
to 1080 lines; the poster is the frame at the recipe's `poster()` mark (40% in without one); the
captions run from each `caption()` mark to the next, at least 1.2 seconds each.

**Add a clip.** Add a `Recipe` to its group's file in `apps/web/tests/demos/recipes/`
(`build.ts`, `grow.ts`, `sell.ts`, `teach.ts`, `run.ts`, and `montage.ts`): its `feature` (the folder and the key it's
published under), `title`, `alt` (a sentence on what it shows: the video's description), the
public doc it belongs on (`docs`, a slug, or null), the account it's recorded as, and `run`,
which drives the `Director`. Start on a page opened with `director.open(path, ready)`, speak
through captions, and don't depend on today's date or type a secret. Keep it to 10–25 seconds,
and give each caption time to be read: hold it for about a second per 20 characters. Record it,
watch it, then publish it.

**Every feature has one (PRD 91, PRD 104).** The recipes are the feature catalogue's clips
(`featureClipKeys`, see [Site editor](site-editor)): one per feature, and the montage.
`apps/web/tests/feature-catalogue.test.ts` checks every live feature and names what it lacks, as
"forms is missing a docs page: docs/public/NN-forms.md": its page at `/features/<slug>` playing its clip,
its docs page with the `::video` line, and a recipe with steps. A feature marked
`status: "building"` is asked for none of these. A clip is published after its feature is
deployed, so the test doesn't ask for one; it checks that each clip in `demos/published.json`
is a live feature's (or the montage's), under its docs page, and that a feature's runs 10 to 25
seconds. The test also fails a recipe no feature has, and the other way round, a public docs page
or a guide, use-case, integration or comparison page that no feature claims (unless it's on the
test's short list of pages that sell nothing), so a new page can't ship without its clip slot.
A recipe not written yet is a `stub(feature, title, alt, docs)`, allowed only for a feature
that's still being built: it holds the clip's title and description, and recording it fails
with "<feature> is a stub: write the steps in apps/web/tests/demos/recipes/ first." Until a clip
is published, the pages and docs that play it show nothing in its place, so the site works
before and after publishing. Record it, then publish it, and every page with its slot plays it,
`/demos` included.

**Publishing.** Each file has a fixed library id, from the feature and its role (`demoMediaId`
in `apps/server/src/modules/demo/clips.ts`: a hash of
`demo-clip:<feature>:<video|webm|poster|captions>`), so a clip has the same ids on every
machine and in production, and a revision that's a hash of its bytes (`demoRevision`). Files go
in the library's "Demos" folder. Run again with nothing re-recorded, it changes nothing.

It works in two halves (`apps/server/src/modules/demo/publish.ts`), so production's database
never needs a public address:

1. **The files, from this machine.** `demos:publish` reads each clip's manifest and files
   (checking the captions with `parseVtt`), prepares each as the library would
   (`prepareMediaFile`: the poster's WebP sizes and all) and asks the storage in its variables
   (`storageFromEnv`) for every key by HEAD. With `--apply` it uploads the ones that aren't
   there, a kept file's included.
2. **The rows, by the server.** It sends a plan (each file's id, revision and row, and where the
   files went, without keys) to `applyDemoPlan`, which points each id at its revision
   (`media.adopt`: add, replace in place, rename or keep) and links the video's poster, captions
   and WebM. It refuses a plan whose storage isn't its own, and won't point a row at a revision
   whose files storage lacks. Each write is in the audit log (`media.uploaded`,
   `media.replaced`, `media.updated`) by the demo publisher (`demosActorId`). Where it runs
   follows `DATABASE_URL`: on Railway's private network, inside the server's container over
   `railway ssh` (`node apps/server/dist/demos-apply.mjs <dry-run|apply> <plan>`, the plan
   gzipped into one shell-safe word, about 60 KB at most per call); on this machine, in the
   same process. `DEMOS_APPLY_COMMAND` runs it with any command instead, the mode and plan
   appended. A local database won't take a remote bucket's files, nor production's database
   files on this machine.

A dry run does both halves without writing, so the plan it prints is checked by the server.
A replaced revision's files stay in storage for pages still loading them; the next `--apply`
ten minutes or more later removes them (`demos/out/.retired.json`). Both halves print hosts and
bucket names only, never a password or key, and errors show their message only. `--out <dir>`
reads clips from elsewhere.

**Why `demos/published.json` is committed.** The docs ship with the code, and a doc's
`::video{demo="affiliates"}` must play something that's in production's library. The file is
that list: per feature, the site it's on, the title, description, docs slug, duration, each
file's id, revision and size, and when it was published. Only a publish whose server answers as
`starter.withseismic.com` (`demosProductionSite`, from its `APP_ORIGIN`) writes it; any other
site's goes to `demos/out/published.<site>.json` (or `--published <file>`, or
`DEMOS_PUBLISHED_FILE`, which can't name the committed file for another site). The docs check
(`checkDocVideos`, run by `tests/unit/public-docs.test.ts` in `pnpm verify`) fails a doc whose
`demo` isn't a catalogue clip, a `media:` id that isn't the video of a clip the file lists for
production, and an entry for any other site. A catalogue clip that isn't published yet passes:
the doc leaves it out until it is (PRD 91). It holds
nothing secret, and its diff shows when a clip changed. Commit it after every `--apply` against
production.

### Biome and lefthook

`biome.json` uses the recommended rules, 2-space indent and organised imports, and ignores
`**/drizzle/meta`, `**/routeTree.gen.ts` and `pnpm-lock.yaml`. `lefthook.yml` runs
`biome check --staged` on pre-commit and `pnpm check-types` on pre-push. `pnpm install` installs
the hooks through the `prepare` script.

### CI

`.github/workflows/ci.yml` runs on every pull request, and on pushes to `main` that change more
than docs (`docs/**` and Markdown files alone don't start a run). A new push to a pull request
cancels its run still in progress. Two jobs run side by side:

- `verify` starts Postgres 17, sets `DATABASE_URL` and `TEST_DATABASE_URL`, runs `pnpm db:migrate`
  and then `pnpm verify`.
- `e2e (n/4)` runs the Playwright suite in four shards (`playwright test --shard=n/4`), each on its
  own runner with Chromium and WebKit. The specs stub the API, so these jobs have no database.
  Run as one job the suite took most of an hour; sharded, a run takes about a quarter of that.

## Where it lives

- `package.json`: `verify`, `lint`, `check:fix`, `test`, `test:e2e` scripts.
- `turbo.json`: task graph for `check-types`, `test` and `build`.
- `apps/server/tests/unit/`: database-free server tests.
- `apps/server/tests/integration/`: account, admin, affiliates, billing and experiments against Postgres.
- `apps/server/tests/fixtures/stripe/`: Stripe event payloads for the webhook.
- `apps/web/tests/`: Vitest component and library tests.
- `apps/web/tests/e2e/`: Playwright specs (`admin`, `affiliates`, `auth`, `billing`, `experiments`).
- `apps/web/playwright.config.ts`, `apps/web/vitest.config.ts`: test runners.
- `apps/web/playwright.visual.config.ts` and `apps/web/tests/visual/`: the visual checks and
  their baselines.
- `biome.json`, `lefthook.yml`: lint and git hooks.
- `.github/workflows/ci.yml`: the CI pipeline.
- `apps/web/tests/demos/`: the demo recorder (`record.ts`, `stack.ts`, `proxy.ts`,
  `recorder.ts`, `director.ts`, `timeline.ts`, `manifest.ts`, `recipes.ts`);
  `apps/server/scripts/demos-stage.ts`, `demos-stage-biz.ts` and `demos-publish.ts`;
  `apps/server/src/modules/demo/clips.ts` and `publish.ts`; `apps/server/src/demos-apply.ts`
  (built to `dist/demos-apply.mjs`, in the server's image); `packages/contracts/src/demos.ts`;
  `demos/out/` (git-ignored) and `demos/published.json`.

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

### Record and publish the demos

Needs ffmpeg and ffprobe (`brew install ffmpeg`), Playwright's Chromium
(`pnpm --filter @repo/web exec playwright install chromium`) and a local Postgres.

1. Record, into a database of its own (it's reset; staging refuses one without `demo` in its
   name, and the app's own):

   ```sh
   docker compose exec postgres createdb -U starter starter_demos   # once
   DEMOS_RECORD_DATABASE_URL=postgresql://starter:starter@localhost:5433/starter_demos pnpm demos:record
   ```

   Name features to record only those (`pnpm demos:record affiliates ab-tests`). Ports are
   `DEMOS_WEB_PORT` (7500) and `DEMOS_API_PORT` (5996). Watch each MP4 in `demos/out/<feature>/`.
   A recipe that fails stops the run; `--keep-going` records the rest, lists the failed clips
   with their first error at the end and exits non-zero, so a whole re-record after a redesign
   takes one run and the fixes a second (`pnpm demos:record page-editor languages --no-build`).
2. Try the publish locally first, into your development database and its `MEDIA_DIR` (from
   `apps/server/.env`); the record goes to `demos/out/published.<site>.json`:

   ```sh
   pnpm demos:publish            # dry run
   pnpm demos:publish --apply
   ```

3. Publish to production once the server running it is deployed (its image has
   `dist/demos-apply.mjs`). The Railway CLI must be logged in and linked to the project. Run it
   with the server's variables: files go to its bucket from this machine, and the rows are
   written inside its container over `railway ssh`, so the database stays private:

   ```sh
   railway run -s server -- pnpm demos:publish            # dry run: read the plan
   railway run -s server -- pnpm demos:publish --apply    # upload and write it
   ```

   Then commit `demos/published.json`. Docs can play the clips from that commit on.

### Run e2e on another port

1. Run `WEB_PORT=4310 pnpm test:e2e`. Vite and Playwright both read `WEB_PORT`.
2. Install browsers once: `pnpm --filter @repo/web exec playwright install chromium webkit`.
3. If you reuse a dev server, start it with nothing behind its proxy, as in CI:
   `WEB_PORT=4310 API_URL=http://127.0.0.1:1 pnpm --filter @repo/web dev`. When a dev API is
   running, a call a spec doesn't stub gets that API's 401, and the app sends the page to
   sign-in. A few admin calls in the docs and page comments specs aren't stubbed, and those
   specs fail that way.

## Rules

- Run `pnpm verify` before handing work back.
- Tests never call Stripe. Use the event fixtures and signed payloads.
- Use `TEST_DATABASE_URL` for database tests, pointing at a disposable, migrated database. Never
  your development or production database.
- Every admin page e2e test stubs `/api/admin/pages`, and every other `/api/...` route it calls,
  including what a panel reads in passing (Admin → Experiments' Opportunities reads
  `/api/admin/agent-tools`; a live site page reads `/api/site/status`, `/api/site/consent`, the
  bell's `/api/community/notifications/count` and posts `/api/vitals`, and an admin on it reads
  `/api/admin/pages`). An unstubbed call fails and is tried again a second later, and a
  reload or `goto` that lands while it's out cancels it, which WebKit reports as a page error
  ("… due to access control checks").
- Authorization is proven in server integration tests. e2e tests only prove the screens.
- Do not change `turbo.json` without reading the installed Turborepo docs first.
- Never commit demo video files: `demos/out/` is git-ignored, and the clips live in the media
  library. Never point `demos:record` at a database you want to keep.
- Never open a public proxy on production's database to publish: the server applies the plan
  itself.

## Check it

- `pnpm verify`: all gates. A failure names the step.
- `pnpm check:fix`: apply Biome's safe fixes.
- `TEST_DATABASE_URL=... pnpm --filter @repo/server test`: server tests only. Integration tests
  print as skipped when the variable is missing.
- `pnpm --filter @repo/web test`: Vitest only.
- `pnpm test:e2e`: Playwright. On failure, traces are kept (`trace: "retain-on-failure"`); open
  them with `pnpm --filter @repo/web exec playwright show-trace <trace.zip>`.
