# PRD 146: Emails in the page editor

## Goal

The user, 2026-12-09:

- "emails should be editable and build able just like a page (do we have that?)"
- "those email designers are fucking gross. it should follow the same principles as the page and
  component design eg same tooling and please my god redesign them so theyre not awful."
- "It should be the same Canvas Framer-style setup, along with tools and inserts and stuff that
  are maybe email-specific. I hate the /admin/design part in general; it doesnt seem to add much
  value. whats important is the same wysiwyg page editor experience fro emails. MAXIMUZE UX AND UI"

Where things stand on 2026-12-09, after PRD 145:

- **Pages** are built in the site editor ([Site editor](../handbook/23-site-editor.md)), a
  Framer-style canvas:
  - a top bar;
  - the left panel (Insert, Layers);
  - the canvas with its toolbar (breakpoints, zoom, view mode);
  - the inspector on the right;
  - the Styles tab;
  - components with variants;
  - history, compare, pinned comments and share links.
- **Emails** are:
  - stacked cards and plain forms at Admin → Emails;
  - a long brand form of swatches and font fields at Admin → Emails → Design;
  - one column of formatted text with block lines (PRD 145 B).

Done means:
- An admin opens any campaign, automation email or template and is in the site editor, with the
  same canvas, panels, shortcuts and polish as a page.
- The tools and inserts are the ones an email needs.
- The email still arrives right in Gmail, Apple Mail and Outlook.

## Locked decisions

### The editor
- **The site editor, not an email designer.** An email is a document type in the site editor:
  - the same shell, canvas, Insert and Layers panels, inspector, drag, undo, keyboard shortcuts,
    right-click menu, Styles tab and components;
  - no second editor and no separate look;
  - where email can't do what a page does, the editor offers less, never something different.
- **The canvas is the email, drawn by the server.** The canvas draws the email at 600 px on the
  inbox's grey. Its toolbar's breakpoints become **Desktop**, **Phone**, **Dark** and
  **Images off**, and zoom stays.
- **The UI must be at least as good as the page editor's.**
  - No plain forms: every email setting is an inspector section or a top-bar control.
  - It goes through the UX pass (`ux-pass`) before merge, with desktop and phone screenshots.

### Email-specific tools
- **The top bar** holds the email's own controls:
  - **Subject and preview text**, edited in place, with their character counts;
  - **From**, read from the stream;
  - **Inbox preview**: how the email sits in a Gmail and an Apple Mail inbox list;
  - **Send me a test**;
  - **Schedule or Send** for a campaign, **Save** for an automation email or template.
- **The Insert panel** has email groups:
  - **Layout**: section, columns (2 or 3, stacking on phones), divider, spacer;
  - **Content**: heading, text, image, button, social links;
  - **From your site**: product, post and course cards, filled from the live data and refreshed
    when the email is sent;
  - **Personalise**: per-recipient slots (first name, and whatever `fillEmail` supports), shown
    on the canvas as chips with sample values;
  - **Footer**: the required unsubscribe footer. Every email has exactly one; it can be styled
    but not removed.
- **A Checks panel**, in the place the page editor's checks would sit:
  - the pre-send checks: an empty email, a button without a link, an image without alt text, a
    missing subject or preview text, contrast, and broken links;
  - Gmail's 102 KB clipping limit;
  - each check jumps to its layer.
- **The Styles tab is the email brand.**
  - Colours, text styles, buttons and email-safe font stacks are set with the same controls as
    the site's styles. They start from the site's styles.
  - Every stream reads it: account mail, the newsletter, campaigns, automations and reports.
  - Admin → Emails → Design's form goes, and its address opens the Styles tab.
- **Header, footer and signature are components**, with variants, edited once for every email
  that uses them.

### The look
- **Emails look like the site's design system.** The user, 2026-12-09, on seeing the emails:
  "Those emails are fucking ugly. Can we please get them to look the same as our design
  system, surely?" Every email (account mail, the newsletter, campaigns, automations) is drawn
  in the site's tokens: Tanker headings (caps, with a heavy condensed fallback where web fonts
  don't load), Geist text, ink #141b33, yellow #ffe270 pill buttons with ink text, primary blue
  links, white and #f5f6f8 cards with #e1e3e8 hairlines, the logo mark and name in the header,
  and the footer in small grey type. The email brand's defaults come from the site's styles in
  that shape; a saved brand keeps its colours and fonts but gets the new frame and type scale.
  Built on `autopilot/146-email-look` and merged with part A1.

### Output and sending
- **Email-safe output.** The server renders a design through PRD 145's React Email frame:
  - tables and inline styles, 600 px wide, no flex or grid, Outlook's conditional markup;
  - dark mode as 145 A does it;
  - a plain-text version.

  The canvas preview is that render, held to it by parity tests.
- **Sending is unchanged.** All of these stay as they are:
  - slots;
  - `/l/` link tracking and the open pixel;
  - one-click unsubscribe;
  - the two streams and their suppressions;
  - Send me a test;
  - the paywall break.
- **Existing emails convert once.** A formatted-text email opens in the editor converted (its
  blocks become layers) and is saved as a design. There is no Write and Design switch for
  campaigns, automation emails or templates.
- **Admin → Design gets no email work.** The user doesn't value it. Emails are listed in
  Admin → Emails, and every row opens the editor.
- No new provider, no server model keys, and tests never call Resend.

## Acceptance criteria

### Part A: campaigns, automation emails and templates in the editor

- WHEN an admin opens a campaign, an automation email or a template, THEN it SHALL open in the
  site editor's email mode with all of:
  - the canvas;
  - the Insert panel's email groups;
  - Layers;
  - the inspector;
  - the top bar's subject, preview text, inbox preview and Send me a test;
  - the Checks panel;
  - the breakpoints Desktop, Phone, Dark and Images off.
- WHEN an admin opens an existing formatted-text email, THEN it SHALL open converted, block for
  block, and be saved as a design.
- WHEN an admin changes the Styles tab in an email, THEN every stream's emails SHALL use the new
  brand. The old Design address SHALL open the Styles tab.
- WHEN a designed email is sent or tested, THEN each recipient SHALL get the server's render,
  with slots filled, tracked links and one-click unsubscribe. Its plain-text version SHALL match
  its words.
- WHEN a check fails, THEN Schedule and Send SHALL say which check and jump to its layer.
- WHEN a template built in the editor is used, THEN its design SHALL be copied.
- WHEN the read-only viewer opens an email, THEN it SHALL open in view mode as a page does.

### Part B: Admin → Emails redesigned around the editor

- WHEN an admin opens Admin → Emails, THEN they SHALL see every email in one list, drawn live and
  grouped by stream, using the same list and grid as Admin → Pages:
  - account mail, newsletter, campaigns, automations and templates;
  - for each email, who it goes to, whether it's on and when it last went.

  Campaigns and Templates SHALL be views of that list, not separate screens.
- Opening an email from the list SHALL open it in the editor.

### The user's call on Admin → Emails (2026-12-09, after A1 shipped)

> "What you've shipped now with 'edit the words' is kind of crap … it should just not be like
> settings … They should be able to edit not just the words, but it should just be in the editor
> … go into the reset password, for example. You press edit, and then it's going to open it up …
> The sample email: why do we even have a sample email? Why can't it just be the actual thing?"

Locked, and they lead parts B1 and C:

- **Every email is edited in the editor, as itself.** Opening any email, account emails included
  (Reset password, Verify email, Order and the rest), opens that email on the canvas. The "Edit
  the words" form goes. `/admin/email/templates/<kind>` opens the canvas, with the email's required
  parts (the action link, codes) as locked layers.
- **No sample email anywhere.** The Styles tab is part of every email's editor and shows the email
  being edited. The separate Email styles screen and its sample go, and so does the "Change the
  design" / "Design" button on the list. `/admin/email/design` redirects to the list. Admin search's
  "Email styles" opens an email's editor on its Styles tab.
- **The list says what each group is.** Groups stay collapsible, with plain names and a line
  saying what each one is and when it sends:
  - Account emails: "Sent by the product when someone does something: resets a password, signs up,
    is invited, buys. One person, never marketing."
  - Newsletter, Campaigns, Automations and Templates, each with its own line.

  Each email is one card or row that opens it, not a block of settings.
- **The reference is our own Admin → Pages list and page editor.** The emails area should feel like
  it: open a thing, edit it on the canvas, done.
- **After B1 and C land, a craft pass** (the `craft` skill) on Admin → Emails: the list, an account
  email in the editor, and the Styles tab.

### Part C: everything else in the editor

- Account mail (with its required slots locked) and newsletter posts open in the editor. A
  designed post draws in the site's styles at `/newsletter/<slug>`.
- History, compare, pinned comments and share-a-draft links on emails, reusing the page
  machinery.
- Agent tools build and edit emails as they do pages.

## Tasks

1. **A1**:
   - storage of a design beside the body (migration);
   - the email blocks;
   - the server render and parity tests;
   - the editor's email mode with its top bar, Insert groups, Checks panel and breakpoints;
   - the Styles tab as the email brand;
   - converting existing emails.
2. **B1**: Admin → Emails on the Pages list and grid. Needs A1.
3. **C**: account mail and posts, history and compare, and agent tools.

## Implementation Notes

**A1 and the look, live 2026-12-09** (bde953eb2, #313, migration `0156_email-designs`).

- A design is a Craft.js tree beside each email's Markdown body, validated by
  `packages/contracts/src/email-builder.ts` and rendered by `packages/emails/src/designed.tsx`. A
  parity test checks that the canvas and the server draw the same markup.
- The editor's email mode lives in `apps/web/src/features/email-editor/`, on the page editor's
  `VariantMode` seam. The old Design form is gone; Admin → Emails → Design opens the editor's
  Styles view.
- The look (the user: emails must look like the design system): a white 600px card with 16px
  corners on #f5f6f8, a header with the round mark and the site's name, Tanker headings, Geist
  body text, yellow pill buttons (a VML roundrect for Outlook), blue links checked at 4.5:1, and a
  dark mode. Fonts come from `GET /api/email/fonts/<file>` against an allowlist.
- An independent review found 10 bugs before merge, all fixed: `{{first_name}}` escaped by the
  converter, long bodies over the 60-block section limit, shortcuts on a read-only canvas, a
  subject lost on Back, unsaved styles lost on navigation, Duplicate ignoring the layer rules,
  Save as a template dropping the design, stale Markdown from a designed template, a rename
  converting a template, and writable controls for the viewer.
- Gates on b0a020: web unit 1605 passed, server 1652/1652 against a database, the full e2e run's
  141 failures were load timeouts (the machine at load average 54); the 15 files rerun with three
  workers passed 167/167. The merged commit was gated again after merge.
- Open: part B1 (#312, Admin → Emails on the Pages list) and part C.

**B1, live 2026-12-09** (8118718e2, #312, no migration). One list at `/admin/email` on the Pages
list and grid, grouped by stream with the user's lines, views in the URL (`?view=campaigns`,
`?view=templates`; the old addresses redirect), whole cards opening each email where it is edited,
the "isn't set up" notice said once, and no Design button. Server: `GET /api/admin/email/list` and
`/list/{id}/preview` (`apps/server/src/modules/email/list.ts`, contract
`packages/contracts/src/email-list.ts`). Gates: web unit 1615, integration 18/18, e2e 88/88 at
three workers. For the craft pass: the group heading and its line truncate at 800px wide, and the
test-list alert plus two "all off" lines stack above the list.

**Craft pass, live 2026-12-09** (1b6284282, #324). Eight rounds on the list, an account email in
the editor and Styles, held to Admin → Pages: 67 of 87 findings fixed, none open. The fixes include
each group's line under its heading, whole rows opening, an account email saying when it's off and
why, focus returned when panels close, and a phone sheet no longer opening on Delete. Decisions
D1–D52 and parked ideas P1–P4 are in `docs/craft/admin-emails/`. Put to the user: F56 (the canvas
toolbar overflows on a phone) and F69 (an input's focus border at 7% opacity). PRD 146 is complete.
