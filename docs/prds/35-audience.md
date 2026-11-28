# PRD 35: Audience: email signups, enquiries and gated downloads

## Goal

The fourth foundation in `docs/content-roadmap.md` is *value at every step*: a stranger should get
something before they pay, and the product should keep the relationship. Today the starter has no
email capture at all, and the contact form opens a `mailto:` link.

Add an audience module: an email signup block with consent, double opt-in and one-click unsubscribe;
a contact form that posts to the server, stores the enquiry and emails the owner; and a gated
download that delivers a file or page by a link in an email. Admin → Audience lists subscribers and
enquiries with where each came from, and exports CSV.

## Locked decisions

- **Tables (migration 0017)**: `subscribers` (email unique, status `pending`/`confirmed`/
  `unsubscribed`, consent text and time, source block, first page, referrer and UTM fields, confirm
  and unsubscribe tokens hashed, `confirmed_at`, `unsubscribed_at`), `enquiries` (name, email,
  company, message, page, status `new`/`handled`, created), `downloads` (slug, title, description,
  file URL or site path, created) and `download_requests` (download, subscriber, token hash, sent,
  first opened).
- **Double opt-in**: signing up stores `pending` and emails a confirmation link; only `confirmed`
  subscribers count. Signing up again while confirmed changes nothing and says so kindly.
  Unsubscribe is one click from every email (`List-Unsubscribe` and `List-Unsubscribe-Post`), works
  without signing in and is idempotent.
- **Email goes through the existing Loops sender** (`apps/server/src/modules/auth/email.ts`) with new
  kinds. Without Loops settings the server logs the link in development and Admin → Audience warns
  that confirmations can't be sent.
- **Spam**: a honeypot field, a minimum fill time, and a per-IP rate limit on the public endpoints;
  rejected posts look successful to the bot.
- **Blocks for the editor**: `EmailSignup` (inline or card, heading, text, button, consent line,
  source tag, success message), `GatedDownload` (cover, title, bullets, the download it delivers),
  and the existing `ConsultForm`/contact section posting to `/api/contact` instead of `mailto:`.
  All inline-editable like other site sections, and added to the site template where they fit
  (footer signup, contact page, one gated download on the guides page).
- **Events** in the analytics registry, usable as experiment goals: `subscribed`,
  `subscription_confirmed`, `enquiry_sent`, `download_requested`.
- **Admin routes check `role` on the server**; every admin write route gets an audit rule.
- **Optional Loops audience sync** of confirmed subscribers with their source as a property, when
  `LOOPS_AUDIENCE_SYNC=true`, so a sequence can start from the download or block they used.

## UX bar

- The signup block never reloads the page: the button shows progress, then the block turns into a
  clear "Check your inbox" state naming the address, with a way to fix a typo.
- The contact form validates inline, keeps what was typed on error, and confirms with what happens
  next ("We reply within a working day").
- Confirm, unsubscribe and download links land on calm, on-brand pages, not JSON.
- Admin → Audience: tabs for Subscribers, Enquiries and Downloads; counts and a 30-day sparkline at
  the top; filters by status and source; enquiries open in a side panel and can be marked handled;
  CSV export of the filtered list.

## Acceptance criteria

- WHEN a visitor signs up THE server SHALL store a pending subscriber and send one confirmation
  email; WHEN they open the link THE subscriber SHALL be confirmed.
- WHEN a subscriber clicks unsubscribe THE status SHALL become unsubscribed without signing in.
- WHEN a visitor sends the contact form THE enquiry SHALL be stored and the owner emailed.
- WHEN a visitor requests a gated download THE server SHALL email a link that opens the file, and
  record the first open.
- WHEN a bot fills the honeypot THE server SHALL answer success and store nothing.
- WHEN a non-admin calls an admin audience route THE server SHALL answer 403.

## Implementation Notes

- Tables `subscribers`, `enquiries`, `downloads`, `download_requests` in migration
  `0017_audience`. The module is `apps/server/src/modules/audience`; the handbook page is
  [Audience](../handbook/27-audience.md).
- Confirm and unsubscribe tokens are an HMAC of the subscriber id with `BETTER_AUTH_SECRET`, so
  every email keeps working; only hashes are stored. Rotating the secret breaks old links.
- The email-link pages (`/email/confirm`, `/email/unsubscribe`, `/email/download`) post the
  token instead of acting on a GET, so link scanners can't confirm or unsubscribe anyone.
- One-click unsubscribe: `POST /api/audience/unsubscribe/one-click?token=` implements RFC 8058,
  but Loops' transactional API can't set `List-Unsubscribe` headers. Templates get
  `unsubscribeUrl` for their footer instead.
- Over the per-IP limit (20 posts in 10 minutes across the three forms), the API answers 429
  and the form says so, rather than pretending to succeed: the limit is shared by real people
  behind one address, and silently dropping their signup would be worse. Honeypot and fill-time
  rejections do look successful.
- The template's guides page uses the `launch-checklist` download, which installing pages
  doesn't create; Admin → Audience → Downloads offers to add it.
- The landing pages' routes set their title and `noindex`; `email` is in `appPaths`, so the
  server serves them as the noindex shell and robots.txt disallows them.

### Production (2026-11-29)

- Live as e8051d6; migration `0017_audience` applied by the pre-deploy step.
- A content patch inserted the `launch-checklist` download and updated the footer, guides, blog
  and contact pages, each only because it still matched an unedited version. The home page was
  left alone: it was edited in production on 2026-11-28 and holds an unpublished draft, so its
  signup section has to be added in the editor.
- Checked live: the guides page offers the checklist, the blog and footer show signup forms, the
  contact page's enquiry form renders, `POST /api/audience/subscribe` answers 400 to a bad address
  and `/api/admin/audience/overview` answers 401 without a session.
- Open: confirmation, download and enquiry emails send only once `LOOPS_CONFIRM_SUBSCRIPTION_TEMPLATE_ID`,
  `LOOPS_DOWNLOAD_TEMPLATE_ID`, `LOOPS_ENQUIRY_TEMPLATE_ID` and `CONTACT_EMAIL` are set on the
  server service (user step).
