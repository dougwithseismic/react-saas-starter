---
title: Members-only content
summary: Lock a page, a folder, a section, an answer or a component in your code to signed-in visitors, to the plans you choose, to anyone who gives their email or to people who bought something, sell a page on its own, design the paywall everyone else sees, let visitors in with free reads or early access, and see what's locked and what it earns.
section: Billing
covers-features: paywalls
covers-screens: /admin/paywalls
covers-settings: meter
covers-tools: list_paywalls, list_locked_pages, set_page_access, get_paywall_overview, set_answer_access, set_free_reads
covers-api: Paywalls
sources: apps/server/src/modules/paywalls/**, packages/contracts/src/paywalls.ts, apps/web/src/features/paywalls/**, apps/web/src/features/site/paywall/**, apps/web/src/features/editor/locked-block.tsx, apps/web/src/features/editor/paywall-panel.tsx
---

Members-only content puts parts of your site behind your plans. A **lock** says who gets in, and you can put one on a page, on a folder of pages, on a section of a page, on an answer, or on a component in a coded page. A **paywall** is what everyone else sees in its place. You design it like an overlay, with your plans, their prices and a sign-in link.

The server decides who sees what. If a visitor doesn't pass a lock, the locked part is cut out before the page leaves your server. It isn't in their HTML, in the page's data, in site search or in the files assistants read. It isn't hidden with CSS either.

::video{demo="paywalls" title="Members-only content"}

## Who gets in

Every lock has a rule:

- **Free with your email**: anyone who gives their email address. It joins your email list, and the page opens. See [Free with your email](#free-with-your-email).
- **Signed in**: anyone with an account, Free included. The paywall asks visitors to sign up.
- **Any paid plan**: members on any of your paid plans.
- **These plans**: members on the plans you tick, for example Team only.
- **This feature**: members on any plan with a feature, such as API access. If you add that feature to another plan later, that plan opens the lock too.
- **Bought a product**: anyone who bought one of the store products you pick, for example a guide's download or a course. The paywall lists them with a Buy button. See [Sell it once](#sell-it-once).

A member passes when any organisation they belong to is on a plan that opens the lock. The plan counts while it's active, while it's in a trial, and while Stripe retries a failed payment. A cancelled or unpaid subscription opens nothing. Admins always see everything. A plan given for a time also counts while it lasts: one an admin grants, or one an [automation](/docs/automations#automations-for-people)'s **Give access** step grants, which its **Take access** step ends.

A read-only **Viewer** account (a demo login, for example) sees the live site as a visitor on its own plans does. It can still read every page's draft in the admin, locked parts included, so don't give a viewer login to anyone who shouldn't read your members' content.

A members-only podcast episode follows its newsletter post's lock: only people who pass it can play the audio on your site. In a member's private podcast feed, the lock is checked each time their podcast app asks, so when their plan ends, the episode drops out of the feed and stops playing. See [Podcasts](/docs/the-newsletter#podcasts).

## Lock a page

1. Open the page in the editor, and open **Page settings**.
2. Under **Access**, choose **Make it members-only**.
3. Choose who can see it.
4. Choose the **Paywall** to show. Leave it on the site's default unless this page needs its own.
5. Choose what's **Shown above it**: nothing, the first section, or the first few sections. A teaser of the first section helps the page get found in search, and gives visitors a reason to sign up.
6. Choose **Save**.

The lock takes effect at once, without publishing, and the change is recorded in the audit log. In **Admin → Pages**, a locked page shows a **Members** badge, and its details say who can see it.

## Lock a folder

In **Admin → Pages**, open a folder's menu and choose **Make it members-only**. Every page in the folder follows the folder's setting, including pages you add later. A page can still have its own setting:

- set it to **Everyone** to keep it open inside a locked folder, for example a free sample chapter;
- set it to another rule to lock it differently;
- choose **Same as** the folder (for example **Same as /guides/**) to follow it again.

If a folder is renamed, its setting moves with it. If its last page leaves, the setting goes too.

## Lock a section

To lock part of a page, add a **Locked** block from the **Members** group in the editor's Insert tab. Drag the blocks you want to lock into it. In its settings, choose:

- **Who can see it**, with the same rules as a page;
- what **Others see**: **A paywall** shows a paywall in the block's place, and **Nothing** leaves the block out for them entirely;
- which **Paywall** to show.

On the canvas the block carries a badge saying who it's for. It copies, pastes and undoes like any other block. Locked blocks work in the header, the footer and overlays too.

## Lock an answer

An answer's question and short answer always show, to everyone, search engines and assistants included, so the answer can still be found. Its full explanation can be locked:

1. Open the answer in **Admin → Answers**.
2. Under **Access**, choose **Make it members-only**.
3. Choose who can read the explanation, the paywall, and any lead-ins (below).
4. Choose **Save**.

Like a page's, it applies at once and is recorded in the audit log. Visitors without access see the paywall where the explanation would be.

## Lead-ins: let visitors read before they pay

A lock can let people in before they subscribe. Choose these under **Lead-ins** when you set who can see a page, a folder or an answer.

### Free reads

Tick **Free reads** to let visitors open the page with one of their free reads this month. Set how many free reads a visitor gets in **Admin → Paywalls**, from 0 to 30 a month (3 to start with). 0 turns free reads off everywhere.

- A visitor reading a page on a free read sees all of it, with a note where the paywall would be, such as "2 of 3 free reads left this month", and your plans.
- Reading the same page again in the same month doesn't use another read.
- Once they're used up, the page stays locked, with a note saying so above the paywall. Free reads start again on the 1st of the month, in your site's time zone.
- Reads are counted on your server, not in the visitor's browser. Signed in, they count against the account, so signing out or clearing cookies doesn't give anyone more. Signed out, they count against a cookie for that browser (see [Cookies](#cookies)).
- Search engines and other bots never use free reads, and they see the locked page like any visitor without access. Admins aren't counted.
- Free reads open the page's own lock. A Locked section inside the page still follows its own rule.
- Course lessons never use free reads: a course decides who can take it.

### Free with your email

Choose **Free with your email** as the rule. The paywall then asks for an email address instead of a plan, with the consent line from your email list and a checkbox for it.

- When a visitor gives their address, the page opens straight away for the rest of their browser session, and they're added to your email list as a subscriber from "paywall". The confirmation email is your list's usual one.
- Once they confirm their address, the page stays open in that browser for good.
- A signed-in visitor gives their account's address. If they haven't verified it yet, the paywall asks them to do that first, and nothing is sent, so nobody gets in with someone else's address. Once their address is verified and confirmed on your list, the lock opens for them on any device.
- Members on a paid plan pass without giving their email.
- It uses the same checks as your other signup forms against bots and repeated sends.

### Early access

Tick **Early access** and choose a date and time to make a lock "members first, everyone after". Until then, the lock works as usual. From then on, the page is open to everyone, without publishing or deploying anything.

- The date is in your site's time zone (Admin → Site settings). The editor shows it written out with the zone, such as "09:00 GMT on 15 December 2026", and your own time if it's different.
- Visitors without access see when it opens on the paywall, such as "Members first. Open to everyone from 09:00 GMT on 15 December 2026."
- It works on pages, folders, answers and Locked sections.
- When the time comes, the page, site search and the files assistants read all include the members' part, and caches don't keep the locked version past that moment.

## See it as your visitors do

When a page has a lock, a **Viewing as** menu appears in the editor's toolbar. Switch between **Has access**, **Everyone**, **Signed in (Free)** and each of your plans to see the page as each of them would. This changes only your view, and nothing is saved.

On the live site, admins see every page in full. To see a page as a visitor without access, add `?viewing=everyone` to its address. You can also use `?viewing=signedIn`, or a plan's id such as `?viewing=pro`. Preview links show the locked state, because that's what most people you share them with would see.

## Design the paywall

Paywalls live in **Admin → Overlays**. Choose **New overlay**, then a paywall starter:

- **Subscribe to keep reading** sits in place of what's locked, with the text above fading into it;
- **Members only** sits over the page, which fades behind it. On phones it's a sheet from the bottom;
- **Upgrade** asks members who are already signed in to move to a plan that opens the lock;
- **Free account** asks visitors to sign up for free.

Design it in the editor like any overlay. Under **Overlay → Design**, choose whether it **Shows** **In place** or **Over the page**. In place, it can fade what's above it. Over the page, it has a backdrop and a **Back to** link to your home page (not on the home page itself), and visitors can't close it. A page shows one paywall over it at most: the page's own lock's, or else the first one that shows over the page. Any other locked part of the page shows only its place and what opens it.

A paywall has three blocks of its own, which it can use and pages can't:

- **Why it's locked** says what opens it, such as "This is included with Pro". Write your own words, or leave it empty to have it written from the lock;
- **Plans** shows the plans that open the lock, each with its price, what's included and a button. Write `{plan}` in a button's words to include the plan's name. When a plan has a yearly price too, a **Monthly** and **Yearly** choice sits above the plans, with what a year saves, and the button checks out the price chosen, after sign-up if the visitor has no account yet;
- **Sign in** is for members who already have an account.

Write `{page title}` anywhere in a paywall's text to include the title of the page it's on.

Turn on **The site's default** under **Where it shows** to make this paywall the one every lock shows unless the lock names another. Before you choose a default, the first published paywall is used. If no paywall is published yet, locks show a plain message with your plans, so nothing locked is ever shown by mistake.

Like other overlays, a paywall can be translated and scheduled. **Test it…** in its menu makes a draft split test with **Subscribed** as its goal. It shows only where a lock asks for it: nothing opens it by itself or from a link.

## Sell it once

You can open a lock with a one-off purchase instead of a plan.

**Bought a product.** Choose it as the rule, then search for up to 20 of your store's products. A buyer passes once their order is paid, whatever plan they're on. The paywall lists each product that's on sale with its price and a **Buy** button, which puts it in the basket and goes to checkout. After paying, the order's page has a link back to the page they were reading. A product with options to choose opens its own page first.

**Pay to unlock.** To sell one page by itself, open its **Page settings**, choose **Access**, then **Pay to unlock**, and set a price. Saving puts the page on sale at once:

- The page gets its own store product, which is never listed in your shop. You'll see it in **Admin → Store** with the kind **Page**.
- The paywall shows "This page" with its price and a Buy button. Buying needs an account, so a signed-out visitor creates one first and comes back.
- Each account buys it once. It shows in **Account → Orders** with a link to the page.
- The Access settings show how many people bought it.

Choosing another rule later takes the page off sale. Its buyers' orders stay, and if you sell it again it's the same product at the new price.

A purchase counts while its order stands. A full refund, a cancelled order or a line you take back from the order closes the lock again. A buyer who checked out as a guest gets in once they create an account with the same email address and confirm it.

Payments go through Stripe, as all store orders do. Without Stripe keys, the Buy button shows the store's checkout preview instead of taking payment. A rule naming products can't be used on a newsletter post, as the email's reader isn't known.

## How visitors subscribe

1. A visitor who isn't signed in chooses a plan, and signs up or signs in.
2. They come back to the page, and Stripe Checkout opens for the plan they chose.
3. After paying, they're back on the same page, at the same place, and it opens within a few seconds. Stripe's webhook writes the subscription, and the page asks until it has.

A visitor who's already signed in goes straight to Checkout. The plan buttons are plain links until the page's code loads, so they work as soon as the page appears. If the visitor leaves Checkout without paying, they're back on the page and nothing changes.

The subscription goes to an organisation the visitor owns or manages that doesn't already have a subscription, their active one first. With more than one organisation, the plans say which one is billed. A visitor who doesn't own or manage an organisation is asked to name one first. If theirs already has a subscription, they're pointed at its billing page to change plan there. Prices and taxes are your plans' own, as in [Plans and billing](/docs/plans-and-billing). The free trial is once per buyer: there's none for an organisation that has had a subscription, or for someone who owns or manages another organisation that has.

## Search engines and assistants

- A locked page stays in your sitemap and in search results, with whatever you show above its paywall.
- The page is marked as paywalled content, as Google asks, so showing search engines less than members see doesn't count as cloaking.
- Site search, `llms.txt`, `llms-full.txt` and translations only include what everyone can see.
- A locked page's answer is never kept by browsers or caches for a signed-in visitor, so a member never sees someone else's version, and a new member never sees the locked version from before they paid.
- If you serve the site through a CDN, a change to who can see a page reaches the CDN's copy when it next checks with the site, as after publishing.
- A page or answer with free reads is never kept by caches for a visitor reading it, so nobody sees a page opened on someone else's free read.

## Cookies

Free reads and **Free with your email** use two first-party cookies, set only when a visitor opens a page that needs them:

- `site_reader` holds a random id for the browser, signed by your server, so its free reads and the email it gave can be counted. It carries no personal data and lasts a year.
- `site_reader_email` opens **Free with your email** locks for the browser session after a visitor gives their address. It goes when the browser closes, and after 12 hours at most.

They're needed for these features to work, so the cookie banner's **Ask first** doesn't hold them back. Neither is used for analytics or A/B tests. Read counts older than two months are deleted, and so are browser ids over a year old that were never linked to an account or an address.

## What's locked, and what it earns

**Admin → Paywalls** shows everything in one place:

- **What's locked**: every locked page and folder, pages with Locked sections, and locked answers, with who can see each one and its lead-ins.
- **Free reads**: how many a visitor gets each month, and how many were used this month by how many readers.
- **What it earns**: shows, clicks, subscriptions, trials and new monthly revenue from your paywalls in the last 30 days, by paywall and by page, and how many addresses visitors gave on paywalls and how many confirmed.

Every number comes from what happened on your site. Until something has, the page says so.

### Each paywall's results

Open a paywall in **Admin → Overlays** to see its results for the last 7, 30 or 90 days:

- how often it was shown and clicked;
- the subscriptions it started, and its subscription rate;
- the new monthly revenue those subscriptions brought;
- all of this by day, and by page, plan, device and where the visit came from.

The counts are the same as the paywall events in **Admin → Analytics**: **Saw a paywall**, **Clicked a paywall** and **Subscribed from a paywall**. Stripe's webhook counts a subscription once, when it starts, so a renewal or a webhook delivered twice is never counted again.

## In coded pages

For a page you write in React, wrap the locked part in `<Locked>`:

```tsx
// apps/web/src/app/router.tsx
import { loadLock } from "../features/site/paywall/code";

const reportsRoute = createRoute({
  getParentRoute: () => publicRoute,
  path: "/reports",
  // Asks the server first, so the first HTML already has the right part.
  loader: () => loadLock({ plans: ["team"] }),
  component: Reports,
});

// The page's component
import { Locked } from "../site/paywall/code";

export function Reports() {
  return (
    <Locked rule={{ plans: ["team"] }} title="Team reports">
      <TeamReports />
    </Locked>
  );
}
```

`rule` takes the same rules as the editor: `{ signedIn: true }`, `{ paid: true }`, `{ plans: ["pro", "team"] }` or `{ feature: "apiAccess" }`. Add `paywall` with a paywall's id to show a particular paywall, or leave it out to use the site's default.

The server decides whether the visitor passes. A coded component's code still ships in the page's JavaScript, though, so use `<Locked>` for upsells and layout, not secrets. Keep private data behind an API that checks the visitor's plan on the server, as billing's entitlements do.

## For agents

Agents can see and change locks through the agent tools:

- `list_paywalls` lists the paywalls, how each shows, which is the default, and its last 7 days.
- `list_locked_pages` lists every locked page, why it's locked, and the folders that set access.
- `set_page_access` locks a page, opens it, or makes it follow its folder again, with free reads and early access if you like. It can lock a page to people who bought products (their ids from `list_products`), but putting a page on sale by itself is done in its Access settings. It changes the live site at once, so it's off until an admin turns it on in **Admin → Agent tools**. Every call is recorded in the audit log.
- `get_paywall_overview` reads **Admin → Paywalls**: what's locked, the free reads and this month's use, and what the paywalls earned.
- `set_answer_access` locks or opens an answer's explanation, and `set_free_reads` sets the free reads a month. Both are off until an admin turns them on, and recorded in the audit log.

A paywall's words are an overlay's, so agents edit them with `get_page_text` and `propose_page_edit`.
