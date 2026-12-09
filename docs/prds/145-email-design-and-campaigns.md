# PRD 145: On-brand email, templates, campaigns and onboarding

## Goal

The user, 2026-12-08: "we are using Resend, I think, or at least we should be able to do React
email, so we can design emails on brand. What gets sent for all of those, plus templates too, and
this is for the newsletters and campaigns as well. Do we have email campaigns like onboardings
etc? should do."

Where things stand on 2026-12-08:

- **One provider, three looks.** Resend (or SES) sends everything (PRD 116), but emails are drawn
  three ways:
  - Account mail (17 kinds) is React Email (`packages/emails`), in a fixed grey frame. The only
    brand is the site's name as text (`EmailBrand` is `{ name, origin }`).
  - Newsletter posts, welcome emails and automation emails use a hand-written HTML renderer
    (`renderNewsletterEmail` in `packages/contracts/src/newsletter-email.ts`, and
    `renderFlowEmail` in `modules/automations/flow-mail.ts`).
  - Reports and audits have their own HTML (`reportHtml`, `auditHtml`).
- **Nothing shows the site's logo, colours or type**, and an admin can't see every email the
  product sends in one place.
- **Onboarding is thin.** Admin → Automations has six starters:
  - welcome a new member (a welcome, then a check-in three days later);
  - welcome to Pro;
  - welcome to Team;
  - win-back;
  - unfinished course;
  - recover a failed payment.

  None follows what a new member has actually done. There's no ready-made onboarding sequence,
  and no one-off campaign to members outside the newsletter.
- **Nothing sends in production yet.** The Resend settings are in Needs you, so this PRD is
  checked with the local preview and test sends until they're set.

Done means:
- Every email the product sends looks like the site, and an admin sets that once.
- Newsletters and campaigns start from good templates.
- A new site has a real onboarding sequence it can turn on.

## Locked decisions

- **React Email for everything.** The newsletter, welcome, automation and report emails move onto
  the same React Email frame as account mail. They keep:
  - the per-recipient slots (`fillEmail`);
  - link tracking through `/l/`;
  - the open pixel where it's asked for;
  - one-click unsubscribe;
  - the free copy that stops at a paywall break.

  The words an admin edits in Admin → Emails (PRD 116 part B) keep working.
- **One email brand per site.** It's set in Admin → Emails → Design:
  - logo;
  - accent colour;
  - background and card colours;
  - heading and body font stacks (email-safe, with fallbacks);
  - button shape;
  - footer (postal address, social links).

  Each field starts from the site's own styles (`site-styles`), so a new site's emails match it
  before anyone touches the panel. Every stream reads it, account mail included.
- **Contrast is checked.** Colours that fail contrast for text or buttons are refused with the
  reason, the same way the site's styles are.
- **The two-stream rule stays.** Account mail comes from `mail.`, and the newsletter and campaigns
  from `news.`, with their own suppressions.
- **Campaigns are opt-in.** Campaigns and onboarding emails that market anything go only to
  people who agreed to marketing or product email, each with one-click unsubscribe. Account mail
  never adds anyone to a list (PRD 116).
- **No new provider.** No server model keys, and tests never call Resend; they use the existing
  transport fakes.

## Acceptance criteria

### Part A: one on-brand design

- WHEN an admin opens Admin → Emails → Design, THEN the system SHALL show the email brand fields,
  each prefilled from the site's styles, beside a live preview that redraws as they change.
- WHEN the brand is saved, THEN the system SHALL draw every kind of email with it: all 17 account
  kinds, newsletter posts, newsletter welcome emails, automation emails, and reports and audits.
  The site's logo shows on top, the buttons use its accent, and its footer appears.
- WHEN an admin opens Admin → Emails, THEN the system SHALL list every email the product can send:
  - grouped by stream (account, newsletter, automations, reports);
  - each with a live render, who it goes to, what sends it, and whether it's on;
  - each opening to its editor or its owner's page.
- WHEN an admin presses **Send me a test** on any email, THEN the system SHALL send it to their
  own address with sample data, or say email isn't set up.
- WHEN a post, welcome email or automation email is sent after the move, THEN it SHALL keep its
  per-recipient links, tracking, unsubscribe and paywall behaviour. Tests compare the old and new
  renders' links and slots.
- WHEN dark mode or images are off in the reader's client, THEN the email SHALL stay readable: it
  has alt text, the logo falls back to the site's name, and the colours keep passing contrast.

### Part B: templates for newsletters and campaigns

- WHEN an admin starts a newsletter post or an automation email, THEN the system SHALL offer
  starting templates, drawn in the brand:
  - an announcement;
  - a product update with screenshots;
  - a digest of recent posts;
  - an offer with a code;
  - an event invite;
  - a plain letter.
- WHEN an admin saves an email as a template, THEN the system SHALL keep it in a template list
  that both the newsletter and automations use.
- WHEN a template is used, THEN email blocks SHALL be available in the formatted text editor
  (PRD 97): button, image, two columns, quote, divider, and a product or post card from the
  store or newsletter.

### Part C: campaigns and onboarding

- WHEN an admin opens Admin → Automations → New, THEN the system SHALL offer an **Onboarding**
  starter that works on any site:
  - a welcome on sign-up;
  - getting started on day 1;
  - on day 3, a branch on whether they've done the site's first key action (chosen from the
    events the product records), with a nudge if they haven't;
  - a check-in on day 7;
  - a trial or plan reminder when billing is on.
- WHEN an admin creates a **Campaign**, THEN the system SHALL send one email to a segment (PRD 123
  part B) at a chosen time or now:
  - from a template;
  - with a preview of who it reaches and how many;
  - with results afterwards: opens where tracked, clicks, unsubscribes and revenue, as the
    newsletter reports them.
- WHEN anyone in the segment hasn't agreed to marketing email, THEN the system SHALL leave them
  out and say how many were left out and why.

## Tasks

1. The email brand: its contract, schema, migration, Admin → Emails → Design and defaults from
   site-styles (part A).
2. Move the newsletter, flow and report renderers onto the React Email frame, with render-parity
   tests (part A).
3. The list of every email with previews and test sends (part A).
4. Templates and email blocks in the editor (part B, after A).
5. The onboarding starter, campaigns and their results (part C, after A; it can use B's
   templates once they're in).

## Status

Queued 2026-12-08, after the support wave (PRD 140 C, 143, 141 B).

- [x] Part A built (2026-12-08): side session, branch `claude/145a-email-design-c6e6ea`, ports
  8640/8641, test databases `_l10_*`, migration `0150_email-brand` (after 143 A's
  `0149_support-team`). The email design in Admin → Emails → Design (from the
  site's styles, contrast-checked, a preview in light, dark and images off); every email drawn
  in one React Email frame (account mail, newsletter posts and welcome emails, automation
  emails, reports and audits); Admin → Emails lists all 23 by stream with live renders, status
  and Send me a test; the post editor's preview is the server's render. Render-parity tests
  compare posts' links, images, words and slots with the renderer before. Live 2026-12-09 (#299,
  456eb2ced): on production Admin → Emails → Design follows the site's styles (not saved yet), and
  its preview draws the sign-in email with the dark-mode rules on every coloured element. Review
  fixes: dark mode for lists, tables and code; saved rewording in previews; the postal address
  only written when changed; preview rate limits and size caps; field-by-field fallback.
- [x] Part B: templates for newsletters and campaigns. Live 2026-12-09, 17c70d4fb (#305), migration
  0152_email-saved-templates. On production the library serves six starters (Announcement,
  Product update, Digest, Offer, Event invite, Plain letter) and no saved ones yet; the Offer
  preview draws a card for The Pricing Playbook (£19.00) linking to its page, and the Digest
  preview falls back to its hint because the newsletter has no published issue yet. Open: email
  blocks in the welcome email's editor; a paid post saved as a template keeps only the words above
  the paywall break; blocks only in the slash menu; a card for an unpublished post links on the
  site but is left out of the email; products looked up one at a time (30-second cache); reading
  time and the spam check count block syntax as words.
- [~] Part C: campaigns and onboarding. C1 live 2026-12-09, 29208398a (#307), no migration: the
  Onboarding starter (welcome, getting started on day 1, a nudge on day 3 if the key action isn't
  done, a check-in on day 7, and with billing on a plan reminder on day 10 for anyone on Free),
  the "They've done something" condition (any analytics goal event; `onboarding_completed` also
  reads `users.onboarded_at`) and a "markets something" flag that sends only to confirmed
  newsletter subscribers. On production the starters list offers Onboarding first. The Digest
  preview now draws post cards (the newsletter has issues since #302). Open: a `(user_id, name)`
  index on `analytics_events`; recording `onboarding_completed` on the server; `did` as a segment
  rule. C2 (Campaigns to a segment) is live from 2026-12-09, cd8ec2fdf (#309), migration 0154: Admin → Emails → Campaigns lists them and opens each in the newsletter's editor in campaign mode (email only, a segment, its reach and who's left out by reason). A review before merge fixed the campaign's name showing as the email's headline, made the scheduler run the pre-send check (a send that fails it waits, saying why), added a database check that a campaign is email only, and rate-limited the reach. On production the read-only demo's list answers empty and the public newsletter is unchanged. Open for C2: a campaign's reach
  reads the whole subscriber list and every account on each count (rate limited per person, and
  kept 5 minutes in the editor); cache it per segment, or count who's left out in the send's own
  pass, before lists get large.
