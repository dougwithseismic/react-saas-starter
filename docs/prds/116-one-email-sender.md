# PRD 116: One email sender (Resend, with React Email; Loops removed)

## Goal

A buyer of the starter should set up one email account, not two. Today account email (resets,
verification, invitations, receipts, notices) goes through Loops, with a template each built in
Loops' editor, while the newsletter goes through Resend or Amazon SES. That's two accounts, up to
15 templates and about 20 settings before a site can send anything.

The user's call (2026-12-03):

> we shouldn't be forcing people to use multiple email senders… I don't want to use Resend at all.
> Whereas if resend is the way and we use React Email, then I would drop Loops completely, and then
> we can even introduce designing emails to be sent… Email templates and stuff.

The research (`docs/research/2026-12-03-one-email-provider.md`, #193) found Resend is the way:
- Loops' campaigns API can create and schedule campaigns but can't send them. Loops' guide says so,
  and it was checked again on 2026-12-03.
- Campaign bodies must be Loops' own markup, not our HTML.
- The list would have to live in Loops.

So every email moves to Resend, rendered from React Email components in the repo. SES stays the
fallback. Part B adds designing the emails in the product.

## Locked decisions

- **One provider setting** (`EMAIL_PROVIDER`: `resend` or `ses`) carries account email and the
  newsletter. `NEWSLETTER_PROVIDER` is still read for one release.
- **Two streams on one provider.** Account email goes from `mail.` through `POST /emails`, and the
  newsletter from `news.` through `POST /emails/batch`. Every message is tagged
  `stream=account|newsletter`.
  - The newsletter keeps what PRD 100 built: our list and suppressions in Postgres, our HTML, our
    `List-Unsubscribe` headers and our `/l/` links.
  - We don't use Resend Broadcasts, Audiences or Templates, and there's no Loops adapter.
- **Templates are code.** A new `packages/emails` workspace package (its own TSX config, exporting
  TS source like `packages/contracts`) holds one React Email component per kind, sharing a layout
  made from the theme tokens, plus `renderEmail(kind, data)` returning `{ subject, html, text }`.
  Every kind works as soon as a provider key is set; there are no template ids.
- **Shared suppression is accepted in part A.** Resend suppresses an address across all of an
  account's domains, so a newsletter complaint also stops account email to that address. An
  `email.suppressed` event on an account email logs a warning with no address in it. Lifting a
  suppression from the admin is a follow-up if it bites.
- **Hooks' `email.send`** takes a component name registered in `packages/emails` instead of a Loops
  template id. That breaks hooks buyers already wrote, so the changelog says so.
- **No outside ESP sync.** The Loops audience sync (contacts and events) goes. PRD 100's welcome
  emails replace the "Loops loop on `subscribed`" recipe, and buyers who want another tool use
  outgoing webhooks.
- Dependencies are added with `pnpm add <pkg>@latest`, and Turborepo's installed docs are read
  before touching `turbo.json` (AGENTS.md).

## Acceptance criteria

- WHEN only `RESEND_API_KEY`, `RESEND_WEBHOOK_SECRET` and `EMAIL_FROM` are set THEN every one of the
  15 kinds SHALL send with HTML and text parts from `mail.`, and the newsletter SHALL still send
  from `news.`.
- WHEN `EMAIL_PROVIDER=ses` THEN both streams SHALL send through SES.
- WHEN no provider is set THEN each feature SHALL say email isn't set up, as it does today, and
  nothing SHALL throw.
- WHEN the repo is searched THEN no `LOOPS_` string SHALL remain outside the CHANGELOG and older
  PRDs.
- WHEN an admin edits a kind's template (part B) THEN the next email of that kind SHALL use it, a
  test send SHALL reach the admin, and Reset SHALL return to the code default.

## Part A: every email through one sender

The research's section 7 lists the files, settings, tests and docs that change. In short:
- `packages/emails` with the 15 components, the shared layout and a preview script on
  `@react-email/ui`;
- `apps/server/src/modules/newsletter/transport.ts` moves to a shared
  `apps/server/src/modules/email/transport.ts`;
- `createEmailSender` in `apps/server/src/modules/auth/email.ts` keeps its signature and errors,
  and renders through `packages/emails`;
- the 17 `LOOPS_*` settings are removed from `apps/server/src/config/env.ts`, the env examples,
  `deploy/` and `turbo.json`, and `EMAIL_PROVIDER` and `EMAIL_FROM` are added;
- the domain check covers `mail.`;
- the webhook handler reads the stream tag;
- every message that names `LOOPS_*` changes, on the server, the web and in contracts;
- the tests that stub Loops move to the fake transport;
- handbook 12 is rewritten, and the other handbook pages, public guides and README steps are
  updated.

## Part B: design emails in the product

- Admin → Email → Templates, with the kind in the URL (`/admin/email/templates/$kind`). For each
  kind it has:
  - a live preview of the default;
  - an editor (`@react-email/editor`, MIT) for the subject, preview line and body;
  - variable chips limited to the kind's allowlist in `packages/contracts/src/emails.ts`;
  - a test send to yourself, Reset to default, version history and an audit entry on save.
- An `email_templates` table holds the kind, TipTap JSON, subject, preview line, version and
  author.
- An override renders through TipTap's static renderer into React Email components. A kind with no
  override uses its code component.
- Saving is refused when a required variable is missing, and the editor warns near Gmail's ~102 KB
  clip.
- Optional extras:
  - the newsletter's outer layout uses the same shell;
  - an agent tool drafts a template override (agents never send);
  - the demo login sees templates read-only (PRD 114).

## Implementation Notes

**Part A in production (2026-12-03).** Live in #196 (fbe8fa53); server and web deployed.
- Migration 0111_account-mail-dns; production has 112 migrations.
- Production has no `LOOPS_`, `RESEND_`, `EMAIL_` or `NEWSLETTER_PROVIDER` settings, so there was
  nothing to remove. No email goes out until the Resend settings are set (BACKLOG, Needs you).
- Template point 53: the site patch replaced 12 unedited pages whose copy named Loops (`/`,
  `/features`, `/features/audience`, `/features/authentication`, `/features/email`,
  `/features/deploy`, `/demos`, `/guides/deploy-to-railway`, `/compare/starter-vs-webflow`,
  `/use-cases/self-serve-onboarding`, `/integrations/railway`, `/legal/privacy`), and the dry run
  after it found 113 pages up to date.
- The email demo clip still showed Loops' setup row after the deploy (the recipe had changed but
  the clip hadn't been re-recorded), so it was re-recorded and published.
- Open: an unused `_kind` argument, and setup hints that name only Resend when SES is chosen.

### Part B (built 2026-12-04, branch `autopilot/116b-email-templates`, from main after part A)

- **Data.** `email_templates` (migration 0112, numbered again at merge if another lands first): one row per saved version,
  `(kind, version)` unique, `content` jsonb null for a Reset. The next version is
  `coalesce(max(version), 0) + 1` in the insert, retried once on a unique violation.
- **Sending.** `createEmailSender` asks `templateEdit(kind)` (`modules/email/edits.ts`) for the
  kind's latest words before rendering; `app.ts`, `jobs-run.ts` and `hooks-fire.ts` register the
  lookup with `setTemplateEdits`, so the ten or so places that build a sender didn't change. A
  lookup failure, or a saved edit that won't render, logs and sends the code template.
  `SendOptions.edit` overrides it (the test send, which refuses a draft Save would refuse).
- **Rendering.** `renderEmail(kind, data, brand, edit)` renders the kind's own template with the
  edit's words in place of its children (a `LayoutContext` mode), so the frame, footer, text part
  and `List-Unsubscribe` are the template's. `editedWords` maps TipTap JSON through
  `renderJSONContentToReactElement` onto `Title`, `Paragraph`, `Action`, `Section`, `Hr` and the
  marks; unknown nodes render their children. Variables are filled as text; links and buttons
  keep only `http(s):`/`mailto:` addresses; `{{body}}` alone in a paragraph becomes the server's
  body (its HTML where there is one).
- **The editor's start.** `templateDefault` renders each template in a words-only mode with
  `{{name}}` tokens, giving plain `<h1>`/`<p>`/button-link HTML the editor parses into its own
  nodes. A unit test checks every kind's start uses only its allowed variables and includes the
  required ones.
- **Variables.** `emailTemplateVariables`: link kinds get `name`, `url`, `siteName` (+
  `organizationName` or `title`), `url` required; message kinds get `subject`, `body`, `url`,
  `siteName` (+ `name`, `replyTo`), `body` required. `emailTemplateProblem` is shared by the page
  and the server.
- **Web.** `/admin/email/templates` and `/admin/email/templates/$kind` (Settings → Emails).
  `@react-email/editor` 1.8 with its default theme CSS, a decoration plugin that shows
  `{{name}}` as chips (struck through when not allowed), the server's preview in an iframe
  (debounced, 400 ms), the size against the newsletter's `newsletterLimits.clipBytes` (warning
  from 90 KB), test send, Reset, History with Load (each version's words are fetched from
  `…/versions/{version}` when loaded; the detail lists versions without them), unsaved-changes
  guard and ⌘S. The template in code and its sample render once per kind per server. The editor's bubble menus are hidden while it
  isn't focused: its button menu otherwise opened on load.
- **Optional extras.** The demo login reads (server `requireAdmin`, the page read-only). The
  newsletter shell and the agent drafting tool aren't built.
- **Tests.** Unit `email-templates.test.ts` (5) and a sender case in `email.test.ts` (saved edit,
  explicit null, broken edit falls back), integration `email-templates.test.ts` (1, the whole
  flow incl. versions, a refused test draft and audit), e2e `email-templates.spec.ts` (2 ×
  desktop/mobile).

**Part B in production (2026-12-04).** Live in #199 (412139c3); server and web deployed.
- Migration 0112_email-templates is applied (113 in all), and `email_templates` exists, empty
  until an admin saves an edit.
- `/api/admin/email/templates` answers 401 signed out, and `/admin/email/templates` loads.
- No template point: the site patch's dry run found 113 pages up to date.
- The edits only reach inboxes once the Resend settings are set (BACKLOG, Needs you).

**Part A follow-up in production (2026-12-04).** Live in #205 (16167517); server and web deployed.
No migration and no template point. `emailConfigured(env)` takes no kind, and every setup hint
names the chosen provider's settings (`emailSetupHint`): Resend's key and `EMAIL_FROM`, or SES's
keys and region. The store's new callers from #202 were moved over at merge.

**Ghost comparison fix in production (2026-12-04).** Live in #208 (e524e955). The Ghost
comparison's example session still read the newsletter's old transport path; it now names
`modules/email/transport.ts`, `EMAIL_PROVIDER` and handbook 12's Postmark section. Template point
58: the site patch replaced `/compare/starter-vs-ghost`, and the dry run after it found 113 pages
up to date.
