---
title: Architecture and conventions
summary: The apps and packages, how a request travels from the browser to Postgres, and where each kind of new code goes.
area: Platform
order: 10
---

## What it does

The starter splits the product into a browser app, an API and shared packages. Each part owns
one job, so you can restyle the app, add a feature or swap a provider without touching the
others.

## How it works

### Apps and packages

| Workspace | Name | Owns |
| --- | --- | --- |
| `apps/web` | `@repo/web` | The React SPA: routes, screens, the page editor and the public site. Vite, TanStack Router and Query, Zustand, Tailwind, Craft.js. |
| `apps/server` | `@repo/server` | The Hono API: auth, billing, affiliates, admin, pages, experiments, health and the OpenAPI document. |
| `packages/contracts` | `@repo/contracts` | Zod schemas and types shared by web and server, plus business rules: plans, entitlements, affiliate terms, experiment limits and the site template. |
| `packages/db` | `@repo/db` | Drizzle schema, the Postgres client (`createDatabase`), migrations and the migration runner. |
| `packages/ui` | `@repo/ui` | Theme tokens, global styles and UI primitives (buttons, dialogs, forms, tables, tabs, charts). No data or auth. |
| `packages/typescript-config` | `@repo/typescript-config` | Shared `tsconfig` base. |

`@repo/contracts`, `@repo/db` and `@repo/ui` export TypeScript source directly. The server build
(`apps/server/tsdown.config.ts`) bundles every `@repo/*` import into `dist/index.mjs` and
`dist/migrate.mjs`.

### The request path

1. The browser calls a relative path such as `/api/organizations/{id}/billing`. Remote data goes
   through `api`, `post` and `remove` in `apps/web/src/lib/api.ts`, which send cookies and parse
   the response with a Zod schema from `@repo/contracts`. Auth calls go through `authClient` in
   `apps/web/src/lib/auth-client.ts`.
2. In development, Vite (`apps/web/vite.config.ts`) proxies `/api`, `/docs/api`, `/openapi.json` and
   `/health` to `API_URL` (default `http://localhost:4301`). In production, Caddy
   (`deploy/Caddyfile`) does the same, so the app and the API share one origin.
3. `apps/server/src/index.ts` reads the env, builds the services (sharing canonical billing hook
   wiring from `modules/billing/wiring.ts`), schedules background sweeps through
   `lib/scheduler.ts` (`createTaskScheduler`), and serves `createApp` from `apps/server/src/app.ts`
   using its typed `AppOptions` object. `withClientIp` sets the client address from
   `X-Forwarded-For` only when the socket peer is in `TRUSTED_PROXY_IPS`.
4. `createApp` adds request IDs, request logging, secure headers, CORS for `APP_ORIGIN`, a 1 MB
   body limit and the error handler, then mounts `apiRoutes` from
   `apps/server/src/routes/index.ts` (passing one shared Pino `logger` instance). Declarative
   registries in `apps/server/src/lib/registries.ts` compose upload body-limit bypasses
   (`matchAnyRequest`), cross-origin media paths (`matchAnyPath`), admin preview openers
   (`anyAsync`), and site-wide cache invalidation (`createCacheRegistry`). Media library uploads
   (`isUpload` in `modules/media/routes.ts`) skip the 1 MB limit for their own 100 MB one, and
   files under `/media/` may be embedded by other sites (`Cross-Origin-Resource-Policy: cross-origin`).
5. `apiRoutes` mounts each module's routes: `/api/auth` (Better Auth), account, billing,
   affiliates, admin, pages, experiments, notifications (`/api/notifications/*`, including live
   SSE updates over the shared `realtime` hub, PRD 168) and health. Buyer routes under `/api/app`,
   hooks and scheduled jobs receive `notify` (`c.var.notify` / `notify(c, ...)` and `ctx.notify`)
   to push preference-aware in-app and optional email notifications with one call.
6. A module's routes check access with middleware (`authenticated` or `requireAdmin` in
   `apps/server/src/middleware/`), validate input with Zod, and call the module's service.
7. Services query Postgres through the Drizzle `Database` from `@repo/db`.

Errors come back as `{ error: { code, message, requestId } }` (`errorResponseSchema`).

### OpenAPI and contracts

Routes are declared with `createRoute` from `@hono/zod-openapi`, using schemas from
`@repo/contracts`. `apps/server/src/modules/docs/routes.ts` serves `/openapi.json` (the app's
routes merged with Better Auth's) and a Scalar reference at `/docs/api`. The web app does not use a
generated client; it parses responses with the same contract schemas.

### State

| Kind of state | Owner | Example |
| --- | --- | --- |
| Remote data | TanStack Query | `pagesOptions` in `apps/web/src/features/admin/queries.ts` |
| Navigable state | TanStack Router search params | `adminListSearch` (`q`, `page`, `selected`) in `apps/web/src/features/admin/search.ts` |
| UI preferences | Zustand | `useUiStore` (`theme`, `navigationOpen`, `changelogSeen`, `commandOpen`, `checklistHidden`) in `apps/web/src/stores/ui-store.ts` |

The query client (`apps/web/src/lib/query-client.ts`) sends the browser to `/sign-in` on any
401 outside the sign-in pages, except wrong-code and wrong-password answers, which the form shows.
Its queries use `networkMode: "offlineFirst"`: a query is asked once even when the browser says it's
offline, so the service worker can answer from a course saved for offline (PRD 137); only retries
wait for the connection. `useOnline()` (`apps/web/src/lib/online.ts`) is the app's one hook for
whether there's a connection.

### Styling

`packages/ui/src/tokens.css` defines raw `--fr-*` values and the semantic variables (`--background`,
`--foreground`, `--primary`, `--border`, `--chart-*`) for light and `[data-theme="dark"]`, and maps
them to Tailwind colours. Primitives in `packages/ui/src/components/` read only the semantic names.
`apps/web/src/app/styles.css` imports Tailwind and `@repo/ui/styles.css`. Feature code uses
primitives and Tailwind utilities on semantic names (`text-foreground`, `border-border`), not raw
colours. The public site's look is separate: scoped variables on `.site` in
`apps/web/src/features/site/kit/site.css`. `.site` also paints the page's colour, so a layer
that floats over the page (the cookie banner, overlays, search, the cart, Feature spotting) sets
its own background with both classes (`.site.site-consent-root`): with one class, the two rules
weigh the same and whichever stylesheet a production build loads last would win.

`/design-system` (public, `apps/web/src/features/design-system/`) shows every token and
primitive live, in both themes, with do and don't guidance for each group: foundations
(colour, type, radius, elevation, motion), buttons, inputs (password strength, one-time code,
prefixed and radio-card fields), selection, feedback (alerts, toasts, empty states, progress),
overlays (dialog, menu, command menu), navigation, data display, and patterns built from them
(sign-in card, organisation and user menus, checklist, two-factor challenge, backup codes,
upgrade nudge, invite form, pricing). The patterns use mock data; the real screens use the same
primitives. Add a primitive to `packages/ui`, export it from `src/index.tsx`, then add a `Demo`
for it in `design-system/components.tsx`.

## Where it lives

- `apps/server/src/app.ts`: middleware stack, `AppOptions` composition and route mounting.
- `apps/server/src/index.ts`: start-up, service wiring, background task registration and graceful shutdown.
- `apps/server/src/lib/scheduler.ts`: `createTaskScheduler` for overlap-guarded, `.unref()`ed periodic server tasks with leak-free `stopAll()` shutdown.
- `apps/server/src/lib/registries.ts`: `createCacheRegistry`, `matchAnyRequest`, `matchAnyPath` and `anyAsync` registries used by `app.ts`.
- `apps/server/src/modules/billing/wiring.ts`: `createWiredBilling` and `buildBillingHooks`, the single source of truth for billing's webhook listeners across `index.ts` and `app.ts`.
- `apps/server/src/routes/index.ts`: thin router composer applying ordered domain route registrars (`core-routes.ts`, `site-routes.ts`, `commerce-community-routes.ts`, `developer-routes.ts`) over the resolved context in `services.ts` and `types.ts`.
- `apps/server/src/config/env.ts`: `environmentSchema`, every server variable.
- `apps/server/src/modules/`: one folder per module (`routes.ts`, `service.ts`, helpers).
- `apps/server/src/middleware/`: `authenticated`, `requireAdmin`, error handler, request log, rate limit.
- `apps/server/src/lib/openapi.ts`: `json`, `errorResponse`, `signedIn`, `invalidRequest` helpers.
- `packages/contracts/src/index.ts`: re-exports every contract file.
- `packages/db/src/schema/`: one file per area, re-exported from `index.ts`.
- `packages/db/drizzle/`: reviewed SQL migrations and Drizzle's `meta/` journal.
- `apps/web/src/app/router.tsx`: every route, built in code with `createRoute`.
- `apps/web/src/features/<area>/`: screens, `queries.ts` (query options) and `search.ts` (URL search schemas).
- `apps/web/src/lib/`: API helpers, auth client, query client, analytics.
- `apps/web/src/stores/ui-store.ts`: the only Zustand store.
- `packages/ui/src/tokens.css`, `packages/ui/src/styles.css`, `packages/ui/src/components/`: the design system.

## Change it

### Add a server module

1. Create `apps/server/src/modules/<name>/service.ts` with a `create<Name>(db)` factory and its
   type.
2. Create `routes.ts` exporting `<name>Routes(auth, service)` that returns an
   `OpenAPIHono<AppEnv>` with `defaultHook: invalidRequest<AppEnv>()`. Declare each route with
   `createRoute`, `tags`, `security: signedIn` and `errorResponse` entries.
3. Guard paths with `app.use(path, authenticated(auth))` or `app.use(path, requireAdmin(auth))`.
4. Mount it in the matching domain registrar under `apps/server/src/routes/` (`core-routes.ts`, `site-routes.ts`, `commerce-community-routes.ts`, or `developer-routes.ts`) with `.route("/api", ...)` (and wire its service default in `routes/services.ts` + `routes/types.ts`).

### Add a DTO

1. Add the Zod schema and its `z.infer` type to a file in `packages/contracts/src/`.
2. If the file is new, add `export * from "./<file>.js";` to `packages/contracts/src/index.ts`.
3. Use the schema in the server route's `request`/`responses` and in the web `api()` call.

### Add a table and migration

1. Add the table to a file in `packages/db/src/schema/` and export it from
   `packages/db/src/schema/index.ts`.
2. Run `DATABASE_URL=... pnpm db:generate` (the Drizzle config refuses to run without it).
3. Review the new SQL in `packages/db/drizzle/` and commit it with `meta/`.
4. Apply it with `DATABASE_URL=... pnpm db:migrate`, and migrate the test database too.

A migration's number is its place in the journal: `0170_x.sql` is the entry with `idx` 170, and
its snapshot is `meta/0170_snapshot.json`. Keep it that way. drizzle-kit takes the snapshot whose
file name sorts last as the schema to diff against, and names the next migration after the last
`idx`. So a number that runs ahead of the journal, or a migration that sorts before the one it
follows, makes the next `db:generate` repeat old statements or overwrite a snapshot. When two
branches each add a migration, whichever merges second takes the next number on main, a `when`
later than every entry before it, and a snapshot regenerated on top of main's last one. A
migration already applied can still be renamed: the runner compares only `when` with the last
one applied.

### Add an admin page

1. Add the server route under `/admin/...` and guard it with `requireAdmin(auth)`.
2. Add query options to `apps/web/src/features/admin/queries.ts` under `adminKey`.
3. Add the screen as `apps/web/src/features/admin/<page>.tsx` with a default export.
4. Register a lazy route under `adminRoute` in `apps/web/src/app/router.tsx`, with
   `validateSearch` from `apps/web/src/features/admin/search.ts` if it has list state.
5. Add the nav item to its group in `adminGroups` in `apps/web/src/features/admin/nav.ts`.
6. Add an e2e test in `apps/web/tests/e2e/` with the API stubbed. See [Testing](testing).

### Add a web route

1. Add the screen under `apps/web/src/features/<area>/` and import it with `lazy` in `router.tsx`.
   A tab still on the previous build can't load the new file after a deploy; `main.tsx` catches
   Vite's `vite:preloadError` and reloads the tab once (at most every 10 seconds) onto the new build.
2. Create the route with `createRoute` under `publicRoute`, `protectedRoute` (requires a session
   and finished onboarding, and renders inside the app shell) or `adminRoute`, and add it to
   `routeTree`. Add it to the sidebar in `features/shell/app-shell.tsx` if people should find it there.
3. Put filters, tabs, pages and selections in a Zod `search.ts` schema used by `validateSearch`.

## Rules

- Server routes live in modules; shared DTOs in `packages/contracts`; schema and migrations in
  `packages/db`.
- Better Auth owns authentication. Never reimplement password or cookie handling.
- Authorize every protected API call on the server. The web `AdminGate` and `role` checks only
  decide what is shown.
- TanStack Query owns remote data. Do not copy server data into Zustand or component state.
- Zustand (`useUiStore`) holds non-sensitive UI preferences only: `theme`, `changelogSeen`
  and `checklistHidden` (persisted as `ui-preferences`), and `navigationOpen` and `commandOpen`.
- Navigable state (search, page, selected row, tab, month) lives in TanStack Router search params.
- Keep tokens and primitives in `@repo/ui`, and feature behaviour in `apps/web/src/features`, so a
  new visual design does not touch auth or data code.
- Add dependencies with `pnpm add <pkg>@latest` in the right workspace.

## Check it

- `pnpm verify`: lint, types, tests, builds.
- `pnpm dev`, then open `http://localhost:4300/docs/api` to see every route in the OpenAPI document.
- `curl http://localhost:4301/health/ready` returns `{"status":"ready"}` once Postgres answers.
