---
title: Short links and QR codes
summary: Admin → Links (PRD 148, part A) makes /go/<key> links that send people to a page of the site or an https:// address that can change while the printed QR code stays the same; history with restore, scheduled swaps, expiry with a fallback; clicks and scans recorded in the background with daily counts, unique visitors, referrers, countries and devices; sign-ups, subscriptions and orders within 30 days credited to the last link followed, net of refunds; QR codes in SVG, PNG and print-sheet PDF, checked to scan; a daily health check with an alert and a line in the weekly report; Analytics → Links.
area: Product
order: 52
---

## What it does

A short link is `/go/<key>` on the site's own domain. It sends people on to a page of the site
or any `https://` address, and where it goes can change at any time: the link and its QR code,
once printed, never do. Admins make and change links in **Admin → Links** (Growth); viewers,
including the demo account, read everything and change nothing.

- **Destination, tags and UTM.** A destination is a site path or an `https://` address. A site
  page gets the admin's UTM tags plus defaults for the empty ones (`utm_source` `link` or `qr`,
  `utm_medium` `short-link` or `qr`, `utm_campaign` the key), so first-party analytics attribute
  the visit; an address elsewhere gets only the admin's. The editor shows the final address
  (`linkFinalUrl`, shared with the server).
- **History and swaps.** Every change of destination is a row in `short_link_changes`
  (`created`, `edit`, `restore`, `schedule`) and can be restored. A swap is a destination for a
  time; the server's minute tick applies due swaps.
- **Expiry.** A date, a number of clicks and scans, or both. An expired link goes to its
  fallback, or `/`.
- **Archive, never delete.** An archived link leaves the list and keeps redirecting.
- **The key locks after first use.** Once a link has a click or scan, its key can't change
  (409). Keys are unique across short links and affiliates' `/r/` links and codes, checked
  both ways.
- **Stats.** 7 days, 30 days, 12 months or all time: clicks and scans per day or month,
  unique visitors, top referrers, countries, devices, systems and browsers, and conversions.
- **Attribution.** A sign-up, a subscription invoice or a store order (products, courses and
  tickets) counts for the link the same visitor or account followed last, within 30 days
  before it. Revenue is invoices net of refunds (store-order invoices left out, as the order
  counts) plus orders' totals less their refunds.
- **QR codes.** SVG, PNG at 512, 1024 or 2048 px, and a one-page PDF on A6, A5 or A4 at
  300 dpi. Ink is the site's neutral colour unless the admin picks one that contrasts; dots,
  eyes, a mark in the middle (the app icon, else the favicon, or a library image) with high
  error correction, and a frame with a call to action. A design that fails the contrast check
  or doesn't decode is refused (422) with the reason.
- **Health.** Once a day every live link's destination is checked. A broken one is flagged in
  the list and on its page, raises the `link.broken` alert when it newly breaks, and is listed
  in the weekly report.

## How it works

### The redirect

`GET /go/{key}` (`routes.ts`) resolves the link (`service.resolve`), works out the target
(`redirect.ts`: `locationFor` picks the destination or the fallback, with `isExpired` and the
tags from `linkVisitTags` in contracts) and answers 302 with `Cache-Control: no-store`. An unknown key is
a 404 page with `noindex`. Recording happens after the response, in the background:

1. Bots and link previews (`isBot` from the affiliates module) are sent on and not recorded.
2. A signed-in admin, or an impersonated session, isn't recorded. The session is only looked
   up when the request carries Better Auth's session cookie.
3. A `?qr` on the address makes it a scan; otherwise a click.
4. The visitor (`visitorKey`) is the analytics cookie's `visitor_id` when there is one, else a
   hash of the IP and user agent salted with the day, so untracked visitors count once a day
   with no cookie.
5. The row goes into `short_link_clicks` (referrer host from analytics' `referrerHost`, country from the proxy header,
   device, system, browser) and `short_link_days` is upserted with the day's counts, unique
   clicks and scans included; `short_links.total` is incremented for expiry by count.

Caddy (`deploy/Caddyfile`) and the Vite dev server proxy `/go/*` to the API; `/go` is in
`reservedPaths` and `backendPath` in `packages/contracts/src/site.ts`, so no site page can take
it.

### Stats and attribution

`stats.ts` reads `short_link_days` for the series and totals and `short_link_clicks` for
uniques and the top lists. `conversionsByLink` joins first touches (sign-ups), paid invoices
and store orders to the nearest click or scan before each, by visitor or account, within 30
days, and sums them per currency (`MoneyTotals`). The latest click is read twice, once by
visitor and once by account, so each lookup uses its own index. The list's 30-day numbers
(`countsByLink`) and Analytics → Links (`linksReport`) use the same queries; the list and a
link's stats pass their link ids, so only those links' days and visitors are read.

### QR codes

`qr.ts` encodes with `qr` (`ecc: "high"` when there's a mark, a one-module border), draws the
modules and eyes as SVG paths, lays out the frame's text with satori, renders PNG with resvg,
reads the code back with `qr/decode.js` (`scanProblems`) and writes the PDF by hand (Flate,
300 dpi). `codes.ts` (`createQrCodes`) puts it together with the site's brand
(`siteQrBrand`: ink from the published site styles, mark from site settings, images from the
media library). The preview route draws an unsaved design; the file routes draw the saved one.

### Jobs

`health.ts` exports `createLinkJobs(db, links, deps)`, ticked every minute from
`apps/server/src/index.ts`: due swaps first, then once a day (claimed in `job_runs` as
`links.daily`, so one server runs it) `checkLinkHealth`. A site path must be published, an app
screen or a redirect; an address elsewhere goes through the site audit's probe
(`automations/links.ts`: public addresses only, no redirects followed), broken on 404, 410, 5xx
or no answer. Results land on the link (`health_state`, `health_status`, `health_reason`,
`health_checked_at`). The weekly report (`automations/report.ts`) adds `brokenLinks`.

### Admin screens

`features/links/list.tsx` is the list (search, tag and archived in the URL, a table or a grid
of QR codes) with the New link dialog. `link.tsx` is the editor: a draft compared field by
field with the saved link, saved with ⌘S as one PATCH; swaps, restores and archiving are their
own calls and apply at once. `qr-designer.tsx` previews through
`/api/admin/links/qr-preview` with the draft debounced. `stats.tsx` is the stats page
(`range` in the URL). `features/admin/links-report.tsx` is Analytics → Links (`view=links`).

## Where it lives

| Path | What it holds |
| --- | --- |
| `packages/db/src/schema/links.ts` | `short_links`, `short_link_changes`, `short_link_swaps`, `short_link_clicks`, `short_link_days`. |
| `packages/db/drizzle/0158_short-links.sql` | The migration. |
| `packages/contracts/src/links.ts` | DTOs, limits, keys, UTM, QR design and its checks, stat ranges, `linkVisitTags`, `linkFinalUrl`. |
| `apps/server/src/modules/links/service.ts` | Create, update, restore, swaps, list, detail, resolve, record a visit. |
| `apps/server/src/modules/links/redirect.ts` | Pure: where a visit goes, expiry, the visitor key, scan or click, referrer host, stored UTM. |
| `apps/server/src/modules/links/stats.ts` | Series, uniques, top lists, conversions, Analytics → Links. |
| `apps/server/src/modules/links/qr.ts` | Drawing, contrast and read-back checks, PNG, the PDF sheet. |
| `apps/server/src/modules/links/codes.ts` | QR codes with the site's brand; `siteQrBrand`. |
| `apps/server/src/modules/links/health.ts` | The minute tick: swaps, and the daily health check. |
| `apps/server/src/modules/links/routes.ts` | `/go/{key}` and `/api/admin/links/**`, `/api/admin/analytics/links`. |
| `apps/server/src/modules/affiliates/links.ts` | `keyTaken` also reads `short_links`. |
| `apps/server/src/modules/automations/report.ts` | Broken links in the weekly report. |
| `packages/contracts/src/alerts.ts` | The `link.broken` alert. |
| `apps/web/src/features/links/` | List, editor, destination picker, QR designer, stats, queries. |
| `apps/web/src/features/admin/links-report.tsx` | Analytics → Links. |
| `apps/server/tests/unit/short-links.test.ts`, `apps/server/tests/integration/short-links.test.ts` | Pure rules, QR decoding, the redirect, attribution, swaps, health. |

## Change it

### Add a destination kind

1. Add it to `linkDestinationKinds` and its label in `packages/contracts/src/links.ts`.
2. Map the SEO source that lists its pages to the kind in `kindOfSource` (`service.ts`);
   `destinations` reads every source.
3. The picker groups by kind, so nothing else changes in the web app.

### Credit another kind of conversion

1. Add a `union all` to the conversions CTE in `stats.ts` with `kind`, the subject, the
   visitor and account ids, the time, currency and amount.
2. Add the count to `linkConversionsSchema` and show it in `stats.tsx` and `links-report.tsx`.
3. Cover it in `tests/integration/short-links.test.ts`.

### Add a QR style

1. Add the id and label to `qrDotStyles` or `qrEyeStyles` in contracts.
2. Draw it in `qr.ts` and keep the read-back test passing for it.

## Rules

- Never delete a link: archive it. Codes in print must keep working.
- Never let a used key change. The server refuses it; keep it that way.
- Keys share a namespace with affiliates. Check both tables when either side makes a key.
- Record visits after the response, never before it: the redirect must not wait on the
  database.
- Don't count bots, link previews, admins or impersonations.
- Downloads draw the saved design. Only the preview draws a draft.
- Viewers read; only admins write. The demo account is a viewer.
- Part B (Share button, link previews, device targeting, rotation, bulk, agent tools) and part
  C (a short domain, affiliates on this system, imports) build on these tables: keep the
  redirect in `routes.ts` and the target in `redirect.ts` so they can extend them.

## Check it

```bash
cd apps/server && DATABASE_URL=$TEST_DATABASE_URL TEST_DATABASE_URL=$TEST_DATABASE_URL BETTER_AUTH_SECRET=$(openssl rand -hex 32) pnpm -s tsx --test tests/unit/short-links.test.ts tests/integration/short-links.test.ts
```

```bash
cd apps/web && pnpm exec playwright test tests/e2e/links.spec.ts
```

Then open Admin → Links, make a link to `/pricing`, open `/go/<key>` in a private window and
see the click in its stats; add `?qr` and see a scan.
