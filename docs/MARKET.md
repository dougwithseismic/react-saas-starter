# Market

First written 2026-11-28; refreshed with live research 2026-11-29 (sources at the end).

## What buyers use today

- **SaaS starter kits:** ShipFast, Supastarter, Makerkit, Bullet Train, SaaS Pegasus, Gravity,
  and open-source boilerplates (create-t3-app, Next.js SaaS templates). Most give auth, billing
  and a landing page; few give an admin panel, fewer an affiliate program, almost none an
  in-place page editor. In the last four months Pegasus shipped its own MCP server with tools
  shared between MCP and in-app agents, Makerkit shipped TanStack Start, Expo and Cloudflare
  kits, and Supastarter localised its Stripe checkout.
- **For the marketing site:** a separate Framer or Webflow site, or a headless CMS, with the
  product on another origin. Framer's agent now builds funnels and A/B tests and adds
  country-based triggers; Webflow added AI translation to every Localization plan.
- **For CRO testing:** GrowthBook, PostHog, Statsig (now under Amplitude), Optimizely, and VWO
  plus AB Tasty (merged as Wingify in September). Script-tag tools flash the control and slow the
  page; product-analytics tools need a developer to wire each variant in code.

## Table stakes

Auth with organisations, Stripe billing with webhooks, transactional email, a landing page,
typed end to end, one-click deploy, docs. Newly expected in 2026:
- an MCP server or agent that can run experiments and edit pages, with a human approval step
  (GrowthBook 5.2, VWO's MCP, Framer's agent, Pegasus);
- AI-written variants (GrowthBook's AI visual editor, VWO Copilot, Framer, Webflow);
- localisation of the site and checkout, with AI translation;
- contextual bandits and personalisation by device, source or country (GrowthBook 5.1, Webflow
  Optimize, Framer).

## Our wedge

One codebase where the marketing site, the product and the growth tooling share data:
- pages edited in place in a Framer-style editor and published without a deploy;
- A/B and bandit tests built in that same editor, assigned on the server before render (no
  flicker), counting real sign-ups and first payments, not just clicks;
- an affiliate program paid from real invoices;
- one tool registry served to browser agents (WebMCP) and remote agents (MCP), so an agent can
  run the growth loop that rivals sell as separate products.

Rivals reward tests on events; we own the billing data, so tests and bandits can optimise for
revenue. No starter covers the marketing site from its agent tools.

## What it takes to switch

Clone, set a handful of environment variables, deploy (Railway template). The site template's
pages are data, so a buyer replaces copy and images in the editor rather than in code.

## Gaps against the 2026 bar (planned as PRDs 51–56)

1. Agent writes without a human approval step, and no agent tools to draft a test or a rule.
2. No AI variant writing in the editor.
3. Bandits reward conversions, not revenue, and pick one arm for everyone.
4. One language only: no per-language paths, hreflang or checkout locale.
5. No integration or use-case pages; no self-serve product tour.
6. Seats exist only as plan limits (no Stripe seat quantity or meters); no SSO. Parked: B2B
   buyers check for it, but it is a billing change that needs Stripe keys live first.

## Next gaps (planned as PRDs 58–62, 2026-11-29)

1. Agents can test and translate copy but not simply edit it, or write answers and articles; no
   rival starter lets an agent work across the marketing site, so this deepens the wedge.
2. Answers, docs and comparisons are one language only (PRD 54's limit).
3. Targeting by device and source, not country (Framer, Webflow Optimize and GrowthBook target
   by country).
4. Refunds don't take revenue back out of revenue bandits (PRD 53's limit).

## Next gaps (planned as PRDs 63–67, 2026-11-29)

1. Seats are plan limits only and there's no SSO: B2B buyers check for both (gap 6, unparked;
   built against Stripe fixtures so it works once keys are set).
2. Agents can run tests but nothing tells them what to test next; we hold the funnel, revenue
   and test history, so the server can rank opportunities and the agent drafts the test.
3. Switching still means rebuilding the old site by hand; the buyer's agent can import it into
   our blocks as drafts.
4. No outbound webhooks for Zapier, Make or the buyer's own systems (growth tools all have them).

## Next gaps (planned as PRDs 68–72, 2026-11-29)

1. The Team plan lists an audit log, but only platform admins have one; B2B buyers check for a
   workspace audit log.
2. "No flicker" has no real-user numbers behind it; rivals (Optimizely, VWO) report speed impact
   per variant. Core Web Vitals per page and variant back the claim and catch regressions.
3. Usage-based pricing (Stripe meters) is how AI and API products bill; starters leave it to the
   buyer.
4. Data export (GDPR portability, "can we leave?") and a public status page are trust checks
   buyers make before signing.

## Framer parity (planned as PRDs 73–83, 2026-11-29)

The user, 2026-11-29: get feature parity with Framer, "a load better", with form builders and
webhooks for forms and "a really smooth, fucking amazing UX for everything". Framer's editor was
measured in the user's (archived) WithSeismic.com project; recon in `docs/parity/framer/recon/`.
Framer has Canvas, CMS, Localization, Analytics and Settings modes, an agent with MCP, Branches,
Automations and Connectors (Nov 2026).

| Area | Framer | Us before this wave | Plan |
| --- | --- | --- | --- |
| Forms | inputs sent to email, Google Sheets or a signed webhook; paid UTM capture; no multi-step, logic, uploads or inbox | three fixed forms | 73 builder + inbox + results, 74 destinations, 75B uploads |
| CMS | collections, typed fields, `/:slug` pages, lists, CMS agent, MCP import | answers library only | 76 |
| Assets | uploads, components, colour/text/link styles, fonts, code files | bundled images, fixed presets | 75 media, 77 styles, 78 components |
| Canvas | breakpoints, stacks, effects, overlays, slideshows, embeds | breakpoints (primitives), motion presets | 77 editor speed, 79 interactions/overlays/embeds |
| Settings | code, redirects, headers, firewall, files, versions, page metadata with CMS variables, site search | SEO, sitemap, auto redirects | 80 settings, 81 versions/previews |
| Automations | weekly report, form → Slack, publish → Slack, site audit | Slack alerts (PRD 48) | 74 (form → Slack), 82 |
| Collaboration | multiplayer, comments, roles | 409 on conflicting saves | 83 |
| Convert | A/B tests, funnels, triggers | stronger: server-side tests on revenue | keep; forms become goals (73) and overlays get triggers (79) |

**Where we beat Framer here**: forms with multi-step, rules, uploads and an inbox, free campaign
and first-touch capture, and submissions as experiment goals; CMS items and forms in the same
database as sign-ups and revenue; everything in the buyer's own codebase with agent tools.

## Sources (read 2026-11-29)

- GrowthBook releases: https://www.growthbook.io/blog
- PostHog changelog: https://posthog.com/changelog/2026
- Statsig and Amplitude: https://statsig.com/blog/statsig-amplitude-phase-1
- Wingify launch: https://www.cmswire.com/the-wire/ab-tasty-and-vwo-unite-under-wingify-launching-a-unified-platform-new-brand-identity-and-a-w/
- Framer updates: https://www.framer.com/updates
- Framer form webhooks: https://www.framer.com/help/articles/framer-form-webhook-setup/
- Framer forms overview: https://www.framer.com/help/articles/how-can-i-add-a-contact-form-to-my-framer-website/
- Native form limits (vendor claims): https://tally.so/help/file-upload-forms-in-framer, https://forminit.com/blog/framer-multi-step-form-file-upload/
- Webflow AI translation: https://webflow.com/updates/ai-translation-that-handles-formatted-content-naturally
- SaaS Pegasus release notes: https://docs.saaspegasus.com/release-notes
- Makerkit blog: https://makerkit.dev/blog
- Supastarter changelog: https://supastarter.dev/changelog
