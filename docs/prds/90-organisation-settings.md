# PRD 90: Organisation settings for the one you're in

## Goal

The user's words (2026-11-30), about `/organisations`: "this on the organisation is really
confusing. To create a new organisation like that, it's weird to me: why does it have a form? When
you're in an organisation, you should see the currently selected one and stuff like that, and maybe
some tabs for team and billing, so it just sits under organisation settings. Makes more sense, kind
of like we're doing with the account page. It's up to you, though. Think best practise growth UX."

**Today** `/organisations` is one long page:
- a picker of every organisation;
- a Name and Slug form that creates a new one;
- your invitations to other organisations;
- the selected organisation's name, leave and delete;
- an invite form;
- members;
- pending invitations.

Billing, single sign-on and the audit log live on separate routes (`/organisations/$id/billing`, `/sso`, `/audit`). The page mixes "the workspace I'm in" with "every workspace I could be in". Creating an organisation is the page's first form, though it's the rarest thing anyone does there.

**What good looks like** (Linear, Vercel, Notion, Slack, Stripe):
- **Settings describe the workspace you're in.** Its name and plan are at the top, and sections sit in tabs.
- **Switching and creating live in the workspace switcher.**
- **Inviting teammates is the most prominent action**, because a second member is the strongest sign a team will stay and pay.

## Locked decisions

### One settings area for the active organisation

- **The routes.** `/organisation` is the settings area for the active organisation (the one in the sidebar switcher). It is laid out like Account: `AppPage` with tabs, each tab its own URL.

  | Tab | URL |
  |---|---|
  | General | `/organisation` |
  | Members | `/organisation/members` |
  | Billing | `/organisation/billing` |
  | Single sign-on | `/organisation/sso` |
  | Audit log | `/organisation/audit` |

  Tabs a member's role can't use are hidden: Billing, SSO and Audit for plain members, as the server already decides. The tab list scrolls sideways on phones.
- **The header.** The organisation's logo or initials, its name, its plan badge (Free, Trial with days left, Pro…) and the member count. No list of other organisations, no picker.
- **Old links redirect.** `/organisations?organisationId=…` and `/organisations/$id/{billing,sso,audit}` go to the matching tab. If the id isn't the active organisation and you're a member, it becomes active first, so links in emails and the audit log keep working. Otherwise you see "You're not in that organisation" with a link to your own.
- **Everything that links here moves to the new routes:** the sidebar, the switcher, billing banners, the setup checklist, emails, the tour, docs and tests. The sidebar's "Team" opens Members, and "Billing" opens Billing.

### Switching and creating live in the switcher

- **No create form on the page.** Creating an organisation is only the switcher's "Create organisation", which uses the existing dialog: the name, with the URL slug derived and editable, and its availability checked.
- **No organisations yet.** A user with none gets an empty state on `/organisation` with a "Create your organisation" button opening the same dialog.
- **Invitations to you.** Pending invitations to other organisations show:
  - in the switcher, as a count and one row per invitation with Join and Decline;
  - as a card on the dashboard until you act on them.

  Join makes that organisation active and opens it. The "Your invitations" panel leaves the settings page.

### General tab

- **Details.** The name, the URL slug (with the dialog's availability check and a warning that old links stop working) and the logo (an upload through the media pipeline, or initials). Each saves in place with "Saved", as Account's Profile does.
- **Danger zone at the bottom:**
  - leave (non-owners);
  - transfer ownership (owners, choosing another admin);
  - delete (owners). Delete confirms by typing the organisation's name and says what is removed. If a live subscription would block it, it says so and links to Billing.
- Members without the right to change details see them read-only.

### Members tab (the growth surface)

- **Invite at the top.**
  - Paste one or many emails (comma, space or newline separated) and pick a role. Each role has a one-line description: Owner, Admin, Member.
  - Send. Bad or duplicate addresses are named inline. Already-members are skipped with a note.
  - A "Copy invite link" option is offered when the server supports a shareable link; otherwise it's left out, never faked.
- **Seats.** If the plan limits seats, the invite area shows seats used of seats included. When a send would go over, it says so before sending, with "Add seats" linking to Billing (PRD 63's seat rules decide).
- **Pending invitations:** email, role, who sent it, when it expires, and Resend, Copy link (when available) and Revoke.
- **Members:** avatar, name, email, role (changeable by those allowed, never leaving the organisation without an owner), joined date, and Remove with a confirm. Over ten members, a search box filters the list.
- **On your own.** When you're the only member, an empty state says why inviting matters ("Projects move faster with your team here…") above the invite form.
- `#invite` (from the switcher's "Invite people") focuses the email field.

### Billing, SSO and Audit tabs

- The existing billing, single sign-on and audit pages render inside the tabs, unchanged apart from losing their own page headers and taking the organisation from the active one.
- Their search params (billing's) keep working.

### Everything else

- **Roles.** Server-side authorization doesn't change; the UI only hides what the server would refuse.
- **The demo.** The read-only demo account sees every tab read-only with the usual notice.
- **Analytics.** Events keep their names (invites sent, members joined); the settings tab viewed is tracked if the analytics registry has a pattern for it.
- **Docs.** `docs/handbook/11-auth-and-organisations.md` and the public organisation docs pages are updated.

## Acceptance criteria

- WHEN a member opens organisation settings THEN they SHALL see the active organisation's name, plan and members count at the top, and tabs for General, Members and, as their role allows, Billing, Single sign-on and Audit log, each with its own URL.
- WHEN they want another organisation THEN they SHALL switch or create it from the sidebar switcher, and the settings page SHALL have no create form or organisation picker.
- WHEN an admin pastes several emails into Members and sends THEN each SHALL be invited with the chosen role, problems SHALL be named per address, and the pending list SHALL show them at once.
- WHEN a user has pending invitations to other organisations THEN the switcher and the dashboard SHALL show them with Join and Decline.
- WHEN someone opens an old `/organisations…` link THEN they SHALL land on the matching tab of that organisation.
- WHEN a user with no organisation opens `/organisation` THEN they SHALL see a create prompt that opens the create dialog.

## Implementation Notes

Built on `autopilot/90-organisation-settings`. No migration: the logo is Better Auth's own
`organization.logo` column.

**What was built**

- `/organisation` is a layout route with five children (General, Members, Billing, Single
  sign-on, Audit log), each its own URL, under a header with the logo or initials, name, plan
  badge (Free, "Pro trial · N days left", Pro) and member count, plus "Invite people" for owners
  and admins. The tab row scrolls sideways on phones. `visibleTabs` hides Billing and the audit
  log from plain members and Single sign-on from everyone but owners (the server's SSO rule);
  the tab you're on always shows, so a followed link still says where you are.
- Old links redirect before anything renders: `/organisations` (with `?organisationId=` and
  `#invite`) and `/organisations/<id>/{billing,sso,audit}` go to the matching tab, carrying the
  id as `?organisationId=`, other parameters and the hash. Any tab given `?organisationId=`
  makes that organisation active with Better Auth's `setActive` when you're in it ("Switched to
  …"), then drops the parameter; otherwise it shows "You're not in that organisation" with a
  link to your own. Billing's Stripe success, cancel and portal return URLs use the same form,
  so a checkout finished after switching lands on the right organisation.
- The switcher owns switching and creating. "Create organisation" opens the existing dialog
  (now opened through the UI store, so the dashboard checklist, the ⌘K menu and the empty state
  share it) and, once created, opens Members at `#invite` with "Name is ready. Invite your team
  next." Invitations to you (Better Auth's `listUserInvitations`, open and unexpired) show as a
  count on the trigger and a row each with Join and Decline; the dashboard shows the same as a
  card. Join accepts, makes it active and opens `/organisation`.
- With no organisation, `/organisation` shows "Create your organisation" and any invitations.
- General: logo (upload, replace, remove), name and address saved in place, the address checked
  with `checkSlug` as you type and a warning that old links stop working; then a danger zone with
  leave (disabled with the reason for the only owner), transfer ownership to an admin (the
  admin becomes owner first, then you become admin, so there's always an owner) and delete,
  which says what goes, needs the name typed, and is blocked with a link to Billing while a
  subscription is live. Members see the details read-only.
- Members: the nudge when you're on your own, then the invite card: many addresses at once
  (commas, semicolons, spaces, new lines, "Name <address>"), the role picker with each role's
  line from `organizationRoleCopy`, and seats used of included. Invalid addresses are named
  before sending; repeats, people already in and people already invited are skipped with a
  note. When the addresses won't fit the seats left, it says so with "Add seats" before
  sending. Invitations go one at a time through `inviteMember`; anything the server refuses is
  listed per address with its message (and "Add seats" for `SEAT_LIMIT_REACHED`) and stays in
  the field. Pending invitations show role, sender and expiry with Resend (`resend: true`), Copy
  link (`/invitations/<id>`, which works with or without email) and Revoke. Members show avatar,
  name, email, "You", joined date, a role select (only owners change owners, the last owner is
  locked, promoting to owner and changing your own role ask first) and Remove with a confirm;
  over ten there's a search box. `#invite` focuses the field.
- Billing, Single sign-on and the audit log render inside the tabs without their own headers,
  taking the organisation from the active one; billing's `?checkout=` and the audit filters
  stay in the URL.
- Logos: `PUT`/`DELETE /api/organizations/{id}/logo` for owners and admins, served from
  `/api/organization-logos/<asset>/<rev>.webp`, audited as `organization.updated`.
- Every link moved: the sidebar (Team opens Members; Billing opens the Billing tab and shows
  only to owners and admins), the switcher's settings and invite items, the ⌘K menu (adds
  "Organisation settings" and "Create organisation"), the dashboard checklist and plan card,
  the payment banner, the upgrade card, the invitation page, billing's Stripe URLs, the handbook
  and the public docs.
- The read-only demo account sees every tab with the read-only notice; every control is
  disabled and the server refuses writes as before.

**Decisions**

- One way for a link to name an organisation: `?organisationId=` on any settings URL, handled in
  the layout route's `beforeLoad`, so old links, emails and Stripe all behave the same.
- Invites are sent one by one rather than through a new batch endpoint, so Better Auth stays the
  only thing that creates invitations and each address gets the server's own answer, seat limit
  included. The seat check before sending is advice; the server still decides.
- The logo has its own small endpoint because Better Auth's update takes an address, not a file.
  The server makes a 256 px square WebP without metadata, keeps it in media storage under
  `logos/<asset>/` (not in the media library, so it never shows among site images), where
  `<asset>` is an HMAC of the organisation's id keyed with `BETTER_AUTH_SECRET`, and sets it
  through the plugin's `updateOrganization` with the caller's headers, so Better Auth's
  permission check still applies. Only that service sets a logo: hooks refuse any on create,
  and on update any the service isn't writing or that isn't in the organisation's own folder,
  so a logo can't point at another site or at another organisation's file. Clearing it
  (`logo: null`) is allowed and deletes the file. Each upload gets a new address, cached for a
  year; writes for one organisation take turns on a Postgres advisory lock, and after each
  every other file in its folder goes, as does the folder of a deleted organisation.
- Better Auth has no transfer-ownership endpoint, so a transfer stays two role changes; if the
  second fails, the page says the new owner is an owner, you still are, and to change your
  role on Members.
- Analytics keep their names (`organisation_created`, `organisation_switched`,
  `organisation_action_completed`). Each tab is its own URL, so `page_viewed` already counts tab
  views; no new event was needed.

**Finished before shipping** (from the UX pass as an owner with a team, a plain member, a new
user, someone invited and the demo viewer, on desktop and phone)

- General and Members were both marked current on the Members tab; tabs now match exactly.
- A plain member saw logo buttons, the address hint and the slug warning they can't use; they
  now see the logo and plain details only.
- The only owner had no leave row at all; it now shows, disabled, with "Transfer ownership
  first, or delete it."
- On phones, member rows' role and remove controls squeezed the name; they now wrap to their own
  line, long emails break, and pending invitations' details wrap. Nothing scrolls sideways.
- Admins saw a Single sign-on tab that only answered with an error; it's now owners only.
- The dashboard's plan card and the sidebar offered Billing to plain members, who can't change
  it; they now say who manages the plan.
- `/organisation` was missing from the app's own paths, so `/organisation/billing` could be
  served as a site page and indexed, and a redirect or page could take the address. It's now in
  `appPaths` and `reservedPaths` beside `organisations`.
- One organisation could set its logo to another's address, then delete that file by replacing
  or removing its own. Logos now live in a folder only the owning organisation can name, and
  only the logo service sets one (see Decisions).
- Replaced logos could be left behind when two uploads raced; every write now tidies the folder
  under a lock.
- After a switch, the tabs kept what was typed for the previous organisation (a new name,
  invite addresses, Billing's confirmation, the audit filter). The tabs are now keyed by
  organisation, and switching on a tab drops its query.
- Hovering a link with `?organisationId=` switched organisation, because the layout's
  `beforeLoad` also runs on preload. It now waits for the click.
- A member following a link to an organisation they'd just joined saw "You're not in that
  organisation" from a stale list, and a refused switch said the same. The list is fetched again
  when it lacks the organisation, and a refused switch shows "Couldn't open …" with the reason
  and Try again. A refused switch from the switcher, ⌘K or the picker shows a toast.
- A transfer whose second step failed said only that something went wrong; it now says where
  it stands, with Open Members.
- Creating an organisation and declining an invitation weren't in the workspace audit log;
  they are now (`organization.created`, `organization.invitation_rejected`).

### In production (2026-11-30)

- Merged as #98 and deployed 19:19Z (web and server), with no migration.
- Checked as the read-only demo viewer, without writing anything:
  - Northwind Studio's header shows its initials and "4 members", with the read-only and sample-data notes.
  - General, Members (4 people with their roles, the invite box and the role choices), Billing (Free, "4 of 1 seat used", billing off with no Stripe keys) and Audit log (the Team-plan upsell listing what it records) all render under one tab bar.
  - `/organisations?organisationId=nope` lands on `/organisation?organisationId=nope` with "You're not in that organisation", and "Open your organisation" goes to `/organisation`.
  - `/organisation/billing` serves the app shell with `noindex`, and robots.txt disallows `/organisation/` and `/organisation$`.
- Local browser tests have to run against vite with no API behind it, as CI does. A real API answers the unstubbed calls with 401, and the app then sends the stubbed session to sign-in.
