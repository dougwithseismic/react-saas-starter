# PRD 146: Design emails with the page and component tooling

## Goal

The user, 2026-12-09:

- "emails should be editable and build able just like a page (do we have that?)"
- "those email designers are fucking gross. it should follow the same principles as the page and
  component design eg same tooling and please my god redesign them so theyre not awful."

Where things stand on 2026-12-09 (after PRD 145):

- **Pages and components** have one set of tools:
  - **The site editor** (Craft.js, [Site editor](../handbook/23-site-editor.md)): canvas, layers,
    drag, inspector, a Styles tab that sets colours, text styles, link styles and fonts once,
    reusable components with variants and props, history, compare, share links, pinned comments
    and schedules.
  - **Admin → Design** ([Design workspace](../handbook/45-design-workspace.md)): everything drawn
    live on one canvas, Pages as a live table and grid, a map of what each page places, Explore,
    Compare, Annotate and Ship.
  - Agents build pages through MCP tools.
- **Emails have none of it.**
  - Admin → Emails is stacked cards and plain forms.
  - The brand is a long form of colour swatches and font fields at Admin → Emails → Design,
    beside one preview.
  - Templates and campaigns are their own lists.
  - An email is one column of formatted text with block lines (PRD 145 B).
  - Nothing about emails is in Admin → Design.

Done means:
- An admin designs an email with the same tools, in the same look, as a page or a component.
- Admin → Emails looks like the rest of the design tooling, not a settings form.
- The email still arrives right in Gmail, Apple Mail and Outlook.

## Locked decisions

- **Same tooling, not an email designer.** Emails open in the site editor, with an email
  document type: the same canvas, layers, drag, undo, inspector, keyboard shortcuts, Styles tab
  and components. There's no second editor and no separate look. Where email can't do what a
  page does, the editor offers less, not something different.
- **The email brand is the Styles tab.**
  - Colours, text styles, buttons and fonts for email are set in the editor's Styles tab, the
    same control the site's styles use. Fonts are email-safe stacks with fallbacks.
  - It starts from the site's styles, and contrast is checked as it is for pages.
  - The form at Admin → Emails → Design goes; its address forwards to the Styles tab.
  - Every stream still reads the one email brand (PRD 145): account mail, the newsletter,
    campaigns, automations and reports.
- **Header, footer, signature and buttons are components**, made and edited like page components
  (variants, props, edit once to change every email when published).
- **Emails are in Admin → Design**:
  - an Emails kind on the Components canvas;
  - an Emails view drawn like Pages: every email live, grouped by stream, opening its map of
    blocks and components;
  - Explore, Compare and Annotate work on emails as on pages.
- **Admin → Emails uses the same table and grid as Pages** (one component, as Pages and
  Design → Pages share one):
  - every email drawn live, grouped by stream (account, newsletter, campaigns, automations,
    templates);
  - each shows who it goes to, whether it's on, and when it last went;
  - a click selects it and opening it edits it in the editor;
  - Campaigns and Templates are views of that table, not separate screens.
- **Email-safe blocks only**:
  - section (background, padding);
  - columns (2 or 3, stacking on phones);
  - heading, text, image, button, divider, spacer;
  - social links, footer;
  - product, post and course cards;
  - per-recipient slots.

  Forms, video players, embeds and animation aren't offered.
- **Email-safe output.** A design is rendered on the server through PRD 145's React Email frame:
  - tables and inline styles, 600 px wide, no flex or grid, Outlook's conditional markup;
  - dark mode as 145 A does it;
  - a plain-text version.

  The editor's preview is the server's render, held there by parity tests.
- **Sending is unchanged.** All of these stay as they are:
  - per-recipient slots;
  - `/l/` link tracking and the open pixel;
  - one-click unsubscribe;
  - the two streams and their suppressions;
  - pre-send checks;
  - Send me a test;
  - the paywall break.
- **Write stays for words.** A formatted-text email can still be written as words, and it opens
  in the editor once, converted one way: its blocks become layers.
- **No new provider**, no server model keys, and tests never call Resend.

## Acceptance criteria

### Part A: the editor for emails, and the brand as its Styles tab

- WHEN an admin opens a campaign, an automation email or a template, THEN it SHALL open in the
  site editor's email mode, with:
  - the canvas, layers, drag, undo, the inspector and the email blocks;
  - desktop, phone and dark previews;
  - Send me a test.
- WHEN an admin opens the editor's Styles tab on an email, THEN it SHALL set the email brand for
  every stream, with the same controls as the site's styles. The old Design form's address SHALL
  forward there.
- WHEN a designed email is sent, THEN every recipient SHALL get the server's render, with their
  slots filled, tracked links and one-click unsubscribe.
- WHEN a template built in the editor is used, THEN its design SHALL be copied.

### Part B: Admin → Emails and Admin → Design redesigned

- WHEN an admin opens Admin → Emails, THEN every email SHALL show in the Pages table and grid,
  drawn live and grouped by stream. Campaigns and Templates SHALL be views of it, and opening a
  row SHALL edit the email in the editor.
- WHEN an admin opens Admin → Design, THEN emails SHALL be a kind on the Components canvas and a
  view drawn like Pages, and opening one SHALL draw its map.
- Header, footer and signature SHALL be email components with variants, edited once for every
  email that uses them.

### Part C: everything else in the editor

- Account mail (the words PRD 116 B lets admins edit, with its required slots locked) and
  newsletter posts open in the editor. A designed post draws in the site's styles at
  `/newsletter/<slug>`.
- History, compare, pinned comments and share-a-draft links on emails, reusing the page
  machinery.
- Agent tools build and edit emails as the design tools do for pages.

## Tasks

1. A1: storage of a design beside the Markdown body (migration), the email blocks, the server
   render and parity tests, the editor's email mode, and the Styles tab as the email brand.
2. B1: Admin → Emails on the Pages table and grid. Campaigns and Templates become its views.
3. B2: Emails in Admin → Design (kind, view, map) and email components.
4. C: account mail and posts in the editor, history and compare, and agent tools.

A1 and B1 can be built at the same time: B1 changes the lists, A1 the editor.
