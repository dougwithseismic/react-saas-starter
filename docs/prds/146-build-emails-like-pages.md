# PRD 146: Build emails like pages

## Goal

The user, 2026-12-09: "emails should be editable and build able just like a page (do we have
that?)"

Where things stand on 2026-12-09 (after PRD 145 parts A–C):

- **Pages** are built in the site editor (Craft.js, [Site editor](../handbook/23-site-editor.md)).
  It has a canvas, layers, dragging, a Styles tab, reusable components with variants, history,
  compare, share links, pinned comments, schedules, and agent tools that build pages.
- **Emails** are written, not built. A newsletter post, a campaign, an automation's email and a
  template are one column of formatted text (PRD 97), with email blocks in the slash menu: button,
  image, two columns, quote, divider, and a product or post card (PRD 145 B). They're stored as
  Markdown with block lines, and they all wear the one email brand from Admin → Emails → Design.
  An admin can't lay out a section, put a coloured band behind a block, reorder blocks by
  dragging, or reuse a header and footer they built once.

Done means an admin builds an email the way they build a page, and it still arrives looking right
in Gmail, Apple Mail and Outlook.

## Locked decisions (defaults; change on the user's word)

- **The same editor, an email mode.** The site editor's canvas, layers, drag, undo, inspector and
  keyboard shortcuts, opened on an email, not a second editor. The block set is email-safe:
  - section (background colour or image, padding);
  - columns (two or three, stacking on phones);
  - heading, text, image, button, divider, spacer;
  - social links, footer;
  - product, post and course cards;
  - per-recipient slots (first name and the rest `fillEmail` knows).

  Page blocks that can't work in email (forms, video players, embeds, animation) aren't offered.
- **Styles come from the email brand**, not the site's Styles tab. The inspector's choices are the
  brand's colours, type and button shape, so a built email can't drift off brand or fail contrast.
- **Email-safe output.** The tree is rendered on the server through React Email:
  - tables and inline styles;
  - 600 px wide;
  - no flex or grid;
  - Outlook's conditional markup;
  - dark mode handled as PRD 145 A does.

  The editor's preview is the server's render, and render-parity tests hold it there.
- **Sending is unchanged.** These all work exactly as they do now:
  - per-recipient slots;
  - link tracking through `/l/`;
  - the open pixel;
  - one-click unsubscribe;
  - the two streams;
  - suppressions;
  - pre-send checks;
  - send me a test;
  - the paywall break.
- **Write stays.** The formatted text editor remains as Write; Design is the builder. An email
  written in Write opens in Design one way: its blocks become layers. A built email isn't turned
  back into Markdown.
- **No new provider**, no server model keys, and tests never call Resend.

## Acceptance criteria (thin; written in full when the PRD is reached)

### Part A: the builder for campaigns, automation emails and templates

- WHEN an admin opens a campaign, an automation email or a template in Design, THEN the system
  SHALL show the editor's canvas with layers, drag, undo and the email blocks above. It SHALL
  also offer a desktop, phone and dark preview, and Send me a test.
- WHEN it's sent, THEN every recipient SHALL get the server's render of the tree, with their
  slots filled, tracked links and one-click unsubscribe.
- WHEN a template is built in Design, THEN starting from it SHALL copy the design.

### Part B: reuse and history

- Reusable email components: a header, a footer and a signature, edited once and changed
  everywhere when published, as page components are.
- History, compare, pinned comments and share-a-draft links on emails, reusing the page
  machinery.

### Part C: newsletter posts and agents

- A newsletter post can be built in Design. On the site, `/newsletter/<slug>` draws the same
  blocks in the site's styles.
- Agent tools build and edit emails the way the design tools build pages (MCP, no server keys).

## Tasks

1. Spike: the Craft.js tree for an email, its block set, and the server render through React
   Email, with a parity test. Decide where the tree is stored beside the Markdown body
   (migration).
2. Design mode in the campaign, automation and template editors (part A).
3. Email components, history, compare, comments, share (part B).
4. Posts in Design on the site, and the agent tools (part C).

## Open question for the user

Newsletter posts get Design last, in part C, because a post is also a page on the site. If posts
matter most, part C's post half moves to A.
