# PRD 156: Designs for every page our data makes

## Goal

The user, 2026-12-10: "Just in general, we should have this dynamic setup where, for everything
that we have, like an event or whatever, maybe we can dynamically get these into the page
builders and generate, because that would be a really strong offering."

PRD 155 gives events fields, a previewed event and several designs. Done here means the same
three things for every other page the product makes from its own data, so a buyer of the starter
designs all of them the same way:

- **Products and categories** (`store/product`, `store/category`): product fields (name, price,
  compare-at price, images, description, variants' range, stock, rating), a design per product
  or per category, Previewing a product.
- **Courses** (the course's sales page): title, summary, cover, lessons count, length, price,
  instructor.
- **Booking types** (`/book/<slug>`): name, length, price, host, location.
- **Posts** (the blog post page): title, excerpt, cover, author's name, photo and bio, date,
  reading time, tags. Authors are the user's example ("Maybe those authors").

## Locked decisions

- The PRD 155 registry grows a source per item; nothing new in the editor beyond the source's
  name in Previewing and Insert field.
- Each source's lists (a product's images, a course's lessons, a post's tags) are blocks, as
  hosts and the agenda are for events.
- A source gets per-item designs only where a buyer would want them (products, courses);
  categories, booking types and posts get one design each.

## Parts

One part per source, in the order: products and categories, posts and authors, courses, booking
types. Each source's part does what PRD 155 parts A and B did for events; per-item designs (155
part C) follow as their own part where the locked decisions want them.

- **Part A1, products and categories: fields and pieces.** No migration.
- **Part A2, a design per product and per category:** 155 C's machinery made general rather
  than copied (a design page under `store/product/…`, a `design_id` on products and
  categories, the store's default in `site_settings.design_defaults`, a Page design card in
  the product and category editors). Migration.
- **Parts B, C, D:** posts and authors, courses, booking types. Written when A ships.

## Acceptance criteria (part A1)

Fields:
- The registry (`packages/contracts/src/data-fields.ts`) gains sources `product` and
  `category`; `PageData` carries them, and the `{`-token pattern, `closestField`, the pickers
  and the email side's `{{…}}` pattern take them from `dataSourceIds`, not from a second list.
- Product fields, grouped like the event's: name, summary, description (rich), price (as the
  page formats it, "From €20" over a variant range), compare-at price and the saving, on sale
  (a link-free yes/no label like "Sale"), stock ("In stock", "3 left", "Sold out"), rating
  ("4.6 from 12 reviews"), category name and link, the product's link, Buy now and Add to cart
  links where the page can make them, first image and its alt, second image.
- Category fields: name, description, product count, image, link.
- WHEN an admin edits the `store/product` or `store/category` page THE editor SHALL show
  **Previewing: <product>** (or category) with a picker, keep the choice as `?product=` or
  `?category=`, and fill every field from it; Insert field and `{` suggestions list the
  source's fields with the previewed values. With no products, the sample product.
- WHEN a visitor opens a product's or category's page THE site SHALL fill the fields from that
  item, server-rendered, and leave out layers whose field is empty, as events do.
- Drafts and unlisted items fill only for admins; the demo viewer gets the sample, never a
  real draft.

Pieces:
- Insert → Product gains blocks for the product's lists and actions: Gallery (all images),
  Buy box (variants, quantity, Add to cart / Buy now, through the existing purchase code),
  Price, Stock, Reviews (rating and the newest reviews), Bundle contents where the product is
  a bundle. Each shows the page's product, or one picked in its panel on any other page,
  with the same hidden-when-empty and faded-in-the-editor rules as event blocks.
- The template's Product page is rebuilt from these blocks; Product details stays in Insert and
  keeps working. The site patch replaces an unedited `store/product` page in place (same id,
  old copy kept as a version) and leaves an edited one.
- Checkout, prices, tax, stock and Stripe are untouched: blocks display what the existing
  endpoints return and buy through the existing paths.

## Acceptance criteria (part A2)

- 155 C's design machinery (`apps/server/src/modules/events/designs.ts`, its routes,
  `packages/contracts/src/event-designs.ts`, `apps/web/src/features/events/admin/designs.tsx`
  and the Page design card) is made general over sources, with events as its first user and
  products and categories its next, rather than copied. Events behave exactly as before.
- A product and a category each have a nullable `design_id` (ON DELETE SET NULL);
  `site_settings.design_defaults` names the store's product default and category default.
- WHEN a visitor opens a product's or a category's page THE site SHALL draw that item's own
  published design, else the published default for its kind, else the `store/product` or
  `store/category` page, with the same fields and blocks as A1.
- Admin → Store gains Designs (products and categories), as Admin → Events → Designs does:
  each drawn live with an item, use counts, Default and Draft badges, new (a copy of the
  default's draft and page settings, or a starting design if any), duplicate, rename, set
  default, delete moving its items to the default.
- The product editor and the category editor gain a Page design card: choose, Edit design
  (previewing this item), Preview, All designs. Categories get one design each per the locked
  decisions, so the card on a category picks between the category designs too.
- Locks, audit and agent tools follow 155 C (`list_*_designs`, `choose_*_design`), admins only;
  the demo viewer reads with real titles masked.
- Products page stays fast: no per-row query for designs in the store's lists.

## Implementation notes
