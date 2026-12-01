# PRD 98: A stocked demo store, led by the "Fit for Business" guide

## Goal

The user asked on 2026-12-01 to "add demo products please (like ones that sell 'fit for business'
guide that covers everything about growth and creating value".

The store (PRD 93, part A) is live, but `/shop` on the demo says "There's nothing in the shop
yet", and every new site starts the same way. A buyer evaluating the starter can't see what the
product pages, grids and categories look like with real products in them. A marketer who installs
the template has to invent a catalogue before the store shows anything.

Shopify's and Framer's templates ship with sample products. Ours should too, and they should be
products this site's audience would actually buy. That audience is founders and operators. So
the store sells guides, templates and a little merch, led by **Fit for Business**: a guide to
growing a company and making it worth more every year.

- The products show every part of the store:
  - digital and physical products;
  - options and variants;
  - a sale price;
  - a sold-out variant and a low-stock product;
  - a product in two categories;
  - a nested category;
  - a draft.
- They come with the template, the site patch adds them to existing sites, and one click removes
  them all.
- In part B the flagship guide is written for real, so it can be sold and its first chapter given
  away for an email.

## Locked decisions

### Sample products, like the rest of the template

- The products and categories are data in `packages/contracts/src/site-template/store.ts`. They are
  typed against PRD 93's product and category schemas, so they can't drift from what the admin
  accepts.
- They install with the template, the way the answers library and glossary terms do. The site
  patch adds them to existing sites, including production.
  - The patch adds the store's samples only when the store has no products, and never on a second
    run.
  - It reports them as one line in the dry run ("adds 12 sample products in 4 categories").
- Every sample row has a fixed id starting `sample_`, the existing sample-content convention
  (`apps/server/src/modules/demo`). Admin → Store marks samples with a **Sample** badge.
- Admin → Store has a notice while any sample remains, offering **Remove sample products**:
  - It deletes every sample product and category the admin hasn't edited.
  - It asks first, listing the count.
  - The action is audited (`store.samples_removed`).
  - Edited samples are kept and lose their badge, because they're the admin's now.
- On the public site the samples look like any product. A visitor never sees a "sample" label.

### The catalogue

Prices are in the store currency (GBP by default). The copy is plain and honest: no reviews,
ratings, sales counts, "bestseller" claims or testimonials, because none of them would be true.

**Guides** (digital)

| Product | Options and prices | What it shows |
| --- | --- | --- |
| **Fit for Business: grow a company that's worth more every year** | Edition: Guide £29 · Guide + workbook £49 (compare at £58) · Team licence, up to 10 people £149 | The flagship: variants, a sale price, a long description with the table of contents |
| The Pricing Playbook | one variant, £19 | A simple digital product |
| The Retention Field Manual | one variant, £19 | |
| Launch Week Checklist | one variant, £9 | A cheap add-on |

**Templates and tools** (digital)

| Product | Options and prices | What it shows |
| --- | --- | --- |
| 90-Day Growth Plan | Format: Notion · PDF, £12 | An option without a price difference |
| Unit Economics Model | Format: Google Sheets · Excel, £15 | |
| Investor Update Templates | one variant, £9 | |
| The Hiring Handbook | draft | A draft, visible only in the admin |

**Merch** (physical), with **Apparel** and **Desk** nested under it

| Product | Options and prices | Categories | What it shows |
| --- | --- | --- | --- |
| Fit for Business, hardback | one variant, £39, 24 in stock | Guides and Desk | Two categories, tracked stock |
| "Default alive" tee | Size XS–XXL × Colour Black · Bone, £28; Bone XXL sold out | Apparel | Two options, a sold-out variant |
| Founder's notebook | Ruling: Dot · Lined, £16, 3 left of Lined | Desk | Low stock |
| "Ship it" mug | £14, sold out, doesn't keep selling | Desk | A sold-out product |

The four top-level categories are Guides, Templates and tools, Merch and Desk. Each has a short
description and an image. Guides is ordered by hand, with Fit for Business first; Merch is ordered
by newest.

### Fit for Business, the listing

- The description (Markdown, which PRD 97's editor will show formatted) covers:
  - who the guide is for, and what you'll be able to do after reading it;
  - the table of contents below;
  - what each edition includes;
  - the format: PDF, about 60 pages, with a fillable workbook in the bundle.

  The chapters are fixed here, because part B writes the book to them:
  1. What value is: to a customer, and to a buyer of your company
  2. Know your numbers: margin, CAC, LTV, payback and cash
  3. Price for value: the value metric, packaging and raising prices
  4. A market you can win: positioning and the customer you serve best
  5. Growth that compounds: content and search, partners and affiliates, paid and outbound
  6. The first week: activation and time to value
  7. Keep and grow customers: churn, expansion and net revenue retention
  8. An operating rhythm: the weekly numbers, goals and a team that runs without you
  9. Cash, runway and how to fund growth
  10. Built to sell: recurring revenue, documented processes and diligence readiness

  The appendix holds the worksheets: a 90-day plan, a metrics dashboard and a value scorecard.
- Images: the cover, three spreads (a chapter opener, a worked numbers page, a worksheet) and the
  workbook. The cover's title is set in real type over the art, never generated lettering.
- SEO: its own title and description, a share image from the cover, and structured data from
  PRD 93's Product markup.

### Images

- Every product and category has original, stylised art in the template's house style (PRD 21:
  "Art is original and stylised (Codex)"), made with Codex like the rest of the template's art.
  - Products get two to four images each, `.webp`, under 200 KB.
  - Book covers and packaging carry real type laid over the art.
  - Every image has alt text written for a screen reader.
- They live in `apps/web/public/site/store/` and appear in the media library like the template's
  other images, so a product's media picker shows them and an admin can swap them.

### Without checkout yet

Part A ships before checkout (PRD 93, part B). Until then, product pages show what PRD 93 part A
shows today with the price and options. Nothing can be bought, and nothing pretends it can. When
93B lands, the samples are buyable in Stripe test mode on the demo with no change to this data.

## Acceptance criteria

- WHEN a fresh site installs the template THEN `/shop` SHALL list the active sample products, AND
  `/shop/guides` (or the store's category address) SHALL show Fit for Business first.
- WHEN the site patch runs against production, which has no products THEN its dry run SHALL report
  the sample products and categories it adds. Applying it SHALL add them, AND a second run SHALL
  add nothing.
- WHEN the site patch runs against a store that already has products THEN it SHALL add no samples.
- WHEN a visitor opens Fit for Business THEN they SHALL see the cover, the three editions with
  prices and the bundle's compare-at price, and the table of contents. The page SHALL carry
  Product structured data with an offer per edition.
- WHEN a visitor picks Bone in size XXL on the tee THEN that variant SHALL show as sold out.
- WHEN an admin opens Admin → Store THEN sample products SHALL carry a Sample badge and the
  notice SHALL offer Remove sample products, AND The Hiring Handbook SHALL show as a draft.
- WHEN an admin removes sample products THEN every unedited sample product and category SHALL be
  gone, edited ones SHALL stay without the badge, AND one `store.samples_removed` audit event SHALL
  record the counts.
- WHEN any sample product page is rendered on a phone THEN nothing SHALL overflow, AND every image
  SHALL have alt text.
- WHEN the copy is checked THEN it SHALL contain no ratings, reviews, sales counts or invented
  claims.

## Parts

- **Part A: the sample store.**
  - The catalogue data, the art, the template install and the site patch.
  - The Sample badge, the notice and Remove sample products, with its audit.
  - Tests:
    - unit: the data validates against the schemas, the patch rules, and removal keeping edited
      rows;
    - integration: install, patch idempotence, removal and audit;
    - e2e: `/shop`, Fit for Business, the sold-out tee and the admin notice, on desktop and
      phone.
  - Docs: the handbook's store page, the public store doc and the changelog.
  - The site patch applied to production after deploy: a dry run first, then apply.
- **Part B: write Fit for Business for real.**
  - **The book.** Use the `lead-magnet-pdf` skill: research into a source ledger, an adversarial
    fact-check of every figure, the house voice, and a two-column editorial design in the site's
    own look. It's about 60 pages to the chapters above, plus the fillable workbook.
  - **Storage.** The files are kept as private media. They become the product's download when PRD
    93 part C ships digital downloads.
  - **A free first chapter.** Chapter 1 is given away for an email through a sample "Free guide"
    overlay (PRD 95's starter) on growth-related answers and articles. The email joins the
    audience.
  - **The listing.** The three spreads in its images are replaced with pages from the real book.

Part A depends on PRD 93 part A (live). Its template change takes the next template point, and it
starts after the builds in flight (PRD 96 part A, 97 part A and 95 part A). Part B can run alongside
any code work, because it only adds files and data. The demo store's orders stay in PRD 93 part C,
made on these products.

## Implementation Notes

(Filled in as each part ships.)

**Part A.**
- Five categories, not four: Merch holds Apparel and Desk, so the category page's "the
  categories beside it" has something to show.
- "Untouched" is read from the rows, not timestamps: store writes move other rows' `updatedAt`
  (a product saved into a category moves the category's), so a timestamp can't tell an edit
  from a neighbour's save. A category counts as untouched only while it holds the template's
  products in the template's order and everything in it is untouched too.
- The samples install once: an empty store with no `store.samples_added` or
  `store.samples_removed` in the audit log. Template install adds them after its own
  transaction, as the installing admin; the site patch adds them inside its transaction, and
  `--skip store-samples` leaves them out.
- The UX pass fixed three storefront bugs from PRD 93 part A that only show with a stocked
  store: grid cards shrinking to their title's width, the page sections' control reset
  stretching the sort menu and In stock checkbox (which widened `/shop` on a phone), and the
  category chips widening the page instead of scrolling.
- The public store doc doesn't exist yet (PRD 93 part A didn't write one); it's left for the
  store's own docs pass.

**In production (2026-12-01)**

- Merged as ce03f8c (#116); `server` and `web` deployed 19:21Z. The site patch dry run said
  "adds 12 sample products in 5 categories"; `--apply` added them, and a second dry run added
  nothing ("they were added before").
- Checked signed out: `/shop` lists 11 products (the twelfth is the draft) across Guides,
  Templates and tools and Merch, with art on every card and the Unit economics model sold out;
  `/products/fit-for-business` and `/products/fit-for-business-hardback` answer 200.
- CI caught a race in the new integration test (pg-pool's `end()` resolves before its sockets
  close, so `DROP DATABASE ... WITH (FORCE)` killed one mid-close); the test now waits for the
  database to empty before dropping it. `site-patch.test.ts` has the same latent race.

