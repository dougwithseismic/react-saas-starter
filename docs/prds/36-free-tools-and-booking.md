# PRD 36: Free tools and booking

## Goal

The content roadmap's strongest step before payment is a free tool: a page with inputs, an instant
result that lives in its URL (so nothing is stored and it can be shared), and a next step under it.
withseismic.com/roadmap is the shape. Add a tool scaffold to the starter, ship two real tools that
the starter's own buyers want, and a booking block that carries the page and the tool's result into
the booking notes.

## Locked decisions

- **Tools are code**, registered in `apps/web/src/features/tools/registry.ts`: slug, title,
  description, inputs (a zod schema read from and written to the URL search params), a pure
  `compute(inputs)`, a result view and a next step. One public route, `/tools` (index) and
  `/tools/<slug>`; `tools` joins `reservedPaths`.
- **Nothing is stored.** The result is a function of the URL. "Copy link" shares the exact result.
- **The two tools**: an A/B test sample-size and duration calculator (reuse the estimate from PRD 25)
  and a SaaS revenue calculator (price, visitors, conversion, churn → MRR over 12 months with a
  chart, using the `--chart-*` tokens).
- **Booking block** (`BookCall`): a Cal.com embed whose link is a block setting, passing the current
  page and any tool result as booking notes. Without a link set it renders a contact fallback.
- **Events**: `tool_used` (slug) and `booking_opened`, registered and usable as goals.
- **Head** through each route's `head` option, with WebApplication JSON-LD, so PRD 33 renders it.
- **Site template**: a "Tools" entry in the header menu and the index page.

## UX bar

Results update as you type with no submit button; inputs are sliders paired with number fields where
ranges matter; the result is the biggest thing on the page and explains itself in one sentence; the
URL updates without adding history entries; the next step is specific to the result.

## Implementation Notes

- Tools are data in `apps/web/src/features/tools/registry.ts`, with each tool's UI a view the
  route's loader fetches. Slugs, titles and descriptions live in `packages/contracts/src/tools.ts`
  so the server can list them in the sitemap and llms files (`toolsSource`).
  Search params go through `numberParam` (coerce, clamp, round, default on anything unreadable).
  Handbook: `docs/handbook/28-free-tools.md`.
- Tool pages are code routes, so they borrow the published header, footer and Book a call settings
  from `/api/pages?path=/contact` (one cached request) and render them with `Content` from
  `features/site/page.tsx`.
- `BookCall` frames the Cal.com booking page itself with `?notes=`. Cal's `/embed` URL renders
  invisible until Cal's embed script handshakes with the parent, which would mean a third-party
  script on the page.
- Server rendered with PRD 33: components use `lazyRouteComponent`, heads come from
  `routeHead(headFor(...))` with an absolute canonical, and the route keeps only the search keys
  the address has, because TanStack redirects a server render whose validated search differs from
  its address (writing defaults in made `/tools/<slug>` render empty).
- Live 2026-11-28 at 0a9a5ac (PR 6). In production, `/tools`, `/tools/ab-test-sample-size` and
  `/tools/saas-revenue-calculator` answer 200 as server-rendered HTML with their titles and JSON-LD
  in 0.17–0.47s. Their share cards draw, and the sitemap and llms.txt list all three. In a
  browser, editing the price updates the result and the address (`?price=199`), and in-app
  navigation from the index works with no console errors. The Book a call block falls back to
  email until a Cal.com link is set on the contact page.
