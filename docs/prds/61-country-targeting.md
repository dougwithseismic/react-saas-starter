# PRD 61: Country targeting for variants and bandits

## Goal

Rivals target by country (Framer, Webflow Optimize, GrowthBook). We segment by device and source
only (PRD 44/49/53). Add country, read on the server, so pricing copy, currency hints and bandit
contexts can differ by market.

## Locked decisions

- Country comes from a trusted proxy header named in settings (e.g. `cf-ipcountry`,
  `x-vercel-ip-country`, or Railway's edge if it provides one). There's no IP database and no
  third-party call. Without the header, country is unknown and nothing changes.
- Country joins device and source in: results breakdowns (PRD 44), "show a variant to an
  audience" (PRD 49), and bandit contexts (PRD 53).
- Stored as an ISO 3166 alpha-2 code on the assignment row (migration if needed).
- Setup explains how to enable it per host.

## Acceptance criteria

- WHEN the configured header is present THEN assignments SHALL record the visitor's country and
  results SHALL break down by it.
- WHEN an admin shows a variant to a country THEN visitors from it SHALL get that variant without
  a test.

## Implementation Notes

- **Setting.** `site_settings.country_header` (migration 0032), `GET`/`PUT /api/admin/site/country`,
  audited as `site.country_updated`. The server reads it through the 10-second site settings
  cache, so a change takes up to 10 seconds per replica. Names are lowercased and must look like
  a header name. The response checks the admin's own request (`yours`), so the card says whether
  the header arrives and offers a known host's header it sees.
- **Normalising.** `normaliseCountry` keeps only the 249 ISO 3166-1 alpha-2 codes plus `XK`
  (Kosovo, which Cloudflare sends). `XX`, `T1`, `EU`, `AP`, `ZZ` and malformed values are null.
  Read on assign and personalise only; the server render sends no visitor headers.
- **Storage.** `experiment_assignments.country`, nullable, set on the first assignment like
  device and source. Older rows stay null (Not recorded).
- **Breakdown.** `groupCountries` keeps the largest 8 countries with at least 2% of visitors and
  adds the rest up per variant as `other`, before the statistics run, so a test seen in many
  countries doesn't run 250 Monte Carlo groups. A lone small country keeps its row.
- **Rules.** Any ISO code is a page-rule audience (`isPageRuleAudience`), picked in
  `ShowToCountry` under the Country view, not only from readable groups: small markets rarely
  reach 100 visitors per arm. The agent tool `show_variant_to_audience` accepts country through
  `pageRuleCreateSchema`, but its description still mentions only device and source.
- **Bandits.** `context: "country"` learns per real country (not per Other); visitors without a
  country learn from the whole test.
- **Railway** (checked 2026-11-29): its edge adds `X-Railway-Edge`, `X-Real-IP` and
  `X-Forwarded-For`, no country. A feature request for one has been under review since March
  2026. Setup and the handbook say to proxy through Cloudflare and use `cf-ipcountry`.
- **Demo.** The sample test's rows get deterministic countries, so a re-seeded demo shows the
  Country view; an already-seeded demo doesn't until it is re-seeded.

**Live 2026-11-29** (d201623, PR #41; server and web deployed, migration 0032 ran pre-deploy).
- Review before merge: no blocking bugs. Fixed: browser-set headers (cookie, user-agent,
  accept-*, x-forwarded-*, sec-*, …) are refused as the country header; shares for the 2% cut
  count only known-country visitors; no verdict for Other countries; the card and handbook say
  to keep the `*.up.railway.app` origin private behind Cloudflare. The migration was regenerated
  after PRD 59's 0031 (journal idx 32, snapshot chained to 0031). The `show_variant_to_audience`
  description now mentions country.
- Production check (demo, read-only): `GET /api/admin/site/country` → header empty, no known
  host header on the request (Railway sends none); `PUT` → 403 for the demo viewer; Site
  settings shows the Countries card with the host buttons; Setup lists Country targeting; the
  sample test's Country breakdown returns one group, Not recorded (no header set).
- Open: production has no country header (Railway). It needs Cloudflare in front plus the header
  named in Site settings, which is the user's call. The demo sample gets countries only when it's re-seeded.

