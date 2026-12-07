---
title: Verified reviews
summary: Ratings and a few words on a product, a course or the community, only from a buyer, a student who finished or a member for long enough, one each, each saying why it's verified; asked once in members' home and by email; shown by the Reviews block with the rating in a product's and course's structured data; hidden (never edited) from Admin → Reviews.
area: Product
order: 49
---

## What it does

A review is a rating from 1 to 5 and a few plain words on one product, one course or the
community. Only someone the store, the courses or the community already know can write one, once
per thing, and every review says why it counts: **Bought this**, **Finished the course** or
**Member for 3 months**. Part A of PRD 129.

- **Who can review** (decided on the server each time, never from the request):

  | Thing | Who | Read from |
  | --- | --- | --- |
  | A product | a buyer: a paid order of theirs still holds it | `store_orders` and `store_order_items`, the same rule as "Bought a product" locks (`store/owned.ts`) |
  | A course | a student who finished every lesson at least once, and isn't staff | `course_enrolments.first_completed_at`, `source <> 'staff'` |
  | The community | a member it's open to now, first there at least N days ago, who isn't an admin | the community's own scope (`scopeFor`) and `community_visits.first_at` |

  Everyone also needs a confirmed email address and an account that isn't read-only. A course
  sold in the store (a product of kind `course`) is reviewed as its course, by whoever finished
  it: its product can't be reviewed, and its product page shows the course's reviews and rating.
  A page's unlock (kind `page`) isn't reviewed (`reviewedProductKinds`).
- **Asked once.** A buyer is asked N days after their order is paid, a student when they finish a
  course, and a member once they've been in the community long enough: in members' home's
  **Reviews** section, and (not for the community) by one email. "Not now" takes an ask away for
  good; they can still review from the thing's page.
- **Shown.** The **Reviews** block shows a thing's average, its real count, a bar per star and
  its newest reviews, on any page. The template puts it on the product page, the course page and
  the community's home. With no reviews it draws nothing for visitors. A product's and a course's
  page write `aggregateRating` and up to five `review`s in their structured data, never with a
  count of zero.
- **Moderated.** Admin → Reviews lists every review, by thing and state. **Hide** takes one off
  pages and out of the average at once, with a reason its reviewer reads in members' home and by
  email. **Show again** undoes it. Nothing edits or deletes a review.

The two numbers are settings, in **Admin → Reviews → Settings** (`review_settings`, defaults in
`defaultReviewSettings`): **askAfterDays** (7: days after a paid order before its buyer is asked)
and **memberDays** (30: days in the community before a member can review it), with
**askByEmail** (on).

## How it works

**What counts is read, not stored.** A review row keeps what verified it when it was written
(`verified_by`, and `member_days` for the community). Whether it *still* counts is read every
time, in SQL (`stillVerified` in `reviews/standing.ts`): lists, the count, the average and the
structured data take only rows that pass it and aren't hidden (`shown`). So:

- **A refunded order.** A full refund, a cancelled order, a payment plan paused for a missed
  payment, or an admin taking the line back ends the purchase, and the review leaves every page
  and the average at once. It isn't deleted: Admin → Reviews lists it as **No longer verified**
  and its reviewer sees it in members' home with a note. If the order counts again, or they buy
  it again, it comes back by itself. A part refund that leaves them the product changes nothing.
- **A ban from the community** does the same to a community review; lifting it brings it back.
- **A guest's order** counts once an account has confirmed the address it was checked out with.

**One each** is a unique index per kind (`reviews_product_once`, `reviews_course_once`,
`reviews_community_once`), not only the check before the insert: two posts at once get one 201
and one 409.

**Deleting.** Deleting the reviewer's account, the product or the course deletes its reviews and
asks (`on delete cascade`). The moderator who hid a review being deleted leaves `hidden_by` null.
A person's data export includes their reviews and asks, like any table with their id.

**Names.** A page never carries a reviewer's whole name, their email or their id: the server
sends `reviewerName` (their profile's display name, else the account's, as "Sam R."). The
read-only demo account reads initials ("S. R."), in the public list and in Admin → Reviews, where
addresses are masked and a hidden or no-longer-verified review reads "Hidden in the demo"
(`reviews/privacy.ts`). Admins read the name and address.

**Words.** A review's body is plain text, 3 to 2,000 characters, with control characters and runs
of blank lines removed (`tidyReviewBody`). It is never Markdown or HTML. React escapes it on the
page, and `headHtml` escapes `<` in the head's JSON-LD, so a review can't end the script.

**Asking.** Members' home reads `GET /api/reviews/mine`: what they could review and haven't (and
haven't said "not now" to), worked out live. The email is `reviews/mail.ts`, ticked every five
minutes by the server (`index.ts`):

1. candidates are buyers whose order came due in the last three days and students who finished in
   the last three days (so turning email on later doesn't write to everyone who ever bought);
2. a row in `review_asks` is made per person and thing before anything is sent, on a unique
   index, so a second run or a second server sends nothing; everything due for one person in a
   run goes in one email;
3. a send the provider was too busy for is tried again with the same idempotency key, three
   tries at most.

Nobody gets one who has no account with a confirmed address, is banned or staff, already reviewed
it, said "not now", turned review requests off (members' home, or the email's own link, which
needs no sign-in), is suppressed from the newsletter or unsubscribed from it. With email not set
up, or **Also ask by email** off, nothing is claimed. The email's link opens `/account/reviews`,
the app's own page, so it works however the site's pages are designed.

**Hidden.** `POST /api/admin/reviews/{id}/hide` sets `hidden_at`, who and the reason; the next
tick emails the reviewer once (`hidden_told_at`), and showing it again clears that, so a second
hide tells them again. The audit log records `review.hidden` and `review.unhidden` with the
review's id, never the reason or the words.

**On a page.** `reviewedStorePages` and `reviewedCoursePages` (`reviews/routes.ts`) wrap the
pages API's store and course hooks: a product's or course's page answer carries `reviews` (the
summary and five newest), left out with none and on a draft's preview. `productStructuredData`
and `courseStructuredData` add `reviewStructuredData(reviews)`. The Reviews block reads
`GET /api/reviews/on/{kind}/{id}`, fetched with the page on the server (`prefetchReviews`). Its
**Reviews of** is `current` (this page's product or course, or the community on its home),
`community`, `product:<id>` or `course:<id>`. A block on some other page writes no structured
data: a rating belongs to its own thing's page.

| Route | Who | What |
| --- | --- | --- |
| `GET /api/reviews/on/{kind}/{id}` | anyone | the rating and newest reviews (`limit`, 6, 50 at most); 404 for a draft or missing thing; cached a minute signed out |
| `POST /api/reviews/on/{kind}/{id}` | signed in, verified | writes their review; 401, 403 (not eligible, unconfirmed, read-only), 404, 409 (already reviewed), 429 after 10 in 10 minutes |
| `GET /api/reviews/mine` | signed in | their asks, their reviews, whether requests are emailed |
| `GET /api/reviews/mine/{kind}/{id}` | anyone | whether they can review it and why not, and their review |
| `POST /api/reviews/asks/{kind}/{id}/dismiss` | signed in | "Not now" |
| `PUT /api/reviews/email-settings` | signed in | review requests by email, on or off |
| `POST /api/reviews/requests` | the email's token | the same, without signing in |
| `GET /api/admin/reviews` | admins and viewers | every review, by `kind`, `target`, `state`, `q`, `page`; counts and the things with reviews |
| `GET /api/admin/reviews/targets` | admins and viewers | what a Reviews block can show |
| `GET`/`PUT /api/admin/reviews/settings` | admins (viewers read) | `ReviewSettings` |
| `POST`/`DELETE /api/admin/reviews/{reviewId}/hide` | admins | hide with a reason, or show again; audited |

For the community, `id` is `community`.

## Where it lives

| Path | What it holds |
| --- | --- |
| `packages/contracts/src/reviews.ts` | Kinds, limits, settings and their defaults, `reviewEligibility`, `reviewSummaryOf`, `reviewerName`, `verifiedReason`, the schemas, the block's props and `reviewStructuredData`. |
| `packages/db/src/schema/reviews.ts` | `reviews`, `review_asks`, `review_settings`, `review_email_settings` (migration `0142_verified-reviews`). |
| `apps/server/src/modules/reviews/standing.ts` | What verifies a review, as SQL (`holdsProduct`, `finishedCourse`, `stillVerified`, `shown`) and the community's standing. |
| `apps/server/src/modules/reviews/service.ts` | Reading, writing, members' asks, "not now", the admin's list, hide and show, settings. |
| `apps/server/src/modules/reviews/routes.ts` | The routes, the rate limits and the pages API's wrappers. |
| `apps/server/src/modules/reviews/mail.ts` | The ask and the hidden notice, and the "stop these" token. |
| `apps/server/src/modules/reviews/privacy.ts` | The read-only account's view. |
| `packages/emails/src/templates/review.tsx` | The `review` email. |
| `apps/web/src/features/reviews/` | The Reviews block (`block.tsx`), members' home's section (`members.tsx`), the form and stars, `/account/reviews` (`write-page.tsx`), `/email/review-requests` (`requests-page.tsx`), Admin → Reviews (`admin.tsx`), the editor's picker (`pick-field.tsx`), queries, samples and styles. |
| `packages/contracts/src/site-template/pages/` | The block on the product page (`store.ts`), the course page (`courses.ts`), the community page (`community.ts`) and members' home (`members.ts`). |

## Change it

### Change when people are asked

Admin → Reviews → Settings. The defaults for a site that has never saved are
`defaultReviewSettings` in `packages/contracts/src/reviews.ts`.

### Put reviews on a page

In the page editor, Insert → Marketing → **Reviews**, then choose **Reviews of** in its Style
panel. A site installed before PRD 129 gets the block on its product, course, community and
members' home pages from the site patch, where those pages are still as the template left them;
on an edited page, insert it.

### Let another kind of thing be reviewed

1. Add the kind to `reviewKinds`, its verification to `reviewVerifications` and
   `reviewVerificationOf`, and its refusal and reason to `reviewRefusals` and `verifiedReason`.
2. Add its column to `reviews` and `review_asks` with a foreign key that cascades, extend both
   tables' `one_target` checks, and add a unique index per person and thing. Generate the
   migration.
3. Say what verifies it in `standing.ts`, in SQL, and add it to `stillVerified`.
4. Read its facts in `factsOf` and its asks in `asksFor` (`service.ts`), and give it a target in
   `targetOf` and `targetsOf`.
5. Add cases to `tests/unit/reviews.test.ts` and `tests/integration/reviews.test.ts`.

## Rules

- Who may review is read on the server from the store, the courses and the community. Never
  take it, the reviewer, or what verifies a review from the request.
- Lists, counts, averages and structured data use `shown` (verified now, not hidden). Never
  count a hidden or no-longer-verified review, and never write `aggregateRating` for zero.
- One review per person per thing is the database's unique index. Don't replace it with a check.
- A review is never edited, by anyone. A moderator hides it, with a reason its reviewer reads.
- A page's answer never carries a reviewer's whole name, email or id.
- A review's words and name are plain text: render them as text, never as HTML or Markdown.
- An ask is emailed once per person per thing: claim the row before sending. Honour the
  opt-outs in `mail.ts`, and never send the community's ask by email.
- Admin routes check the account's `role` on the server (`requireAdmin`); only an admin hides.
- Tests send no email: give `createReviewMail` a `send` that keeps messages in memory.

## Check it

- `pnpm --filter @repo/server exec tsx --test tests/unit/reviews.test.ts`: eligibility, the days
  to the millisecond, the average without hidden and unverified reviews, names and reasons, the
  input, structured data (none at zero, hostile words escaped in the head), the block's `of` and
  the email link's token.
- `tests/integration/reviews.test.ts` (needs `TEST_DATABASE_URL`): every route's 401 and 403, a
  guessed id, two posts at once and the unique index, the public answer without names or
  addresses, the read-only account's initials, refunds, cancels and bans, hide and show with the
  audit log, the settings, members' home's asks and "not now", the ask sent once with every
  opt-out, the link's token, the hidden notice, the rate limit, and deleting an account, a
  product and a course.
- `pnpm --filter @repo/web exec vitest run tests/ssr-reviews.test.tsx`: a product's page in the
  server render with its reviews and rating, escaped; nothing drawn or written for none.
- `pnpm --filter @repo/web exec playwright test tests/e2e/reviews.spec.ts`: members' home's ask
  by keyboard, the review on the product's page, the empty states, `/account/reviews`, the
  email's link, the block in the editor's Insert, and Admin → Reviews, on desktop and a phone.
