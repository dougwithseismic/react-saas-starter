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

_Filled in after shipping._
