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

(Filled in when it ships.)
