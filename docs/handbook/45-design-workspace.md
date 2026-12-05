---
title: Design workspace
summary: Admin → Design draws every app route, site block, UI kit component and feature component with a workshop on one pan-and-zoom canvas, searchable and filtered by kind; Pages is the admin's pages table (and a grid) with every page and app screen drawn live, and opening one draws its map, the live page joined to a live card for each block or component it renders, with an Explorer and actions to edit, inspect or find usage; the Map draws the whole product, every site page, site block, app route and component, on one canvas joined by "renders" and "links to" lines, live once zoomed in, with where nodes were moved and the view kept per admin, and on a local development server git-status borders and Open in editor; the workshop draws any UI kit component, site block or feature component alone, at three widths, in all its states, from typed `.workshop.tsx` files and the block catalogue, with no server behind a feature's states; its inspector edits props and tokens live, kept in the URL (site colours save through site styles), with a local-only code dock; it reads a design manifest the server build writes from the code (paths and lines, never source) and the site's pages and drafts from the database, admin-only, with `get_design_map` for agents; Compare draws two sides of a site page live in two same-origin frames (its draft, live copy, saved versions, a test's variants or an agent's suggested edit), side by side, as a slider or as an overlay with Difference, at the same width, with everything in the URL; a signed, expiring share link shows only the two sides it names to someone signed out, and on a development machine a component can be compared with a local build of `main`; Explore asks the admin's own agent, over MCP, for variants of any component (alternatives, polish, a screenshot or Figma frame to match, every state, a new feature), and a reusable component's view draws Current and each variant live side by side with the agent's rationale, to Apply, Edit, Discard, Publish or restore; a code component's view draws the variant files the agent writes beside it (picked up as they're written in development), opens one in every frame, and asks the agent to apply or delete one, while the server keeps the tasks and their images privately and calls no model; Annotate pins notes on any part of a component, in its view or in compare, and (part B) on an app route's screen in development and on the Map's cards, grouped by the part, which Fix with agent hands to that agent as design tasks and which come back ready to review against Current, with an inbox in the admin header, Clear resolved archiving, and a daily email of mentions and notes ready to review; Ship sends what's changed (components, the site's styles and pages, with resolved notes and an agent's code) to a review board with its before and after drawn at three widths and kept as private screenshots, where an approval covers that version only and the server marks it changed once a draft moves, and Publish sends each change through its own publish; Open a pull request hands the code changes to the admin's own agent, which opens the pull request with its own tools from a review bundle and reports the link the board shows, and a site can make Ship publish only approved reviews.
area: Platform
order: 45
---

## What it does

Admin → Design (PRD 107, part A) shows the whole product in one place, so you can see what
exists before you change it.

- **Components** draws every app route, site block, UI kit component and feature component as a
  card on one canvas, in a column per kind and grouped by area, catalogue group, UI kit file or
  feature folder. Feature components (PRD 108, part C1) are the app's own pieces from
  `apps/web/src/features`, such as the admin lists' toolbar and pager, the media picker or the
  answers hero; pick **Feature components** in the Kind menu to see only them. Filter it by kind
  and search it as you type. A card shows the name, the kind and how often it's used. Hover a
  card to see its file and line.
- **Pages** (PRD 107, part B) is the same pages table as Admin → Pages, with its folders,
  search and states, and every page drawn live:
  - each row has a small live preview of the page's draft;
  - **Grid** shows every page as a large live preview, grouped by the same folders (a folder's
    **Show only** button opens it alone);
  - the app's own screens follow as **App screens**, by area, drawn as the signed-in admin sees
    them.
  Admin → Pages has the same List and Grid toggle: it's one component in both places. Its rows
  have no preview (its Grid draws them), and there a click selects a page and a double-click
  edits it. The layout and the folder are in the URL (`?layout=grid&folder=blog`).
- **Opening a page draws its map.** Click a row or a card (one click: in Design a row has no
  double-click):
  - the page's live preview is the card on the left;
  - each block it places (or, for an app screen, each UI kit or feature component it uses) is a
    live card to the right, joined to the page by a line. A block inside another branches off its parent.
    The first two levels start open; a block deeper down that holds more starts closed, with a
    **+N inside** button. A block used twice is drawn twice, each with the props this page gives
    it;
  - a component instance (PRD 78) is drawn as its component, "Component · Stat card", with its
    variant when one is set, named from the components list; one whose component was deleted
    reads "Component (deleted)". Its card's **Edit component**, or a double-click, opens the
    component's editor over the page;
  - the **Explorer** on the left lists the same tree. Picking a row opens what its card is inside,
    selects it and pans until it's all in view, and selecting a card highlights its row. A link
    with `?node=` opens the map the same way. What a selected card is inside can be closed again.
  - Drag a card to move it. The map remembers where you put it, in this browser, for you and
    this page, until **Reset layout**.
- **Select a card** for what you can do with it, in a menu beside the card:
  - **Edit in page editor** opens the page with that block selected and scrolled into view;
  - **Open in component view** and **Show all states** open the workshop (below);
  - **Show usage** goes back to the pages table with every page and app screen that uses the
    component marked, and the rest faded.
  Double-click a card to open its component view, or the page's own card to open the editor.
  Escape or a click on the empty canvas lets the selection go.
- **Map** (PRD 107, part C) is the whole product on one canvas: every site page and site block,
  then every app layout, app screen, feature component and UI kit component, in a column each.
  - Solid lines join what **renders** what: a page to the blocks it places, a layout to the
    screens inside it, a screen to the components it uses. Dashed lines join what **links to**
    what: a page to the pages and screens its buttons, menus and text link to, and a screen to
    the screens it links to.
  - Zoomed in until no more than thirty nodes are in view, each one draws live: a page's draft, an
    app screen as the admin sees it, a block or component's workshop `default`. Further out they
    show what they hold (blocks, components, files that use them) and where they live, with
    **Zoom in to draw them live** at the top.
  - **Show** picks everything, the site or the app, **Lines** picks all lines, one kind or none,
    and the search fades what doesn't match (Enter jumps to the first match). All three are in the
    URL (`?view=map&scope=app&edges=links&q=button`).
  - Click a node to select it: what it's joined to stays lit, the rest fades, and its actions sit
    beside it. A page offers **Open its map**, **Edit in page editor** and **Open the live page**;
    an app screen **Open its map** and **Open the screen**; a block or component **Open in
    component view**, **Show all states** and **Show usage**. Double-click opens it: a page in
    the editor, a screen's map, a component's view. The selected node is in the URL (`&node=…`),
    and a link to one pans to it.
  - Drag a node to move it. Where nodes were put, and where the view was left, are kept in this
    browser for you and each of Everything, The site and The app, until **Reset layout** (which
    keeps the view).
  - On your own machine in development an admin also sees which nodes' files differ from `main`:
    an amber border and **Changed**, or a green border and **New**, counted in the toolbar. A
    selected node then offers **Open in editor** (VS Code, at the line) and **Copy path**.
    Production never shows either.
- Agents get the same map from the read-only `get_design_map` tool, feature components
  included (`kind: "feature"`), with how many files use each and the screens that render it.

The canvas works like the page editor's:

- **Zoom:** the zoom menu, ⌘/Ctrl + wheel, pinch, or ⌘+ and ⌘- (⌘0 fits everything, ⌘1 is 100%).
- **Pan:** drag the background, scroll, Space-drag, or middle-drag.
- **Find:** ⌘K jumps to the search, or to the Explorer's search on a page's map.

On a phone the canvas pans and pinches inside the screen, and the page itself never scrolls
sideways. A map's Explorer opens as a sheet from the **Explorer** button, and a selected card's
actions sit along the bottom of the screen.

**The workshop** (PRD 108, part A) draws one component alone. Click a card in Components to open
its view at `/admin/design/c/<id>` (`/admin/design/c/ui:Button`, `/admin/design/c/block:PageHero`,
`/admin/design/c/feature:ListToolbar`).

- It draws the component at 390, 768 and 1280 px side by side, or at one width. A number field
  and a drag handle beside the frame set any width from 240 to 2560 px. A dialog, a menu or
  anything else drawn outside the flow opens at one width, since each of its states needs a frame
  of its own. Pick All to see three.
- It draws every state under its name: default, hover, focus, disabled, loading and the rest.
  Hover, focus and active are shown forced, on a phone too. Click a state's name, or pick it from
  the State menu, to see it alone.
- UI kit and feature components switch between light and dark. Site blocks draw with the site's draft styles
  on the page background you pick. They switch to dark too when the site's dark mode is on.
- The state, width, theme and background are all in the URL, so a reload or a shared link opens
  the same view.
- The cards in Components draw their component, a few at a time, as they come into view, from a
  snapshot of its live default state that's kept until the next deploy. Zoomed out below 30%
  they show names only.

An app route has no workshop: its card opens its map in Pages instead.

**Live props and tokens** (PRD 108, part B). The inspector beside the frames has two tabs:

- **Props** edits the focused state's props, and every frame shows the change at once.
  - A site block gets the page editor's own fields for that block.
  - A UI kit or feature component gets a typed form: text, numbers, switches, a menu for a
    union of literals (`"sm" | "md"`) and JSON for plain data.
  - What a workshop file draws itself (an icon, a handler) is shown but not edited.
  - With no state focused, the panel asks you to pick one.
- **Tokens** lists every custom property in the UI kit's `tokens.css`, grouped as the file groups
  them. Colours get a colour picker; lengths and numbers get a number field. A change shows in
  every frame at once, in the theme you're looking at.
  - App tokens have no Save. **Copy as CSS** copies only the changed lines, to paste into
    `tokens.css`. **Ask your agent** opens Explore with those lines ready to send, so your agent
    can make the change in the code.
  - A site block also shows the site's colours. **Save** puts them in the site's draft styles, as
    the editor's Styles tab does; you publish them from there. The read-only demo account can try
    colours but can't save them.

Edits stay in the URL until **Reset**, so a reload or a shared link shows them. Nothing else is
saved, and no page changes. An edit too long for the URL (over 4000 characters) still shows, with
a note that a reload will lose it. On a phone the inspector opens as a sheet from the Props,
Tokens and Explore buttons.

**The code dock** shows the component's source, read-only, scrolled to the line it's declared at.
It's only there on your own machine in development: press **Source** in the toolbar.

**Compare** (PRD 110, part A) draws two sides of a site page live, at
`/admin/design/compare?page=<id>`. Open it from the page editor's top bar (**Compare**: the draft
against what's live) or from a page's History (the version picked against the draft, the live
page or another version).

- Each side is the draft, the live page or a saved version. A menu picks each one, and a button
  swaps them.
- **Side by side** draws both in their own frames, scrolling together. **Slider** draws the after
  side over the before side, cut where the handle is: drag it, or move it with the arrow keys
  (Shift for 10%), Home and End. **Overlay** draws the after side over the before at an opacity
  you pick, and **Difference** blends the two so what's unchanged goes black.
- Widths are 390, 768 and 1280 px, or any width from 240 to 2560 typed in. Both sides always
  draw at the same width and in the same colour scheme (Dark shows only when the site has a dark
  mode). Switching modes, widths or the scheme keeps both frames where they're scrolled to.
- `1`, `2` and `3` switch modes, `[` and `]` step the width, and `D` turns Difference on (opening
  the overlay) and off. They work from inside a frame too, but not while you type in a field.
- Everything is in the URL: the page, both sides, the mode, the width, the scheme, the slider's
  place, the opacity and Difference. A reload or a shared link opens the same view.
- On a phone (under 640 px) it opens on the slider at 390 px, with the handle low on the screen,
  and the page never scrolls sideways.

Part B adds more sides, share links and main:

- **An experiment's variants.** An experiment's ⋯ menu has **Compare with control**: the first
  variant over the control. Compare variants (`/admin/experiments/<id>/compare`) has a button for
  the same two with the slider and the overlay. The side menus then list the test's variants,
  named as the test names them. A page test's variant is its own copy of the page. A section
  test's is the live page with that arm showing. A header or footer section test opens on the home
  page (part C), and the toolbar's page menu draws it on any other published page. A test of one
  product's page shows that product (part C). Variants draw on the live page, so the page has to
  be published.
- **An agent's suggested edit.** The suggested edits card in the editor has a compare button. It
  saves your own edits first, then opens the draft against the draft with the agent's waiting
  text applied: what **Accept all** would write now. Once the edit is accepted or declined, that
  side is gone.
- **Share.** **Share** in the top bar makes a link to these two sides, for 1, 7 or 30 days. Anyone
  with it sees the two sides signed out, at `/preview/compare/<token>`, and can change the mode,
  width, scheme, slider and opacity, but not which sides they are. It's listed and revoked with the
  page's preview links, marked **Compare**. Members-only content shows locked, as on a preview
  link. The demo account can look but not share.
- **Compare with main**, on your own machine only. Run `pnpm design:main`: it builds main's web
  app beside your checkout (`node_modules/.cache/design-main`) without touching your working tree.
  A component's view then has **Compare with main**: the component as this branch draws it
  against main's. Run it again to pick up a newer main, or pass a ref (`pnpm design:main
  origin/release`).
- Compare variants (`/admin/experiments/<id>/compare`) now uses Compare's widths (390, 768,
  1280 or typed) and its scroll link. Older links with `device=mobile` open at 390.

PRD 111 part A adds a reusable component's variants as sides. `/admin/design/compare?component=
component:<id>` draws a variant (the newest, unless `variant=` names one) against Current, or
against another variant (`base=`), each picked from a menu. It's for admins only and has no
share link. A note that's ready to review links here.

PRD 110 part C closes Compare's open items:

- **Compare from a variant's card.** Each variant in a reusable component's view has **Compare**:
  that variant against Current. So does each variant file in a code component's row (PRD 109,
  part B), and the "Showing … in place of …" line once one is open. A code component's pair is
  `/admin/design/compare?component=<workshop id>&file=<slug>`, with `baseFile=` for another file
  on the before side. Both are drawn in every state by the workshop's frame, so it works wherever
  the files are in the build: as they're written in development, and in production once merged.
  A file attached to a task but not in this build has no Compare.
- **A header or footer test on a real page.** It opens on the home page rather than the header's
  or footer's own page, whose middle is empty. The toolbar's **Page it's drawn on** menu lists
  every published page with an address of its own (not a header, footer, overlay or a system
  page such as the store's Product page), the home page first.
- **A product test on its product.** A test of one product's page (PRD 93, part D2) draws the
  store's Product page with that product, as visitors see it. A product that's not on sale
  draws the general Product page, as do the Product page's other sides (draft, live, versions).

**Explore** (PRD 109, part A) asks your own coding agent, such as Claude Code, for variants of a
component, and draws them live next to the one you have. The server keeps the request and calls
no model: your agent picks it up over MCP.

- Every component's view has an **Explore** tab in its inspector. Pick what to ask for:
  - **Generate alternatives**: 3 by default, up to 6;
  - **Polish**;
  - **Match a screenshot** or **Match a Figma frame**, each with the image to match;
  - **Show all states**;
  - **Try a new feature**.

  Any of them can carry your own words and an image. Screenshots of the frames in view go with
  the request unless you untick them, and so do the tokens you changed, if you changed any.
  **Ask your agent** sends it.
- Below the form is every task asked about that component, with its status: waiting for an
  agent, in progress, needs your input (with the agent's question), done or cancelled. The panel
  checks again every few seconds while one is open. **Mark done** and **Cancel** close a task;
  **Ask again** opens a closed one.
- With no agent connected, the task waits. The panel shows the prompt to paste into your agent,
  the command that connects Claude Code, and whether the tools that save variants and report
  progress are switched on.
- A reusable component's view (`/admin/design/c/component:<id>`) is the **variants row**:
  Current (the draft main) and each variant drawn live side by side at one width, each with its
  one-line rationale. Click one to see it large underneath. Each card has:
  - **Apply**, which makes the variant the draft main;
  - **Edit**, which opens it in the component editor over a page that uses it;
  - **Discard**, for a draft variant, with Undo.

  **Publish** names the live pages it will change and updates them all. It lists the draft
  variants, to tick any that should go live too, and the draft forms the component shows, which
  go live with it unless unticked, as the component editor's Publish does. **Versions** restores
  an earlier main, which publishing then brings back. Nothing on the site changes until you
  publish.
- **Design → Explore** draws every reusable component live, each opening its variants row, with
  every task asked and a form to ask for a new component.
- Elsewhere, the tokens panel's **Ask your agent** opens Explore, and a page map card for a
  component instance has **Open in Explore**.
- The read-only demo account can look at all of it, but can't ask, apply, discard or publish. It
  sees who asked for a task by their initials (PRD 114).

Part B draws variants of code components (a UI kit, block or feature component), which are files
the agent writes beside the component, in `<name>.variants/<slug>.tsx`:

- The component's view gets a **variants row** above its frames, once it has a variant: Current,
  then each file, drawn live at the view's width and state, with the agent's one-line rationale.
  On a development server, a file the agent writes shows within a second or two, and a change
  to it redraws it, with no restart. A file attached to a task that this build doesn't have
  (production, before it's merged) is listed with its path.
- Click a card's name to draw that variant in every frame of the view, in every state
  (`variant=<slug>` in the URL); **Back to Current** puts the component back.
- **Apply** asks your agent, in a task of its own, to make that file the component's baseline and
  remove the other variants. It does it on its branch, and Ship (PRD 112) takes it from there.
- **Discard** marks a file the agent attached for it to delete when it next picks the task up.
  A done or cancelled task stays as it is: the agent sees it only to delete the file, so **Keep**
  takes it back with nothing else changed.
- A file declaring several components (a card, its header, a list row) has one folder of
  variants. Each view lists the files its own tasks attached, and any other file in the folder
  only once it's loaded and found to export that component. A part's variant (a card's header)
  is drawn in its owner's states, in place of the part wherever they place it.
- **Try a new feature** asked from Design → Explore, with no component, has the agent write a new
  component with its own workshop file. The task links to it in the workshop once this build has
  it.

PRD 108 part C2 adds visual baselines for feature components and shows them on the public
Components page and in the Map.

**Annotate** (PRD 111, part A) pins notes on any part of a component and hands them to your
agent.

- **Annotate** in a component's view, or the `A` key, turns annotate mode on. The part under the
  pointer is outlined and named. Click it (tap it on a phone) and type the note. The pin snaps
  to the nearest component around what you clicked, such as a button, a card or a heading, and
  keeps its name, the state, the width and the scheme. Escape drops the note you're writing,
  then leaves annotate mode.
- It works the same on a reusable component's variant drawn large, and in compare (on both
  sides side by side, on the after side in the slider and the overlay).
- The **Notes** tab lists the component's notes, grouped by the part they're on, each group with
  its count and **On screen** while one of its pins is in view. Each note shows its number, when
  it was written, the text, **Reply** and **Resolve**. The top says how many are open and
  resolved. The filters are All, Mine, Open, Waiting for agent, Ready to review and Resolved.
- Opening a note from the panel or a link (`?note=`) brings back the width, state and scheme it
  was pinned at.
- **Fix with agent** on a note, or **Fix all with agent** for the notes you tick (or every open
  note shown, up to 20), makes a design task in Explore's queue for each one. The task carries
  the note's text, the part, the state and the width. The note then shows **Waiting for agent**,
  **In progress** once the agent picks it up, and **Ready to review** once the agent saves a
  variant or says it's fixed.
- **Ready to review** opens compare: on a reusable component, the variant the agent made against
  Current (or against the variant the note was on); on a code component, its compare with main.
- Only a person resolves a note, which closes its task. An agent can reply and mark a note fixed;
  it can't resolve or delete one.
- The **inbox** in the admin header counts design tasks waiting for an agent, notes ready to
  review and comments that mention you that you haven't read, and lists the last two kinds with
  links. On Admin → Design it names each count.
- The read-only demo account sees the notes but can't pin, reply, resolve or send them. It sees
  who wrote, was mentioned in or resolved one by their initials, and what they wrote reads
  "Hidden in the demo", as on a page's comments (PRD 114). A design task made from a note hides
  the note's words the same way, and so does the agent's note on it (on the task, its files and
  the note), which can quote them. An agent's reply or "fixed" waiting for approval hides what it
  would post and what came back.
- The part a pin is on and its state read whole everywhere, the inbox and the audit log included,
  so the server takes only the names the app writes: a part named in sentence case, as the
  annotate layer names one ("Button", "Menu item"), or after its component ("Pricing plans" or
  `PricingPlans`), and a state as a workshop's code names one (`hover`, `readOnly`), with no "@"
  and at most four digits. Anything else is refused with 400.

Part B takes notes beyond components:

- **An app route's screen.** A route's map has **Screen and notes**, which opens
  `/admin/design/c/route:/admin/users`: the route as you see it, at a phone's, a tablet's or a
  desktop's width, with its notes beside it. On a development server, Annotate pins a note on
  the part you click, as on a component. Anywhere, the notes list, reply and resolve. A route
  with a parameter (`/admin/users/$userId`) can't take notes. Only the screens Pages draws live
  open whole: a route that acts when it's opened or sends you elsewhere (sign-in, onboarding,
  the cart and checkout, the design workspace) shows its notes but isn't drawn, and takes no
  pins.
- **The Map.** **Annotate** in the Map's toolbar, or `A`, then a click on a component's or a
  screen's card, pins a note where you clicked. Open notes show as pins on their cards and move
  with them. A pin opens the note in that component's or screen's view, where it's answered.
  Site pages have no pins on the Map; their comments are the page editor's.
- **Clear resolved** in the Notes tab archives the resolved notes on that component or screen.
  Nothing is deleted: an archived note leaves the lists and can't be reopened or replied to.
- Notes on a screen stay with the people: **Fix with agent** works on components, and your agent
  reads a screen's notes with `list_annotations`.
- **The notes email.** Once a day, after 08:00 UTC, each admin with unread mentions or notes
  ready to review gets one email listing them with links, through the same notice email as the
  experiment flags. A day when nothing moved sends nothing.

**Ship** (PRD 112) sends what's changed to a reviewer, live, or to your agent as a pull request.

- The **Ship** button at the top right of Admin → Design counts what's changed since the last
  ship: the site's styles, reusable components and pages whose drafts differ from what's live.
  Its menu has **Submit for review…**, **Publish…**, **Open a pull request…** and a link to the
  review boards.
- **Submit for review** lists the changes by kind, all ticked (a board holds up to 8), and draws
  the one picked live, before and after. Give it a title and a brief, and it makes a **review
  board** and opens it.
- A board shows each change's before (what's live, or "Nothing of it is live yet" for something
  new) and after (the draft), side by side or as a slider, at 390, 768 or 1280 px. The width and
  the mode are in the address (`?width=390&mode=slider`). Each side opens the change's compare, or
  its editor when there's nothing live to compare. Below the changes are the brief, the code an
  agent attached to design tasks since the last ship (it lives in the agent's branch, and Publish
  doesn't send it), the notes resolved since (PRD 111), and every decision with its version.
- As a new board or version opens, it takes its **screenshots**: each side at the three widths,
  drawn in a small box in the corner, then kept with that version. They draw the page settled,
  as reduced motion shows it: every reveal shown, nothing half way through an animation. Until a
  side has one, it's drawn live. **Retake screenshots** takes them again.
- **Approve** covers the version on screen only. When a draft on the board moves, the board reads
  **Changed since approval**, that change reads **Changed since this version**, and Approve is
  off until **Update board** makes a new version with the drafts as they are now. Every version
  needs its own approval, and a new title or brief is a new version too. **Request changes**
  needs a comment.
- **Publish**, on a board or from Ship's menu, sends each change through its own publish
  (components first, then the site's styles, then pages), with the versions, schedules and audit
  entries those already make. It warns when the board isn't approved, when a draft moved since
  the version (the draft as it is now goes live) and when it replaces a scheduled publish. If one
  change is refused, the rest still go live, and the board says which one didn't. A publish
  without a review is kept as a board too.
- **Reviews**, in the view switch, lists the boards, newest first, each shown by its first
  screenshot.
- **Open a pull request** hands code to your agent: the files it wrote for design tasks, which
  live in its branch and which Publish never sends. From Ship's menu it takes the code changes
  since the last ship; from a board's **Code changes**, that board's, with its brief, screenshots
  and link. It's off when there's no code (content goes live with Publish). Add a note if you
  like (a branch, reviewers), then **Send to your agent**. It's a design task: your agent picks
  it up over MCP where the code is, reads the bundle, commits, pushes and opens the pull request
  with its own tools (`gh`, say), and reports the address. The board shows **Not opened yet**
  until then, and the link (`acme/site#42`) after; Explore's task list shows it too. The site
  never holds a GitHub token. On a live site with no repo beside it, the task waits until your
  agent connects from your machine.
- **Publish needs an approved review**, a switch in Reviews (off to begin with), makes Ship
  publish only a board whose version is approved with no draft moved since. Ship's own
  **Publish…** is off, and a board's Publish stays off until it's approved, with the reason on
  the board. The server refuses either way. Each editor's own Publish (a page's, a component's)
  is unchanged.
- The read-only demo account can open every board. Names show as initials and comments and note
  text are hidden, and a pull request shows its status but not its link, the admin's note for the
  agent or the agent's note. It
  can't submit, approve, ask for changes, take screenshots, publish, ask for a pull request or
  change the setting.

Still to come: signed preview links for reviewers who aren't admins.

## How it works

**The manifest.** `apps/server/scripts/design-manifest.ts` reads the code with the TypeScript
compiler API already installed (`typescript/unstable/sync`), opening the web app's
`tsconfig.json`. It writes `design-manifest.json`, a list of records. Each record has:

- an `id`: `route:/admin/pages`, `block:PricingPlans`, `ui:Button` or `feature:ListToolbar`;
- a `kind`, a display `name`, the `code` name and a `group`;
- the repo-relative `file` and 1-based `line`;
- a summary of the props declared in this repo (up to 40; `moreProps` counts the rest);
- `renders`, which only routes fill in: the UI kit components their module renders, following
  static imports, but not lazy ones (each lazy page is a route of its own), and the feature
  components the module imports itself;
- `uses`, which UI kit and feature components fill in: how many of the web app's files import it
  (tests and workshop files don't count).

Where each kind comes from:

- **App routes:** every `createRoute` in `apps/web/src/app/router.tsx`. A route's address is
  built from its parents. A `.map` that makes several routes gives one record each. The record
  points at its lazy page component's module.
- **Site blocks:** the editor's resolver (`apps/web/src/features/site/resolver.ts`). Each block's
  label and group come from the catalogue in contracts. `unlistedBlocks` in the generator leaves
  out a component instance (`ComponentInstance`, PRD 78): it draws its component's layers and
  nothing of its own.
- **UI kit:** every PascalCase value that `packages/ui` exports.
- **Feature components:** every exported PascalCase function or component (`memo`, `forwardRef`
  and `lazy` included) under `apps/web/src/features`, except the design workspace's own, the site
  blocks and the routes' pages, that has an entry in the `.workshop.tsx` file beside it. The
  group is the first folder (`admin` is Admin). A name exported by more than one feature file
  gets the fewest leading folders that tell it apart, joined with dots: `feature:admin.Tile`,
  `feature:affiliates.CopyButton`. Components with no workshop count for that, so an id doesn't
  change when another one gets a workshop. A dot is used, not a slash, since the router encodes
  slashes in an id.

The record schema is `designManifestSchema` in `packages/contracts/src/design.ts`. An id stays the
same across builds, so links to it keep working.

**Getting it to production.** The server's `build` script runs the generator after `tsdown`, so
`apps/server/dist/design-manifest.json` ships with the server. Nobody has to run anything. Turbo's
cache key for the server build includes the web app, the UI kit and the contracts
(`apps/server/turbo.json`), so changing a component rebuilds it. The server looks for the file
next to its bundle (or at `DESIGN_MANIFEST`), reads it once and keeps it. In development
(`pnpm dev`), each request checks (at most once a second) whether the web app, the UI kit or the contracts changed since
the file was written. If they did, the generator runs again in a child process, so a new route
or component shows without a restart. A missing manifest answers 503 with "Run pnpm
design:manifest".

**Site pages** come from the database on each request (`createDesign` in
`modules/design/service.ts`). They are the same pages Admin → Pages lists (not overlays), each
with:

- its draft's blocks, depth-first from `ROOT` through children and linked canvases;
- whether a lock makes it members-only, by its own rule or its folder's;
- the number of its running or paused experiments.

**A page's draft** (part B): `GET /api/admin/design/pages/{pageId}/draft` (`draft` in
`service.ts`) returns the page's draft with the header's and footer's drafts, as a preview link
opens it (PRD 81, part B), plus the library images they show. Component instances (PRD 78) come
back as plain layers from the components' drafts (`expandDrafts`, as a preview link has them),
so a map card draws an instance's layers. The header and footer come back alone, and a missing
page is 404. It's served `private, no-store`. It's what the previews and the
map's cards draw, so unpublished work shows.

**Access.** `GET /api/admin/design/manifest`, `GET /api/admin/design/pages` and the draft route sit
behind `requireAdmin`, which checks the session's `role` on the server.

- An admin reads both.
- The read-only demo account (role `viewer`) reads them too, as everywhere in the admin panel.
- A signed-out caller gets 401, and a member (role `user`) gets 403.

`get_design_map` has the admin audience, so the tool registry applies the same rule. The manifest
is served with `cache-control: no-store`.

**The screen.** `apps/web/src/features/design/`:

- `page.tsx` holds the views. The view, kind, search, layout, folder, open page, selected node and
  usage are in the URL (`?view=pages&page=site:pricing&node=plans`, `?view=pages&uses=block:FaqList`).
- `canvas.tsx` is the pan-and-zoom canvas. It reuses the editor's zoom steps and shortcuts from
  `features/editor/layer-ops.ts` and `shortcuts.ts`.
- `card.tsx` is the card.
- `layout.ts` holds the pure helpers (columns, search, use counts, the page a map draws, the app
  screens a preview can draw, where a component is used).

Search hides the cards that don't match instead of removing them, so a keystroke never redraws
the canvas. With the starter's roughly 340 records, a keystroke takes about 5 ms.

### Pages and the page map

**The table.** Design → Pages renders `PagesList` from `features/admin/pages.tsx`, the component
Admin → Pages renders, with `onOpen` (a click opens the map instead of selecting the row),
`marked` (Show usage) and `screens` (the App screens rows and grid sections). The grid is
`pages-grid.tsx`. `pageGroups` and `pagesInFolder` in `page-folders.tsx` group it: pages in no
folder first (home leading), then each folder, then the shared header and footer. The list or grid
choice and the folder shown alone are search params in both places (`pagesLayout`, `pagesFolder`
in `features/admin/search.ts`). Selecting a row, a node or a layout changes the URL in place with
no view transition: one would hold the pointer while it runs.

**Previews** (`preview.tsx`). A preview draws at 1280 × 800, scaled to fit and `inert`, so
nothing in it can be clicked or focused:

- `PagePreview` draws the top of a site page's draft in Admin → Design's own page
  (`draft-preview.tsx`), with no frame: the header, the first three blocks (`pageTop` in
  `instance.ts`), three more at a time while they fall short of the preview's height, and the
  footer only once the whole page is drawn. Every preview shares the page's app, its draft
  queries (`designDraftOptions`) and one `<style>` of the site's draft styles. The page block's
  `.site` is a size container, so the site's breakpoints follow the preview's 1280 px, not the
  window's; `transform: scale` keeps a sticky or fixed header inside its box; the screen height
  a block fills is the preview's (`--site-screen`, which the Page block reads before `100dvh`);
  and motion is drawn at rest: `StillMotion` for the kit's motion, and `data-still` in
  `site.css` stops every CSS animation and transition, as the editor and reduced motion do. A
  running animation (the home hero's pulsing dots) kept the Map re-layering all fifteen previews
  on every frame of a pan, at about 40 fps. A block that throws shows the draft's error.
- `ScreenPreview` loads the app route itself in an iframe, named so the router knows it's a
  preview: it isn't tracked, and the toasts, tours, cart and agent panel aren't drawn in it;
- `InstancePreview` draws one block of a draft in the page too (`instanceContent`);
- `WorkshopPreview` draws a UI kit component's workshop `default` from its snapshot (below).

Each preview loads when it's within 200 px of what its list or canvas shows, and lets what it
drew go when it leaves. `useOnScreen` in `frames.ts` watches it against the nearest `FrameRoot`, the
scrolling box the pages table and the canvas provide (a margin measured against the window
doesn't reach past a box that clips), and says both whether it's near and whether it can be
seen. Every preview in Admin → Design (the pages' in the page, app screens' and the component
view's in frames) shares what `frames.ts` allows:

- **Places** (`framePlaces`, `useFramePlace`): every frame that can be seen draws, however many
  that is. Frames only near the screen draw ahead of it while fewer than twenty are drawn, and
  the first of them to ask gives its place up when one comes into sight. A 1440p grid shows
  more than twenty cards, and none of them waits for a scroll.
- **Turns** (`frameLoads`): four load at once, frames that can be seen first.
- **Motion** (`markMoving`, `isMoving`, `onStill`): while a canvas pans or zooms, no turn starts,
  and nothing that leaves the screen is let go until the canvas has been still for 180 ms
  (`settleAfter`). Booting, drawing and tearing down all take the main thread the canvas moves
  on; they wait for it to stop.
- **Time** (`tooLong`): a frame that hasn't drawn after 20 s stops loading and says so, so the turn
  it gives back never makes a fifth loading. A preview tries again when it's next brought to the
  screen; a frame in the component view has **Try again**.
- **The top window only** (`isTopWindow`): in a window that's itself a frame, nothing draws but
  the placeholders, so frames never nest and one window's limits are the only ones. Admin →
  Pages is also left out of App screens.

A site page counts as drawn once its top has been measured; an app screen, 800 ms after it
loads. One that fails shows the page's name and why.

**Snapshots** (`snapshots.ts`, `snapshot.tsx`, `snapshot-renderer.tsx`). The Components cards
and `WorkshopPreview` show a picture of the workshop state as its frame draws it, not a frame of
their own. Two hidden renderer frames (`/admin/design/frame?render=1`) are sent jobs by
`postMessage`: each draws the state with the frame's own code (`WorkshopFrame`), at the job's
width and theme, waits for fonts and images, and captures `document.body` as a WebP with
`modern-screenshot`. The renderer draws every state at rest, as a review board's still frame
does: motion is held (`holdMotion`) and animations and transitions take no time, so a block
that reveals as it scrolls into view isn't captured blank in a frame that's never on screen.
Jobs take turns two at a time, cards that can be seen first, none while
the canvas moves, and the renderers are let go after 30 s with nothing to do. A snapshot is kept
in memory and in IndexedDB (`design-snapshots`), under the build (the hashed script and
stylesheet addresses), the job (id, state, theme, width, height, crop and scale) and, for a site
block, the site's draft styles. So a reload draws every card at once, and a deploy, a style
change or another theme takes a new one; snapshots from other builds are deleted when the
browser is idle. A state that can't be captured draws in its live frame instead, as before.

Every frame takes the admin's session from the page instead of asking the server
(`lendsSession` in `frames.ts`, `lib/frame-session.ts`). Each copy of the app would otherwise ask
about four times as it boots, and a grid of them reached Better Auth's limit of 100 requests per
10 s, after which the page's own session check failed too.

The small previews in the rows are Design's only (`onOpen` set): in Admin → Pages each row would
boot a copy of the app, and its Grid draws them. On a phone Design's rows leave the preview out
too, so a row keeps its width; Grid draws the previews full width. Admin → Pages' toolbar shows
its actions as icons there (New page and Install site template keep their names for screen
readers), so the List and Grid switch fits.

App screens are the manifest's routes with a fixed address (`screenRoutes` in `layout.ts`). It
leaves out routes with a parameter, Admin → Design itself, `/new` routes, and the routes in
`unscreened`: those that act when opened or send a signed-in admin elsewhere (sign-in,
onboarding, checkout), and Admin → Pages, whose previews couldn't draw in a frame. A layout with
an index of its own is drawn by the index.

**The draft frame** (`draft-frame.tsx`). With `page` in its search, the workshop frame draws that
page's draft between its header and footer with the site's draft styles, read-only, as the
editor's preview does. With `node` too, it draws an **instance**: `instanceContent` in
`instance.ts` copies the draft with only that block left, and keeps the chain of blocks above it
(a section's background, a column's width) with their other children taken out. A node that's no
longer on the draft says so on the card.

**The map** (`page-map.tsx`, `map-layout.ts`). `siteTree` builds the tree from the page's nodes
(the editor's layer order, linked canvases first) and `routeTree` from a route's `renders`.
`layoutMap` places it as a tree: the page's card in the first column, each level in the next, a
parent level with its first child, and a closed node's children left out. `connector` draws each
line from the parent's right edge to the child's left, across, down and across with rounded
corners (a curve when a card was moved behind its parent). Cards are `memo`ised and the lines are
one SVG, so selecting a card redraws only the cards that change. A code component's card draws its
workshop `default` (at 768 px when it draws outside the flow), or says it has no workshop file yet
with its file and line.

**Where cards were moved** (`map-store.ts`) is a Zustand store persisted in this browser
(`design-map`, version 1), keyed by admin and page: a UI preference, never sent to the server, so
there's no migration. It keeps the 50 maps moved most recently. A mouse drag moves a card; a
finger pans the canvas.

**Edit in page editor** links to `/admin/pages/<id>/edit?node=<node>`. The editor already reads
`node` (`pageEditorSearch`, for the site audit's "Open in editor"): it selects the block once it's
drawn, on the first breakpoint that shows it, and scrolls it into view.

### The Map

**What joins what.** Two fields feed the "links to" lines, both optional, so a manifest or a
server from before part C still draws the "renders" lines:

- a route record's `links`: the generator reads its page modules (the ones `renders` follows) for
  a literal `to` (`<Link to="/admin/pages">`, `navigate({ to: "/account" })`) and keeps the
  routes those addresses name, up to 60. An address with a layout and an index (`/admin`) is the
  index. A route never links to itself or to the root, and a `to` built at run time isn't read.
- a site page's `links` (`pageLinks` in `modules/design/service.ts`): the links the site audit
  reads from its draft (`treeLinks` in `modules/automations/audit.ts`: every `href` in its shown
  blocks' props at any depth, such as a button's or a menu's items, and the links in formatted
  text and Markdown), kept to this site's own paths and matched as the audit matches them
  (`bareSitePath`: `/Pricing/?a=1#b` is `/pricing`), each once, up to 200. Another site,
  `//cdn…` and `mailto:` are left out.

`buildGraph` in `graph-layout.ts` turns the manifest and the pages into nodes and edges. A page
renders the blocks its draft places; a layout (a route some route names as its parent) renders
the routes inside it; a route renders its `renders`. A link lands on the site page at that
address, else the app route there (an index over its layout). An edge is drawn only between two
nodes in the graph, never to itself and never twice, so a block the manifest doesn't know, or a
link to a page that's gone, draws nothing. **Show** (`scope`) keeps only the site's kinds or the
app's. Site pages come first by address with the header and footer last; app screens a preview
can draw (`screenRoutes`) come before those it can't, so the column opens live.

**Where nodes sit.** `layoutGraph` gives each kind a column with its title above, and fills each
column as a grid, as many rows deep as makes the whole map about as wide as a 16:10 screen. A
kind with nothing in it takes no room. `edgesPath` draws every line of a kind as one SVG path
(`edgePath`: a curve from one card's right edge to the other's left, or, to a node beside or
behind it, such as a page linking to a page, from its left edge bowing out further left), so
the starter's thousands of lines are two paths, plus a third for the selected node's, with a
non-scaling stroke. Panning with all of them drawn cost no more than the Components view in a
measured run (30 wheel steps at fit: 1,072 ms against 1,040). While a node is dragged, the two
paths stay as they were without its lines, and only its own are drawn again as it moves.

**What draws live.** The canvas reports its view and size (`onView`), and `liveNodes` picks the
nodes in view, grown by a quarter of the screen each side, but only from 35% zoom and only while
no more than thirty boxes are in view (`graphLiveLimit`); otherwise none. The cards are `memo`ised
and the set only changes when its ids do, so panning redraws nothing until a node comes into
reach. A live node draws through Pages' own previews (`PagePreview`, `ScreenPreview`,
`WorkshopPreview`, `InstancePreview`), so it takes a place and a turn from `frames.ts` like every
other preview: site pages and their blocks in the page, components from snapshots, and only app
screens in frames. The set is worked out again when the canvas comes to rest, not on every
frame of a pan. App screens with a parameter, or that act when opened, rest with "Open its map
to see it live": their map draws them a component at a time.

**What's kept** is the page maps' store (`map-store.ts`, `design-map`), under its own key per
admin and scope (`graphKey`: `<user>|graph:app`): where nodes were moved, and the view (`look`),
saved 400 ms after it stops moving. The canvas opens on the saved view, or on `startView` (the
top left, zoomed so about fifteen nodes fill the screen, between 35% and 200%, so it opens
live). The fifty maps used last are kept, page maps and the Map's scopes together. It's a UI
preference, never sent to the server, so there's no migration. **Reset layout** clears the moves
and keeps the view. As on the page map, a mouse drag moves a node and a finger pans.

**Developer extras** (`dev-extras.ts`). `GET /api/admin/design/changes` lives in
`modules/design/source.ts` beside the code dock's route, behind the same gates (this machine, then
`requireAdmin`, then the `admin` role) and gone from production with it. It runs `git` with no
shell: `merge-base` with `main` (or `origin/main`), `diff --name-status` from there to `HEAD`, and
`status --porcelain` for what isn't committed. It answers the repo's folder on this machine and
the changed files' names, each `new` (not on `main`) or `changed`, only those in an app's or a
package's `src` folder, deleted ones left out, never a file's contents; outside a git checkout it
answers no files. The web asks only when `import.meta.env.DEV` and the session's role is `admin`,
so a production bundle and the demo account never call it. A node's record matches by its `file`
(or a route's page module). **Open in editor** is a `vscode://file/<root>/<file>:<line>` link.

### The workshop

**Workshop files.** A UI kit component opts in with a `<name>.workshop.tsx` next to it. Its
default export maps the file's exports to `workshop(Component, options)` from `@repo/ui/workshop`:

```tsx
export default {
  Button: workshop(Button, {
    states: {
      default: { children: "Save changes" },
      hover: { children: "Save changes" },
      disabled: { children: "Save changes", disabled: true },
    },
  }),
};
```

- `states` holds named prop sets, typed against the component's props. `default` is required and
  always drawn first.
- `parts` names the file's other exports that this entry shows: a menu's items, a table's cells.
  A part's id (`ui:CardHeader`) opens its owner's view.
- `frame(children, state)` wraps a state in what it needs: a provider, a trigger, a container.
- `force` forces pseudo-classes for states not named after them (`{ "large-focus": ["focus"] }`).
- `minHeight` is for what draws outside the flow (a dialog, a menu). Each state gets a frame of
  its own, at least this tall.
- `widths` replaces the usual three widths.

`packages/ui/src/workshops.ts` lists every file's entries (`uiWorkshopFiles`), and
`uiWorkshopFor(name)` finds the entry that draws an export, its own or its owner's. The UI kit
has 19 workshop files with 69 entries, which together cover all 130 of its exports.

**Forced states.** A state named `hover`, `focus` or `active` shows that pseudo-class forced, with
no attribute needed in the component. Inside the frame, `forcePseudoStates` copies every CSS rule
that uses `:hover`, `:focus`, `:focus-visible`, `:focus-within` or `:active`. In each copy the
pseudo-class becomes `:is([data-workshop-force~="hover"] *)`, which has the same specificity, and
`WorkshopState` sets that attribute on the state's wrapper. Each copy stays inside the same
`@layer` and `@media` as its rule, except `@media (hover: hover)`, which is dropped so forced
hover shows on a phone too. A MutationObserver writes the copies again when the styles change
(Vite's hot reload, a lazy chunk's CSS).

**Site blocks** need no file (`workshop.ts`):

- `default` is what the editor's Insert tab drops in;
- `example` is the block catalogue's example, for a block that has one;
- `empty` is the schema's defaults (`props.parse({})`), for catalogue and section blocks.

A basic block (Heading, Text) starts with no props, so its default is all there is.
`AppBlock`, the layer for the buyer's blocks from code (PRD 105, part C2), draws the first one in
code as Insert adds it.
`block-frame.tsx` draws each state as a page holding only that block, through the editor's
resolver with editing off. It uses the site's draft styles (`DraftSiteStyles`, PRD 77B) and the
picked background. The page takes no screen height of its own (SiteContext `part`), so the frame
is as tall as the block. The frame's `data-scheme` follows the theme, as the editor's canvas does,
so a site with a dark mode shows it. The view shows the theme control for a block only then.

**Feature components** (PRD 108, part C1) use the UI kit's format: a `<file>.workshop.tsx` next to
the component, keyed by export name. `apps/web/src/features/design/feature-workshops.ts` lists
every file (`featureWorkshopFiles`), and `featureWorkshopFor(name)` finds the entry for an id's
name, checking the folders of a qualified one (`admin.Tile` must be in `admin/`). `entryFor(id)`
in `entry.ts` gives any record's entry, feature components' included; `workshopEntry` in
`workshop.ts` covers only the UI kit and site blocks. The cards, the view and the map use
`entryFor`, and the frame imports `entry.ts` only for a `feature:` id, so a UI kit frame or a
page preview never loads the app's feature code. Every state draws with no server:

- data comes in through props, from typed fixtures in the workshop file;
- a component that reads TanStack Query gets a client of its own, seeded with fixtures for the
  exact keys it asks for, with every fetch turned off (`SeededQueries` in
  `feature-frames.tsx`). The media picker's library is seeded this way, and the frame keeps the
  files chosen or dropped in it, so nothing uploads. The export button (`admin/export-link`)
  seeds the session, an admin's or the read-only demo's, for each state;
- handlers are no-ops, and anything that would send (the email form) resolves on a timer.

`feature-frames.tsx` also has the frames features need: `inTable` for a table row, `onSite` and
`onSiteInset` for the site's pieces (inside `.site`, with the site's CSS), and `pinnedIn(height)`
for something fixed to the screen, such as the admin inspector, held in a box of that height.

Which components get one: an exported component under `features/` that five or more of the app's
files import (`featureWorkshopThreshold`), outside `site/` (blocks are drawn from the catalogue),
`editor/` and `design-system/` (they need the editor's or the design system's whole context) and
`design/` (the workspace itself). Thirty-two are covered, the latest the email links' page
card and its pieces (`audience/landing-kit`, which the newsletter poll's vote page took over the
threshold, PRD 120). They live apart from the `/email/` route module, `audience/landing.tsx`,
because a workshop is in the entry chunk's static graph: a route module it imports loses its own
chunk, and the site style guard needs that chunk in the manifest. Five are left out with a reason in `featureWorkshopsLeftOut`: page chrome
that reads the published site, two providers, the markdown editor, whose link search, checks
and uploads read the server, and the members' home section, whose heading needs the page
editor's node. The coverage test in
`tests/feature-workshops.test.tsx` counts the imports itself and fails when a component crosses
the threshold with no workshop and no reason.

**The frame.** The view draws each frame as an iframe of `/admin/design/frame?id=…&state=…`, on the
app's own origin, so the app's real CSS applies at the iframe's width. The root route renders the
frame bare: no overlays, no analytics, and no theme of its own. With no `state` the frame draws
every state, each under a button with its name. The frame and the view talk by `postMessage`,
checked against the origin and the window:

- the frame sends its height (`size`) and the state clicked (`focus`);
- the view sends the theme and background (`view`), so switching them doesn't reload the frame.

The frame holds back `focus()`, `select()` and `scrollIntoView()` until someone works in it, so
an open dialog doesn't take the view's focus or scroll it. Links don't navigate, forms don't
submit, and a file chosen in a file input or dropped anywhere goes nowhere, so no upload starts.
A state that throws shows its error in its own cell, and the other states still draw.

**The view** (`component-view.tsx`) takes the name, kind and states from `entryFor(id)`. It
doesn't wait for the manifest, which only adds the file and line the component is declared at.
Three widths share one scale that fits the screen. When that scale would go under 34%, the widths
stack instead and each one fits on its own. Anything drawn in the flow gets one frame per width
with every state in it. A component drawn outside the flow (a workshop with `minHeight`) gets a
frame per state instead. Each frame runs the app, so it opens at its first width (`width=all`
shows three), and its frames load near the screen, unload when they leave, and share the live
cards' limit. Dragging the handle rescales live, and the new width goes to the URL when you let
go. Arrow keys move it by 10 px (50 px with Shift).

**Live cards** (`card.tsx`, `live-frame.tsx`). At 30% zoom or more (`LiveCards`, set in
`canvas.tsx`), which includes the zoom Components opens at, a card with a workshop draws its
default state from its snapshot (above), scaled into the card, as tall as the state drew. A UI
kit or feature component draws at 390 px and a site block at 1280 px. A snapshot is asked for
once the card is within 300 px of the canvas's visible part. One that can't be taken draws in a
frame (`LiveFrame`), which shares the places and turns in `frames.ts` with the view's frames per
state and the previews: every card that can be seen draws, twenty in all with those only near,
four loading at once, each load released when its first height arrives or, after 20 s, by
stopping the frame. Below 30% the cards keep their space, so zooming doesn't move them. A live render
is `inert`, so nothing in it takes a pointer or focus: the card's own link opens the view. A drag
that pans the canvas doesn't count as a click, and the click after a pan that ended without one (a
middle-button or touch pan) does: the next press clears the pan, and Enter on a card always opens
it, however soon after a pan. No timer decides this, since input can run ahead of one.

**Visual checks** (PRD 108, part C2). `pnpm test:visual` screenshots every workshop state at each
of its widths, in the workshop's own frame, and compares each with its baseline under
`apps/web/tests/visual/baselines/<platform>/`. Every UI kit, site block and feature entry is in
it. Any changed pixel fails, with a diff image in `apps/web/test-results/visual/`.
`pnpm test:visual --update` writes the baselines that changed and deletes the ones no state draws
any more (a state renamed, a width dropped). Commit them with the change.

- The run has two steps (`tests/visual/run.ts`). `tests/visual/index.test.ts` lists the entries
  under vitest, because they live in code only Vite can load, and writes the list to
  `node_modules/.cache/visual/index.json`. Then `playwright.visual.config.ts` runs
  `tests/visual/workshop.spec.ts`, which reads only that list.
- Each state draws the same way every time. The API is stubbed (an admin's session, 404 for the
  rest), every other host is refused, and the clock is fixed. It uses the light theme, reduced
  motion, and no animations, transitions or caret. Fonts and images load before the shot, and it
  waits for the frame's `data-drawn`, which the frame sets once its states have committed.
  Images, video, canvas and frames inside a state are masked grey, because their contents aren't
  the component's look. A state's name button (`data-workshop-label`) and cell border are hidden,
  and a state taller than 1200 px is cut there.
- A state drawn in the flow is shot as its own cell. A workshop with `minHeight` (a dialog, a
  menu) gets a page per state, that tall, as the component view draws it. A cell that draws
  nothing is still shot (1 px tall), and the run notes it.
- What can't draw the same way twice goes in `tests/visual/skips.ts`, by id (`block:UiKit`) or
  by state (`ui:Toaster#error`), with its reason. `pnpm verify` runs `index.test.ts`, which fails
  when a key names nothing or has no reason. The visual run itself isn't in `pnpm verify`, which
  stays as fast as it was.
- Baselines are drawn by Chromium on macOS, where the merge gate runs. Another platform draws
  text differently, so it gets a folder of its own, and there's no CI job for it. It runs against
  the dev server on `WEB_PORT`, like the e2e suite. If a dev server is already running there, the
  run reuses it, so restart it after changing `packages/`, or it may draw the old code.
- Anything that opens on a pointer or a timer must open from its state's props. The Tooltip takes
  `open`, and the context menu's open state sends the `contextmenu` event itself as it mounts.

**The UI kit's public frame and /ui-kit** (PRD 108, part C2). The site's `/ui-kit` page
(`UiKit` block) shows the UI kit live, in the site's look. Every UI kit workshop gets a card,
grouped by its file, each drawing one state in a `LiveFrame` scaled to the card. A frame is at
least 390 px wide. A state's button draws that state in a new frame. Light and Dark send the theme
to every frame (`view`) without loading them again. The cards share `frames.ts`'s places and turns
like Admin → Design's, and let go of a frame once it's far off screen (`keepLoaded={false}`).

- The frames load `/ui-kit-frame` (`features/design/kit-frame.tsx`), the workshop's frame with
  no admin gate. It takes only `id`, `state` and `theme` from its address (`uiKitFrameSearch`).
  Any id that isn't `ui:` draws "This has no workshop.", so a site block, a feature component or
  a page's draft never draws there.
- A UI kit state reads nothing from the server. The frame borrows the page's session through
  `lendsSession`, including a visitor's `null`, so a frame never asks for it. The root renders the
  frame bare and untracked, like the workshop's.
- `/ui-kit-frame` is in `appPaths` (served as the app shell with `noindex`, and disallowed in
  `robots.txt`) and in `reservedPaths`, so no page can take the slug.
- The gallery (`site/blocks/pages/ui-kit-gallery.tsx`) is a lazy chunk, loaded only after the
  page has hydrated, so other site pages never load the UI kit's workshops and the server render
  doesn't suspend. In the editor a card shows its `drawing` label instead of a frame, and frames
  never draw inside another frame (`isTopWindow`), so the block draws no frames in the workshop.

### Live props, tokens and the code dock

**In the URL** (`live-edits.ts`). The view keeps two edits in its URL: `props` and `tokens`. Each
holds only what differs from the state or the stylesheet, as base64url-encoded JSON. `workshopSearch`
drops anything that isn't base64url or is over `workshopEditLimit` (4000 characters). The view
holds an edit in memory as it changes and writes it to the URL 150 ms later, replacing the history
entry. Back or a link reads it again. Props belong to a state: picking another state clears them.

**To the frames.** The view sends each frame a `live` message, checked against the origin and the
window like the others. It carries:

- the props patch, with the state it's for, and for a UI kit component the `fields` its panel
  edits beyond the state's own props;
- the changed app tokens, each scoped `all`, `light` or `dark`;
- for a site block, the site's styles with the colour edits applied.

`readLiveMessage` drops anything malformed. A token's name must be a custom property. Its value
can't hold `;`, `{`, `}`, `<`, `>` or `\`, so it can't end the rule it's written into. It can't call
`url()`, `image()`, `image-set()`, `cross-fade()`, `src()` or `element()` either, so a link can't
make a frame fetch another site (`isSafeTokenValue`). The frame writes the tokens into a
`<style data-workshop-tokens>` that outweighs `tokens.css` wherever the sheets sit:

- `:root:root` for a token with one value;
- `:root:not([data-theme="dark"])` for a light value;
- `:root:root[data-theme="dark"]` for a dark one.

A props patch comes from the URL, and anyone can put one in a link, so a frame applies only what
the props panel could have made (`livePatch`):

- For a UI kit component: the props the state sets to plain data, and the `fields` (its declared
  text, number, switch and choice props), which take only a simple value.
- For a site block: its schema's fields (`blockFields`). A block without a schema, such as the page
  or a layout primitive, takes the props it starts with.
- Never, for either: a handler (`on…`), `ref`, `key`, `style`, an address (`href`, `src`,
  `srcSet`, `action`, `formAction`), `srcDoc` or `dangerouslySetInnerHTML` (`liveProp`).
- At any depth, `dangerouslySetInnerHTML` and `javascript:` addresses are taken out.

The view filters the patch the same way before its panel shows it. A UI kit state draws with its
props merged with the patch. A site block's state merges the patch into the block's node and
redraws, with the edited styles as its `SiteStylesContext`.

**The props panel** (`props-panel.tsx`, `block-props.tsx`). For a site block, the panel runs a
Craft editor of its own that holds the block alone and is never drawn. It shows the block's
`related.settings`: the same panel the page editor shows (`editor/panels.tsx`), built from the
block's schema with the editor's field components. Each change in that editor becomes a patch over
the state's props (`propsPatch`), and a prop that's removed becomes `null`. The editor loads the
block in an effect, after the panel subscribes, so the panel sees it arrive. For a UI kit
component, `propFields` builds the form from the state's values and the design manifest's props.
The generator now records a union of string or number literals whole, as the prop's `values` (up to
40). A function, a React element, or a prop a frame never applies from a link is shown but not
edited.

**The tokens panel** (`tokens.ts`, `tokens-panel.tsx`). `parseTokens` reads `tokens.css` (imported
`?raw`) into every custom property:

- its group, from the comment above it;
- its light value, and its dark value from `:root[data-theme="dark"]`;
- for the `@theme inline` block, the token it aliases.

Tailwind writes an `@theme inline` value straight into each utility, so `--color-accent` isn't on
the page: editing it edits `--accent`, the token it names. A theme token that isn't an alias is
shown, not edited. Edits are `{ a, d, s }`: app tokens' light (or only) values, their dark values,
and site colours by id. `readTokenEdits` checks each value on its own, so one bad value in the URL
drops alone. A typed value goes through `tidyTokenValue`: a trailing `;` is dropped, and a value that
would break out of its rule or load a file stays in the box, with the reason under it, and changes
nothing. A site colour takes only a hex colour. **Copy as CSS** (`changedTokensCss`) writes a `:root`
block and a dark block holding only the changed lines. Site colours go through `useSiteStylesDraft().update`, the Styles
tab's own save. It's a `PUT /api/admin/site/styles` behind `requireAdmin`, and the read-only
middleware refuses it for the demo account (the panel hides Save for it too). Once saved, the
colour edits leave the URL because the draft now holds them.

**The inspector** (`inspector.tsx`) is the editor's right `SidePanel` from 1024 px up. Below that
it's a bottom sheet, up to 62% of the screen, with a Close button. Escape closes it too. Its tab is
`panel` in the URL. The view is a grid: toolbar, then the frames with the inspector beside them,
then the dock. The page never scrolls sideways.

**The code dock** (`code-dock.tsx`, `apps/server/src/modules/design/source.ts`). It asks for
`GET /api/admin/design/source?file=` with the file the manifest records. The route exists only in
a development server:

- `app.ts` mounts it only outside production.
- The production bundle doesn't hold it. `tsdown.config.ts` sets `SERVER_BUILD`, which removes the
  branch that mounts it. Its `build:done` hook fails the build if the route's refusal message is
  still in a chunk. The config holds that message word for word, since its loader can't import the
  route, and `design-source.test.ts` checks it matches `notLocalMessage`.
- On the web side, `import.meta.env.DEV` leaves the dock and its Source button out of a production
  bundle.

It answers only a request from this machine. The client address the entry point read from the
socket must be loopback, and the host name too. An `Origin` from anywhere else is refused, as is an
`X-Forwarded-For` or `X-Real-IP` naming another machine, and any `Forwarded` header. So a phone on
the same network, a proxy elsewhere, or a site rebinding its name to 127.0.0.1 gets 403. It then
checks `requireAdmin`, and then that the role is `admin`: the read-only demo account opens the
admin panel but gets 403 here, and the view shows it no Source button. It serves only a source file (`.ts`, `.tsx`, `.js`, `.jsx`, `.mts`, `.cts` or `.css`) in an app's or a
package's `src` folder. It refuses `..`, absolute paths, hidden files and `node_modules`. It
resolves the real path again, so a symlink can't lead out. A file over 512 KB answers 413. The
dock only reads: the browser never writes a file.

### Compare

**The server** (`apps/server/src/modules/compare/`). `GET /api/admin/compare/pages/{pageId}/{side}`
returns one side, as `comparePageSideDataSchema` (`packages/contracts/src/compare.ts`) describes:

- `draft`: the page's draft (`draftOf`, shared with preview links) between the header's and
  footer's drafts, in the draft site styles, as a preview link opens it.
- `live`: what visitors see, between the published header and footer, in the published styles.
  404 when the page isn't published.
- `v.<versionId>`: a saved version (PRD 81) between today's published header and footer, in
  today's published styles. A version keeps only its page. `versions.get(pageId, versionId)`
  checks the version belongs to the page, so another page's version is 404.

Each side carries the library images it uses (`media.siteManifest`) and the glossary terms its
page mentions, so it draws as the site does. Component instances (PRD 78) come back as plain
layers: the draft side's from the components' drafts (`expandDrafts`), the live and version sides'
from what's published (`expandLive`). The page row, the version, the styles and the header
and footer are read at once. The route sits behind `requireAdmin` and answers with
`cache-control: private, no-store`. A side that `comparePageSideSchema` refuses (`draft`, `live`,
`v.` plus up to 64 word characters, or part B's `e.` and `x.` sides below) is 400 before anything
is read.

**The address** (`compare/search.ts`). `designCompareSearch` validates every value: the page id
against `^[\w-]{1,100}$`, the sides with `comparePageSideSchema`, and the mode, width and scheme as
enums or a bounded integer. Anything else falls back to the default (`.catch(undefined)`), so a
bad link opens a working view. Only those ids and enums reach the page. `resolveCompare`
(`compare/state.ts`) fills the defaults (live against the draft; side by side at 1280, or the
slider at 390 on a phone), and the view writes them into the URL once, so a shared link opens the
same view on any screen.

**The frames.** Each side is an iframe of `/admin/design/compare/frame?page=…&side=…&state=…` on
the app's own origin, behind the admin gate and `requireSession` like the workshop's frame. The
root route draws it bare and untracked. `compare/frame.tsx` fetches its side and draws the header,
page and footer through the site's own `Content`, with the site styles, media and glossary
contexts, and split tests on their first variant. It follows no links, and forms don't send (the
Form block runs its preview, as on a preview link). It tells the view `ready` (two animation
frames after drawing) or `error` by `postMessage`, and the view sends the scheme back as a `view`
message, so switching it doesn't reload the frame. Both directions check `event.origin` and
`event.source`, and post only to the app's own origin. The two frames fill the view, so they
always draw and take no place from `useFramePlace`, like a component view's kept frames, but each
waits for a `frameLoads` turn and gives it back once it says `ready` or `error`. They carry
`lendsSession`, so neither asks the server for the session. A frame that never answers keeps its
spinner rather than stopping at `tooLong`: it's the whole view, and a slow machine still draws it.

**The view** (`compare/view.tsx`) is full window, like the page editor. A frame's address is set
once: changing a side keys a new frame, and the mode, width and scheme change only its box. So
each frame keeps its scroll, and switching modes keeps the place on the page.

- `stageLayout` places the boxes: two columns 16 px apart side by side, one box for the slider
  and the overlay. A frame wider than its room shrinks to fit (`transform: scale`), and is always
  as tall as its room, so it scrolls inside.
- Scrolling together: the view listens to each frame's window (same origin) and moves the other
  to match, clamped to its length. `scrollLink` recognises the scroll that move causes, so the
  two never feed back. A frame drawn later opens where the other is.
- The slider cuts the after box with `clip-path: inset(0 0 0 <split>%)`. The handle takes the
  pointer (the frames stop taking it while it's dragged) and the keyboard, as a `slider`.
- The overlay sets the after box's opacity, or `mix-blend-mode: difference` with Difference on.
  The stage is `isolate`, so the blend takes in only the two frames.
- URL changes replace the history entry and skip the app's view transition, which would hold the
  pointer for every step. A key works out its change from the URL as it is now (a functional
  `search` update), so keys pressed quickly each count. The slider and the opacity move at once
  and write the URL 250 ms after they settle (Safari allows 100 history writes in 30 s).
- Shortcuts come from the view's window and from each frame's, and skip fields (`typingIn`; the
  opacity range keeps them). `[` and `]` work with AltGr or Option held, as European keyboards
  need.

**Entry points.** The page editor's top bar has **Compare** (`EditorCompare` in
`features/editor/editor.tsx`; not for a variant, a translation or an overlay). It saves, then
opens `before=live&after=draft`. It's off, with a tooltip, until the page is published. History
(`features/admin/page-history.tsx`) links the selected version against what it's being compared
with, at the device width the history shows (1440, 810 or 390). Part B adds:

- the experiment page's ⋯ menu (`features/admin/experiment.tsx`), and a button in Compare
  variants (`features/experiments/compare.tsx`), opening `x.<id>.<key>` sides;
- the suggested edits card (`PageEditsReview` in `features/editor/page-edits.tsx`), which saves
  and then opens `before=draft&after=e.<editId>`;
- `live-view.tsx`'s **Compare with main**, in development, for an admin, once main is built
  (`designMainOptions` answers), opening `?component=<id>`.

Part C adds **Compare** on each variant card of a reusable component's view
(`explore/variants-view.tsx`, `?component=component:<id>&variant=<id>`) and on each variant file
in this build in a code component's row (`explore/code-variants-row.tsx`) and its "Showing …"
line (`component-view.tsx`), both `?component=<id>&file=<slug>`.

**A header or footer test** (part C). `PageCompare` reads the experiment the pair names. When it
runs on every page (`runsOnEveryPage` in `experiments.ts`: a section test on a site part, which
the server's `variantOnPage` checks too) and the address's page is that part, it waits
(`PageLoading`) for the pages list, then replaces `page=` with the first published page that has
an address of its own (`pageHasAddress`), the home page first. The same list fills the **Page
it's drawn on** menu, which sets `page=`.

**Part B's sides** (`service.ts`):

- `e.<editId>`: the draft with each of the edit's pending fields applied where its text still
  reads as the agent read it (`textAt` / `setTextAt`, as accepting does), in the draft's header,
  footer and styles. The edit has to be this page's and still pending, or it's 404.
- `x.<experimentId>.<key>`: the experiment has to run on this page, or be a section test on the
  header or footer (`sitePartSlugs`), which runs everywhere. A page test's variant is
  `variant.content` (the control, or a variant not yet changed, is the live page). A section
  test's is the live page with `arms: { [experimentId]: key }`, which the frame puts in
  `ExperimentContext`. Published header, footer and styles. 404 for an unknown experiment or key,
  another page's test, or an unpublished page. A test of one product's page (PRD 93, part D2;
  `experiments.product_id`) carries `store`, the product's store page as visitors see it
  (`store.productStore`, wired in as `productStore`): 'active' and a listed kind, else none, so a
  share link never shows a draft product. The frame puts it in `SiteContext`, where Product
  details reads it. Part C.

A suggested edit's component instances come from the components' drafts, like the draft's; a
variant's from what's published, like the live side's (`drafted` in `service.ts`). On a share
link they're expanded after the seal, as on a preview link.

**Share links** go through PRD 81's preview links (`modules/pages/preview-links.ts`). A compare
link is a `page_preview_links` row with `compare_before` and `compare_after` set (a check
constraint keeps both or neither). So it has the same random 32-byte token, kept only as its
SHA-256 hash, with the same expiry (1, 7 or 30 days), live-link limit per page, revoking and
pruning, and the same list in the share dialog.

- `POST /api/admin/compare/pages/{pageId}/links` (`requireAdmin`; the read-only middleware refuses
  the demo account) checks both sides resolve now (`describe`), then `links.create(..., { before,
  after })`. It returns the token once, with `path: /preview/compare/<token>`. It's audited as
  `page.compare_link_created` (the link's id, expiry and sides, never the token), and like every
  admin write it needs the step-up.
- `GET /api/preview/compare/{token}` returns the page's title, each side's kind and label, the
  expiry and whether the site has a dark mode. `GET /api/preview/compare/{token}/{before|after}`
  returns one side. Neither takes a side or a page from the caller: the token's row names both, so
  editing the address can't widen what it shows. Members-only content is sealed by
  `paywalls.sealPreview`, before the images and terms are read, as on a preview link.
- `openCompare` refuses a draft link, and the draft preview's `open` refuses a compare link, both
  as 404 `PREVIEW_NOT_FOUND`. Expired and revoked links are 410 `PREVIEW_EXPIRED` and
  `PREVIEW_REVOKED`. A side that no longer resolves (its edit was decided, its version pruned)
  is labelled "No longer available", and its slot is 404.
- Both public routes are rate limited and answer `Cache-Control: private, no-store`,
  `X-Robots-Tag: noindex, nofollow` and `Referrer-Policy: no-referrer` (preview routes'
  `previewAnswers`). The request log leaves the token out, as it does a preview link's.

The web side: `/preview/compare/$token` (`compare/shared.tsx`) and its frames at
`/preview/compare/$token/frame?slot=…&state=…` are root routes with no admin gate, drawn
untracked like a preview link (the root and the experiments runtime read `isPreviewLinkPath`, and
the root draws a frame bare by `isCompareShareFrame`). Their address takes only
`compareShareSearch` (mode, width, state, split, opacity, Difference). The dialog adds the view's
own (`shareViewSearch`) to the link. `CompareStage` (`compare/stage.tsx`) is the stage, toolbar,
slider, overlay, scroll link and shortcuts that the admin's view and the shared one both draw.

**Compare with main** (development only). `pnpm design:main [ref]` (`apps/server/scripts/
design-main.ts`) fetches `origin/main` (or the ref given) and checks it out as a git worktree
under `<repo>/node_modules/.cache/design-main/checkout`. It installs from the lockfile and runs
`vite build --base /api/admin/design/main/` into `dist`, then writes `build.json` (ref, sha,
time). `modules/design/main-build.ts` serves it at `/api/admin/design/main/*`. That's the status,
`boot.js`, `frame` (main's `index.html` with `boot.js` first, which sets the address to
`/admin/design/frame` and the query, so main's router draws its workshop frame) and the built
files, with no `..` and nothing hidden. Only the hashed files under `assets/` are cached; the rest
is no-store. It sits behind the code dock's gate (`localAdmin` in `source.ts`), which refuses
other machines (`isLocalRequest`), signed-out callers, members and the demo account, and it's mounted
only in `app.ts`'s development branch, so the production build never has it. The view
(`ComponentCompare` in `compare/view.tsx`) frames main's frame and this branch's
`/admin/design/frame?id=…`, both on the workshop's frame protocol (a `size` message means drawn;
the scheme goes as a `view` message).

**Code variant files** (part C). `CodeVariantCompare` (`compare/view.tsx`) takes `file=` (the
after side) and `baseFile=` (the before side; Current when left out), each a slug
`codeVariantSlugPattern` checks. It reads the component's file from the design manifest and the
files with `useCodeVariants` (`explore/code-variants-list.ts`, apart from the row's cards so
Compare doesn't load them), by the manifest record's `code` name, never the workshop entry, so
Compare never loads the feature workshops. It waits for the manifest, since each side is the
workshop's frame, `frameSrc({ id, variant: codeVariantPath(file, slug) })`, on the workshop
protocol. Its pickers, like `VariantCompare`'s, are `VariantSides`: Current on the before side
only, then the files in this build. `useCompareUrl` puts the mode and width in the address for
every pair, and a page's two sides too.

### Explore

**A task** (`packages/contracts/src/design-tasks.ts`, the `design_tasks` table). It holds:

- the `target`: a component view's id (`component:<id>`, `ui:Button`, `block:Hero`,
  `feature:ListToolbar`), checked against `designTargetPattern`. It's null only for Try a new
  feature, which asks for a new component;
- the preset, the count (1 unless it's alternatives: 3 by default, 1 to 6) and up to 2000
  characters of text;
- the view it was asked from: up to four widths, the state focused, the workshop's states and
  the theme;
- the status: `open`, `in_progress`, `needs_input`, `done` or `cancelled`, with the agent's note
  (up to 500 characters);
- the images: the reference to match and up to four screenshots;
- what the agent saved: a reusable component's variant ids, or a code component's file paths
  (`files`), with the ones an admin discarded (`discarded`) for the agent to delete;
- for Apply on a code variant (preset `apply`), the variant file to make the baseline
  (`applyFrom`).

The target is kept as text, so a task outlives a deleted component. At most 50 tasks are open at
once, so a script can't fill the queue. The open tasks are counted and the new one written under
a transaction-scoped advisory lock (`pg_advisory_xact_lock`), so two asks at the same moment can't
both take the last place; asking again for a closed task takes a place the same way. Discarding
a file leaves the task's status alone, so it never needs one.

**The routes** (`apps/server/src/modules/design-tasks/routes.ts`) are under
`/api/admin/design/tasks`, behind `requireAdmin`. The read-only middleware refuses the demo
account's writes. Every answer is `private, no-store`.

- `GET` lists the newest 100, or one component's with `?target=`.
- `GET /{taskId}` reads one task.
- `PATCH /{taskId}` sets `done`, `cancelled` or `open` (Ask again).
- `POST /apply` (part B) takes a code component's target and one of its variant files, and makes
  an `apply` task for the agent: 404 for a component the manifest hasn't got, 400 for a path
  outside its variants folder.
- `PATCH /{taskId}/files` (part B) discards an attached file (`discarded: true`) or keeps it
  again; 404 when the task hasn't got it. The status stays. The agent's queue lists a closed task
  with discarded files too, with a prompt that only asks it to delete them; when it sets the task
  done, the discarded files leave the task and a closed one stays closed.
- `POST` is one multipart request: the task's JSON as `task`, an `image` and a `screenshot` per
  entry in the task's `screenshots`. It skips the app's 1 MB body limit (`isDesignTaskUpload` in
  `app.ts`) for a limit of its own, sized to one image and four screenshots.
- `GET /{taskId}/files/{file}` serves `image.webp` or `shot-<n>.webp`. It answers
  `private, no-store`, `nosniff` and `Content-Security-Policy: default-src 'none'; sandbox`.

Audit records `design_task.created` and `design_task.updated` from `audit/actions.ts`.

**Images** (`design-tasks/images.ts`) are judged by their bytes with the media library's `sniff`.
Only JPEG, PNG, WebP, AVIF and GIF are taken; an SVG can carry script, so none is. The reference
takes the library's image limit and a screenshot 4 MB. Each is decoded with sharp under the
library's pixel limit, turned upright, cut to 1600 px wide and kept as WebP with no metadata. A
refused image refuses the task, and anything already kept is removed. They're stored under
`design/<taskId>/…` in media storage: `checkKey` takes that folder, and nothing serves it
publicly. Without media storage, a task with images answers 503.

**Screenshots** (`explore/capture.ts`). The panel sends each frame in view a `capture` message.
The frame (`frame.tsx`) draws itself with `modern-screenshot`, loaded only then, as WebP at its
own width, and sends back `captured`. Both directions check `event.origin` and `event.source`. A
frame that doesn't answer within 12 seconds, or answers with nothing, is left out, and the task
goes without it.

**The agent's side** (`agent-tools/design-task-tools.ts`). There are four tools, each with the
admin audience and refused to viewers:

- `list_design_tasks` returns the open tasks, oldest first, each with `designTaskPrompt`'s
  instructions, the files attached, the ones discarded (to delete, which the prompt says first)
  and, for an `apply` task, the file to make the baseline.
- `get_component_context` returns a task's component in one call:
  - for a reusable component, its layers, props, variants and each block's props schema;
  - for a code component, its file, line, props and the folder its variants go in
    (`codeVariantsFolder`);
  - for either, its states, the tokens file, the site's draft styles, where it's used and the
    task's images.

  Over MCP the images come inline as image content blocks, up to 4 MB in all (`tool-images.ts`
  keeps them out of the JSON), and as admin-only URLs.
- `save_component_variants` is one of the two writers, both off until an admin turns them on.
  - For a reusable component, it takes variants as overrides on the main's layers. Each one goes
    through `applyOverrides`: a layer that isn't there, a value of the wrong kind, a style the
    editor can't draw or a link the site refuses refuses the whole save. They're then saved
    through `components.update`, so `componentDataSchema` and `unsafeComponentLink` check them as
    every component save is checked. They're drafts, each with its rationale as `note`, and a
    name that's taken gets a number.
  - For a code component, it takes file paths, which must be `<slug>.tsx` inside the component's
    `<name>.variants/` folder. Attaching a discarded path again keeps it.
  - For Try a new feature, with no component, it takes the new component's own file, in
    `packages/ui/src/components/` or `apps/web/src/features/<area>/` (never `features/design/`,
    a workshop or a test file), named by its export (`newComponentPathIssue`).
  - An `apply` task takes nothing: the agent makes the change and sets it done.
  - It's audited as `component.variants_saved` or `design_task.updated`, beside
    `agent_tool.called`.
- `update_design_task` is the other writer. It sets `in_progress`, `needs_input` or `done`, with
  a note, and for an Open a pull request task the pull request's https address (`prUrl`, part B
  of Ship). A task an admin closed stays closed (409).
- A `ship` task (Ship's Open a pull request) is read with `get_review_bundle`, not
  `get_component_context`, and takes no variants: see Ship below.

**Apply** (`POST /api/admin/components/{id}/variants/{variantId}/apply`, `components.applyVariant`)
writes the variant into the draft main with the contracts' `applyVariant`:

- its overrides go into the layers;
- a prop it changes defaults to its value;
- a draft variant leaves the list, but a published one stays, since live pages may show it.

It takes `baseUpdatedAt` as an update does (409 when stale), runs the components module's checks
and is audited as `component.variant_applied`. Publishing it is the components module's own
publish, and its versions (PRD 81) keep the main it had.

**The web.**

- `ExplorePanel` (`explore/explore-panel.tsx`) is the inspector's `explore` tab. `panel=explore`
  is in the URL, and so is the selected variant (`variant`).
- `designTasksOptions` (`explore/queries.ts`) asks again every 4 seconds while a task is open.
  The component itself isn't polled: when a task's saved variant ids change, the view reloads it
  (`componentOptions`, shared with the component editor, which keeps it fresh after a save).
- `VariantsView` (`explore/variants-view.tsx`) draws each card through `LiveFrame` with the frame
  address `id=component:<id>&state=<variantId>`. The frame draws it with `component-frame.tsx`:
  the draft through `variantTree`, the site's draft styles and the page background.
- The cards wrap, with as many columns as fit, rather than scrolling sideways, so every variant
  is in view beside Current at once.
- Each frame boots the app with its own query client and reads the component once, so its key
  is a fingerprint of what it draws (the main's layers and props, and the variant's overrides).
  A change to that draws it again; an agent's new variant or a discarded one leaves the other
  frames as they are.
- A frame that can't draw (the component or variant is gone, or it throws) says why on its card
  (`LiveFrame` takes the frame's `error` message, as the page previews do).
- `ExploreView` (`explore/explore-view.tsx`) is Design → Explore.

**Code variants, in the web (part B).**

- `code-variants.ts` globs `packages/ui/src/**/*.variants/*.tsx` and
  `apps/web/src/features/**/*.variants/*.tsx` with `import.meta.glob`, lazily, so each file loads
  only when drawn and a production build has the ones merged. The module accepts its own hot
  update and keeps its listeners in `import.meta.hot.data`, so a file added or deleted reaches
  `useCodeVariantFiles` (a `useSyncExternalStore`) without a reload. Vite watches only the web
  app's folder, so `vite.config.ts`'s `watchUiKit` adds the UI kit's. It watches with Node's
  `fs.watch` (`server.watch.useFsEvents: false`): on a busy Mac the fsevents module held events
  back 10 seconds or more and merged an add with its delete, so a variant written or removed
  often never showed.
- The design manifest generator and the feature workshops' coverage test skip variant files
  (`isVariantFile`), so a variant never shifts a component's id or asks for a workshop, and the
  server's dev rebuild (`manifest.ts`) ignores a change in a `.variants/` folder.
- `CodeVariantsRow` (`explore/code-variants-row.tsx`) lists them with `useCodeVariants`
  (`explore/code-variants-list.ts`), which joins the bundle's files in the component's
  folder with the files its tasks attached (the newest task's word on each), and draws each
  through `LiveFrame` with the frame address `variant=<repo path>`. A local file no task of this
  component attached is listed once `drawsComponent` has loaded it and found its export (one
  that won't load is listed, so its frame says why). Unlike the reusable row, its
  cards stay on one line that scrolls sideways (snapping, the next card peeking in), so the
  component's own frames stay close under it on a phone.
- The frame (`frame.tsx`'s `CodeVariant`) listens to the bundle's files, loads that file and
  draws it in place of the component: for a UI kit or feature component, as the workshop's
  component in the same states (`withComponent` in `@repo/ui/workshop`); for a UI kit part, in
  its owner's workshop, with the part's elements in the states and frame rebuilt as the variant
  (`withPart`; a render prop's output keeps the original); for a site block, in the resolver in
  the block's place, with the block's editor settings (`block-frame.tsx`'s `resolverWith`). A
  file that isn't in the build, exports neither the component's name nor a default component, or
  throws as it loads (an agent's half-written file) says so in the frame, and a failed load is
  tried again once the bundle has the file anew.
- The task card (`explore-panel.tsx`'s `TaskFile`) links a code variant to its view with
  `variant=<slug>`, marks a discarded one, and links a new component's file to its workshop entry
  once the manifest has it.

### Annotate

**A note** is a PRD 83 comment thread (`page_comment_threads`, see
[Site editor](site-editor)) with a component as its target instead of a page. Its `page_id` is
null, and it has:

- `component`: the workshop's id (`ui:Button`, `block:PricingPlans`, `component:<id>`), checked
  against `designTargetPattern` and against the manifest or the components table;
- `variant`: a reusable component's variant, when it was pinned on one;
- `pin` (jsonb, `annotationPinSchema` in `packages/contracts/src/annotations.ts`): the state,
  width and theme; the part it snapped to, as its name and a path of child indexes from the
  state's root (`0.0.0.1.0`); where in the part, as fractions; where in the frame, in pixels, for
  when the part has gone; and the view, workshop or compare;
- `design_task_id` (set to null if the task goes) and `fixed_at`.

Migration `0097_annotations` adds those columns and an index on `(component, last_activity_at)`.
Replies, mentions and their emails, unread and edits are the threads' own (`pages/comments.ts`),
and authors show through the same author helpers. The status is worked out, never stored
(`annotationStatus`):

- resolved, once a person resolves it;
- ready, once it's marked fixed, or its task is done or has saved something;
- open, with no task or a cancelled one;
- waiting while the task is open, in progress while the agent has it.

**The routes** (`apps/server/src/modules/annotations/routes.ts`) are under
`/api/admin/design/annotations`, behind `requireAdmin`. The read-only middleware refuses the demo
account's writes, and every answer is `private, no-store`.

- `GET ?component=` lists a component's notes: every open one, then the newest resolved, up to
  400, with the open and resolved counts.
- `POST` pins one. A component holds up to 200 open notes.
- `POST /{noteId}/replies`, `/resolve` and `/reopen`; `PATCH` and `DELETE
  /{noteId}/comments/{commentId}` (as on a page); `POST /read`.
- `POST /fix` takes up to 20 ids. It makes a design task (`preset: "fix"`) for each note
  without an open one, with the note's text and where it was pinned. A note already with the
  agent makes none, and a queue without room for them all refuses the lot before any is made.
- `GET /api/admin/design/inbox` counts the design tasks waiting for an agent (the queue is
  shared), notes ready to
  review and unread mentions (on pages and components), and lists up to 20 of each of the last
  two. Items say where, never who.

Audit records `annotation.added`, `fix_requested`, `replied`, `edited`, `deleted`, `resolved`,
`reopened` and `marked_fixed`.

**The agent's side** (`agent-tools/annotation-tools.ts`). There are three tools, admin-only and
refused to viewers:

- `list_annotations` (reads) lists the notes that aren't resolved, or one component's, one
  status, or the note a task was made for (`taskId`). Each has its part, state, width, words and
  replies, without names (a mention reads "@someone"), and links to it and to its review.
- `reply_to_annotation` and `mark_annotation_fixed` write, and are off until an admin turns them
  on (or sets Approval). Marking fixed sets `fixed_at`, posts the agent's note as a reply and
  makes the note ready to review.
- There's no tool that resolves or deletes. A resolve flag on `mark_annotation_fixed` is refused,
  and an agent's token never reaches the panel's routes (401).

**The compare source.** `GET /api/admin/compare/components/{componentId}/{side}` (`main` or
`c.<variantId>`, `compareComponentSideSchema`) returns a reusable component's draft main or one
of its variants as a page side: `variantTree` with no header or footer, in the draft styles,
behind `requireAdmin`. `VariantCompare` (`compare/view.tsx`) names the sides in its address;
its frames (`/admin/design/compare/frame?component=…&variant=…`) read them through that route,
so what's drawn never comes from the URL.

**The web** (`apps/web/src/features/design/annotate/`):

- `use-notes.tsx` (`useNotes`) gives a view the layer for each frame, the Notes panel, the box a
  note is typed in and the Annotate button. The view keeps `annotate` and `note` in its address.
  `mode.tsx` (`useAnnotateMode`) is annotate mode itself, shared with the Map's notes: who can
  pin, the note being written, `A` and Escape, the box it's typed in, and saving it.
- `layer.tsx` (`NoteLayer`) sits over a frame. The frame is on the app's own origin, so it reads
  where things are directly: pins are placed on their part by its path, again as the frame
  scrolls, resizes or redraws. In annotate mode it outlines and names the part under the
  pointer; a tap is a press that moved under 8 px. Over compare's frames, which scroll inside,
  a drag or the wheel scrolls the frame. A pin is a 44 px target around a numbered dot.
- `snap.ts` finds the part: the nearest element with a name (a `data-slot`, a button class, a
  role, a tag, or a block's part class such as `pages-price-card`), its state's root and its
  path. Paths skip `<style>` and the state's label, so the workshop's frame and compare's find
  the same element.
- `panel.tsx` is the Notes panel; `inbox.tsx` the inbox; `queries.ts` the notes (checked again
  every 30 seconds) and the inbox (every 60).
- `LiveFrame` and compare's `SideFrame` take an `overlay`; the inspector has a `notes` tab.

**Part B.**

- A note's target can be an app route's record id (`route:/admin/users`,
  `appRouteTargetPattern`): no `$` or braces, and it must be in the manifest (404 otherwise). The
  pin's `view` adds `page` (an app route's screen) and `map`. A route's note needs one of those,
  and `page` is refused on a component (400). `annotationDrawnIn` says which views draw a pin:
  workshop and compare share theirs; `page` and `map` draw only their own.
- `GET ?view=map` lists only the notes pinned in that view (the Map reads every node's that way).
- `POST /fix` refuses a note on a route (400): a design task is made for a component.
- **Clear resolved.** `POST /clear-resolved` (`{ component? }`, `annotationClearSchema`) sets
  `archived_at` and `archived_by` on the resolved notes, one component's or every one, and
  returns `{ cleared }`. The notes `CommentPlace` filters archived rows out, so lists, counts,
  the inbox, mentions, replies, reopen and the cap all skip them (reply or reopen is 404).
  Migration `0104_annotation-archive` adds the two columns (`archived_by` is set to null when
  the user goes). Audit records `annotation.cleared` with the component and the count.
- **The notes email** (`annotations/digest.ts`, `createNotesDigest`) runs with the experiment
  digest from the hourly `digests` interval in `src/index.ts`. A `job_runs` row
  (`annotation-digest`) claims the day with one conditional upsert, from 08:00 UTC, so restarts
  and replicas send it once. It's off without a notice email configured. Each admin (not banned)
  whose unread mentions or ready notes moved since the last run gets `annotationDigest`'s
  subject and body (up to 20 of each, then "and N more"), with absolute links (a Map note's link
  opens the Map at its node, `?view=map&node=…&note=…`).
- **The web.** `screen-view.tsx` (`ScreenView`) draws a route's screen: the route in a frame
  named `design-screen` (no overlays, untracked), scaled to fit and scrolling inside, with
  `useNotes` (`pinning` only in a development build; the panel says "screen" for a route); `snap.ts` takes the
  page's `#main-content` as the root there. It draws the frame only for an address a preview may
  open (`previewable` in `layout.ts`, the rule `screenRoutes` uses too); the route map's
  **Screen and notes** shows on the same rule. `annotate/map-notes.tsx` (`useMapNotes`) draws
  the Map's pins (`PinButton`, as in a frame) in the canvas over the cards, at their fractions of
  the card, and the annotate spots on every card that can take a note (`pinnable`: a screen with
  a live preview, or a component with a workshop entry, so the note opens where it's answered),
  worked out once per graph; its Escape goes before the selection's. A Map note opened in a component's view opens its note without changing the
  width (there's no frame for it there).

### Ship

**The change set** (`changeSet` in `apps/server/src/modules/ship/service.ts`) is worked out
from what's stored, each time it's asked for. Nothing records it.

- Content, in the order it publishes: each reusable component with unpublished changes, the
  site's styles when their draft differs, and each page with unpublished changes (the header and
  footer read "On every page").
- Code: design tasks (PRD 109) with files attached since the last ship.
- Notes: component notes (PRD 111) resolved since the last ship.

The last ship is the newest `published_at` of any board.

**A board** is a row in `review_boards`, with its decisions in `review_board_decisions` (migration
`0100_review-boards`). It keeps:

- each change as it was when the version was made: `ref` (`styles`, `component:<id>` or
  `page:<id>`), label, detail, whether anything of it was live, and a **fingerprint**, a hash of
  what publishing the draft would put live;
- the screenshots (`shots`), each with its change's fingerprint and its storage key;
- the code tasks' and notes' ids, so the board shows them as they are;
- after a publish, what went live and what was refused (`published`).

A change's status is worked out against its draft today (`statusOf`): `same`, `changed` (the
fingerprint differs), `published` (by another route since) or `gone` (deleted). The board's state
(`reviewBoardState` in `packages/contracts/src/ship.ts`) follows from its version, its decisions
and its changes:

- `published`;
- `approved` while the decision on this version is an approval and nothing moved, and `changed`
  once something does;
- `changes_requested`;
- `changed` on a later version of a board approved before;
- otherwise `in_review`.

An approval is refused (409) while any change has moved, and every decision names the version
it was made on, so an approval never covers a draft nobody saw.

**The routes** (`apps/server/src/modules/ship/routes.ts`) sit behind `requireAdmin` and answer
`private, no-store`:

- `GET /api/admin/design/ship/changes`;
- `GET` and `POST /api/admin/design/boards`;
- `GET` and `PATCH /api/admin/design/boards/{boardId}` (a new version: other changes, a new
  title or brief, or with nothing, the drafts as they are now; without `changes`, a change
  deleted or published elsewhere since drops off);
- `POST /{boardId}/approve` and `/request-changes`, which take the version and a comment (the
  comment is required to request changes);
- `POST /{boardId}/changes/{index}/shots?version=` (multipart: `shots`, a JSON list of side and
  width, and a `shot` file each);
- `GET /{boardId}/shots/{file}` (`0-after-1280.webp`);
- `POST /api/admin/design/ship/publish`, with a board and the version the publisher looked at,
  or changes and a title.

The read-only middleware refuses the demo account's writes. A write to a published board, or one
naming a version the board isn't at, is refused with 409.

**Screenshots.** The board's view draws each side in compare's frame
(`/admin/design/compare/frame?…&still=true`) in a small box. It changes the frame's width from
1280 to 768 to 390, and asks the frame for an image at each with a `capture` message. The frame
answers `captured` with a WebP of what it draws, cut to 6000 px tall (`design/screenshot.ts`,
shared with Explore's frame; `modern-screenshot` loads only then). `still` calls the site kit's
`holdMotion()` before anything draws, so `prefersReducedMotion()` says yes whatever the browser
says, and stops CSS animations and transitions: reveals, counters, videos and filled headings show
settled. The upload is checked on the server:

- each image is sniffed, only raster, at most 4 MB;
- each is re-encoded as WebP (`design-tasks/images.ts`) and kept privately under
  `design/<board>/`;
- a before for something never live, a version the board isn't at, and a draft that moved since
  the version are refused.

Taking a side and width again replaces the old screenshot, at a new address (`?v=`). A new
version keeps the screenshots of changes whose fingerprint is the same and drops the rest.

**Publish** calls each part's own publish: `components.publish`, the site styles' `publish` and
`pages.publish` (which replaces a scheduled publish, as the editor's does). It publishes
components first, so the pages showing them go live with their new look. A component goes live
with the draft variants the pages and components publishing with it show (`variantsShownIn`),
as the editor's Publish sends them with a page. A change with nothing left to publish is skipped, and one that's
refused is listed while the rest go live. A draft that moved after the board's version goes live
as it is now, and the audit entry lists it as `moved`. A publish without a board is kept as a
board with `review` false.

One Ship publish runs at a time, across servers (an advisory lock, with the board's row locked),
so a double click or two admins never publish the same board twice: the second finds it
published.

The demo viewer reads Ship through PRD 114's `maskedJson` in `routes.ts`, as notes and design
tasks are read: who submitted, decided and published by their initials, and a decision's comment
and a note's words as "Hidden in the demo", except the sample data's and the viewer's own. The
title, brief, changes and screenshots are design content and read whole; a code change made from
a note (`fix`) hides its files' notes, which can quote it. The service itself never masks.

Audit records `review_board.created`, `updated`, `screenshots_added`, `approved`,
`changes_requested` and `published`, never a brief or a comment. Publishing also records each
part's own `component.published`, `site.styles_published` or `page.published`, with the board's
id.

**The web** (`apps/web/src/features/design/ship/`):

- `ship-menu.tsx`: the button, its menu and the Submit and Publish dialog;
- `board-page.tsx`: the board, at `/admin/design/boards/$boardId` (`search.ts`: `width`, `mode`
  and `shoot`, which asks the board to take the screenshots it lacks);
- `sides.tsx`: a change's before and after, from screenshots or live;
- `capture.ts` and `shot-taker.tsx`: taking the screenshots;
- `reviews-view.tsx`: Design → Reviews, with the approval setting;
- `pull-request.tsx`: Open a pull request's dialog and a board's pull request;
- `queries.ts`.

**Pull requests (part B).** Open a pull request (`POST /api/admin/design/ship/pull-request`, a
board or nothing, and a note) makes a design task with the `ship` preset (`design-tasks/service.ts`
`ship()`): no target, the board's title or "Code changes" as its name, and `board_id` set for a
board's (migration `0108_ship-pull-requests` on its branch; numbered at merge). It's refused (409)
with no code changes: a board's `code`, or the code since the last ship without one. While one is
open for the same board (or for no board), asking again returns it with `created: false`, under
the advisory lock that counts the open queue. A board reads its newest ship task as `pullRequest`
(task, status, `url`, note). While it's open the board asks again for that task alone every 4 s
(`GET /api/admin/design/tasks/{id}`, one row) and reloads once it moves.

The agent finds it with `list_design_tasks`; its prompt (`shipPrompt` in `design-tasks.ts`) sends
it to `get_review_bundle` (`agent-tools/ship-tools.ts`, admin, read-only), which returns the
board (brief, state, link, each change with its open, compare and screenshot URLs), the code
changes with their files, the notes resolved, and a title and markdown description for the pull
request; over MCP the 1280 px before and after come inline as images, up to 4 MB. The agent
reports the address with `update_design_task`'s `prUrl` (`pullRequestUrlSchema`: one https
address), which only a ship task takes (400 otherwise) and only while it's open.
`write_review_brief` (a writer, off until an admin turns it on) is the board's own update with
the brief: a new version, refused with 409 once the board is published or past the version sent.

**Publish needs an approved review** is `site_settings.ship_requires_approval`
(`GET`/`PUT /api/admin/design/ship/settings`). Publish reads it inside its advisory lock, straight
from the table rather than the settings store's 10 s cache, so turning it on while a publish
waits still counts. With it on, a publish without a board is refused (409), and a board's is
refused unless `reviewBoardState` gives `approved` for its decisions (read under the board's row
lock) and its changes as they are now.

Audit adds `design_task.pull_request_requested` (the task, and whether it was new) and
`ship.settings_updated`; the agent's `design_task.updated` records `prUrl: true`, not the
address, which names its owner on GitHub. The viewer reads `pullRequest.url` and a ship task's
`prUrl` as null and its text and note as hidden, as a Fix with agent task's are (`boardShown` in
`ship/routes.ts`, `taskShown` in `design-tasks/routes.ts`). A ship task takes no files: the
service refuses them, so it never reads as a code change.

## Where it lives

- `packages/contracts/src/design.ts`: the kinds and their labels, the record, manifest and page
  schemas, and `designRecordMatches` (the search).
- `apps/server/scripts/design-manifest.ts`: the generator, run by `pnpm design:manifest` and by
  the server build.
- `apps/server/src/modules/design/`:
  - `manifest.ts`: finds, caches and (in dev) rebuilds the manifest;
  - `service.ts`: the site pages with their state and blocks, and one page's draft;
  - `routes.ts`: the three admin routes.
- `apps/server/src/modules/agent-tools/design-tools.ts`: `get_design_map`.
- `apps/server/turbo.json`: the server build's extra inputs.
- `apps/web/src/features/design/`: the admin screen (`page.tsx`, `canvas.tsx`, `card.tsx`,
  `layout.ts`, `queries.ts`, `search.ts`) and the workshop:
  - `workshop.ts`: a UI kit component's or site block's workshop entry, a site block's states,
    the frame's address and messages; `entry.ts`: any record's entry, feature components'
    included;
  - `component-view.tsx`: the view at `/admin/design/c/<id>`;
  - `live-frame.tsx`: one frame, sized to what it draws, loaded lazily, a few at a time;
  - `frame.tsx`: what the iframe draws;
  - `block-frame.tsx`: a site block's states, through the editor's resolver;
  - `live-view.tsx`: PRD 108 part B's toolbar buttons, inspector and dock for the view, and the
    edits kept in the URL;
  - `live-edits.ts`: the URL encoding, props patches, and what a frame takes from a `live`
    message;
  - `inspector.tsx`, `props-panel.tsx`, `block-props.tsx`, `tokens.ts`, `tokens-panel.tsx`
    and `code-dock.tsx`: the panels and the dock.
- `apps/server/src/modules/design/source.ts`: the code dock's development-only route, mounted in
  `app.ts`, with `apps/server/tsdown.config.ts` keeping it out of the production build.
- `apps/web/src/features/design/` for Pages and the page map (PRD 107, part B):
  - `shell.tsx`: the heading and View switch every view shares, and the "not found" message;
  - `preview.tsx`: the live previews; `frames.ts`: the places, turns and time every frame shares,
    and the top-window check; `apps/web/src/lib/frame-session.ts`: the session a frame takes
    from its page;
  - `screens.tsx`: the App screens rows and grid sections;
  - `draft-frame.tsx`: a draft, or one block of it, in the workshop frame; `instance.ts`: one
    block with the blocks above it;
  - `page-map.tsx`: the map, its cards, the Explorer and the actions; `map-layout.ts`: the tree,
    the layout and the lines; `map-store.ts`: where cards and the Map's nodes were moved.
- `apps/web/src/features/design/` for the Map (PRD 107, part C):
  - `graph.tsx`: the Map, its nodes and their actions;
  - `graph-layout.ts`: the graph, the columns, the lines, what draws live and where it opens, all
    pure;
  - `dev-extras.ts`: the changed files and Open in editor, in development only;
  - `canvas.tsx`'s `opening` and `onView`, and `page-map.tsx`'s `CardFrame`, `CardMenu` and
    `useCardPointer`, which the Map shares with the page map.
- The "links to" data: `routeLinks` in `apps/server/scripts/design-manifest.ts` and `pageLinks`
  in `apps/server/src/modules/design/service.ts`; the changes route is `sourceChanges` in
  `modules/design/source.ts`, with `designChangesSchema` in contracts.
- `apps/web/src/features/admin/pages.tsx` (`PagesList`), `pages-grid.tsx` and `page-folders.tsx`
  (`pageGroups`, `pagesInFolder`): the pages table and grid both places use.
- `packages/ui/src/workshop.tsx` (`@repo/ui/workshop`): `workshop()`, `WorkshopState` and the
  forced pseudo-classes.
- `packages/ui/src/workshops.ts` (`@repo/ui/workshops`) and
  `packages/ui/src/components/*.workshop.tsx`: the UI kit's workshops.
- Visual checks (PRD 108, part C2): `apps/web/tests/visual/` (`run.ts`, `index.test.ts`,
  `visual-index.ts`, `workshop.spec.ts`, `skips.ts` and the committed `baselines/`) and
  `apps/web/playwright.visual.config.ts`.
- The UI kit on the site (PRD 108, part C2):
  - `apps/web/src/features/design/kit-frame.tsx` and `uiKitFramePath`/`uiKitFrameSearch` in
    `search.ts`: the public frame; `frame.tsx`'s `WorkshopFrame` draws both;
  - `apps/web/src/features/site/blocks/pages/ui-kit.tsx` (the block) and `ui-kit-gallery.tsx`
    (the groups and cards);
  - `packages/contracts/src/site-template/pages/ui-kit.ts` (the template page), `UiKit` in
    `siteBlockNames`, and `ui-kit-frame` in `appPaths` (`seo.ts`) and `reservedPaths`
    (`site.ts`).
- Feature components' workshops (PRD 108, part C1): `apps/web/src/features/**/*.workshop.tsx`
  beside each component, listed in `apps/web/src/features/design/feature-workshops.ts` with the
  threshold, the folders skipped and the components left out; `feature-frames.tsx` holds the
  frames and the seeded query client they share.
- Compare:
  - `packages/contracts/src/compare.ts`: the side ids (`comparePageSideSchema`, `versionSide`,
    `editSide`, `variantSide` and what reads them), a side's data, and the share link's paths and
    schemas; `packages/contracts/src/design.ts`: `designMainPath` and `designMainBuildSchema`;
  - `apps/server/src/modules/compare/`: `service.ts` (one side, a share link's names) and
    `routes.ts` (the admin route, making a share link, and the two public routes), mounted in
    `apps/server/src/routes/index.ts`;
  - `apps/server/src/modules/pages/preview-links.ts`: the links, compare ones included
    (`openCompare`); `packages/db/src/schema/pages.ts`: `compare_before` and `compare_after`
    (migration `0094_compare-share-links`);
  - `apps/server/src/modules/design/main-build.ts` and `apps/server/scripts/design-main.ts`:
    compare with main (development only);
  - `apps/web/src/features/design/compare/`: `search.ts` (the addresses and messages),
    `state.ts` (defaults, shortcuts, the stage, the slider and scrolling, all pure), `queries.ts`,
    `stage.tsx` (the stage and toolbar every compare draws), `view.tsx` (a page's, or a component
    against main), `shared.tsx` (a share link's) and `frame.tsx` (a page's side, or a share
    link's);
  - `apps/web/src/features/admin/page-share.tsx`: the share dialog, for preview and compare links.
- Explore (PRD 109, part A):
  - `packages/contracts/src/design-tasks.ts`: the presets and their labels, statuses, limits,
    targets, the task's and the tools' schemas, `designTaskPrompt` and the code variants folder;
    `packages/contracts/src/components.ts`: `applyVariant` and `componentApplySchema`;
  - `packages/db/src/schema/design-tasks.ts`: the `design_tasks` table (migration
    `0095_design-tasks`);
  - `apps/server/src/modules/design-tasks/`: `service.ts` (tasks, their images in storage, what
    the agent attaches), `images.ts` (the checks and the WebP) and `routes.ts`, mounted in
    `apps/server/src/routes/index.ts`;
  - `apps/server/src/modules/components/`: the Apply route and `applyVariant`;
  - `apps/server/src/modules/agent-tools/design-task-tools.ts`: the four tools; `tool-images.ts`
    and `mcp.ts`'s `callResult`: images as MCP image content;
  - `apps/server/src/modules/audit/actions.ts`: the routes' audit actions;
  - `apps/web/src/features/design/explore/`: `explore-panel.tsx` (the tab, the handoff and the
    task list), `variants-view.tsx` (the variants row, Publish and Versions), `explore-view.tsx`
    (Design → Explore), `component-frame.tsx` (a component in the frame), `capture.ts` (the
    view's screenshots) and `queries.ts`;
  - `frame.tsx`'s `capture` and `ComponentFrame` branch, `inspector.tsx`'s tabs, and
    `page-map.tsx`'s Open in Explore.
- Explore (PRD 109, part B):
  - `packages/contracts/src/design-tasks.ts`: `codeVariantPathPattern`, `codeVariantSlug`,
    `isVariantFile`, `newComponentPathIssue`, the `apply` preset and `designTaskApplySchema`,
    `designTaskFileChangeSchema`;
  - migration `0102_design-task-variants`: `discarded` and `apply_from` on `design_tasks`;
  - `apps/server/src/modules/design-tasks/`: `apply`, `changeFile` and the locked cap in
    `service.ts`, the two routes in `routes.ts`;
  - `apps/web/src/features/design/code-variants.ts` (the glob), `explore/code-variants-row.tsx`
    (the row), `frame.tsx`'s `CodeVariant`, `block-frame.tsx`'s `resolverWith`,
    `component-view.tsx` (the row and `variant`), `apps/web/vite.config.ts`'s `watchUiKit`;
  - `packages/ui/src/workshop.tsx`: `withComponent`.
- Annotate (PRD 111):
  - `packages/contracts/src/annotations.ts`: the pin, statuses, filters, limits, the note, the
    inbox, the review path and the three tools' inputs; `compare.ts`: a component's sides;
  - `packages/db/src/schema/page-comments.ts` and migration `0097_annotations`;
  - `apps/server/src/modules/annotations/` (`service.ts`, `routes.ts`), on top of
    `modules/pages/comments.ts`;
  - `apps/server/src/modules/agent-tools/annotation-tools.ts`;
  - `apps/server/src/modules/compare/`: `componentSide` and its route;
  - `apps/web/src/features/design/annotate/`: `use-notes.tsx`, `layer.tsx`, `snap.ts`,
    `panel.tsx`, `inbox.tsx`, `mode.tsx` and `map-notes.tsx` (part B) and `queries.ts`; `compare/view.tsx`'s
    `VariantCompare`; the inbox in `admin/shell.tsx` and `design/shell.tsx`;
  - part B: migration `0104_annotation-archive`, `annotations/digest.ts`, and
    `apps/web/src/features/design/screen-view.tsx` (drawn by `component-view.tsx` for a route).
- Ship (PRD 112):
  - `packages/contracts/src/ship.ts`: the change, the board, its states (`reviewBoardState`),
    limits, the shot file names, the frames a change draws (`shipFrames`), the request bodies, a
    board's pull request and Ship's settings; `design-tasks.ts`'s `ship` preset, `prUrl` and
    `shipPrompt`;
  - `packages/db/src/schema/review-boards.ts`: `review_boards` and `review_board_decisions`
    (migration `0100_review-boards`);
  - `apps/server/src/modules/ship/`: `service.ts` (the change set, fingerprints, boards,
    screenshots, decisions, Publish, pull requests and the approval setting) and `routes.ts`,
    mounted in `apps/server/src/routes/index.ts`; `agent-tools/ship-tools.ts`
    (`get_review_bundle`, `write_review_brief`); `design_tasks.board_id`/`pr_url` and
    `site_settings.ship_requires_approval`;
  - `apps/server/src/modules/audit/actions.ts`: the board's audit actions;
  - `apps/web/src/features/design/ship/` (see How it works), `compare/frame.tsx`'s `still` mode
    (`holdMotion` in `site/kit/motion.tsx`) and its answer to `capture` (`design/screenshot.ts`),
    the Ship button in `design/shell.tsx`, and the Reviews view in `page.tsx`.
- `apps/web/src/app/router.tsx` (`adminDesign`, `adminDesignComponent`, `adminDesignBoard`,
  `designFrame`, `designCompare`, `designCompareFrame`, `sharedCompare`, `sharedCompareFrame`) and
  `apps/web/src/features/admin/nav.ts` (Design, under Site).

## Change it

### Add a kind of record

1. Add the kind to `designKinds` and `designKindLabels` in `packages/contracts/src/design.ts`.
2. Read it in the generator: add a `Reader` method that returns drafts with the same fields, and
   add its records in `buildDesignManifest`.
3. Give it a column title in `kindTitles` (`page.tsx`), a badge in `kindBadge` (`card.tsx`) and a
   use count in `usesLabel` (`layout.ts`).
4. Add it to the generator's test and to `tests/design.test.ts`.

### Show something new on a card

1. If the code holds it, add the field to `designRecordSchema` and fill it in the generator. Keep
   it to names, paths, lines and counts: never a file's contents.
2. If the database holds it, add it to `designPageSchema` and `createDesign(...).pages()`.
3. Draw it in `DesignCard` (`card.tsx`). The live render is `LiveRender`, which keeps its space
   whether or not it's drawing.

### Add a UI kit component, or a state

1. Write `<name>.workshop.tsx` next to the component, with a `default` state and the states it
   can be in. Name forced states `hover`, `focus` or `active`. A part that only makes sense
   inside another export goes in that entry's `parts`.
2. Add the file to `uiWorkshopFiles` in `packages/ui/src/workshops.ts`.
3. Run `pnpm --filter @repo/web exec vitest run tests/workshop.test.tsx`. The coverage test fails
   and names the file or export that has no workshop. The smoke test draws every state.
4. Run `pnpm test:visual --update`, look at the new baselines, and commit them. A state that
   can't draw the same way twice goes in `tests/visual/skips.ts` with its reason.
5. `/ui-kit` shows it on its own. A new file goes in one of `groupFiles`' groups in
   `ui-kit-gallery.tsx`; until then it shows as a group of its own, last.

A new site block needs no workshop file. Its catalogue example and schema give it its states.

### Add a feature component to the workshop

1. Write `<file>.workshop.tsx` next to the component's file, with a `default` state and the states
   it can be in, the same as a UI kit one. Give it data through props, or wrap it in `SeededQueries` from `feature-frames.tsx`
   with `seed={[[queryKey, fixture]]}`, taking the key from the component's own query options. Never let a state reach the network: handlers are no-ops, and anything
   that sends resolves on a timer. Reuse a test's fixtures where there are some, and never import
   server code.
2. Add the file to `featureWorkshopFiles` in `features/design/feature-workshops.ts`.
3. Run `pnpm --filter @repo/web exec vitest run tests/feature-workshops.test.tsx`. It draws every
   state with `fetch` and XHR set to fail the test. The manifest lists the component once the
   server's generator runs again (`pnpm design:manifest`, or on its own in `pnpm dev`).

A component that can't draw alone goes in `featureWorkshopsLeftOut` with the reason.

### Change the component view

All view state is in `workshopSearch` (`search.ts`). Put a new control's value there, not in
component state, so a reload keeps it. Send anything the frame must follow without reloading as a
message: `view` for the view's settings, `live` for edits. Validate what a frame reads from a
message (`readLiveMessage`), since the frame writes it into CSS and props.

### Give a prop a better field

A UI kit prop gets a menu when its type is a union of string or number literals. Write the type
out (`size?: "sm" | "md"`), or use a `VariantProps` the compiler can expand, and the manifest
records its `values`. A site block's fields come from its schema in the block's `defineBlock`, the
same as in the page editor.

### Add an action to a map card

Add it to `actionsFor` in `page-map.tsx` (a page map's card) or `graph.tsx` (a Map node), as a
link to a real route (a URL keeps it shareable), and only when it works, as Open in Explore
does for a component instance. Its label is its key, so keep labels unique. A development-only
action goes inside `if (extras)`.

### Join something new on the Map

1. Give the data a field on the record or the page (`links` is the pattern): names, ids and paths
   only, optional so an older manifest still parses, and filled by the generator or
   `createDesign(...).pages()`.
2. Turn it into edges in `buildGraph` with `join`, which drops an edge to a node that isn't on
   the map. A new kind of edge needs a value in `mapEdgeKinds` (`search.ts`), a label in
   `edgeLabels` and its own path in `graph.tsx`.
3. Add it to `tests/design-graph.test.ts`.

### Compare another kind of pair

Compare draws a site page's sides, a component on this branch against main, a reusable
component's variants (PRD 111, part A) and a code component's variant files (PRD 110, part C).
Another kind of pair:

1. Add the pair's side ids to `packages/contracts/src/compare.ts`, next to
   `comparePageSideSchema`, and a route in `modules/compare/routes.ts` that checks the
   permissions of what's compared.
2. Add its record id to `designCompareSearch` beside `page` and `component`, and its states to
   `compareStates`.
3. Give it a view beside `PageCompare` and `ComponentCompare` that hands `CompareStage` two
   sides. A side's frame speaks the compare protocol (`ready`/`error`) or the workshop's (`size`
   means drawn). The modes, widths, slider, scroll sync and shortcuts don't change.

To add a page side (another kind of page copy), give it a pattern and a kind in `compare.ts`,
resolve it in `service.ts`'s `resolve` (checking it belongs to the page), label it in
`sideLabel` and offer it in `SidePicker`. Share links take it with no change: they store side
ids, and resolve them when opened.

### Add an Explore preset

1. Add it to `designTaskPresets` and `designTaskPresetLabels` in
   `packages/contracts/src/design-tasks.ts`, and to `designTaskImagePresets` if it needs an image.
2. Say what it asks for in `designTaskPrompt`'s `ask`, which the agent reads, and in the
   `list_design_tasks` description.
3. Add it to `tests/unit/design-tasks.test.ts`. The panel's menu lists it with no other change.

### Draw code variants from another folder

Code variants are globbed from the UI kit and the web app's features (`code-variants.ts`).

1. Add the folder's glob to `found` and its repo path to `roots`, so `variantRepoPath` maps the
   glob's keys to the paths tasks name.
2. If it's outside `apps/web`, watch it in `vite.config.ts` as `watchUiKit` does, or a file added
   there won't reach the glob until a restart.
3. Skip its variant files wherever components are listed from the code, as the manifest generator
   does with `isVariantFile`.

### Pin notes in another view

1. Call `useNotes` with the component's id and name, and keep `annotate` and `note` in the view's
   address.
2. Pass `notes.layer({ key, state, width, theme, variant, view })` as each frame's `overlay`
   (`LiveFrame` and `SideFrame` take one), with `scrollsInside` if the frame scrolls inside.
3. Put `notes.button` in the toolbar, `notes.panel` in a panel and `notes.box` anywhere.

A frame whose markup differs needs `snap.ts`'s `stateRoot` to find its root, or paths won't
match between views. A new kind of view needs its own `annotationViews` entry, with
`annotationDrawnIn` saying where its pins are drawn.

### Ship another kind of change

Ship takes what has its own publish: components, the site's styles and pages. To add another
(a translation, say):

1. Give it a `ref` in `ship.ts` (`<kind>:<id>`), and the frames its before and after draw in
   `shipFrames`, from compare's frame or one like it that answers `capture`.
2. List it in `contentChanges` (`service.ts`) when its draft differs from what's live, with a
   fingerprint of what publishing it would put live, and read its status in `statusOf`.
3. Publish it in `publish` through its module's own publish, in the order that keeps the site
   whole, and pass the board's id to that publish's audit entry.
4. Add it to `tests/integration/ship.test.ts`: on a board, moved after an approval, and published.

### Add a page to the router

Nothing to do: the next build (or the dev server's next check) adds the route's record. If the
route acts when it's opened (it confirms, buys, creates or signs out) or sends an admin
elsewhere, add its address to `unscreened` in `layout.ts`, so App screens never opens it in a
preview. If the
page component calls `useSearch({ from })`, write its return type out (`(): ReactNode`), as
`AdminDesignPage` does. If you don't, TypeScript reads the route tree while working out the
component's type. The loop makes other routes' search params `any`, and type checks stop catching
mistakes there.

## Rules

- **Never serve source code.** The manifest holds paths, lines, names, prop types and counts.
  Production has no route that reads a file. The code dock's route exists only in development,
  and the server build fails if it reaches the bundle. It refuses other machines, and serves only
  source files under `apps/*/src` and `packages/*/src`, to an admin only. Keep its server test
  passing.
- **Never show git state in production.** The Map's changes route sits beside the code dock's,
  behind the same gates, and leaves the production build with it. It answers file names and
  `new` or `changed` only, never contents, and runs `git` with fixed arguments and no shell. The
  web asks for it only in development, as an admin.
- **A link's edit is never trusted.** A frame applies only the props the panel could have made, and
  never HTML, a handler, a style or an address. Token values can't load a file. Keep `livePatch` and
  `isSafeTokenValue` between the URL and every frame.
- **The browser never writes files.** App tokens are copied as CSS; the person pastes them.
- **The workshop saves nothing but site colours,** and only through the site styles' own save and
  permissions. Props and app tokens live in the URL until Reset. Explore's tasks, and Apply,
  Discard and Publish on a reusable component, are its only other writes, each through its own
  admin route.
- **Authorize on the server.** All three design routes go through `requireAdmin`, and so does the
  development-only source route, which also refuses the read-only viewer. The tool has the
  admin audience. The Map's development-only changes route has the source route's gates. Hiding
  the nav item isn't access control. The workshop's view and frame are
  admin routes behind the admin gate. A member who opens a frame's address directly gets "Admins
  only". The manifest, the drafts and the site's draft styles they draw from come from
  `requireAdmin` routes. Compare's view and frame sit behind the same gate, and its sides come
  from a `requireAdmin` route: a member who opens a compare link gets "Admins only", and the API
  answers 403. Experiment variants and suggested edits are read the same way.
- **A share link shows the two sides it names, and only until it stops.** Its sides live in its
  row, never in its address, and the public routes take only the token and a slot. Keep them on
  preview links' tokens, expiry and revoking (no second token scheme), sealing members-only
  content, and answering `private, no-store` with `noindex`. Making one is a write, so the demo
  account is refused.
- **Compare with main never reaches production.** Its route is mounted only in `app.ts`'s
  development branch and sits behind the code dock's gate (`localAdmin`), which refuses other
  machines, members and the demo account. The gate's refusal is the `notLocalMessage` the build
  guard looks for, so the server build fails if any route behind it is bundled. Put any other
  route that reads this machine's files behind the same gate.
- **Compare draws the URL's ids, never its text.** Only validated ids and enums come from its
  address. A frame's messages are checked by origin and window, both ways.
- **Previews only look.** A preview's frame is `inert`, and its links and forms do nothing. An app
  screen that acts when opened stays out of App screens (`unscreened`). The draft route only
  reads.
- **Every frame takes a turn.** Anything new in Admin → Design that draws in an iframe watches
  itself with `useOnScreen`, draws only with a place from `useFramePlace`, loads in a
  `frameLoads` turn (passing whether it can be seen) and stops at `tooLong` (`frames.ts`), so a
  long list never boots dozens of copies of the app at once, and never in a frame. Spread
  `lendsSession` on its iframe too, so it never asks the server for the session. The Map draws
  through Pages' previews, and only for the nodes `liveNodes` picks (none with more than thirty
  in view), so a graph of hundreds never mounts hundreds of frames. Compare's two
  frames are the exception that fills the view: they take a turn and lend the session, but no place
  and no `tooLong`.
- **Ids from the address are only the page's own.** `instanceContent` looks a node up with
  `Object.hasOwn`, so `?node=constructor` or `__proto__` finds nothing.
- **A feature's frame never calls the API.** Its states take fixtures through props or a seeded
  query client with fetching off. The smoke test fails on any request.
- **The public frame draws the UI kit only.** `/ui-kit-frame` has no admin gate, so it takes
  nothing from its address but a `ui:` id, a state and a theme, and borrows the page's session
  instead of asking for it. Never let it draw a block, a feature component or a draft, and never
  give a UI kit state anything that reads the server. `tests/e2e/ui-kit.spec.ts` fails if a
  frame on `/ui-kit` calls the API for anything of its own.
- **The workshop draws what's in the bundle.** Workshop files ship with the admin's code, like the
  components themselves. Never put real customer data or secrets in a state.
- **The manifest comes from the build.** Don't commit it or write it by hand. The server build
  writes it, and Turbo's inputs keep it current.
- **Add no dependency for the manifest.** The generator uses the TypeScript that's already
  installed. (Explore's screenshots use `modern-screenshot`, loaded only when one is taken.)
- **Ids are stable.** Other features link to `kind:name`, so don't rename a kind or change how
  ids are made without migrating those links.
- **Explore calls no model.** The server keeps tasks; the admin's own agent does the work over
  MCP. Never add a model key for it.
- **Explore is authorized on the server.** The task routes and Apply sit behind `requireAdmin`,
  and the read-only middleware refuses the demo account's writes. All four tools refuse members,
  viewers and signed-out callers, and the two writers answer the tool-off error until an admin
  turns them on. Every write is audited.
- **An agent's output is untrusted.** Variants go through `applyOverrides` and then the
  components module's own save, with `componentDataSchema` and `unsafeComponentLink`. They're
  drafts, so nothing on the site changes until an admin applies and publishes one. A code
  variant's path stays inside its `<name>.variants/` folder, and a new component's inside the UI
  kit or a feature's folder.
- **The server never writes code.** Apply and Discard on a code variant are tasks for the agent,
  which changes files on its branch; the frame only draws the files the build has.
- **A task's images are private.** They're sniffed, only raster images (never an SVG), within the
  size limits, and re-encoded as WebP without metadata. They're kept under `design/`, served only
  to admins with `no-store` and a sandboxing CSP. Add no public path for them.
- **Screenshots check both ends.** The view and the frame check `event.origin` and `event.source`
  on every capture message.
- **Only a person resolves a note.** Agents read, reply and mark fixed. Add no tool that resolves
  or deletes a note, and keep the panel's routes behind `requireAdmin` with a session.
- **Notes name nobody to an agent or in the inbox.** Authors show only through the comment
  author helpers; the tools and the inbox say where, never who.
- **Compare's component sides are read on the server.** The address names a component and a
  variant; what's drawn comes from the admin route, never from the URL, and there's no share
  link for them.
- **An approval covers its version only.** The server works out every change's fingerprint
  again on each read, refuses an approval while any has moved, and stores the version with each
  decision. Never let a client say a board is approved, and never carry an approval to a new
  version.
- **Ship publishes only through each part's own publish.** It writes no page, component or
  styles row itself, so versions, schedules, permissions and audit stay as they are. Code on a
  board stays in the agent's branch: Ship never merges or pushes it.
- **A board's screenshots are private.** They get the same checks and WebP as Explore's images,
  are kept under `design/`, and are served only through the admin route, with `no-store`. Add no
  public path for them.
- **Ship is authorized on the server.** Every route sits behind `requireAdmin`, and the read-only
  middleware refuses the demo account's writes. Every write is audited, without the brief or a
  comment.
- **The demo viewer sees no one.** People on a board show as initials, and comments and note
  text as hidden (the sample data's aside). A new field that names or quotes a person goes
  through `boardShown` or `workShown` in `routes.ts` (PRD 114's `privacy.person` and
  `privacy.text`); the demo-privacy sweep reads every board route as the viewer.
- **Ship holds no GitHub token.** Opening a pull request goes through the admin's own agent, as a
  design task: it commits, pushes and opens it with its own tools, and the site only stores the
  address it reports. Never add a token field, and never ask the admin for one.
- **The approval rule lives in Publish.** "Publish needs an approved review" is read inside
  Publish's lock and checked against the board's decisions there. The web only mirrors it, so a
  new way to publish through Ship goes through the same check.

## Check it

```sh
pnpm design:manifest      # writes apps/server/dist/design-manifest.json and prints the counts
pnpm --filter @repo/server exec tsx --test tests/unit/design-manifest.test.ts tests/unit/design-source.test.ts tests/unit/design-main.test.ts
TEST_DATABASE_URL=... pnpm --filter @repo/server exec tsx --test tests/integration/design.test.ts
TEST_DATABASE_URL=... pnpm --filter @repo/server exec tsx --test tests/integration/compare.test.ts tests/integration/compare-sources.test.ts
TEST_DATABASE_URL=... pnpm --filter @repo/server exec tsx --test tests/integration/design-tasks.test.ts
TEST_DATABASE_URL=... pnpm --filter @repo/server exec tsx --test tests/integration/annotations.test.ts tests/integration/annotations-part-b.test.ts
pnpm --filter @repo/server exec tsx --test tests/unit/annotations.test.ts tests/unit/annotations-part-b.test.ts
pnpm --filter @repo/web exec vitest run tests/annotate.test.ts
TEST_DATABASE_URL=... pnpm --filter @repo/server exec tsx --test tests/integration/ship.test.ts tests/integration/ship-pull-requests.test.ts
pnpm --filter @repo/server exec tsx --test tests/unit/ship.test.ts
pnpm --filter @repo/server exec tsx --test tests/unit/design-tasks.test.ts tests/unit/components.test.ts tests/unit/agent-tools.test.ts
pnpm --filter @repo/web exec vitest run tests/design.test.ts tests/design-graph.test.ts tests/design-frames.test.tsx tests/workshop.test.tsx tests/workshop-live.test.tsx tests/feature-workshops.test.tsx tests/design-compare.test.ts
pnpm --filter @repo/web exec playwright test tests/e2e/design.spec.ts tests/e2e/design-map.spec.ts tests/e2e/workshop.spec.ts tests/e2e/workshop-live.spec.ts tests/e2e/workshop-features.spec.ts tests/e2e/design-compare.spec.ts tests/e2e/design-compare-sources.spec.ts tests/e2e/ui-kit.spec.ts tests/e2e/design-explore.spec.ts tests/e2e/design-annotate.spec.ts tests/e2e/design-ship.spec.ts
pnpm design:main          # builds main for Compare with main; then open a component's view
pnpm test:visual          # every workshop state against its baseline (macOS Chromium)
pnpm test:visual --update # write the baselines that changed; -g ui:Button for one entry
```

- Visual checks (PRD 108, part C2): `pnpm test:visual` fails on any changed pixel, on a baseline
  missing for a state, and on a baseline no state draws. `tests/visual/index.test.ts`, in
  `pnpm verify`, checks the skip list and that every UI kit, block and feature entry is listed.
- `tests/e2e/ui-kit.spec.ts`, on desktop and on a phone, signed out with the API stubbed: the
  page's heading, a card for each component in each group, the Button drawn in the public frame,
  a state's button drawing that state in a new frame, Dark redrawing it without loading it again,
  a group's link, no frame calling the API for anything of its own, and no sideways scroll at
  390 px. It also checks the public frame draws a `ui:` id and refuses a block's and a feature
  component's.
- Explore (PRD 109, part A):
  - `tests/integration/design-tasks.test.ts`, against a database:
    - signed out (401) and a member (403) on every route and tool, and the demo account reading
      tasks but refused every write and every tool;
    - an SVG, an oversized screenshot, a missing reference and a missing component refused
      before anything is kept;
    - images kept as WebP at most 1600 px wide, served privately with `no-store`, `nosniff` and
      the sandboxing CSP, and nothing under `design/` served publicly;
    - the writers' tool-off error, and the context in one call, with images inline over MCP only;
    - a missing layer, a wrong-kind value and a refused link each saving nothing, and a stale
      base giving 409;
    - three draft variants with their rationale and no page changed, and a closed task taking
      no more;
    - a code component's files kept in their folder;
    - Apply, then Publish reaching the live page, and Restore bringing the old main back.
  - `tests/unit/design-tasks.test.ts`: targets, counts, the prompt, the save schema, a task's file
    names and the code variants folder. `tests/unit/components.test.ts`: `applyVariant`.
    `tests/unit/agent-tools.test.ts`: images as MCP image content, never in the JSON.
  - `tests/e2e/design-explore.spec.ts`, on desktop and on a phone:
    - asking for three alternatives sends the form and the screenshots, then shows the handoff,
      the prompt and the connect command, the agent's question once it needs input, and Mark
      done;
    - the tokens panel's Ask your agent opens Explore with the changed lines;
    - Design → Explore opens a component's variants row, where every card draws live, one opens
      large, Edit links to the editor, Apply sends the base, and Publish names the live page;
    - no sideways scroll at 390 px.
- Explore (PRD 109, part B):
  - `tests/integration/design-tasks.test.ts`: Discard and Keep on an attached file (401, 403 for
    a member and the demo account, 404 for a file not attached), a done task opening again and
    listing the file to delete, done dropping it; Apply on a code variant (404 for a missing
    component, 400 outside its folder, the audit, `apply` tasks refusing a save); a new
    component's file attached and bad paths refused; asks arriving at once never passing the cap,
    and a closed task refused a place when it's full.
  - `tests/unit/design-tasks.test.ts`: variant paths and slugs, Apply's schema, where a new
    component may go, and the discard, apply and new-component prompts.
    `apps/web/tests/code-variants.test.tsx`: glob keys to repo paths, a folder's files, the
    component a file draws (memo and forwardRef too) and the addresses that name one.
  - `tests/e2e/design-explore.spec.ts`, on desktop and on a phone: a variant file written into the
    UI kit while the view is open is drawn in the row with no reload, opens in the view's frame,
    is discarded and kept, and applied through a task; deleted, it's listed as not in this build.
    Opened, its Compare with Current draws the file against Current, and Back returns to it.
    A reusable variant's Compare link names the variant (PRD 110, part C).
    A card header's variant is drawn in the card's states, and the card's view doesn't list it.
    The reusable row's Publish ticks draft variants to publish with it.

- The Map (PRD 107, part C):
  - `tests/unit/design-manifest.test.ts` checks a route's `links` from this repo (sign-in and
    sign-up link to each other, Admin → Pages to the editor; never itself or the root) and
    `pageLinks` (buttons, menus and formatted text, each once, cut to the path and decoded;
    nothing from another site, a hidden block or a block off the page). The integration test
    checks a page's `links` as served.
  - `tests/unit/design-source.test.ts` checks the changes route in a scratch git repo: a file
    committed on the branch, a change and new files not yet committed, as `new` or `changed`,
    with nothing outside a `src` folder and no contents; no files and no error outside a
    checkout; and the code dock's gates (another machine, signed out, a member, the demo
    account).
  - `tests/design-graph.test.ts` covers the columns and their order, both kinds of edge (no
    self-links, no unknown ends), the scopes, search, what a selection lights, the layout's
    columns and shape, moved nodes keeping the rest's boxes, the line paths, which nodes draw
    live, where it opens on a laptop, a phone and a 1440p screen, the URL's params and the
    Map's keys in the shared store (rounding, Reset keeping the view, the fifty kept).
  - `tests/e2e/design-map.spec.ts`, on desktop and on a phone: every node and line counted,
    Pricing's draft drawn live at the start and resting once zoomed out, the view kept across a
    reload, Show and Lines; a node selected by the URL, in view, with what it's joined to lit and
    its actions' links, Escape, search and Enter, and a double-click to the component view; a
    drag kept and reset (desktop); the developer extras' borders, count, editor link and Copy
    path from a stubbed changes route, which the demo account never asks for; and no sideways
    scroll at 390 px.

- `tests/unit/design-source.test.ts` covers the code dock's route:
  - it refuses a request without a loopback client address, from another host name or origin,
    or through a forwarding header;
  - it gives 401 to a signed-out caller, and 403 to a member and to the demo account;
  - it returns a file inside `src` and refuses traversal: `..`, encoded `..`, absolute paths,
    hidden files, `node_modules`, built output and a symlink out of the repo;
  - the build guard's marker is the route's refusal, word for word.
- `tests/workshop-live.test.tsx` covers several pieces:
  - the URL encoding and its cap;
  - props patches;
  - what a frame drops from a `live` message;
  - what it applies from a props edit: a link's `dangerouslySetInnerHTML` payload drawn without
    the HTML, handlers, styles and addresses refused, and a block kept to its schema's fields;
  - token values tidied as they're typed, refused when they load a file, and read one by one
    from the URL;
  - the CSS it writes;
  - `parseTokens` against the real `tokens.css` (every property, groups, dark values, aliases);
  - Copy as CSS, site colour edits, and the typed props form's fields.

- The generator test builds the manifest from this repo and checks that every catalogue block,
  every UI kit export and the admin routes are listed, with real files and lines. For feature
  components it checks at least twenty, each beside its workshop file, a duplicated name told
  apart by its folder, none without a workshop, and the routes that render them.
- The integration test covers access for signed-out, member, demo and admin. It checks that
  Pricing lists a twice-used block twice, with its state, that `get_design_map` finds records and
  where they're used (a feature component's uses and screens too), that no route returns a file, and that a missing manifest answers 503. For
  the draft route it checks access the same way, that a block only in the draft comes back with
  the header, `no-store` and `noindex`, and that a missing page is 404.
- `tests/design.test.ts` covers what a map draws (`siteTree`, `routeTree`, `layoutMap`,
  `connector`), an instance (`instanceContent`, and no node by an inherited name), App screens
  (`screenRoutes`), usage (`usesOf`), the URL's params and the moved-cards store (the fifty moved
  on last, by distinct times out of order). `tests/design-frames.test.tsx` covers the turns
  (frames that can be seen first), the places (every frame that can be seen, those only near
  giving way), a preview drawing only its placeholder inside a frame, and the session a marked
  frame borrows. `tests/page-folders.test.ts` covers the grid's groups.
- `tests/e2e/design.spec.ts`, on desktop and on a phone:
  - Components, with search timed under 100 ms;
  - Pages as the table with each draft drawn live, App screens, the grid in the URL, and a draft
    that fails to load shown by name with its error, with no frame asking for the session;
  - Pricing's map: five cards and four lines, an instance drawing only its block, the Explorer
    in step, a card's actions and their links, a dragged card kept after a reload and reset,
    Show usage, an app screen's map, ⌘K and a double-click to the component view;
  - sixty pages in the grid, never more than four loading or twenty drawn at once, and frames let
    go far off screen; on a 2560 × 1440 screen, every one of the more than twenty previews in
    sight drawn;
  - a block picked in the Explorer, and one named by `?node=`, panned wholly into view on a page
    taller than the screen, and a selected block's parent closed without opening again;
  - no sideways scroll at 390 px, the Explorer as a sheet, and the actions on screen, with Admin →
    Pages' toolbar and grid fully on screen too.
  Each frame runs the app, so the spec's stubs answer for the frames as well. The tests of the
  search, the phone layout, the frames' turns and places and the map's panning give every frame
  a stand-in page instead (`stubFrames`; the turns test's says it's drawn after 250 ms): CI
  serves the app from the dev server, where each frame booting it is slow and takes the CPU
  those tests time. `tests/e2e/page-folders.spec.ts` checks Admin → Pages' rows have no preview.
- `tests/feature-workshops.test.tsx` counts each feature component's imports, fails on one over
  the threshold with no workshop and no reason, checks every feature workshop file is listed and
  draws only its own file's exports, finds qualified names (and nothing for `constructor`), and
  draws every state with no request made.
- `tests/workshop.test.tsx` fails when a UI kit component file has no workshop file or an export
  is in none, and names it. It also draws every state of every workshop, checks forced hover and
  focus on the Button, and checks a site block's states against its catalogue example and schema.
- `tests/e2e/workshop.spec.ts`, on desktop and on a phone:
  - the Button at three widths, with hover and focus forced;
  - a click that focuses a state, one width, dark, and a reload that keeps all three;
  - the drag handle from the keyboard, and a custom width;
  - a select, which opens at one width and loads its frames per state near the screen;
  - the Hero from its catalogue example on a picked background, then all its states;
  - a site with a dark mode, whose block switches to it;
  - live cards that draw when zoomed in, stop when zoomed out, and open the view, from the
    keyboard after a middle-button pan;
  - the view without a design manifest;
  - a member refused the frame;
  - no sideways scroll at 390 px.
- `tests/e2e/workshop-features.spec.ts`, on desktop and on a phone: Components filtered to
  feature components, drawn live and opening one; the admin list toolbar at three widths in every
  state, one state dark, and its title edited in the props panel; `/admin/users`'s map drawing
  it live (desktop); and no sideways scroll at 390 px in Components and the view.
- `tests/e2e/workshop-live.spec.ts`, on desktop and on a phone:
  - the Hero's title edited live, kept in the URL and across a reload, then Reset, with nothing
    written;
  - a link whose props edit holds HTML with a script, which draws the Button without it;
  - `--color-accent` changed in all three Button frames but not in the admin around them, with a
    pasted `;` let go, a `url()` refused where it's typed, Copy as CSS and no Save;
  - a site colour that shows live and saves to the draft styles;
  - the demo account, which can try a colour but gets no Save;
  - the code dock at the declared line, read-only.
- `tests/integration/compare.test.ts`: 401 signed out, 403 for a member, and 200 for the demo
  account and an admin, on every kind of side. The draft draws with the header's draft and the
  draft styles, and live and a version with the published ones. Nothing is live on an
  unpublished page, and another page's version, a missing version or page, and a malformed side
  are refused.
- `tests/design-compare.test.ts`: the URL's parsing and its fallbacks, the defaults on a phone and
  a desktop, width steps, shortcuts (modifiers, AltGr brackets, fields), the stage's layout, the
  slider's maths and the scroll link's echo check.
- `tests/e2e/design-compare.spec.ts`:
  - from the editor's Compare button: side by side scrolled together, then the slider and the
    overlay keeping the scroll, the handle by keyboard and by drag, the opacity, and Difference,
    where only the changed heading stays lit and the draft against itself is all black;
  - the keyboard, from the view and from inside a frame, and a typed width that switches nothing;
  - a version from History, and the swap;
  - on a phone: the slider at 390 px, the handle in thumb's reach, and no sideways scroll.
- `tests/integration/compare-sources.test.ts` (part B):
  - a suggested edit's side for the demo account and an admin, refused for a member, and 404
    once it's decided, for another page's edit or a missing one. Only fields that still read as
    the agent read them apply;
  - a page test's variant, a header section test's from any page (with its arm), and 404 for
    another page's test, a missing key or an unpublished page;
  - a product test's sides with the product's store page for the demo account (part C), and none
    for a product that's not on sale or for the page's live and draft sides;
  - share links: 401, 403 for a member, the demo account refused, and a side that doesn't
    resolve refused before a link is made. Then the link's names and sides with `no-store` and
    `noindex`, members-only content sealed, tampered paths and slots refused, a compare token
    refused by the draft preview and a draft token by compare, a decided edit shown as "No longer
    available", and 410 once revoked or expired.
- `tests/integration/components.test.ts` (PRD 78) also checks a compare share link's sides draw a
  component instance as plain layers: the draft's from the component's draft, live's from what's
  published.
- `tests/unit/design-main.test.ts`: the build's status, the frame with `boot.js`, a built file's
  content type, 404 when main isn't built, refusals for another machine, signed out, a member and
  the demo account, and traversal.
- `tests/design-compare.test.ts` also covers part B's side ids and labels, the component id, the
  share token in an address, and a share link's address keeping only how the sides are shown;
  and part C's variant file slugs, `codeVariantPath` and `runsOnEveryPage`.
- `tests/e2e/design-compare-sources.spec.ts`, on desktop and on a phone:
  - a variant against its control, named as the test names them, and the picker's variants;
  - a header test opened on the header's page drawn on the home page instead (the header's page
    never asked for), and moved to another page from the page menu, which lists no part (part C);
  - a product test's sides drawing the product it's tested on (part C);
  - a suggested edit opened from the editor's card, over the draft (desktop);
  - Share: the dialog's link with the view's mode and width and no sides, the body sent, and the
    link listed as Compare; the demo account sees no Share;
  - a share link signed out: the sides the link names whatever the address adds, `noindex`, the
    mode changed from the keyboard, no admin request and nothing tracked, and on a phone the
    slider at 390 with nothing off the side;
  - expired, revoked and unknown links;
  - Compare with main: how to build main until it's built, then main's frame against this
    branch's, and the component view's link once it's built (desktop).
- `tests/e2e/experiments.spec.ts` checks Compare variants' widths (an older `device=mobile` link
  too) and its link to Compare, and the experiment's **Compare with control**.
- `tests/integration/annotations.test.ts`: notes pinned on a code component and a reusable
  component's variant, refused targets and pins, replies and mentions, Fix all making one task
  per note, the agent's tools (off until turned on, then reply and mark fixed), the agent's
  resolve and delete refused, the inbox, a person's resolve, the compare source's sides and
  refusals, and members and signed-out callers refused everywhere.
- `tests/unit/annotations.test.ts`: statuses, the review path, the pin and target checks and the
  fix task's prompt. `apps/web/tests/annotate.test.ts`: snapping, names and paths.
- `tests/e2e/design-annotate.spec.ts`, on desktop and on a phone: a note pinned on the Pricing
  card's button at 390 px, listed under Button, On screen as it scrolls, and opened again at its
  width and state; three notes sent with Fix all and one resolved; a ready note's inbox item and
  its compare of the variant against Current; and a note pinned in compare (desktop).
- Part B: `tests/integration/annotations-part-b.test.ts` (routes refused without an admin, route
  and Map pins and their refusals, `?view=map`, Fix refused on a route, the notes email with a
  fake sender at a pinned hour, sent once a day and only to admins, and Clear resolved archiving
  without deleting); `tests/unit/annotations-part-b.test.ts` (targets, which views draw a pin,
  links, the email's text); and in `design-annotate.spec.ts`, a route's screen (Clear resolved,
  no Fix all, a pin in development) and a Map pin (drawn on its card, a new one, its link).
- Ship (PRD 112, part A):
  - `tests/integration/ship.test.ts`, against a database:
    - signed out (401) and a member (403) on every route, and the demo account reading boards,
      with names as initials and words hidden, but refused every write;
    - the change set: a published component's new draft before a page's, a never-published
      page, a resolved note riding along, and a change with nothing to publish refused;
    - screenshots kept privately as WebP and served only by the admin route, the same side and
      width replaced at a new address, and a stale version or a before for something never live
      refused;
    - approving version 1, then a draft moving: Changed since approval, Approve refused, version 2
      keeping the unchanged change's screenshots and needing its own approval, a new brief
      needing one too, and Request changes;
    - Publish through each part's own publish, replacing a scheduled one, with each part's audit
      entry; another version's publish and a published board refused; a publish without a
      review kept as a board, skipping what's already live; and nothing left to publish refused;
    - Update board letting go of a change published elsewhere and keeping the rest, two publishes
      at once going live once, and a component going live with the draft variant its page shows.
  - `tests/unit/ship.test.ts`: board states per version, refs, the frames a change draws, shot
    file names and the request bodies.
  - `tests/integration/demo-privacy.test.ts` (PRD 114) seeds a board a real person submitted and
    decided on, and sweeps the board list, the board and the change set as the viewer.
  - `tests/e2e/design-ship.spec.ts`, on desktop and on a phone, with the API stubbed:
    - Ship's count and menu, Open a pull request as "Not yet", the dialog's live preview and a
      new page's before, the board it opens taking its screenshots and drawing them, and the
      board in Reviews;
    - the width and slider in the address, Approve, Changed since approval turning Approve off,
      Update board, and Request changes needing a comment;
    - Publish from a board, and from Ship with nothing left;
    - the demo account reading a board with no actions and sending nothing;
    - no sideways scroll at 390 px.
- `pnpm build` writes `apps/server/dist/design-manifest.json`. Open Admin → Design to see it.
