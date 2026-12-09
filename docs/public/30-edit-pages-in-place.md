---
title: Edit pages in place
summary: How the marketing site's pages are built from blocks, edited in the full editor or on the live page, kept as drafts and published without a deploy.
section: Your site
covers-features: page-editor
covers-screens: /admin/pages, /admin/pages/$pageId/edit
covers-tools: list_site_pages, import_page
covers-api: Pages, Site styles
sources: apps/server/src/modules/pages/service.ts, apps/server/src/modules/pages/routes.ts, apps/server/src/modules/pages/gate.ts, packages/contracts/src/pages.ts, apps/web/src/features/editor/**, apps/web/src/features/admin/pages.tsx, apps/web/src/features/admin/page-folders.tsx, apps/server/src/modules/site-styles/**, packages/contracts/src/site-styles.ts, apps/web/src/features/site-styles/**, packages/contracts/src/site-import.ts, apps/web/src/features/admin/import-site.tsx
---

Every word, link and image on the marketing site can be changed in the browser and published without a deploy. Pages live in the database. Visitors always see the last published version while you keep working on a draft.

::video{demo="page-editor" title="Page editor"}

## Install the site template

Open Admin → Pages and click **Install site template**. It adds a full marketing site, published: home, about, features and six feature pages, pricing, guides, a blog, a changelog, contact, terms, privacy, a partner page and a not-found page, plus a shared header and footer. It also sets up the features the way you'd run them: a What's new bar, a content upgrade after each guide, "Was this helpful?" after the docs and answers, a Welcome back slide-in for returning visitors, a Get started page that asks what you're building, a members' guide that's free with an email, and the forms they use. It creates pages only for addresses that are still free and never overwrites your edits, so running it again later adds any new template pages.

Use **New page** in Admin → Pages for anything else, starting blank or from one of your templates (see "Start pages from a template" below). A page lives at `/<slug>`; the page with slug `home` is `/`. Slugs are lowercase words joined by hyphens, up to four parts separated by `/`, such as `guides/pricing`. Addresses the app uses itself, such as `account`, `admin` and `api`, are refused.

## Import your old site with an agent

Moving from Framer, Webflow or WordPress? A connected agent, such as Claude Code, can read your current site and rebuild each page here from the editor's blocks. The server fetches nothing from your old site and calls no AI model itself.

1. In **Admin → Agents**, set `import_page` to **On**, or to **Approval** to check each page first.
2. In **Admin → Pages**, choose **Import with an agent** and type **Your current site**. The dialog shows the tool's mode, a prompt to copy and the command to connect Claude Code.
3. Paste the prompt into your agent. It reads the home page and every page its navigation and footer link to, and saves each one with `import_page`: its title, address, description and up to 40 sections, each checked against its block.
4. Review each page in the editor and publish it yourself. Every imported page arrives as a draft marked **Imported**; the agent never publishes.

An imported page only takes an address that's free, with no page or redirect on it, so nothing already on your site changes. Links and images stay as they were, so images keep loading from your old site until you replace them: over the canvas, the editor lists each image still on another site, and choosing one selects its layer. Once a page is reviewed, **Redirect the old address** in its details in Admin → Pages sends its old address to it, from when the page is published.

## Two ways to edit

**On the live page.** Signed in as an admin, you see a toolbar at the bottom of every site page. Click **Edit page**, click any heading and type. The header, page and footer each become editable and save as you go. A floating card styles the selected block. **Publish** publishes every part with unpublished changes.

**In the full editor.** From Admin → Pages, open a page to edit it full-window:

- **Left panel**: Pages, Layers (the page as a tree you can drag to reorder, double-click to rename, and right-click for more) and Insert. In Layers, a Stack's icon shows whether it runs down, across or wraps at the width on screen. The right of a row marks a layer that's hidden, links somewhere, has a motion, has a hover or pressed state, or has styles of its own at this width. Point at a row for **Hide** and **Lock** buttons. The layers inside the selected one are tinted, and **Search** above the tree finds layers by name or by their text.
- **Canvas**: Desktop, Tablet and Phone widths. Zoom with ⌘+ and ⌘-, ⌘0 to fit and ⌘1 for 100%, or hold ⌘ and scroll (or pinch) to zoom where the pointer is. Hold Space and drag, or drag with the middle button, to move around.
- **Right panel**: the selected block's settings, or the page's title, address and description when nothing is selected.
- **Right-click**: a layer on the canvas or in Layers opens its menu: copy, cut, paste, duplicate; **Copy style** and **Paste style** (⌥⌘C, ⌥⌘V), which give one layer's look to other layers (a section or a component keeps its own); select its parent or the first layer inside; move up or down; group; rename, lock, and **Hide** or **Show** (⇧⌘H); delete. Each item shows its keys, and one that doesn't apply is dimmed. A right-click on a row's name in the Style panel offers **Reset**, **Copy value** and **Paste value**.
- **Keys**: ⌘Z and ⇧⌘Z undo and redo, ⌘C, ⌘X and ⌘V copy, cut and paste layers (between pages too; text copied from anywhere else pastes as a new Text layer), ⌘D duplicates, ⌫ deletes, ⌥⌘G groups the selection into a stack and ⌥⇧⌘G ungroups it, ⇧⌘L locks a layer, F2 renames it, the arrow keys move the selection between layers (Enter goes inside, Escape to the parent), ⌥↑ and ⌥↓ move layers up and down, and ⌘S saves. ⌘K opens quick actions, where you can add a block, jump to a page or run any of these by name, and `?` lists every shortcut. On Windows and Linux use Ctrl for ⌘ and Alt for ⌥. None of them act while you're typing.
- **Selecting several layers**: Shift-click on the canvas, ⌘-click or Shift-click in Layers, or drag across the empty canvas around the page (it scrolls when you reach the edge). The right panel then shows how many are selected, with Group, Duplicate, Copy, Lock and Delete. Drag one of the selected rows in Layers to move them all together. Right-click a layer on the canvas or in Layers for the same actions.
- **Locking**: a locked layer can't be clicked, dragged or deleted on the canvas, and nothing you paste, add or drop goes inside it, so you can work around it. Select it in Layers to change or unlock it. Locking and renaming layers don't count as changes to publish.
- **On a phone**: tap a layer, then the **⋯** button in the toolbar for the same actions, Rename included.
- **Copying from another site**: layers copied in another editor paste here with their images still loading from that site, as long as they're public there.

Both editors save the draft shortly after each change, so you never need to save by hand.

## Blocks and layers

Pages are trees of small layers. A **Section** holds **Stack**s, **Row**s and **Grid**s, which hold **Heading**, **Text**, **Button**, **Image** and **Icon**. Each layer has its own styles per width: a value set for Tablet or Phone overrides Desktop and shows a reset. The style panel offers the site's spacing, colours and type scale, and accepts any custom value.

Spacing and size are controls, not typed CSS:

- **Padding** and **Margin** are one value, or four: the button at the end of the row switches to top, right, bottom and left. **Container** puts a layer's sides in the site container or its gutter.
- **Radius** is one value or each corner. **Gap** and **Opacity** have a slider beside the field.
- **Width** and **Height** have a sizing mode beside the value: Auto, Fixed, Fill, Fit or Relative. A size you haven't set shows the pixels the layer measures on the canvas.
- Any number steps with ↑ and ↓ (Shift for ten), and dragging its label sideways scrubs it.
- **Align** and **Distribute** are icons that turn with the stack's direction.
- **Border** is a colour, a width and a line (solid, dashed, dotted or double), on every side or only the sides you tick; **Shadow** is a preset or its own X, Y, blur, spread and colour.
- **Type** shows the font the text style gives the layer, with weight, decoration and case beside size and spacing. Size, line height and letter spacing each have a unit beside them (px, rem, em, %, or × for a line height that follows the font size); changing the unit keeps the number.
- Settings a layer rarely needs (max width, min height, grow, self align, position, inset, layer order) stay out of the way until they're set: add one from the **+** on Size and position.

The canvas shows what you're changing. The selected layer has its size under its outline, in real pixels whatever the zoom. Point at Padding, Margin or Gap (or edit one) and that space is shaded on the canvas with its pixels on each side or between each pair of layers.

The Insert tab opens with **Images**: your newest library images, then the template's art, as pictures. Click one to add it as an Image layer, or drag it onto the page; **Library…** adds one of your own. Right-click a picture to give it to the Image you have selected, or to copy its address.

The Insert tab also offers ready-made **Sections**: heroes, feature grids, pricing plans, FAQs, testimonials, email sign-up, gated downloads, comparisons, a booking section and more. Many arrive as plain layers you can rearrange. A few, such as the FAQ accordion, the navigation menu and forms, stay whole blocks because they have behaviour.

The header's links can open a mega menu with an intro, items and a featured card. Below tablet width they fold into a drawer.

## Change the site's styles

The site's colours, text styles, link styles and fonts are set once for every page, in the **Styles** tab of the full editor's left panel, beside Pages, Layers and Insert. They start as the site template's own. A change shows on the canvas straight away and saves to a draft of the styles: visitors see nothing until you choose **Publish styles**, which puts them on every page at once. **Discard** goes back to what visitors see. Editing a page on the live site and the page's preview links show the draft styles too, so you can share a look before it's live.

If another admin changes the styles while you have the tab open, your next change isn't saved over theirs. The tab says someone else changed them; **Reload styles** brings in their version, and you can make your change again.

- **Colours**: open one to rename it or change its hex value; **Back to the template's …** restores a template colour. The template's pastel tints fold away under **Tints**. Add your own with the + beside **Colours** and it shows by name in every colour picker. The template's colours can't be removed, and nor can one of yours while a link style uses it. Removing one that a page (draft or live), component, form or saved page template uses lists where first, with each page's address, and asks before it goes: layers that use it lose the colour.
- **Text**: the template's type presets, from **Hero title** and **Heading 1** to **Body** and **Small text**. Open one to change its font, its size on desktop, tablet and phone, weight, line height, letter spacing (in em) or case. A blank field keeps the template's value. A text style you add shows in every Text and Heading layer's **Preset** list.
- **Links**: **Text links** colours the links in written text across the site, with a colour, a colour on hover, when they're underlined (**Never**, **Always** or **On hover**) and a weight. Add more link styles, and a section can take one from **Links** under **Layout on …** in its Style panel.
- **Fonts**: pick the **Headings** and **Body** fonts, Tanker and Geist in the template. **Add Google font** searches Google's families (or type any family's name), with the weights you want, italics if you like, and **Use it for** headings or body text straight away. Its files are copied into the media library's **Fonts** folder, so visitors never load anything from Google. **Use uploaded** picks a font file from the library: WOFF2, WOFF, TrueType or OpenType. A font can't be removed while a font role or text style uses it.
- **Dark mode**: **Follow the visitor's setting** gives each colour a **Dark** value too, used when a visitor's device is set to dark. A colour without one keeps its light value, so set Page and Text first. **Light** and **Dark** switch the canvas between the two.

A site can have up to 80 colours, 40 text styles, 12 link styles and 12 fonts. Saving, publishing and discarding the styles, and each Google font added, are recorded in the audit log.

## Write long posts with the Article block

For a guide, blog post or case study, insert an **Article** (Insert → Sections → Article). You write the body in the Style panel as it will look, with headings, lists, tables, quotes, links, images and code, and it's kept as Markdown (see [Writing formatted text](/docs/writing-formatted-text)). The canvas shows it as you type, and the panel counts words, minutes to read and sections.

- The article has a kicker, a title (the page's main heading), a lead and the body.
- With two or more `##` or `###` headings, an "On this page" list sits beside the text on wide screens and folds above it on phones.
- The reading time and the contents list can each be switched off.
- With **Title and lead** off, the article carries on from the one above it, with no heading of its own: handy for the part of a guide that's for members.
- The body can hold up to 60,000 characters.

The template's `/guides/write-an-article` and `/guides/get-found` are written this way.

## Show what it's built with

The **Built with** block (Insert → Sections) is a small line, such as "Built with Overlays →", that links to that feature's page under `/features`. Pick the feature and how it lines up. Between sections it sits under the one above like a footnote; inside an overlay or a layout it's just the line. If the feature isn't live, it shows nothing.

The footer's **What's built in?** switch (also in the header's Features menu) outlines every feature running on the page, each with its name linking to its page, and a bar at the foot counts and lists them. It's off until a visitor turns it on, and it's in the address (`?spot=1`), so a link can share it. Escape or **Turn off** ends it. On a phone the outlines show without names, and the list opens as a sheet. It's one setting, the footer's: turn **What's built in?** off in the footer and neither switch shows, and `?spot=1` does nothing.

## Drafts and publishing

Every save writes the draft. **Publish** copies the draft to what visitors see; **Unpublish** takes the page down. Admin → Pages shows each page as Draft, Published or Edited (published with changes not yet live).

- A page's title and description set its browser title, meta description and share card.
- Changing a published page's address keeps the old one working with a permanent redirect. The editor says so under the Address field, and Admin → Site settings lists the redirects.
- Every save is checked on the server: only known blocks, safe links (`https://`, `mailto:`, a site path or `#`) and safe style values are accepted.
- If the page changed somewhere else while you had it open (another tab, an agent, or one of its images being [replaced everywhere](/docs/the-media-library) in the media library), your save is refused and the editor asks you to reload, so the other change isn't overwritten.

Published pages are served as finished HTML and listed in the sitemap and llms files. See [Search engines and assistants](/docs/search-engines-and-assistants).

## Folders and many pages at once

Admin → Pages groups pages into folders by address: /blog/launch and /blog/roadmap sit in a **blog** folder, which shows how many pages it holds and how many are published. Click a folder to close or open it.

- **Start a page in a folder**: open the folder's **⋯** menu and choose **New page here**. Its address starts with the folder.
- **Rename a folder** from the same menu. Everything in it moves, folders inside it too, and the page at the folder's own address (/blog) moves with them. A slash puts it inside another folder: rename blog to resources/blog.
- **Tick pages** to act on them together: **Publish**, **Unpublish**, **Move to folder** or **Delete**. Shift-click ticks every page between two; a folder's box ticks everything in it. Each page is changed on its own, so one that can't be published doesn't stop the rest, and you're told which and why.
- **Move to folder** keeps each page's own name: /pricing moved into a new folder called plans is /plans/pricing.
- **Duplicate** (in a page's details) copies its draft, settings and password into a new draft beside it, at its address with -copy on the end. Translations and tests stay with the original: a section under test keeps its original version in the copy.

Moving and renaming keep published pages working at their old addresses with permanent redirects, as changing one page's address does. The header, footer and not-found page have no address, so they stay outside folders.

## Start pages from a template

Built a page you'd like more of, such as a case study or a launch page? Save it as a template and start new pages from it.

- **Save as template**: in a page's details in Admin → Pages, or in the page's settings in the editor. Name it (the page's title is filled in) and add a description if it helps.
- A template keeps the page's draft as it is now, its custom code and its search switches. It never keeps the address, the password or the share image, and later edits to the page don't change it.
- **New page** → **Start from** lists **Blank** and your templates, each with its description and the sections it holds. Pick one, give the page a title and address, and it opens as a draft.
- **Manage templates**, in the same dialog, renames and deletes them. You can keep up to 50.

## Password-protected pages

To share a page with only some people (a board pack, a client proposal, a page before launch), select the page itself in the editor and use **Password** in its settings: **Ask for a password**, type the password you'll hand out, and confirm.

- It works at once, without publishing. Visitors see the site's header and footer around one question, "This page is private", and the page opens in place when they enter the password.
- A visitor enters it once per device and stays in for 7 days. **Change password** signs everyone out; **Remove** opens the page to everyone again.
- Admins and viewers who are signed in see the page without the password.
- Nothing of the page is sent until the password is right, and the page is kept out of search engines, the sitemap and the llms files while it asks.
- Admin → Pages marks protected pages with **Password**.

### A password for a whole folder

To protect every page in a folder at once, open the folder's **⋯** menu in Admin → Pages and choose **Ask for a password**. The folder shows a lock, and its pages are marked **Password**.

- One entry opens every page in the folder, folders inside it too, for 7 days. It doesn't open pages anywhere else, even ones with the same password.
- A page with its own password asks for that instead, and so do pages in a folder inside with its own.
- New pages in the folder ask for its password as soon as they're made. A page moved out of it stops asking, and the move dialog tells you which pages will before anything moves.
- The password goes with the last page inside the folder. If the page at the folder's own address (/blog) is left, it stops asking too; the move dialog and the delete confirmation say so first.
- A copy of a page that lands outside the folder, such as /blog's copy at /blog-copy, keeps asking for the same password.
- Renaming the folder keeps its password; visitors enter it once more at the new address.
- **Change password** and **Remove password** are in the same menu, and work at once.

## The changelog page

`/changelog` shows `CHANGELOG.md` from the root of your repository, so the file you add release notes to is the page your customers read. Each day is a `## YYYY-MM-DD` heading and each entry a `### Title · New`, `Improved` or `Fixed` heading with bullet points. Links to the changelog show a "New" marker while the latest entry is under 30 days old and the visitor hasn't seen it. The changelog also has a feed at `/changelog/rss.xml`.

To test a change to a page before you keep it, see [A/B and bandit tests](/docs/ab-and-bandit-tests).

## Agents

Any [connected agent](/docs/agents-and-the-api), signed in or not, can list the site's pages with their titles and addresses (`list_site_pages`). It lists only what visitors can open: published pages, never ones behind a password or the lessons of a course that isn't published. An admin's agent can also bring pages over from your old site as drafts (`import_page`, see "Import your old site with an agent" above). It changes pages, so it's off until an admin turns it on in **Admin → Agents**.
