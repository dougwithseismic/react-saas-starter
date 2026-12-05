---
title: The design workspace
summary: See every page, screen and component of your product live in one place, ask your coding agent for variants, pin notes for it to fix, and send what's changed to a reviewer before it goes live.
section: Your site
covers-screens: /admin/design, /admin/design/c/$id, /admin/design/boards/$boardId
covers-settings: ship
covers-tools: get_design_map, list_design_tasks, get_component_context, save_component_variants, update_design_task, list_annotations, reply_to_annotation, mark_annotation_fixed, get_review_bundle, write_review_brief
covers-api: Design
covers-env: DESIGN_MANIFEST
sources: apps/web/src/features/design/**, apps/server/src/modules/design/**, apps/server/src/modules/design-tasks/**, apps/server/src/modules/annotations/**, apps/server/src/modules/ship/**, packages/contracts/src/design.ts, packages/contracts/src/design-tasks.ts, packages/contracts/src/annotations.ts, packages/contracts/src/ship.ts, apps/server/src/modules/agent-tools/design-tools.ts, apps/server/src/modules/agent-tools/design-task-tools.ts, apps/server/src/modules/agent-tools/annotation-tools.ts, apps/server/src/modules/agent-tools/ship-tools.ts
---

**Admin → Design** shows your whole product in one place, drawn live: the site's pages and blocks, the app's screens and every component they're made of. You can see what exists before you change it, ask your own coding agent for variants, pin notes on what needs fixing, and send what's changed to a reviewer before it goes live. Only admins open it. The read-only demo account can look around but changes nothing.

The switch at the top picks the view: **Components**, **Pages**, **Map**, **Explore** or **Reviews**.

## See what you have

- **Components** draws every app screen, site block, UI kit component and feature component as a card on one canvas, a column per kind. Search it as you type, or filter it by kind. A card shows the name, the kind and how often it's used. Feature components are the app's own pieces that five or more of its files use, such as the card every `/email/` link's page shows, or the tabs above each **Admin → Automations** page.
- **Pages** is the same table as **Admin → Pages**, with every page drawn as a small live preview, and the app's own screens after them. **Grid** shows each page large. Click one to open its map: the live page on the left, joined to a live card for each block or component it uses. Select a card to **Edit in page editor**, open it in its component view, or **Show usage** to see every page that uses it.
- **Map** is the whole product on one canvas. Solid lines join what renders what, and dashed lines join what links to what. Zoom in and each card draws live.

The canvas works like the page editor's: ⌘ or Ctrl and the wheel zooms, dragging the background pans, and ⌘K jumps to the search. On a phone it pans and pinches inside the screen.

## Look at one component

Click a component's card to open its view (`/admin/design/c/<id>`). It draws the component alone, at 390, 768 and 1280 pixels side by side or at any width from 240 to 2560, in every state it has: default, hover, focus, disabled, loading and the rest.

- **Props** in the inspector changes what the component shows, and every frame follows at once.
- **Tokens** changes the design tokens. A site block also shows your site's colours, and **Save** puts them in your site's draft styles to publish as usual. App tokens can't be saved here: **Copy as CSS** copies the changed lines for a developer, and **Ask your agent** sends them to your agent to make the change in the code.

What you try stays in the address until **Reset**, so a shared link shows the same view. Nothing on your site changes.

## Ask your agent for variants

**Explore** asks your own coding agent, such as Claude Code, for variants of a component and draws them beside the one you have. Your site calls no AI model itself: the request waits until your agent picks it up over MCP (see [Agents and the API](/docs/agents-and-the-api)).

1. In a component's view, open the **Explore** tab.
2. Pick what you want: alternatives (3, or up to 6), polish, a match for a screenshot or a Figma frame, every state, or a new feature. Add your own words and an image if you like.
3. Choose **Ask your agent**. The task shows below the form as waiting, in progress, needing your input (with the agent's question), done or cancelled.

For a [reusable component](/docs/reusable-components), the agent's variants show as a row beside **Current**, each with a one-line reason. **Apply** makes one the component's draft, **Edit** opens it in the component editor and **Discard** throws a draft away. Nothing on the site changes until you publish the component. For a component in the code, the agent writes each variant as a file beside it, and **Apply** asks it to make that file the component on its branch.

With no agent connected, the task waits, and the panel shows what to paste into your agent and how to connect it.

## Pin notes for your agent

Choose **Annotate** in a component's view, or press `A`, then click the part you mean and write the note. It keeps the part's name, the state and the width it was pinned at, so opening it later brings that view back. The **Notes** tab lists them, with **Reply** and **Resolve**.

**Fix with agent** turns a note into a task for your agent, and **Fix all with agent** does it for the notes you tick (up to 20). The note then reads **Waiting for agent**, **In progress**, and **Ready to review** once the agent saves a variant or says it's fixed, with a link to compare. Only a person resolves a note. **Clear resolved** archives the resolved ones without deleting them.

The inbox in the admin header counts tasks waiting for an agent, notes ready to review and comments that mention you. Once a day, after 08:00 UTC, each admin with unread mentions or notes ready to review gets one email listing them.

## Review and publish what's changed

**Ship**, at the top right, counts what's changed since the last time: your site's styles, reusable components and pages whose drafts differ from what's live.

- **Submit for review…** puts the changes you tick (up to 8) on a **review board** with a title and a brief. The board (`/admin/design/boards/<id>`) shows each change before and after, side by side or as a slider, at 390, 768 or 1280 pixels, with screenshots of each.
- A reviewer chooses **Approve** or **Request changes**, which needs a comment. An approval covers that version only: once a draft on the board changes, **Update board** makes a new version that needs approving again.
- **Publish…**, on a board or from Ship's menu, publishes each change as its own editor would, with the usual history and audit entries. If one is refused, the rest still go live and the board says which one didn't.
- **Open a pull request…** hands the code your agent wrote for design tasks to the agent, which opens the pull request with its own tools and reports its address. Your site never holds a GitHub token.

**Reviews** lists the boards, newest first. Its **Publish needs an approved review** switch, off to begin with, makes Ship publish only a board whose current version is approved, and your server refuses anything else. A page's or component's own **Publish** button works as before.

## When it isn't set up

The workspace reads a map of your code, its paths and line numbers but never its source, which the server's build writes beside it. So it needs nothing set up. To read the map from somewhere else, set `DESIGN_MANIFEST` to its path on the server. Without a map, the workspace says the design manifest hasn't been built: run `pnpm design:manifest` on a development machine, or rebuild the server.

Some extras are only on a developer's own machine: which files changed since `main`, **Open in editor**, the component's source, and comparing a component with `main`'s after running `pnpm design:main`.

## Agents

Your agent works on design through these tools, as the admin whose key it uses:

- read the design map: every screen, block and component, with where each is used (`get_design_map`);
- list the tasks you asked for (`list_design_tasks`), read everything about a task's component, including your screenshots and reference images (`get_component_context`), save what it made (`save_component_variants`) and say how the task is going (`update_design_task`);
- read the notes you pinned (`list_annotations`), reply to one (`reply_to_annotation`) and mark one fixed for you to review (`mark_annotation_fixed`). It can't resolve or delete a note;
- read a review board or a pull request task, with its screenshots and a ready-made description (`get_review_bundle`), and write a board's brief (`write_review_brief`), which makes a new version to approve.
