---
title: Members' home
summary: Each signed-in member's own page on the site, at /home (Site settings → Members' home changes the address): where to pick up their course and video, their courses with progress, downloads, membership with Manage billing and a two-step cancel through billing, orders with receipts and tracking, their newsletter choices and their profile, with a page of their own at /members/<handle>; designed once in the editor, rendered on the server for the member, and where a sign-in from the site lands.
area: Product
order: 44
---

## What it does

Members' home is the page a member sees when they sign in from the site, at `/home`. It's a
page in the site's own look, designed once in the editor, and it shows only that member's own
things. Part A1 of PRD 101 is the home itself and where sign-ins land. Part A2 adds each
member's profile and their page at `/members/<handle>` (see [Profiles](#profiles)). Comments
come later.

Members see, each section only when it has something in it:

- **Continue**: the most recent unfinished course they can still open, as a big card with the
  lesson, "Resume at 4:12" (where its video stopped) and their progress. On a phone it's the
  first thing on the page, full width;
- **Your courses**: courses they've started, most recent first, with lessons done and a link to
  where they left off. Under **Included in your plan**: courses their plan opens that they
  haven't started;
- **Downloads**: the files from their paid orders, each with a fresh link that works for seven
  days, and gated downloads they asked for with their account's address (once it's verified);
- **Membership**: the plan of their workspace, what it includes (the plan's courses), when it
  renews, ends or the trial ends, and a payment that failed. Owners and admins of the workspace
  get **Manage billing** (Stripe's portal, coming back to members' home) and **Cancel
  membership**, which asks first ("Keep it" or "Continue to cancel") and then opens Stripe's own
  cancel step. With nothing open, the plans they can buy, through the paywall's checkout. A
  plan a store bundle gave for some months (PRD 93, part D2) shows with its end ("Pro prepaid
  until 2 Mar 2027, from a bundle. It won't renew."); a subscription a bundle started shows as
  any subscription;
- **Orders**: their last ten orders with where each stands, opened in place for its items,
  totals and tracking, and a link to the full receipt in Account → Orders;
- **Email**: their newsletter subscription by their account's address: every issue or only some
  topics, and **Unsubscribe from everything**. Someone not on the list gets **Subscribe**, with
  the newsletter's consent line. Only a verified address can change it. There's no digest;
- **Profile**: their photo, display name, handle, bio, location, links and who sees them, with
  **View your page** (see [Profiles](#profiles)).

A member with nothing yet sees "Nothing here yet" and **Start here**: up to three courses that
are free or free with an email, the newsletter and up to three products. A signed-out visitor sees "Your members' home" and a
Sign in button that comes back to it.

The welcome has **Open the app** for members who use the product too (the block's switch hides
it), and **Community** once the member can read one of the community's spaces (PRD 102), at
the community's current address. The browser asks the community for it after the page loads,
so it never links to an empty or locked community. Staff, meaning accounts with the `admin` or `viewer` role (the read-only demo is a viewer),
always open the app after signing in, whatever the landing choice. That includes SSO, Google,
GitHub and emailed-link sign-ins. Other product users who sign in from a site page land where
the owner chose, like members. The codebase has no clean way to tell a product user from a site
member: site plans are the same workspace billing plans the app sells. So the exception is
limited to staff for now, and that decision is waiting on the product owner.

Members' home is **ready** once its page is in Admin → Pages and published. Until then, sign-ins
land in the app, and its address shows whatever it showed before. `/home` used to be the home
page's other address (`/home` and `/` both served the home page), and until members' home is
ready it serves the home page again. Admin → Site settings → Members' home says so while it
isn't ready.

Admins can, in Admin → Site settings → **Members' home** (`/admin/site/members`):

- change its address (`/home` by default; one to three parts, like a page's). An address a page,
  or a language's pages, already use is refused, and so is one the app uses;
- choose where a sign-in from the site lands: **Members' home** (the default), **The app** (the
  dashboard) or **The page they came from**.

The page itself is Members' home in Admin → Pages, badged Members, with "/home, for each
signed-in member" for its address (its slug is `account/members-home`). It's edited like any page and can't be deleted. Its blocks
are the editor's Members' home group: Members' welcome, Continue learning, Your courses, Your
downloads, Your membership, Your orders, Your email, Your profile and Start here. In the editor
each shows sample content, so the whole design can be checked. The Member's page
(`account/member-profile`, badged Members, "/members/…, for each member's profile") is the
design every member's page uses: one Member's page block, edited like any page and never
deleted.

## How it works

**Where a sign-in lands** (`apps/web/src/features/members/landing.ts`). The router notes the page
a tab was on before it opened the sign-in form (`noteNavigation`; on a full page load, the
referrer from the same origin). After any sign-in (password, two-factor, emailed link, passkey,
Google or GitHub, SSO), `landingAfterSignIn` decides, once the cache is reset and the new session
is read:

1. a `redirect` the form came with always wins: a locked lesson, a paywall, the cart, or an app
   page that asked for a session;
2. a form opened from the app, or straight from its address, opens the app, as before;
3. staff (`opensAdmin(role)`: `admin` or `viewer`) open the app;
4. anyone else who opened the form from a site page goes where the owner chose
   (`membersLandingPath`): members' home (only once it's ready, else `/dashboard`),
   `/dashboard`, or back to that page.

Social, emailed-link and SSO sign-ins leave the browser, so who signed in isn't known when the
form sends them. One started from a site page comes back to `/sign-in/done?from=<page>`
(`signInCallback`), and that route makes the same decision. One that came with a `redirect`
comes back to it, and any other comes back to `/dashboard`.

The landing choice and `ready` are read from `GET /api/site/members-home` (public, cached for a
minute). The sign-in form fetches them when it opens, so they're ready before the sign-in
finishes. New accounts still go through onboarding: sign-up is unchanged.

**Ready.** `membersHomeReady` (in the members service) is true when the page
`account/members-home` exists and is published. The public and admin settings answers carry it
as `ready`. Until it's true, the pages API, the server render and the landing all act as if
members' home weren't there.

**The page.** The template's Members' home page (`account/members-home`,
`packages/contracts/src/site-template/pages/members.ts`) has no address of its own
(`pageHasAddress` is false), like the store's and newsletter's system pages. It lives under
`account/`, a first segment no page has ever been able to take. `account` was reserved before
slugs could have more than one part, so the template page can never take over a site's own page.
The pages API asks `membersHomePages` first. At members' home's address, once it's ready, it
serves this page with `path` beside it, `Cache-Control: private, no-store` and
`X-Robots-Tag: noindex`. It never shows in the sitemap,
search or llms files. The server render (`app.ts`) always renders it for the person asking,
never from the shared cache, so one member's home is never served to another. The blocks read
`GET /api/members/home` through TanStack Query (`features/members/queries.ts`).

**The answer** (`apps/server/src/modules/members/service.ts`). `GET /api/members/home` reads the
session's own user and builds the whole home in one answer from the parts that own each thing.
It only reads them; the newsletter choices go through the audience's own functions.

- Courses and Continue from courses: enrolments and progress, with the access the course gives
  now (a course they lost access to isn't offered to continue). Included: published courses a
  paid plan of theirs opens and they haven't started.
- Downloads from the store (`modules/store/member-downloads.ts`): the digital lines of their
  paid (or partly refunded) orders, through the orders' own `downloadableItems` and
  `downloadLinks`, signed with `BETTER_AUTH_SECRET` and expiring after `orderLimits.downloadDays`.
  Gated downloads by their verified address, from the audience's requests.
- Membership from billing's `summary`. The workspace is the first one with an open subscription
  that they own or administer, else any with an open subscription; then one with a running
  prepaid term from a store bundle (`runningGrants`), theirs to manage first, whose plan and end
  come back as `prepaid`. Without one, it's the
  workspace a paywall's checkout would bill (the paywalls' `payer`: one they manage without an
  open subscription, their active one first), so Upgrade bills the workspace the card names.
  For the read-only demo account, a workspace that isn't the demo's reads by its initials
  (PRD 114).
  Failing that, their first. On Free with nothing to buy, the section is hidden. `manage` needs billing
  switched on, owner or admin, and a Stripe customer; `cancel` also needs an open subscription
  that isn't already ending. Upgrades show only with nothing open, and leave out any plan a
  running prepaid term already gives (its plan and those before it: `prepaidCovers`), since
  billing would refuse it.
- Orders from the store's buyer orders, the newest ten.
- Email from the audience's subscriber row for their address, only once it's verified, and the
  newsletter's topics.
- Offers only when every section is empty (`membersHomeEmpty`).

The number of queries doesn't grow with how much a member has.

**Routes** (`apps/server/src/modules/members/routes.ts`). Every member route takes the user from
the session; none takes an id from the request.

| Route | Who | What |
| --- | --- | --- |
| `GET /api/members/home` | signed in | the member's home (`MembersHome`), `private, no-store` |
| `PUT /api/members/home/email` `{ topics }` | verified address | every issue (`null`) or some topics; 404 if not on the list |
| `POST /api/members/home/email/unsubscribe` | verified address | unsubscribes from everything |
| `POST /api/members/home/email/resubscribe` | verified address | back as they left, after an unsubscribe |
| `POST /api/members/home/email/subscribe` `{ consent, elapsedMs? }` | verified address | a pending signup and the confirmation email, as any signup |
| `GET /api/site/members-home` | anyone | `{ path, landing, ready }` |
| `GET`, `PUT /api/admin/site/members-home` | admins (`requireAdmin`) | the settings and `ready`; 409 for a page's or a language's address |

Signed out gets 401. An unverified address gets 403 on every email route, Subscribe included.
The email routes share a rate limit of 20 in ten minutes. Subscribe runs the signup forms' bot
check: `elapsedMs` is how long the button was on screen. An answer faster than
`audienceLimits.signupFillMs`, or one without a timing, gets a "sent" reply, but no one is
emailed or listed.

**Billing's portal** takes an optional body (`billingPortalInputSchema` in
`packages/contracts/src/billing.ts`): `returnPath`, a page of the site to come back to, and
`flow: "cancel"`, which opens Stripe's cancel step for the open subscription (409 when there's
none, or it's already ending). Without a body it returns to the Billing tab, as before. Stripe's
webhook still writes the subscription: members' home only reads it.

**Storage.** `site_settings.members_home` (JSON, `{ path, landing }`, migration
`0086_members-home.sql`). A saved value a later build refuses reads as the default. Saving is
audited as `site.members_home_updated`. `members` is a reserved first segment, kept for
profiles. A site page made before that keeps answering at its address.

## Profiles

Part A2 of PRD 101 gives each member a profile and a page of their own at `/members/<handle>`.

**Members** edit theirs in members' home's **Profile** section:

- a **photo**: Add a photo, Change photo or Remove photo, once the profile is saved. A JPEG,
  PNG, WebP, AVIF or GIF; the browser shrinks it to 1024 px, and the server crops it to a
  512 px square WebP without its metadata (where it was taken, the camera);
- a **display name**: empty shows their account's name;
- a **handle**, their page's address: lowercase letters, numbers and single hyphens, 3 to 30
  characters, unique, never one of the site's own words (admin, support, staff, members…).
  Until the first save it's a suggestion from their name. It can change once every 30 days, and
  the old address keeps working;
- a **bio** of up to 300 characters (line breaks kept), an optional **location**, and up to
  five **links**, https only, each with an optional label;
- **who sees it**: Members only (the default), Public or Hidden, each with a line saying what
  it means.

A read-only account (the demo) sees the form but can't save it.

**Their page** shows the photo (or initials), name, @handle, location, "Member since", bio and
links (new tab, `rel="nofollow ugc"`). The member sees who can see it and **Edit your
profile**; an admin sees **Open in Admin**. A visitor who may not see it gets the page's
**No profile here** heading and text (editable in the editor), with Sign in and Create an
account when signed out. The page is never indexed.

**Beside community posts** (PRD 102) a member shows with their profile's name, and its photo
and a link to their page as it allows. With no photo of their own, their account's picture (a
Google one, say) shows where the profile's photo would.

| Who sees it | Their page | Beside their posts |
| --- | --- | --- |
| Members only | signed-in accounts, the member and admins | name, photo and link for signed-in viewers |
| Public | anyone with the link | name, photo and link |
| Hidden | the member and admins only | name only, no photo or link |

A banned member's page shows to admins only, and their posts show their name only.

The read-only demo login (`viewer`, PRD 114) is anyone's, so a real member's members-only page
doesn't open to it, as if it were signed out (`linksFor` asks `privacyFor(viewer).shows`): only
its own and the demo seed's members-only profiles do. Public ones still open to it, as to
anyone. Beside posts, `community/privacy.ts` shows a real member to it by their initials, with
no photo and no link to their page.

**Admins**, in Admin → Users, get a **Profile** section in the user's inspector: the handle
(linking to the page), names, who sees it, photo, bio, location, links and dates. **Change…**
edits any field and takes off links that break the rules; **Take photo off** deletes the photo;
**Reset…** clears the display name, bio, location, links and photo and gives a new
`member-…` handle, its old addresses no longer working. Who sees it stays, and the member can
pick a handle again at once. A read-only account
(`viewer`) sees a real member as the users list does (`privacyOf`, PRD 114): the names by their
initials, the handle by its first letter (`maskEmail`), who sees it and the dates; the bio,
location, links and photo are empty (`masked`), and there's nothing to change. The demo
seed's members and its own account read in full.

**Storage.** `member_profiles` (one row per member who saved, keyed by `user_id` and deleted with
the account: handle (unique), display name, bio, location, links, `avatar_id` → `media_assets`,
visibility, `handle_changed_at`) and `member_handle_redirects` (an old handle → its member),
migration `0098_member-profiles.sql`. A deleted account's photo stays in Media → Profiles, with
no uploader, until someone deletes it there: nothing tells the media library an account went.

**Handles** (`apps/server/src/modules/members/profiles.ts`). A handle is claimed inside the save's
transaction under an advisory lock on the handle, checked against both tables, so two members
never get one and nobody takes another's old handle. A member can take back their own old one.
A change keeps the old handle in `member_handle_redirects` and sets `handle_changed_at`; another
within 30 days gets 409 with the date it's free. An admin's change leaves no redirect and
doesn't start the member's month. A reset deletes every redirect.

**The page.** The template's Member's page (`account/member-profile`, in
`site-template/pages/members.ts`) has no address of its own, like members' home. The pages API
asks `memberProfilePages()` for any `/members/<handle>` and serves it with `memberProfile:
{ handle }`, `Cache-Control: public, max-age=60` and `X-Robots-Tag: noindex`: it holds no one's
details, so it caches like any page. The MemberProfile block asks `GET
/api/members/profiles/{handle}` in the browser, which answers the profile as this visitor may
see it, `moved` for an old handle (only to someone who may see the profile), or 404 with no
hint whether it exists. The block then replaces the address with the new one. An old handle
never gets a real 301: browsers keep those, and the handle can be live again (its member takes
it back, or a reset frees it for someone else). `members` is a reserved first segment, so no
page can have these addresses.

**The photo** is a private file in the media library's **Profiles** folder, uploaded by the
member, so it's never served from a public address and its original never at all. Its link is
signed for that one file (an HMAC over the asset, the file and the expiry) and stays the same
until the end of the next day, so pages that show it cache and a link opens nothing else.
Replacing or removing a photo deletes the old file. Organisation logos and profile photos share
the crop (`modules/media/square.ts`).

**Community authors.** `createCommunity(db, { profiles })` lays each author's profile card
(`profiles.cards`) over their account's name and image in feeds, threads, search and
notifications; a card with no photo of its own keeps the account's image where the profile
would show one. Mentions, the mention picker and the reactions list still show account names.

| Route | Who | What |
| --- | --- | --- |
| `GET /api/members/profile` | signed in | their own profile, saved or the suggestion (`MyProfile`), `no-store` |
| `PUT /api/members/profile` | signed in, not read-only | saves it; 409 for a taken handle or one changed in the last 30 days; 30 in 10 minutes |
| `PUT /api/members/profile/avatar` | signed in, profile saved | the image as the body, up to 900 KB; 409 unsaved, 413, 415, 422; 10 in 10 minutes |
| `DELETE /api/members/profile/avatar` | signed in | takes the photo off and deletes it |
| `GET /api/members/profiles/{handle}` | anyone | `ProfileView` as this visitor may see it, or 404; `no-store`, `noindex` |
| `GET /api/admin/members/profiles/{userId}` | admins and viewers (`requireAdmin`) | `AdminProfile`, a real member `masked` for a viewer |
| `PATCH /api/admin/members/profiles/{userId}` | admins | any field, or `removeAvatar`; audited as `user.profile_updated` with the fields' names |
| `POST /api/admin/members/profiles/{userId}/reset` | admins | resets it; audited as `user.profile_reset` with the handle it had |

## Where it lives

| Path | What it holds |
| --- | --- |
| `packages/contracts/src/members-site.ts` | The page's slug, the address and landing schemas, `atMembersHome`, `membersLandingPath` and the app's own path segments. |
| `packages/contracts/src/members-home.ts` | The home's answer (`MembersHome`), `membersHomeEmpty`, and the email inputs. |
| `packages/contracts/src/site-template/pages/members.ts` | The Members' home system page. |
| `packages/db/src/schema/pages.ts` | `site_settings.members_home`. |
| `apps/server/src/modules/members/` | The service that builds the home, the member, public and admin routes, and the pages API's hook. |
| `apps/server/src/modules/store/member-downloads.ts` | A buyer's downloads across their orders, through the orders' helpers. |
| `apps/server/src/modules/billing/` | The portal's optional `returnPath` and `flow`. |
| `apps/web/src/features/members/` | The blocks (`blocks.tsx`, `membership.tsx`, `orders.tsx`, `email.tsx`), the editor's samples, queries, styles and `landing.ts`. |
| `apps/web/src/features/admin/site-members.tsx` | Admin → Site settings → Members' home. |
| `packages/contracts/src/member-profiles.ts` | Profiles: handles and their rules, limits, who sees it, the inputs and answers, `profileAddress`. |
| `packages/db/src/schema/member-profiles.ts` | `member_profiles` and `member_handle_redirects`. |
| `apps/server/src/modules/members/profiles.ts`, `profile-routes.ts` | The profiles service (saving, handles, the photo, who sees what, cards, admin changes and reset), its routes, the redirects and the pages API's hook. |
| `apps/server/src/modules/media/square.ts` | The square crop shared with organisation logos. |
| `apps/web/src/features/members/profile.tsx`, `member-profile.tsx`, `profile-parts.tsx` | The Your profile block, the Member's page block and the avatar. |
| `apps/web/src/features/admin/user-profile.tsx` | The Profile section in Admin → Users. |
| `apps/web/src/features/auth/forms.tsx`, `two-factor.tsx` | The sign-in forms, which ask `landingAfterSignIn` where to go, and `signInCallback` where a social, emailed-link or SSO sign-in comes back to. |
| `apps/web/src/app/router.tsx` | `/sign-in/done`, where those sign-ins come back to and land. |

## Change it

### Move members' home

In Admin → Site settings → Members' home, type the new address and save. It answers there at
once, and the old address is free for a page. Links to members' home in the site's menus are
yours to update.

### Add a site installed before PRD 101

The page comes from the template. Add it with **Install site template** in Admin → Pages, or
the site patch, then publish it if it isn't already. Until it's there and published, sign-ins
land in the app and `/home` shows the home page, as it did before:

```bash
pnpm --filter @repo/server site:patch          # lists "/account/members-home" to add
pnpm --filter @repo/server site:patch --apply
```

The patch report names it by its slug, `/account/members-home`. It answers at the address in
Site settings, not at that slug.

### Add profiles to a site installed before part A2

The same patch adds the Member's page (`/account/member-profile`) and puts the Your profile
section on members' home, if its page is still as the template left it. On a members' home
someone has edited, add the **Your profile** block from the editor's Members' home group. Until
the Member's page is there and published, `/members/<handle>` is a not-found page.

### Add a section

Add what it needs to `membersHomeSchema`, read it in `createMembersHome` from the module that
owns it (by the member's id, or their verified address), and count it in `membersHomeEmpty`.
Add a block in `features/members/`, register it in `membersBlocks` and `membersBlockNames`, add
its name to `siteBlockNames` and put it in the template page, then run `pnpm --filter
@repo/server site:versions`. Give the block sample content for the editor.

## Rules

- Every member route reads the session's user. Never take a user, order or organisation id from
  the request, and test that one member can't read another's home.
- Members' home is never cached or indexed: `private, no-store` and `noindex`, rendered per
  request.
- A member's page holds no one's details: the profile is read in the browser, as that visitor
  may see it, and neither is indexed. An old handle says where it went only to someone who may
  see the profile.
- A profile photo is a private file behind a link signed for that file. Never give it a public
  address or serve its original.
- An admin's change to a profile is audited by the fields' names, never by what the member
  wrote.
- It only reads billing. Manage billing and Cancel go through billing's portal route, and
  Stripe's webhook writes the result.
- Downloads go through the store's own order helpers, so a cancelled or refunded order's files
  stop here as they do in Account → Orders.
- The newsletter changes only through the audience's functions, and only for a verified address.
  Subscribing is a double opt-in like any signup.
- A `redirect` the sign-in came with always wins over the landing choice. Staff (`admin`,
  `viewer`) always open the app otherwise.
- Members' home takes its address only once its page is published (`ready`). Never send a
  sign-in to it, or serve it, before then.
- System pages that answer at an address of the owner's choosing live under a first segment no
  page could ever have taken (`account/`), so they never take over a site's own page.

## Check it

```bash
pnpm --filter @repo/server exec tsx --test tests/unit/members-home.test.ts
TEST_DATABASE_URL=postgresql://... pnpm --filter @repo/server exec tsx --test tests/integration/members-home.test.ts
pnpm --filter @repo/web exec playwright test tests/e2e/members-home.spec.ts
pnpm --filter @repo/server exec tsx --test tests/unit/member-profiles.test.ts
TEST_DATABASE_URL=postgresql://... pnpm --filter @repo/server exec tsx --test tests/integration/member-profiles.test.ts
pnpm --filter @repo/web exec playwright test tests/e2e/member-profiles.spec.ts
```

For profiles, `tests/unit/member-profiles.test.ts` covers handles and the names they're made
from, profile addresses, what a member may save, the template page, the crop and the audit
rules. `tests/integration/member-profiles.test.ts` saves profiles, refuses taken, reserved and
too-soon handles, follows old handles (in the browser, never a 301), checks who sees a page
(visitor, member, viewer, admin, a banned member), uploads photos and checks a photo's link
opens only that file, masks Admin → Users for a viewer, audits an admin's change and reset, and
shows profiles beside community posts as each allows. `tests/e2e/member-profiles.spec.ts` fills
in a profile on members' home, adds a photo and opens the page, shows a page on a computer and a
phone without sideways scrolling, follows a moved handle, asks a visitor to sign in, and changes
and resets a profile in Admin → Users (masked for a viewer).

`apps/server/tests/unit/members-home.test.ts` covers the address rules, the landing choice
(ready or not), `atMembersHome`, the empty state, and the template page and its slug.
`apps/server/tests/integration/members-home.test.ts` covers a site whose members' home isn't
ready (the address shows what it did before, `ready: false`), then the whole home for a member
with a plan, a course in progress, an order and the newsletter. It also covers another member and
a signed-out visitor seeing none of it, the download link's owner and expiry, and the portal's
return, cancel flow and refusals. Then come a cancelled subscription, and the email routes,
including Subscribe's verified-address and bot checks. It checks that Upgrade's workspace is the
one the paywall's checkout bills, the server render per member, and the settings with their
403s, 409s and audit. `apps/web/tests/e2e/members-home.spec.ts` signs in from a site page on a
computer and a phone (Continue first, no sideways scrolling) and goes back to the page with that
choice. It checks that a sign-in opens the app while members' home isn't ready, or for an admin
or viewer, including through `/sign-in/done`. It also cancels in two steps and shows the empty
and signed-out states.
