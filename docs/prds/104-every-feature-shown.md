# PRD 104: Every feature shown — a page, a menu entry and a demo for each

## Goal

The user, 2026-12-01: "remember to pick up the video work too (demo videos of all the features +
get all the features onto the homepage, menu, and give them their own page (demos for all
including store etc and we need to see the basket and inline stripe checkout (even if not
configured)". And: "If it has a page, it needs a video."

PRD 89 built the recording harness and the Video block. PRD 91 built the feature catalogue,
`/features` and empty clip slots. Both left their clip parts for the end of the run. This PRD
brings that work forward. It runs now, beside the creator wave, so a visitor can see every live
feature working today, and each new feature arrives with its own page, menu entry and clip.

Three outcomes:
- every feature has a page;
- every feature can be reached from the menu and the home page;
- every feature has a demo you can watch.

That includes the store, where the demo must show the basket and the inline Stripe checkout even
on a site where Stripe isn't connected yet.

## Locked decisions

### One catalogue drives everything

- `packages/contracts/src/feature-catalogue.ts` (PRD 91) stays the single source. Every live
  feature is in it, including those added since PRD 91:
  - members-only content and paywalls (94);
  - the overlay starter library (95);
  - the glossary (96);
  - rich text (97);
  - the store and its checkout (93);
  - and each creator-wave feature as it ships (courses, newsletter, members' home, community,
    product feeds).
- Groups follow how the site sells: Build, Grow, **Sell** (store, checkout, paywalls, feeds),
  **Teach and community** (courses, newsletter, members' home, community) once those ship, and
  Run. A group appears only when it has a live feature.
- A coverage test fails `pnpm verify` when a catalogue feature lacks any of:
  - a feature page;
  - a docs page;
  - a clip recipe;
  - (once published) a clip.

  It names what's missing. A feature still building is marked `status: "building"`. It's left
  out of the menu and home until it ships, and the test skips its clip until then.

### A page per feature

- `/features/<slug>` for every catalogue feature, server-rendered in the site's styles. It's a
  template system page fed by the catalogue, so a new feature gets its page without hand-building
  one, and the copy can still be edited in the editor. Each page has:
  - a hero with the feature's promise and its clip (poster first, captions, loaded as it nears
    the viewport);
  - what it does, in three to five plain points;
  - how it works, as short steps with stills or a second clip where one helps;
  - "Try it", with a link into the live demo (the read-only demo account) where one exists;
  - related features, and its docs link;
  - one call to action.
- `/features` stays the overview: every group, every feature as a card linking to its page.
- Pages carry `VideoObject` data for their clip, and appear in the sitemap and llms files.
- No invented proof. Numbers on these pages come from the product or are left out.

### The menu and the home page

- **Header:** a **Features** menu built from the catalogue.
  - On desktop, a panel with the groups as columns. Each feature shows its name and a short
    line, plus "All features" and "Watch the demos" links.
  - On phones, the same groups as an accordion in the nav drawer, with 44px targets and nothing
    overflowing at 360px.
  - Keyboard and screen reader friendly (a disclosure pattern, Escape closes, focus returns).
- **Home:** the feature bands list every live feature in each group, each linking to its page,
  with that group's clips shown as it scrolls into view. A newly shipped feature appears with no
  hand edit, through the catalogue and the site patch.
- Template points move, so production gets the change through the site patch (dry run, then
  apply). Pages a person has edited are drafted, not replaced, as in PRD 91.

### Demos for everything

- **Recipes.** Every live feature gets a recipe in `apps/web/tests/demos/recipes.ts` and a
  published clip (PRD 89's `demos:record` and `demos:publish`). Clips are 10–25 seconds, captioned,
  recorded on the clean host against the seeded local stack, and re-recordable with one command.
- **Where clips show.** `/demos` lists every clip by group, with a filter and a lightbox player,
  and each clip links to its feature page. The clip shows on:
  - its feature page;
  - its docs page (`::video`);
  - the home band;
  - `/features`.
- **New features.** Each later PRD (99–103 and on) ships its catalogue entry, feature page, docs
  page and clip recipe in its own PR. The clip is published straight after it deploys. This joins
  the definition of done in `docs/DECISIONS.md`.

### The store demo: basket and inline checkout, even when Stripe isn't connected

- The store demo walks through:
  1. browse the shop;
  2. open Fit for Business (PRD 98);
  3. pick an edition and a variant;
  4. add to the basket;
  5. the basket drawer, with quantity, subtotal and the free-shipping or discount line where
     real;
  6. the inline checkout (PRD 93B).
- **Checkout preview when Stripe isn't configured.** With no Stripe publishable key, the basket
  works in full, and the inline checkout opens in its real layout:
  - the order summary;
  - contact and delivery fields;
  - in place of Stripe's Payment Element, a faithful, disabled card form (card number, expiry,
    CVC, country).

  A clear label reads "Preview: payments aren't connected yet". Pay is disabled and reads
  "Preview only". Nothing creates an order, a payment intent or a customer. Admins also see
  "Connect Stripe" with the exact settings to set. Visitors on a site in this state can see
  everything but can't pay.
- With Stripe connected, the same flow uses the real Payment Element. Tests never call Stripe:
  the recipe and e2e use the preview, and the Stripe path is covered by PRD 93B's fixtures.
- **How it builds on PRD 93B.** Today, with checkout off, `checkout.info()` returns
  `enabled: false` and `publishableKey: null`, and the create-session route answers 503. The
  product page's Add to cart and Buy now render nothing, so the basket can't be reached. The
  preview:
  - is driven on the client from `info.enabled === false`;
  - renders Add to cart, the basket drawer and the checkout layout;
  - never calls the create-session route, whose 503 stays as the server's guard.
- **Who sees the preview** (the user, 2026-12-01: "Everyone"):
  - Everyone does, on any store without Stripe keys: visitors and admins, real products or
    samples.
  - The label stays on every view, and nothing can be paid for or ordered.
  - Admins also see "Connect Stripe" with the settings to set.
  - An owner who'd rather hide checkout until payments work can turn off "Show a checkout preview
    while payments are off" in store settings. It's on by default.
- The demo site (starter.withseismic.com) shows the preview until the user sets the Stripe
  keys. The recorded clip keeps the preview label, because it's honest.

### The main video

PRD 89 part C (one main demo video, on the home page, `/demos` and the tour) stays at the end of
the run, so it covers the creator wave. A first cut from the clips may go out sooner and be
re-rendered at the end. Closed 2026-12-06: the user kept the montage as the main video.

## Acceptance criteria

- WHEN a visitor opens `/features/<slug>` for any live catalogue feature THEN it SHALL render on
  the server in the site's styles, with the feature's clip (poster, captions, lazy), its points,
  how it works, related features and a docs link.
- WHEN a visitor opens the Features menu on desktop or on a 390px phone THEN every live feature
  SHALL be listed under its group and link to its page. Keyboard use SHALL work, AND nothing SHALL
  overflow.
- WHEN a visitor opens the home page THEN every live feature SHALL appear in its group with a link
  to its page.
- WHEN a visitor opens `/demos` THEN every live feature SHALL have a published clip.
- WHEN a feature is in the catalogue without a page, docs page or clip recipe THEN `pnpm verify`
  SHALL fail and name what's missing.
- WHEN Stripe isn't configured AND a visitor adds a product and opens checkout THEN the basket and
  the inline checkout SHALL render in full, with the preview label and a disabled card form, AND
  no order, payment intent or customer SHALL be created.
- WHEN `pnpm demos:record store` runs THEN the clip SHALL show the shop, a product, the basket and
  the inline checkout.
- WHEN the site patch runs in production THEN edited pages SHALL be drafted, not replaced, AND it
  SHALL report what it left.

## Parts

- **Part A: pages, menu, home, and clips for what's live.** Now, beside the creator wave:
  - catalogue completeness, including the Sell group and the `building` status;
  - `/features/<slug>` for every feature;
  - the Features menu, on desktop and phones;
  - home bands covering every live feature;
  - the coverage test made strict;
  - recipes and published clips for every live feature except the store checkout;
  - `/demos`;
  - clips on docs pages and in the home bands (PRD 89B and 91B);
  - the site patch;
  - docs and changelog.
- **Part B: the store demo.** After PRD 93 part B is live:
  - the checkout preview when Stripe isn't configured;
  - the store recipe through the basket and inline checkout;
  - its clip published;
  - the store's feature page complete.
- **Ongoing:** each creator-wave PRD ships its catalogue entry, page, docs and recipe, and its clip
  is published straight after deploy.
- **Part C:** the main video (PRD 89C) at the end of the run. Closed 2026-12-06: the montage
  is the main video (the user's call: "Keep the montage").

## Implementation Notes

### Part A (branch `autopilot/104a-feature-pages`, 2026-12-02)

**What shipped**

- **Catalogue.** `packages/contracts/src/feature-catalogue.ts` lists 43 live features in five
  groups: Build (16), Grow (10), Sell (3: the store, product feeds, members-only content), Teach
  and community (2: courses, the newsletter) and Run (12). Each entry gained a `short` line for
  the menu, three `steps`, a `tryIt` link (a page here, or a screen in the read-only demo
  account), three `related` keys, an optional `slug` (sign-in keeps `/features/authentication`)
  and `status: "building"`. `liveFeatures` and `liveGroups` drop building entries and empty
  groups.
- **A page per feature.** `featurePage()` in `site-template/features.ts` makes
  `/features/<slug>` from the entry: `FeatureHero` (crumbs, name, pitch, the clip, Try it or How
  it works, the docs link), `FeaturePoints`, `DemoSteps` (how it works, with Try it),
  `SolutionCards` (the related features) and `LetsTalk`. They're template pages, so they're
  server-rendered, editable and listed in the sitemap and llms files. The nine hand-written pages
  at the same addresses (authentication, organisations, billing, affiliates, admin panel, page
  editor, newsletter, hooks, product feeds) are now made the same way.
- **The Features menu.** The site header's Nav has `features: true`, and `FeaturesMenuContent`
  (`site/blocks/nav.tsx`) renders the groups from the catalogue at render time. On desktop the
  groups are columns with "All features" and "Watch the demos"; in the phone drawer each group
  folds, with 44px rows. It's a disclosure: Escape closes it and puts focus back on its button
  (or the burger on a phone).
- **Home and /features.** A `FeatureBand` per live group, each feature linking to its page;
  `/features` has `FeatureSections` for the same groups. A link to a card
  (`/features#webhooks`) lands below the header again once the web fonts are in, because the
  reflow they cause could leave the card under the header in Safari.
- **/demos.** The `DemoLibrary` block: every live feature's clip by group, filter chips kept in
  `?group=`, a dialog player with sound, and a link to each feature's page. Until clips are
  published it says they're on their way.
- **Search engines.** `pageVideos` (`seo.ts`) describes the clip of a `FeatureHero`,
  `FeatureClip` or Video block, and each clip on `/demos`, as `VideoObject`. The home bands and
  `/features` preview many clips and don't count.
- **Clips.** Recipes are in `apps/web/tests/demos/recipes/`, a file per group plus the montage
  and the sample course's lessons. Every live feature has a written recipe, 10–25 seconds with
  captions paced at about 20 characters a second. All of them were recorded locally from the
  rebased branch, the store's with part B's `storeRecipe` (17.4 s). Part B published the store's
  clip; the others aren't published.
- **Docs.** `docs/public/24-courses.md` is new; the store's page gained the sample products,
  adding a product, options, categories and settings. Every live feature's docs page has its
  `::video` line.
- **Coverage.** `apps/web/tests/feature-catalogue.test.ts` fails `pnpm verify` and names what a
  live feature lacks: its page, its clip on that page, a docs page, its clip there or a written
  recipe. A `building` entry is asked for none of it. It also checks each clip in
  `demos/published.json` is a live feature's (or the montage's), under its docs page, and that a
  feature's runs 10–25 seconds. Added to the definition of done in `docs/DECISIONS.md`.
- **Site patch.** On a copy seeded like production (main's template at point 37, then a person's
  edits), the dry run adds the 34 new feature pages and `/demos`, replaces the header, the footer,
  `/pricing`, `/customers/this-site` and the unedited old feature pages, drafts the new Sell and
  Teach and community sections into an edited `/features`, and leaves the home page (unpublished
  changes) and an edited `/features/billing`, saying why. `--apply` wrote exactly that, and a
  second run found nothing to do.

**Decisions**

- The menu isn't stored in the header's content: it's rendered from the catalogue, so a feature
  that ships joins it without a site patch, and an owner's header edits never fight the list.
- Product feeds sit in Sell beside the store, as the locked decision says; PRD 103 had put them
  in Grow before Sell existed.
- An old feature page a person edited is left as it is and reported, since the new page shares
  none of its sections. `--replace features/<slug>` brings the new one in over the edits.
- Steps are text only. "Stills or a second clip where one helps" isn't done.
- The coverage test doesn't ask a live feature for a published clip. A clip is published after its
  feature deploys, so the merge that ships a feature can't have one. The first version asked for
  every feature's clip once any was published, and part B publishing the store's failed the other
  42. Until a clip is published, the places that play it show nothing.
- `seo.ts` doesn't import the catalogue: the catalogue imports the app's events, which import
  the store's schemas, which import `seo.ts`. A clip without a title of its own is named by its
  description in the media library.

**For PRD 105 (code hooks):** part A adds no lifecycle events or hooks.

**For PRD 106:** two slots, neither built. `tryHere` on a catalogue entry shows as a second button
(`cta2`) beside Try it on its page (`featurePage`), and the Features menu's links row
(`.nav-fm-links` in `FeaturesMenuContent`) is kept for "What's built in?".

**After part B:** `recipes/sell.ts` uses part B's `storeRecipe` for the store's clip, in place of
the shop-only recipe part A had there. Left: publishing the other 42 clips and the montage after
deploy (`pnpm demos:publish`, dry run first).

**After the review** (4 medium and 11 low findings fixed; two low ones and two that were already
on main left by the coordinator):

- **Moved features.** When the site patch drafts the Sell and Teach sections into an edited
  `/features` or home page, the store, product feeds, members-only content and the newsletter
  leave their Grow or Run section in the same draft (unless a person edited that card), so no
  feature or anchor appears twice. The report lists each move.
- **#418 for admins.** `page.tsx` draws the admin's page tools only once hydrated. Checked on a
  production build with server rendering (the demo stack, its staged admin session, a 4x slower
  CPU): 6 of 6 loads of `/` as admin showed #418 without the gate and none with it.
- **Footer.** Every lead feature, group by group, so billing, agents and the newsletter are linked.
- **The catalogue split.** `feature-index.ts` holds what the site's scripts read (names, short
  lines, groups, slugs, icons, docs, clips); `feature-catalogue.ts` adds the page copy and is
  read only by the template, which the web app loads with the editors (`template-props.ts`).
  Contracts is `sideEffects: false`. The menu's 43 links are drawn when it first opens;
  `/features` and the footer are the crawlable lists. Gzipped JS (gzip -9) on a production
  build:

  | | Before | After |
  | --- | ---: | ---: |
  | Scripts every page loads first (entry and preloads) | 566,428 B | 490,733 B |
  | All JS for `/`, `/features`, `/features/forms` and `/pricing` | 761,198 B | 713,155 B |
  | `/sign-in` | 574,533 B | 498,760 B |
  | The site renderer chunk | 46,344 B (whole catalogue) | 36,013 B (index only) |

  The 241 KB contracts chunk every page loaded is gone; the copy and template are a 43 KB chunk
  that only the editors and tool pages load.
- **Feature pages.** The hero's Try it goes where the steps' button does (the demo's sign-in
  `redirect` is encoded), or reads See how it works for a feature with nothing to open, whose
  steps have no empty button row. The breadcrumb ends in the page's name (`aria-current`), and
  the menu marks the page's entry. At tablet width an odd last point takes the row.
- **/demos.** `?group=` is the group's key (`sell`); a link by the old label slug still opens it.
  Card keys are unique.
- **/features.** A card link doesn't land again after Back, Forward or a reload
  (`lib/arrival.ts`), so the router's restored scroll stands.
- **Menu fields.** The Style panel shows an Every feature entry's demos link only, and an own
  menu's kicker, items and card only. The drawer's See all links are 44px tall.
- **Store clip text.** The recipe calls Fit for Business a book. The clip's alt text was corrected
  in production on 2026-12-02 (metadata only, no new upload).

#### In production (2026-12-02)

- Merged as bf13afa0 (#141, no migration). The server and web deploys finished at 12:01Z.
- **Site patch** (dry run, then apply): 35 added, 15 replaced, 0 drafted, 36 up to date, and
  `/store/product` left alone. The 15 replaced were `/site-header`, `/site-footer`, `/`, `/features`,
  ten feature pages, `/pricing` and `/customers/this-site`. That's three more than the
  production-like copy predicted; none had been edited by a person.
- **Pages:** production has 98 site pages, 43 of them under `/features/`. `/`, `/features`,
  `/demos`, `/pricing` and the spot-checked feature pages answer 200 with their h1.
- **Clips:** 43 published with `pnpm demos:publish` (dry run first): 42 features and the
  montage, 396 files, 101 MB. The store clip from part B stayed and only its alt text changed.
  `demos/published.json` holds 44 clips, from 13.8 to 24.0 seconds.
  - Each feature page now carries its clip and one `VideoObject`.
  - `/demos` shows 43 clips.
  - The catalogue test passes 22/22 against the new record.

### Part B: the checkout preview and the store clip

- **One flag, three ways.** `store_settings.checkout_preview` (migration
  `0082_store-checkout-preview.sql`, on by default) is in `storeSettingsSchema` and saved with
  the rest of the store's settings, so it's admin-only and audited (`store.settings_updated`
  records `checkoutPreview`; a save without the field keeps it). The server sends "checkout off
  and the setting on" as `checkoutPreview` everywhere: the cart, `CheckoutInfo`, `SiteStore` on
  a product's own page and the product response a block on another page uses, so the first
  HTML already has Add to cart, Buy now and the label and nothing shifts on hydration. Without
  it (an older cached answer) the buttons wait for `GET /api/store/checkout` instead of
  guessing.
- **The basket is the real one.** The preview uses PRD 93B's cart routes unchanged: real
  stock caps, sold-out refusals, codes and the signed cookie. A cart is not an order, payment,
  customer or stock hold, so nothing new is written. Checkout is the client's
  (`cart/preview.tsx`): it draws the order beside a disabled lookalike of Stripe's form and
  never calls `POST /api/store/checkout`, whose 503 stays the guard.
- **One list of what's missing.** `missingStoreCheckoutSettings(env)` sits beside
  `missingBillingSettings` and feeds both checkout and Setup's "Store checkout" step, so a
  half-set Stripe (secret and webhook, no publishable key) is off in both and its 503 never
  reaches Stripe.
- **Who hears the settings.** `GET /api/store/checkout` returns `missing` only for
  `role === "admin"`, `private, no-store`. Viewers are excluded too, because the public demo
  account is a viewer, and Setup's Stripe steps read "An admin sets Stripe's keys on the
  server." for them. The route reads the session only when a cookie came, so a visitor's
  request stays cheap. An admin sees Connect Stripe on checkout even with an empty cart.
- **Stripe.js only when it's used.** `checkout-page.tsx` now imports `@stripe/stripe-js/pure`:
  the main entry injects Stripe.js on import, which would have loaded it in the preview.
  It's loaded early only while checkout is on, and one instance is kept per key.
- **Quantity follows buying.** With checkout and the preview both off, ProductDetails hides
  the quantity too (`usePurchaseMode`), since there's nothing to buy with it.
- **Phones.** The product's stepper and the drawer's close, stepper, Remove and code buttons
  are 44px on touch screens and below 480px. Checkout's selects gained a chevron (the site's
  reset removes the native one). Safe-area padding was left out: the viewport doesn't set
  `viewport-fit=cover`, so `env(safe-area-inset-*)` is always zero.
- **Settings.** Once Stripe is connected, the preview's switch is greyed out with "Stripe is
  connected: checkout takes payments.", since it only matters while payments are off.
- **No skeleton.** `/cart` and `/checkout` load the cart and checkout's info in their route
  loaders, so the page draws once.
- **The clip.** `apps/web/tests/demos/store-recipe.ts` exports `storeRecipe` (feature
  `store`, docs `the-store`): the shop, Fit for Business, the Guide + workbook edition, Add to
  cart, the drawer with its label, then checkout's preview and Pay. It's recorded as a signed-out
  visitor, on a stack with no Stripe keys. It sits in its own file because part A splits
  `recipes.ts` into `recipes/` and owns the `store` feature's catalogue entry and docs page;
  `recipes.ts` on main has no `store` feature, and the catalogue test fails on a recipe without
  one. `demos-stage.ts` now adds the sample products. Published from part A's `recipes/sell.ts`
  once both are in.
- **Not in this part.** Publishing the clip, and the store's feature page (part A's catalogue
  entry and `/features/store`).

**In production (2026-12-02):**
- Merged as 6f628fce (#135). Server and web deployed at 08:32Z, and migration 0082 ran.
- The site patch had nothing to add or replace.
- Read-only checks as the demo viewer:
  - `GET /api/store/checkout` returns `enabled: false`, `checkoutPreview: true` and `missing: null` (setting names go to admins only).
  - `/shop` lists Fit for Business.
  - `/products/fit-for-business` shows Add to cart and Buy now with the preview label.
  - `/checkout` with an empty basket renders.
- Adding to the basket writes a server-side cart, so the drawer and a filled checkout weren't exercised on production. The e2e suite (desktop and mobile) and the recorded clip cover them.
- The store clip was published with `demos:publish store`, dry run first: 17.3 s, 9 files, 3.3 MB, recorded in `demos/published.json`.
