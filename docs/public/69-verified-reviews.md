---
title: Verified reviews
summary: Show ratings and reviews on your products, courses and community that only real buyers, students and members can write, each marked with why it's verified, asked for once after an order or a finished course, and moderated from Admin → Reviews.
section: Growth
covers-screens: /admin/reviews
covers-settings: review, review-email
covers-api: Reviews
sources: apps/server/src/modules/reviews/**, packages/contracts/src/reviews.ts, apps/web/src/features/reviews/**, packages/emails/src/templates/review.tsx
---

Reviews on your site come only from people who can know: someone who bought the product, a student who finished the course, or a member who has been in your community for a while. Each review shows a rating from 1 to 5, a few words, the reviewer's first name and initial, and a **Verified** mark that says why it counts: **Bought this**, **Finished the course** or **Member for 3 months**. Nobody else can leave one, and nobody can leave two.

## Who can review what

| What | Who can review it | The mark it carries |
| --- | --- | --- |
| A product | Someone with a paid order for it | Bought this |
| A course | A student who has finished every lesson | Finished the course |
| The community | A member who first visited it at least 30 days ago | Member for 3 months (however long it has been) |

The site works this out from its own orders, course progress and community, every time. It never trusts what a browser sends, so knowing a product's address isn't enough to review it. Reviewers also need a confirmed email address. Each person reviews each thing once, and a review can't be changed after it's posted.

A course you sell in the store is reviewed as the course, by students who finished it, not by everyone who paid; its product page shows the course's reviews.

Your own team doesn't count: an admin can't review the community, and a course you looked through as staff isn't "finished".

## How people are asked

Each person is asked once per thing.

- **In their members' home.** The **Reviews** section shows what's waiting: a product 7 days after its order was paid, a course as soon as they finish it, and the community once they've been a member long enough. They pick the stars, write a few words and post. **Not now** takes the ask away for good.
- **By email.** A buyer gets one email 7 days after their order is paid, and a student one when they finish a course. Several things due at once go in a single email. The link opens `/account/reviews`, where they sign in and write it. The community's ask is never emailed.

The email isn't sent to anyone who has already reviewed the thing, chose **Not now**, turned review requests off, unsubscribed from your emails, or whose address bounced. Every request has a **Stop review requests** link that works without signing in, mail apps' own unsubscribe button works on it too, and members can turn them off in their members' home. If an email has to be tried again, it's the same email, and anything they've reviewed since, or had refunded, is left out of it. Nothing is sent until [email is set up](/docs/email), and switching email on later doesn't write to everyone who ever bought: only orders and completions from the last few days are asked about.

Someone who wasn't asked, or said **Not now**, can still review from the page of what they bought or finished: the Reviews block shows them **Write a review**.

## Where reviews show

The **Reviews** block shows the average, the number of reviews, a bar for each star and the newest reviews. The template puts it on:

- every product's page, under the product's details;
- every course's page;
- the community's home.

On a site set up before this feature, the block is added to those pages where you haven't changed them. On a page you've edited, add it yourself: in the [page editor](/docs/edit-pages-in-place), open **Insert**, then **Marketing**, then **Reviews**.

The block has these settings in its Style panel:

| Setting | What it does |
| --- | --- |
| Reviews of | **This page's product or course**, **The community**, or one product or course you pick. Use the last two to show reviews on any page, such as your pricing page. |
| Heading | The words above the reviews. |
| How many | How many reviews to show, newest first (up to 50). |
| Layout | A list, or cards side by side. |
| Average and count | Show or hide the average, the count and the bars. |
| Write a review | Show or hide the button for someone who can review. |

Until a thing has a review, the block shows visitors nothing at all, so there's never an empty "No reviews yet" section on your pages. In the editor it shows sample reviews so you can design it; visitors never see those.

A product's and a course's own page also tell search engines the rating and the number of reviews (`aggregateRating`), with up to five reviews, when the page has a Reviews block showing them. That's only written once there's at least one review, and it counts exactly the reviews visitors see: take the block off the page and the rating goes with it.

## What happens after a refund

A review counts only while what verified it still holds.

- **A full refund or a cancelled order** takes the buyer's review off your pages and out of the average straight away. So does taking an item back from an order, and a payment plan paused for a missed payment. A part refund that leaves them the product changes nothing.
- **A course bought in your store** works the same way: refund it and the student's review of the course goes too, even though they finished it.
- **A ban from the community** takes a member's review of the community away, and **a ban from the site** (Admin → Users) takes away every review the person wrote.

The review isn't deleted. You see it in Admin → Reviews as **No longer verified**, the reviewer still sees it in their members' home with a note, and it comes back by itself if the order counts again or the ban is lifted.

Deleting a person's account deletes their reviews. Deleting a product or a course deletes its reviews.

## Moderate reviews

**Admin → Reviews** lists every review, newest first, with the reviewer's name and email, what it's of and why it's verified. Filter by product, course or the community, and by state: **Visible**, **Hidden** or **No longer verified**. Search by the words in a review or the reviewer's name or email.

- **Hide** asks you for a reason. The review leaves your pages and the average at once. The reviewer is told, with your reason, in their members' home and by email.
- **Show again** puts a hidden review back.

You can't edit a review or delete one: a review says what its writer wrote, or it isn't shown. Each hide and show is recorded in the [audit log](/docs/single-sign-on-and-the-audit-log).

## Settings

In **Admin → Reviews → Settings**:

| Setting | Default | What it does |
| --- | --- | --- |
| Ask a buyer this many days after their order is paid | 7 | When the ask appears in members' home and the email goes. 0 asks as soon as the order is paid. |
| Also ask by email | On | Off, people are only asked in their members' home. |
| A member can review the community after this many days in it | 30 | Counted from their first visit to the community. |

## The demo login

The read-only demo account sees reviews with each reviewer's initials instead of their name, on your pages and in Admin → Reviews, where email addresses are masked too and a hidden review's words aren't shown. It can't write or hide a review.
