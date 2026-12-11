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
- **Part B, posts and authors: fields and pieces.** The newsletter's web post page
  (`newsletter/post`). One design. No migration.
- **Part C1, courses: fields and pieces.** The course page (`courses/course`). No migration.
- **Part C2, a design per course:** A2's machinery with `course` as its next source. Migration.
- **Part D, booking types: fields and pieces.** `/book/<slug>` drawn from a new system page
  designed in the editor, as the store's and the newsletter's are. One design.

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

## Acceptance criteria (part B)

- The registry gains sources `post` and `author`, the same way A1 added `product` and
  `category` (one list, `dataSourceIds`). Post fields: title, subtitle, excerpt, cover and its
  alt, date (as the page formats it), reading time, topics (names, and the first topic's link),
  the post's link, paid or free. Author fields (the post's first author): name, photo, bio,
  their link. Every author is a block (Authors), as hosts are for events.
- WHEN an admin edits `newsletter/post` THE editor SHALL show **Previewing: <post>** with a
  picker (`?post=`), sample post when there are none, and fill every field from it; Insert field
  and `{` list the fields with the previewed values. Drafts and scheduled posts fill only for
  admins; the demo viewer gets the sample.
- WHEN a visitor opens a post THE site SHALL fill the fields from it, server-rendered, leaving
  out layers whose field is empty. A paid post's paid body stays behind its paywall: no field
  carries it.
- Insert → Post gains Authors, Topics and the post's body (free part, then the paywall as now).
  The template's post page is rebuilt from fields and these blocks; the site patch replaces an
  unedited one and leaves an edited one.

## Acceptance criteria (part C1)

- Sources `course` (and its instructor where the course names one): title, summary, cover and
  alt, lessons count, length, price (as checkout charges it), level or category where the
  course has one, the course's link, Enrol / Buy links where the page can make them.
- Previewing a course on `courses/course` (`?course=`), sample when none; drafts admin-only;
  server-rendered fill on the course's page; empty layers left out.
- Insert → Course gains Lessons (the outline, with free previews marked as now), Enrol box
  (through the existing purchase and enrol paths), Price, Instructor. The template course page
  is rebuilt from them, with the site patch rule as in A1. Checkout and access untouched.

## Acceptance criteria (part C2)

- A course has a nullable `design_id`; the courses' default sits in `site_settings.design_defaults`.
  Admin → Courses gains Designs and the course editor a Page design card, through A2's general
  machinery (no copy). Serving: the course's design, else the default, else `courses/course`.

## Acceptance criteria (part D)

- `/book/<slug>` is drawn from a new system page `bookings/type` (and `/book` from
  `bookings/list` if that's cheap), designed in the editor like the store's pages, server-
  rendered. Fields: the type's name, description, length, price (as booking charges it), host's
  name and photo, location or meeting kind, the link. Previewing a type (`?type=`), sample
  when none.
- Insert → Booking gains Times (the open slots and the booking form, through the existing
  booking path, rate limit and holds unchanged) and Host. The template page reproduces today's
  booking page from these, so nothing changes for a visitor until someone edits it.

## Implementation notes

### Part A1 (LIVE 2026-12-10, db34e1837, #350, no migration, site patch replaced the Product page)

- Built: sources `product` and `category` in the registry (price as the page formats it with
  "From" for ranges, was price and saving, Sale, stock, rating, category, pictures, Add to cart
  and Buy now links), Previewing a product or category (`?product=`, `?category=`, drafts for
  admins, the sample for the demo viewer), server-rendered filling with empty layers left out,
  Insert → Product (Gallery, Buy box, Price, Stock, Product reviews, Bundle contents; a choice in
  the Buy box drives the others), and the template Product page rebuilt from them.
- Review (fresh agent): no must-fix; fixed Product details answering the page's buy links,
  drafts on the live site for admins only (the viewer got them before), a Product card of the
  page's own product missing from the server's HTML, the viewer's picks leaking slugs, two
  Insert blocks both called Reviews, samples in pounds for any store, the breadcrumb row. The
  gate then caught the search description gone with the summary layer; the layer is back (a
  product with no search description repeats its first paragraph, left as is).
- Gates: full e2e 2231 passed (3 failures all passing on the fixed head: the summary layer
  and one load flake), integration 331/331 after the content-editor cap rose to 30 (each
  source's preview adds a GET), server unit 1497, web unit 1692.
- Production: deploys 22:20Z. The site patch replaced `/store/product` with `--replace` (its
  draft from 2026-12-01 was never published; the user left the call to us) plus three
  unedited template pages; a second dry run found 163 up to date. `/products/default-alive-tee`
  renders the trail with its category, gallery, price, stock, colour and size, quantity, Add
  to cart and Buy now, server-rendered, with no `{product.…}` in visible text. The editor shows
  **Previewing** with a published product for the demo viewer.
- Open: the repeated first paragraph above; product_viewed fires only with a Buy box or
  Product details on the page; ratings inside a component instance don't load reviews.

### Part B (LIVE 2026-12-11, ced730a07, #352, no migration, site patch replaced the Post page)

- Built: sources `post` and `author` (title, subtitle, excerpt from the free part, authors,
  paid or free, date, reading time, topics, cover, links; the first author's name, role, bio,
  photo and page), Previewing a post (`?post=`; the paid part never reaches the editor, drafts
  for admins only, published posts for content editors, the sample for the demo viewer),
  Insert → Post (Authors, Topics, Post body, Comments), and the template Post page rebuilt from
  them (template point 89).
- Review (fresh agent): no must-fix; the paywall held for every reader and cache path. Fixed
  the signup landing under the comment thread (comments became their own block, so the order is
  post, overlay, signup, comments again), the bar claiming the sample when the post list failed
  (now "Couldn't load your posts" with Try again), two misplaced doc comments. The builder's own
  review fixed the preview's paywall for an admin past the lock, content editors reading drafts
  through the preview, the default post, the first topic's link language, and bios read on every
  newsletter page.
- Gates: full e2e 2235 passed (2 rich-text failures, both known load flakes that also fail on
  main), integration 331/331, server unit 1502, web unit 1693; the fix commit re-ran its specs.
- Production: deploys 23:28Z. The site patch replaced `/newsletter/post` and three unedited
  pages that count blocks; a second dry run found 163 up to date.
  `/newsletter/the-first-month-decides-who-stays` renders server-side: title, subtitle, byline
  linking `/authors/sam-rivera`, date and reading time, cover, the body, then the signup, then
  Comments; no `{post.…}` in visible text. The editor shows **Previewing: Sample post** for the
  demo viewer, with published posts listed as "Hidden in the demo".
- Open: a page with two Post body blocks draws the paywall twice; `{post.paid}` says Paid for a
  free-account lock too (matches the archive badge); one shared wrapper for the item blocks of
  events, products and posts.

### Part A2 (LIVE 2026-12-11, 3367f218f, #351, migration 0178_item-designs)

- Built: PRD 155 C's event designs made general over sources (`designs.ts`: event, product,
  category, each with its page-key prefix, fallback page and items table); nullable
  `design_id` on products and categories (ON DELETE SET NULL) and their defaults in
  `site_settings.design_defaults`; serving falls back design → default → template page,
  server-rendered, with no query per list row; Admin → Store → Designs (Product pages,
  Category pages) drawn live with use counts, Default and Draft badges, New, Duplicate,
  Rename, Set default and Delete; a Page design card in the product and category editors;
  agent tools for product and category designs.
- Review (fresh agent): fixed an unbounded designs list (each design now carries a count and
  only the first 20 names; the choose tools read ids and names only), the card naming a
  product in a running page test, the "publish the store's pages" notice asking whether each
  default design is live, an extra query on a 404, and choosing the base page now stores
  Default (for events too).
- Gates: full e2e 2241 passed (rich-text:764, a known load flake), integration 332/332, server
  unit 1497, web unit 1692; the rebase onto part B re-ran types, units, the designs and
  newsletter integration tests and the designs and post specs.
- Production: deploys 00:11Z with the migration. The site patch had nothing to do (163 up to
  date). Store → Designs shows the Product design drawn live with "14 products on Default";
  the tee's editor shows Page design: Default (Product), Edit design, Preview, All designs;
  `/products/default-alive-tee`, `/shop/apparel` and `/events/launch-workshop` serve 200.
  Found while checking: the Products tab stayed highlighted on every store tab (and Posts on
  the newsletter's); fixed in f3eec1545.
- Open: with another design as the default, an item can't be put on the base page itself
  (duplicate it and choose the copy).

### Part C1 (LIVE 2026-12-11, f815e1f69, #353, no migration, site patch replaced the Course page)

- Built: the `course` source (name, summary, facts, lessons, length, free previews, access,
  price as checkout charges it, was price, saving, instalments, instructor, cover, and the
  enrol, buy, free-lesson and instructor links), Previewing a course (`?course=`; drafts for
  admins, published courses for content editors, the sample and published courses for the
  demo viewer), server-rendered filling, Insert → Course (Lessons, Enrol box, Price,
  Instructor), and the template Course page rebuilt from them (template point 90). The Enrol
  box's Buy reuses the sale the page already carries.
- Review (fresh agent): no must-fix. Fixed, confirmed by running: a course made free while its
  product was on sale showed "Buy for £49" (TanStack returns `initialData` for a disabled
  query; the server now attaches no sale to a free course and the hook ignores one); the demo
  viewer could read a draft course through its lesson pages (`seesDrafts` is admin-only now,
  for the course page, its lessons and the render shell); content editors got every draft
  through the preview (published only now, as posts).
- Gates: full e2e passed apart from three rich-text failures (548, 733: known load flakes, in
  files C1 doesn't touch), integration 331/331, server unit 1507; the two rebases (onto B, then
  A2) re-ran types, units, the courses, designs and site-patch integration tests and the course
  and designs specs.
- Production: deploys 00:47Z. The site patch replaced `/courses/course` and the three pages
  that count blocks; a second dry run found 163 up to date.
  `/courses/zero-to-one-growth` renders server-side: trail, title, summary, "3 modules · 11
  lessons · 1 h 33 min", "With Sam Rivera", £29.00, "Included with Pro.", the free lesson,
  the syllabus with four free previews, the instructor and the questions, with one `#enrol`
  anchor and no `{course.…}` in visible text; after hydration the Enrol box offers "Buy for
  £29.00" and Pro at £15 a month. The editor shows **Previewing** with the published course for
  the demo viewer, and its list holds the sample and that course only.
- Open: two `#enrol` anchors when Course offer and the Enrol box share a page; no tax note on
  course prices; "Save" and "monthly payments" are English only; the live site treats the demo
  viewer as signed out on course pages (as before).

### Part D (LIVE 2026-12-11, b9cc97993, #354, no migration, site patch added the Booking type page)

- Built: the `booking` source (name, description, length, price as booking charges it, where it
  happens, host name, photo and profile link), Previewing a booking type (admins see hidden and
  inactive types, content editors open types only, the demo viewer the masked sample),
  `/book/<slug>` served from the published **Booking type** system page (`bookings/type`, left
  out of the sitemap and search, noindex), server-rendered filling with a spinner where the
  times go (no `/api/book` call on the server, so no holds or rate-limit use), Insert →
  Booking (Times, Host), template point 91.
- Review (fresh agent): one must-fix and three should-fix, all fixed and re-gated. Content
  editors could list and open hidden types through the preview (now open types only, as the
  newsletter and courses); the booking form kept one type's time, name and pay state when a
  visitor followed a link to another type (`key={slug}`); each `/book/<slug>` visit made two
  extra requests in a row before the patch and for hidden or unknown types (the server checks
  the page is published first, the web loader no longer falls back to `/not-found`); point 90
  clashed with C1 (regenerated to 91). `host()` is now two indexed lookups.
- Gates: full e2e passed apart from rich-text:733 on mobile (known load flake), integration
  333/333, server unit 1511, web vitest 1694.
- Production: deploys 01:56Z. The site patch added `/bookings/type` and replaced the three pages
  that count blocks; a second dry run found 164 up to date. Production has no open booking
  types, so the visitor check covered an unknown type: `/book/no-such-type` asks `/api/pages`
  once (404, no `/not-found` fetch) and shows "This session isn't open for booking." with a
  link to the sessions. In the editor the demo viewer sees **Previewing** "Sample booking type,
  30 minutes · Free", and the canvas shows "Intro call", "30 minutes · Free", its description
  and the Times block.
- Open: no `bookings/list` page; the announcement overlay now shows on `/book`; the tab title is
  the type's name; an unknown type's `/api/book` is asked twice (the query retries once on an
  error); a real type's page has not been seen in production, since none is open there.

### Part C2 (LIVE 2026-12-11, a36998a59, #355, migration 0179_course-designs)

- Built on A2's machinery: nullable `courses.design_id` (ON DELETE SET NULL, indexed), the
  default in `site_settings.design_defaults.course`, Admin → Courses → Designs (`?tab=designs`:
  live renders with the newest course, uses, Default and Draft badges; new, duplicate, rename,
  set as default, delete naming the courses that move), the Page design card on a course's
  Details tab, serving `/courses/<slug>` from the course's design, else the default, else the
  Course page, the agent tools `list_course_designs` and `choose_course_design` (off until an
  admin turns them on), and `course.design_*` audit entries. Design pages have no public
  address (`isCoursePageSlug` and `lessonAddress` skip them). Admins only; the demo viewer reads
  with titles masked.
- Review (fresh agent): no must-fix or should-fix. Two nits logged as a backlog fix row (a course
  on its own design is left out of the sitemap and search when the base Course page isn't live;
  choosing a design takes a course out of a running Course page split test with nothing said on
  the card). The agent confirmed by running the permissions for every role, choose-vs-delete
  and default-vs-delete races (25 runs each), the FK on delete and the lesson slug boundaries.
- Gates: full e2e passed apart from rich-text 548 (desktop and mobile) and 733 (mobile), known
  load flakes; integration 334/334, server unit 1511, web vitest 1694.
- Production: deploys 02:54Z, migration applied (courses carry `designId`, all null). The site
  patch dry run found 164 up to date (no template change). `/courses/zero-to-one-growth` is
  200 and in the sitemap; `/courses/course` is 404. Courses → Designs shows the Course design
  drawn live with the real course and "1 course on Default"; the course's Details tab shows
  **Page design** with a live render, "Default (Course)" (disabled for the demo viewer), Edit
  design, Preview and All designs.
- Open: the backlog fix row above; new or duplicated designs have no page translations (as
  A2); the two simplify follow-ups the builder held back while D was in flight (a typed map in
  `designs/link.tsx`, one `fill` prop through the preview components).
