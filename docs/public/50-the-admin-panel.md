---
title: The admin panel
summary: What each Admin screen does, who can open it, the content editor role, and the passkey step-up, audit log and read-only viewer role that keep admin changes safe.
section: Operate
covers-features: admin-panel
covers-screens: /admin, /admin/setup, /admin/users, /admin/organisations, /admin/subscriptions, /admin/alerts, /admin/audit
covers-settings: alert
covers-tools: get_admin_overview
covers-api: Admin
covers-env: ADMIN_PASSKEY_STEP_UP, DEMO_EMAIL, DEMO_PASSWORD
sources: apps/server/src/modules/admin/**, apps/server/src/modules/audit/middleware.ts, apps/server/src/modules/audit/routes.ts, apps/server/src/modules/audit/agent-tools.ts, apps/server/src/modules/alerts/**, packages/contracts/src/admin.ts, apps/web/src/features/admin/nav.ts, apps/web/src/features/admin/users.tsx, apps/server/src/middleware/content-editor.ts, apps/server/src/modules/admin-search/**, packages/contracts/src/admin-search.ts, apps/web/src/features/admin-search/**, apps/web/src/features/shell/command-menu.tsx
---

The admin panel at `/admin` is where you run the business: users, organisations, subscriptions, pages, answers, analytics, the audience, experiments, affiliates and agent tools, in one place. Only accounts whose role is `admin` or `viewer` can open it, and a content editor opens its Pages and Media. The server checks the role on every request; hiding the panel in the web app is not what protects it.

::video{demo="admin-panel" title="Admin panel"}

## The screens

| Screen | What you do there |
| --- | --- |
| Overview | Right now (who's on the site with its last half hour, today's sign-ups, orders and takings with a chart of the day and the change on yesterday, an event on now, an open incident), then counts of people, revenue and content, each linking to its screen, and the tests running or ready to call |
| Setup | What's switched on and what's left (basics, payments, email, sign-in, site and agents), with the next step for each |
| Pages | Create, edit, publish and delete site pages, in folders, several at once; duplicate a page; password-protect a folder; save pages as templates and start new ones from them; share a draft with a preview link; schedule a publish or unpublish; install the site template |
| Overlays | Make modals, drawers and banners, copy the link that opens each, unpublish or delete them; see [Overlays](/docs/overlays) |
| Experiments | The test dashboard, new tests and results |
| Answers | Write and publish answers; manage authors and topics |
| Glossary | Write and publish terms, see where each is linked from, and what visitors searched for but didn't find; see [The glossary](/docs/the-glossary) |
| Analytics | Traffic, bounces, events and the content report |
| Live | Who's on the site now, the last half hour minute by minute, their devices, top pages, sources and countries, then each visitor: their page, where they came from, country, device, time on site and, when signed in, who they are; see [Analytics and the audience](/docs/analytics-and-the-audience) |
| Audience | Subscribers, enquiries and downloads |
| Paywalls | What's locked and its lead-ins, the free reads a month and this month's use, and what paywalls earned in the last 30 days; see [Members-only content](/docs/members-only-content) |
| Affiliates | Applications, affiliates, groups, invites, commissions, statements and payouts |
| Reviews | Every verified review of a product, a course or the community, by thing and state; hide one with a reason or show it again, and set when people are asked; see [Verified reviews](/docs/verified-reviews) |
| Users | Search users, see their organisations, sessions and profile, change roles, impersonate, ban, end sessions, change or reset a profile |
| Organisations | Search organisations and see each one's members and plan |
| Subscriptions | Read subscriptions as Stripe last reported them (read-only) |
| Gifts | Gift memberships sold, redeemed, still waiting and refunded, with each one's buyer, recipient and workspace (read-only); see [Gift memberships](/docs/gift-memberships) |
| Site settings | One page each: General (site name, summary, share image, icons, Search Console tag, extra robots lines), Custom code, Cookie banner, Languages, Countries, Redirects, Response headers and Files |
| Emails | Every account email: reword its subject, preview line and words with the values it's given, preview it, send yourself a test, load an earlier version or reset it (see [Email](/docs/email)) |
| Alerts | Where alerts go (Slack or any HTTPS webhook), which events send one, and recent deliveries |
| Automations | A weekly report and a note on every publish, by email, Slack or webhook, with a log of every run (see [Automations](/docs/automations)) |
| Agents | Agent tools: set each one Off, Approval or On, approve or decline proposals, read their calls, run one yourself |
| Audit | Every admin change, newest first |
| Docs | Your team's internal notes on the codebase |

The sidebar groups the screens under Site, SEO, Growth, Customers and Settings. Click a group's heading to fold it away; your browser remembers, and a folded group still shows the screen you're on. ⌥1 to ⌥9 switch to the first nine screens, in sidebar order. Search, page and the selected row live in the address, so you can share a link to exactly what you're looking at. The menu at the top left also switches the theme.

The full-window page editor and variant editor open from Pages and Experiments. See [Edit pages in place](/docs/edit-pages-in-place) and [A/B and bandit tests](/docs/ab-and-bandit-tests).

## Find anything with ⌘K

Press **⌘K** (Ctrl+K on Windows and Linux) anywhere in the admin, or **Search** in its top bar, and type what you're after. The bar finds:

- **Screens, tabs and settings**, by their names and the words people use for them: "gdpr" finds the cookie banner, "smtp" the newsletter's email provider, "webhook" the Stripe webhook and where alerts go. A slip still finds it ("cokie", "redirct"). Each row says where it is, such as "Site settings › Cookie banner".
- **Records**: pages, newsletter posts, products, courses, community posts, people, affiliates, orders, forms and experiments, by title, name, email, code or number. Each kind shows five, with **See all in …** for its whole list, searched for the same words (community posts open the community's own search).
- **Actions**: New page, New product, New post, New experiment, New form, New overlay and Invite someone.

Choosing a setting opens its page, scrolls to it, puts the cursor in it and makes it glow for a moment; the address carries `?find=` with where you landed, so Back and a shared link work. An empty box lists the last eight places you opened, then the admin's screens. In a formatted text field ⌘K still makes a link; the page editor keeps ⌘K for its quick actions, where **Search the admin** opens the bar. ↑ and ↓ move, Enter opens, ⌘Enter (Ctrl+Enter) opens in a new tab and Escape closes. On a phone the bar fills the screen, with **Cancel** at the top. The app's own ⌘K menu finds the same things for anyone who can open the admin.

The bar shows only what your account can open, and the server decides which records you find: a viewer finds no actions, the read-only demo finds its sample people and orders, never real ones, and a content editor finds the Pages and Media screens and your pages, nothing else.

## Admins, viewers and content editors

You make the first admin in the database; see [Run it locally](/docs/run-it-locally). After that, admins change anyone else's role to User, Viewer, Content editor or Admin in Admin → Users, and each choice says what the role allows. You can't change your own role, so the last admin can't lock everyone out.

A **viewer** sees everything an admin sees and can't change anything, their own account included. The top bar reads "Read-only". The page editor opens, but saving is refused. This suits a shared demo account: set `DEMO_EMAIL` and `DEMO_PASSWORD` on the server for an account whose role is `viewer`, and the sign-in page shows a "Sign in to the demo" button. Viewers' sessions and audit entries hide IP addresses and browsers.

A **content editor** changes the words and pictures on your pages and nothing else, like a content editor seat in Framer. Their Admin has two sections, Pages and Media, with "Content editor" in the top bar and a note of what the role allows; any other section says "Not part of your role". In the page editor they write on the canvas or in the Content panel, and pick a picture from the media library or upload one to it. Layout, styles, adding, moving or deleting layers, code, components, page settings and site settings stay as they are, and so does where each link goes: they can change a link's words, but a new or changed address, in a link's field or typed into the words, isn't saved. Text keeps its formatting as it is, a picture can't be added where there isn't one or taken away, and other text on a block, like a command to copy, is an admin's. Selecting a component on the page says it's shared, so only an admin can change it. In Media they browse the public files and upload, and can't edit, bin or delete files; members' private profile photos and the bin aren't shown to them, and a picture on a page must be an image from the library.

A change that isn't theirs is left out with the reason, shown under the top bar on any screen, and their other changes are still saved; undo it, or choose **Reload** for the page as saved. Their changes save as a draft. Turn on **Can publish** under their role to let them publish pages too: only the page, never its forms or components, without scheduling or preview links, and only a page you've published before whose draft differs from the live page in words and pictures alone. A new page, a draft an agent wrote, or a draft with other changes says "This page has changes only an admin can publish". With the switch off, the editor reads "Saved as a draft" and an admin publishes. The server holds every save and publish to these rules, whatever the app shows, and refuses every other part of Admin. Role and Can publish changes are recorded in the audit log, and content editors don't need the passkey step-up below. An admin trying the role through **Impersonate** can still stop impersonating.

## Passkey step-up

Every admin change needs a passkey sign-in from the last 15 minutes, so a stolen password or session cookie can't make one. The first time an admin changes something, the app asks them to add a passkey and sign in with it, then sends the change again. Changes made together share one prompt.

Set `ADMIN_PASSKEY_STEP_UP=off` on the server only where admins can't use passkeys. Reading is never gated.

## Impersonation, bans and sessions

From a user's panel in Admin → Users:

- **Impersonate** opens the app as that user for up to 60 minutes, after you give a reason. A banner shows who and the minutes left, with **Stop impersonating**. Admins and banned users can't be impersonated. While impersonating, the admin panel is closed, analytics stop, and you can't change how the person signs in, delete their account or an organisation, or touch billing and payouts.
- **Ban** with an optional reason, for 1, 7 or 30 days or until lifted. Banning ends their sessions, and their sign-in is refused with "This account is suspended."
- **Sign out everywhere**, or end one session.

None of these appear on your own account.

A user's panel also shows their member profile: the handle (linking to their page at `/members/<handle>`), name, who can see it, photo, bio, location and links. **Change…** edits any of it, **Take photo off** deletes the photo, and **Reset…** clears it and gives a new handle, for a profile that breaks your rules. Each is written to the audit log by the fields' names, not what the member wrote. Viewers see a real member's name by its initials, the handle by its first letter and who can see it, not the bio, location, links or photo; the demo's sample members read in full.

## Alerts

Admin → Alerts posts the moments that need an admin to one Slack incoming webhook or any HTTPS webhook. Nothing is sent until you save a webhook. Each event is on until you switch it off:

| Event | When |
| --- | --- |
| A test is ready to call | A running test has a winner on the dashboard |
| A test reached its scheduled stop | A test stops on its end date |
| Someone applied to be an affiliate | A new affiliate application arrives |
| An agent is waiting for approval | An agent's call to a tool in Approval mode is queued |
| A customer's payment failed | Stripe reports a failed invoice payment |
| A page got slow for visitors | A page's loading time or layout shift was Poor for a day |

Each moment is sent once. A failed post is retried after 1 minute, 5 minutes, 30 minutes and 2 hours; after five attempts it's marked failed with the webhook's answer, and you can retry it from the list of the last 20 deliveries. **Send a test** checks the webhook. The webhook address is treated as a secret: it's only ever shown masked, and the audit log leaves it out.

## The audit log

Admin → Audit records every admin change after it succeeds: who made it, what they changed, the target, the details (a role change's before and after, a ban's reason and length, an impersonation's reason) and the IP address and browser. Every write made while impersonating is recorded under the admin's name, and so is every agent tool call that writes.

Secrets are removed from the details. The database refuses to edit or delete audit rows. Search matches the admin's email, the target and the action, and filters live in the address. From a user's panel, **Changes to this user** opens their history.

## Shown to admins on the site

Signed in as an admin, every public page shows a toolbar with **Edit page** and a link to the full editor. Admins aren't counted in analytics or experiments, and they can preview any experiment variant from its address. See [Analytics and the audience](/docs/analytics-and-the-audience).

## Agents

An admin's [connected agent](/docs/agents-and-the-api) can read the site's numbers at a glance with `get_admin_overview`: how many users there are, how many of them are admins and how many joined in the last 30 days; organisations; subscriptions that are active or on a trial, and those past due; approved affiliates and applications waiting; agents' calls and page edits waiting for approval; comments held or reported; and pages, with how many are published. It only reads, so it's on by default, and viewers' agents can use it too.
