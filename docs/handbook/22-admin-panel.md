---
title: Admin panel
summary: The /admin screens for users, organisations, subscriptions, pages, experiments and affiliates, and how the server decides who is an admin.
area: Product
order: 22
---

## What it does

The admin panel at `/admin` is where the people running the business look after it. From one
place an admin can:

- see counts across the product (users, organisations, paying subscriptions, affiliates, pages,
  experiments);
- search users, see their organisations and sessions, and make another user an admin;
- search organisations and see each one's members and plan;
- read subscriptions as Stripe last reported them;
- create, edit, publish and delete site pages (see [Site editor and pages](site-editor));
- see traffic, bounces and every event the product sends (see [Analytics](analytics));
- run experiments (see [Experiments](experiments));
- run the affiliate program (see [Affiliates](affiliates));
- read this handbook (Admin → Docs).

Only accounts whose `role` is `admin` or `viewer` can use it. A viewer sees everything an admin
sees and can't change anything, which suits a shared demo account. Everyone else is told
"Admins only".

## How it works

**Who is an admin.** The `user` table has a `role` column, `text`, default `'user'` (migration
`packages/db/drizzle/0003_admin-role.sql`). Better Auth exposes it on the session as
`session.user.role`, declared with `input: false` in `apps/server/src/modules/auth/auth.ts`, so
no sign-up or profile update can set it. You make the first admin in the database:

```sql
UPDATE "user" SET role = 'admin' WHERE email = 'owner@example.com';
```

After that, an admin can change other users' roles (User, Viewer or Admin) in Admin → Users.
`setRole` in `apps/server/src/modules/admin/service.ts` refuses a change to your own role with
409, so the last admin can't lock everyone out. The roles and the `opensAdmin` and `isReadOnly`
helpers are in `packages/contracts/src/admin.ts`.

**Read-only accounts.** `readOnlyAccounts(auth)` in `apps/server/src/middleware/read-only.ts`
runs on every `/api/*` write (anything but GET, HEAD and OPTIONS) that carries a cookie. If the
session's role is `viewer` it answers 403 with `readOnlyMessage` ("This account is read-only, so
it can look around but not change anything"), for the app's own routes and Better Auth's alike,
so a viewer can't rename themselves, change the password, delete the account or create an
organisation. Better Auth paths get `{ code: "READ_ONLY", message }` so its client shows the
message. A few writes that store nothing are let through: sign-in, sign-out, choosing the active
organisation, experiment assignment and goals (viewers count as admins there, so nothing is
recorded), and agent tool calls, which refuse write tools for viewers themselves. A demo account
for a public site:

```sql
UPDATE "user" SET role = 'viewer' WHERE email = 'demo@example.com';
```

Then set `DEMO_EMAIL` and `DEMO_PASSWORD` on the server, and the sign-in page shows that login
with a "Sign in to the demo" button. `GET /api/demo-account` (`modules/demo/routes.ts`, public)
returns `{ account: { email, password } | null }`; it answers null unless both are set and the
account's role is `viewer`, so pointing it at an admin, or promoting the demo account, shows
nothing. The form is in `apps/web/src/features/auth/forms.tsx`.

**The server check.** `requireAdmin(auth)` in `apps/server/src/middleware/admin.ts` reads the
Better Auth session. No session is 401 ("Sign in to continue"). A role other than `admin` or
`viewer` is 403 ("Only admins can open the admin panel"), and so is a viewer's write. Otherwise it
stores the session on the context
(`c.get("session")`). Each module registers it per path with `app.use(...)`:

| Module | Paths guarded |
| --- | --- |
| `modules/admin/routes.ts` | `/admin/overview`, `/admin/users`, `/admin/users/*`, `/admin/organisations`, `/admin/subscriptions` |
| `modules/pages/routes.ts` | `/admin/pages`, `/admin/pages/*` |
| `modules/experiments/routes.ts` | `/admin/experiments`, `/admin/experiments/*` |
| `modules/handbook/routes.ts` | `/admin/handbook`, `/admin/handbook.md`, `/admin/handbook/*` |
| `modules/affiliates/access.ts` | its own check: admin session (viewers read only), or `AFFILIATES_READ_TOKEN` for read-only reports |

All of these are mounted under `/api`: most in `apps/server/src/routes/index.ts`, the handbook
in `apps/server/src/app.ts`.

**The web check.** `AdminGate` in `apps/web/src/features/admin/shell.tsx` shows `AdminRefusal`
unless `opensAdmin(session.user.role)`. For a viewer the top bar's badge reads "Read-only" and a
line under it says changes won't save; the page editor opens, but saving is refused. The admin routes in `apps/web/src/app/router.tsx` also
run `requireSession`, which redirects a signed-out visitor to `/sign-in`. This only decides what
is shown. The server refuses every admin call from anyone else.

**Admin API routes** (`modules/admin`):

| Method and path | Returns |
| --- | --- |
| `GET /api/admin/overview` | `adminOverviewSchema`: counts of users, admins, new users in 30 days, organisations, active or trialing and past-due subscriptions, approved affiliates, pending applications, pages, published pages |
| `GET /api/admin/users` | `adminUserListSchema`, newest first, `q` matches name or email |
| `GET /api/admin/users/{userId}` | `adminUserDetailSchema`: memberships, active sessions, last seen |
| `PATCH /api/admin/users/{userId}` | body `{ role }`; 409 for your own role |
| `GET /api/admin/organisations` | `adminOrganisationListSchema`, `q` matches name or slug; plan from the entitling subscription, else the latest |
| `GET /api/admin/subscriptions` | `adminSubscriptionListSchema`, `q` matches organisation name, status or plan. Read only |

Lists take `adminListQuerySchema`: `q` (up to 200 characters), `page` (1 to 10,000, default 1)
and `pageSize` (1 to 100, default 50). Search uses `ilike` with LIKE wildcards escaped
(`contains()` in `service.ts`). Counts in subqueries are written as raw qualified SQL, because
Drizzle renders unqualified columns in single-table selects.

**The shell.** `AdminShell` draws a Framer-style top bar, a left panel of sections, and the
current page in an `<Outlet />`. The sections come from `adminSections` in `shell.tsx`. Each
has `to`, `label`, a Lucide `icon` and `count`, a key of `AdminOverview` shown as a badge (or
`null`). ⌥ plus the section's position (⌥1 Overview, ⌥2 Users, and so on) switches section. The
mode menu at the top left also switches section and sets the theme (stored in the Zustand
`ui-store`). The left panel hides below 810px.

**List pages.** Users, Organisations and Subscriptions share the parts in
`features/admin/list.tsx`:

- `ListToolbar`: title, total and a search box that updates the URL 250ms after typing stops;
- `Pager`: shown only when `total > pageSize`;
- `SelectableRow`: a table row selected by click, Enter or Space;
- `Inspector`: the right-hand panel for the selected row, an overlay below 1100px;
- `Fact` and `EmptyRow`.

Search, page and selected row live in the URL, validated by `adminListSearch` in
`features/admin/search.ts` (`q`, `page`, `selected`). `experimentListSearch` adds `status`, and
`affiliateAdminSearch` holds the affiliate tab, month, selected affiliate and group. Query options in
`features/admin/queries.ts` put the search in the query key and keep the previous page on screen
while the next loads (`placeholderData`). Pages are the exception: `GET /api/admin/pages`
returns every page, and `features/admin/pages.tsx` filters by `q` in the browser.

**Overview.** `features/admin/overview.tsx` shows People, Revenue and Content cards from
`/api/admin/overview`, each figure linking to its section. Its Experiments card reads
`GET /api/admin/experiments/dashboard`: running tests, tests flagged `winner` ("Ready to call")
and visitors in tests over the dashboard window.

**Full-window screens.** The page editor (`/admin/pages/$pageId/edit`) and the variant editor
(`/admin/experiments/$experimentId/variants/$variantId/edit`) sit outside the shell, each
wrapped in `AdminGate`.

## Where it lives

- `apps/server/src/middleware/admin.ts`: `requireAdmin`, the one role check.
- `apps/server/src/modules/admin/routes.ts`: admin routes, OpenAPI definitions, guarded paths.
- `apps/server/src/modules/admin/service.ts`: `createAdmin(db)`: overview, lists, user detail, `setRole`.
- `apps/server/src/routes/index.ts`: mounts every module under `/api`.
- `packages/contracts/src/admin.ts`: `userRoles`, `adminListQuerySchema` and every admin DTO.
- `packages/db/src/schema/auth.ts`: the `user` table with `role`.
- `packages/db/drizzle/0003_admin-role.sql`: the migration that adds `role`.
- `apps/web/src/app/router.tsx`: `adminRoute` and its children, lazy imports, `validateSearch`.
- `apps/web/src/features/admin/shell.tsx`: `adminSections`, `AdminShell`, `AdminGate`, `AdminRefusal`.
- `apps/web/src/features/admin/list.tsx`: toolbar, pager, rows, inspector.
- `apps/web/src/features/admin/search.ts`: URL search schemas.
- `apps/web/src/features/admin/queries.ts`: TanStack Query options and `adminKey`.
- `apps/web/src/features/admin/overview.tsx`, `users.tsx`, `organisations.tsx`, `subscriptions.tsx`, `pages.tsx`, `experiments.tsx`, `experiment.tsx`, `affiliates.tsx`: the screens.
- `packages/ui`: the primitives and Framer chrome (`TopBar`, `SidePanel`, `PanelSection`, `PanelRow`, `Table`).

## Change it

### Add an admin page

1. Add the response DTO to `packages/contracts/src/admin.ts` (it is exported through
   `packages/contracts/src/index.ts`). For a list, spread the `paged` fields and take
   `adminListQuerySchema` as the query.
2. Add the query to `createAdmin` in `apps/server/src/modules/admin/service.ts`. Use
   `contains()` for search and `offset()` for paging.
3. In `apps/server/src/modules/admin/routes.ts`, add `app.use("/admin/<name>", requireAdmin(auth))`
   (and `"/admin/<name>/*"` for nested paths) next to the others. Then add an
   `.openapi(createRoute({ ..., security: signedIn, responses: { 200: ..., ...adminErrors } }), handler)`.
   A path without its own `app.use` line is not protected.
4. Add query options to `apps/web/src/features/admin/queries.ts`, with a key starting with
   `adminKey` and the response parsed by your schema through `api()`.
5. Create `apps/web/src/features/admin/<name>.tsx` with a default export. Build lists from
   `ListToolbar`, `Pager`, `SelectableRow` and `Inspector`, and read the URL with
   `useSearch({ from: "/admin/<name>" })`.
6. In `apps/web/src/app/router.tsx`, add a `lazy(() => import("../features/admin/<name>"))`,
   a `createRoute({ getParentRoute: () => adminRoute, path: "<name>", component, validateSearch: (search) => adminListSearch.parse(search) })`,
   and add it to `adminRoute.addChildren([...])`.
7. Add an entry to `adminSections` in `apps/web/src/features/admin/shell.tsx`. Set `count` to a
   key of `AdminOverview`, or `null`. The ⌥ shortcuts follow the array order.
8. Add 401 and 403 checks for the new route to `apps/server/tests/integration/admin.test.ts`,
   and an e2e test with the API stubbed in `apps/web/tests/e2e/admin.spec.ts`.

### Add a column to a list

1. Add the field to the row schema in `packages/contracts/src/admin.ts`, for example
   `adminOrganisationSchema`.
2. Select it in the matching method in `apps/server/src/modules/admin/service.ts`. Correlated
   subqueries must use qualified names, like `"member"."organization_id" = "organization"."id"`.
3. Add a `<TableHead>` and `<TableCell>` in the page, for example
   `apps/web/src/features/admin/organisations.tsx`, and raise `EmptyRow columns`. Add
   `className="max-md:hidden"` if phones don't need it.
4. Add the field to the stubbed responses in `apps/web/tests/e2e/admin.spec.ts`. The web app
   parses every response with the schema, so a stub missing a required field fails.

### Add a filter to a list

1. Extend the query schema in `packages/contracts/src/admin.ts`, either `adminListQuerySchema`
   for every list or a new schema built with `.extend()` for one route.
2. Apply it to the `where` in `apps/server/src/modules/admin/service.ts`, and use the new
   schema in the route's `request.query`.
3. Add the parameter to the URL schema in `apps/web/src/features/admin/search.ts`, with
   `.optional().catch(undefined)`, the way `experimentListSearch` adds `status`.
4. Pass it through `listPath` and into the query key in `apps/web/src/features/admin/queries.ts`.
5. Set it from the page with `navigate({ search: (prev) => ({ ...prev, <param>, page: undefined }) })`.

## Rules

- Authorize every admin route on the server with `requireAdmin`. The web gate is never the
  protection.
- Never take `role` from a request. It is granted in the database or by another admin through
  `PATCH /api/admin/users/{userId}`.
- An admin can't change their own role.
- Subscriptions are read only. Stripe's webhook is the only writer of subscription state.
- Better Auth owns authentication. Don't read cookies or sessions by hand.
- Keep routes in `apps/server/src/modules`, DTOs in `packages/contracts`, schema and migrations
  in `packages/db`.
- Navigable state (search, page, selection, tabs) goes in the URL through `validateSearch`.
  Remote data goes through TanStack Query. Zustand holds UI preferences only.

## Check it

```sh
pnpm verify
TEST_DATABASE_URL=postgresql://... pnpm --filter @repo/server test
TEST_DATABASE_URL=postgresql://... pnpm --filter @repo/server exec tsx --test tests/integration/admin.test.ts
pnpm --filter @repo/web test:e2e tests/e2e/admin.spec.ts
```

- `apps/server/tests/integration/admin.test.ts` needs `TEST_DATABASE_URL` and is skipped
  without it. It covers 401 and 403 on admin routes, overview, search and paging limits, role
  changes (your own refused), organisation plan and members, and the page lifecycle.
- `apps/web/tests/e2e/admin.spec.ts` runs against a stubbed API on desktop and mobile. Stub
  `**/api/auth/get-session*` with a user whose `role` is `admin`. Admin pages that list pages
  (Pages, Experiments, the editors and on-page editing) need `/api/admin/pages` stubbed. The
  overview needs `/api/admin/overview` and `/api/admin/experiments/dashboard`.
- The suite fails on any console error or page error, so stub every call the page makes.
- `WEB_PORT=<port>` runs the e2e suite against a dev server on another port.
- By hand: sign in as an admin, open `/admin`, search users, select one and check the URL holds
  `selected=<id>`.
