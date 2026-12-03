# PRD 112: Ship — send design changes for review, publish them, or hand them over as a pull request

## Goal

The last step of the design workspace batch (PRDs 107–112). Once variants are chosen and notes
fixed, the changes need to go somewhere:
- to a reviewer, with before-and-afters and a short brief;
- to the live site, for content;
- to a pull request, for code.

**Ship** is one button for all three. It sits top right in Admin → Design, as in the user's Hexby
screenshot.

## Market gaps this aims at

- Hexby's Ship menu can **Submit for design review**. That creates a review board with an
  agent-written brief, before-and-after screens and change notes. Reviewers comment, request
  changes or approve, and an approval covers only the version sent.
- Its other option, **Hand off to developers**, opens a GitHub pull request with screenshots and
  the review link (teardown in `docs/MARKET.md`).
- The starter's content already ships without a deploy, through publish, versions and scheduled
  publishing (PRD 81). Code ships through the buyer's own repo and CI. Ship ties both to one
  review.

## Locked decisions

### What can be shipped

- A **change set** is what Ship takes. It holds the applied variants, the token and style changes,
  and the page edits made since the last ship, grouped by kind:
  - **content:** site-block variants, site styles and pages;
  - **code:** code variants and app tokens. Code changes exist only in the agent's working branch.

### Submit for review

- Ship → **Submit for review** creates a **review board**:
  - one compare per change (PRD 110), with stored screenshots at the three widths;
  - a brief, written by the agent through `write_review_brief` when one is connected, or by hand;
  - the notes it resolves (PRD 111).
- Reviewers, meaning admins, editors and anyone with a signed preview link (PRD 81), can comment
  with pins (PRD 111), **Request changes**, or **Approve**.
- An approval covers that version of the board only. Any later change marks it **Changed since
  approval**.

### Publish (content)

- Ship → **Publish** sends the content part of the change set through the existing publish flow:
  versions, scheduling and the audit log.
- It can require an approved review first. That's a site setting, off by default.

### Hand to your agent (code)

- The starter never holds GitHub credentials, and the browser never writes code.
- Ship → **Open a pull request** creates a ship task for the connected agent. The agent:
  - calls `get_review_bundle`, which returns the brief, the screenshots, the board link and the
    resolved notes;
  - commits on its branch and opens the pull request itself (for example with `gh`);
  - reports the PR's URL back through `update_design_task`.
- The board then shows the PR link. The buyer's own CI and merge rules apply as usual.
- In production there's no repo. The option says the task is queued for the agent to pick up
  locally.

### Agent tools

- `write_review_brief` (admin; a write, so off until turned on).
- `get_review_bundle` (admin, read-only).
- `update_design_task` (from PRD 109) gains a `pr_url` field.

## Acceptance criteria

- WHEN an admin submits a change set for review THEN the board SHALL show one compare per change,
  with screenshots at 390, 768 and 1280 px, the brief, and the resolved notes.
- WHEN a reviewer approves and a change is then made THEN the board SHALL show **Changed since
  approval**, and the approval SHALL NOT carry over.
- WHEN "require approval to publish" is on and the board isn't approved THEN Publish SHALL be
  refused on the server.
- WHEN an admin chooses Open a pull request THEN a ship task SHALL reach the agent, and
  `get_review_bundle` SHALL return the brief, screenshots, board link and notes. No GitHub token
  SHALL be stored or requested by the starter.
- WHEN the agent reports a PR URL THEN the board SHALL show it.

## Parts

- **Part A:**
  - change sets;
  - review boards with stored screenshots, brief, notes, approve and request changes;
  - Publish for content;
  - docs and the changelog.
- **Part B:**
  - Open a pull request through the agent;
  - `get_review_bundle`;
  - the PR link on the board;
  - the "require approval to publish" setting.

Part A needs PRD 110 part A and PRD 111 part A.

## Implementation Notes

### Part A (2026-12-03)

Where things live:

- **Contracts**: `packages/contracts/src/ship.ts` (the change, the board, `reviewBoardState`,
  limits, shot file names, `shipFrames`, the request bodies); `compare.ts` adds a component's
  `live` side (its published main), which compare's service reads; `audit.ts` the actions.
- **Database**: `review_boards` and `review_board_decisions`. Migration `0100_review-boards`
  (generated with drizzle-kit; new tables only).
- **Server**: `modules/ship/` (`service.ts`, `routes.ts`), mounted in `routes/index.ts`, with the
  shot upload's own body limit in `app.ts`. Publish calls `components.publish`, the site styles'
  `publish` and `pages.publish`.
- **Web**: `apps/web/src/features/design/ship/` (`ship-menu.tsx`, `board-page.tsx`,
  `sides.tsx`, `capture.ts`, `shot-taker.tsx`, `reviews-view.tsx`, `queries.ts`, `search.ts`,
  `state.ts`); the Ship button in `design/shell.tsx`; Design → Reviews; the board at
  `/admin/design/boards/$boardId`; `compare/frame.tsx`'s `still` mode and `capture` answer.

Decisions:

- The change set is worked out from the data on every read: components and pages with
  unpublished changes, the site's styles when their draft differs, design tasks with files and
  notes resolved since the last ship. The last ship is the newest published board, so nothing
  else stores "shipped".
- Each change on a board keeps a fingerprint, a hash of what publishing its draft would put live.
  The server compares it with the draft today on every read, so "Changed since approval" and
  "Changed since this version" are never stored, and an approval is refused while anything has
  moved. Every decision names its version, and a new version (other changes, a new title or
  brief, or the drafts as they are now) needs its own approval.
- Screenshots are taken in the admin's browser, in compare's frame, at 1280, 768 and 390 px, then
  checked, re-encoded as WebP and kept privately under `design/` by the same code as Explore's
  images. The frame's `still` mode reports reduced motion and stops animations, so reveals and
  counters show settled instead of half way through. A new version keeps the screenshots of
  changes whose fingerprint didn't change. Until a side has a screenshot, it's drawn live.
- Publish is a list of each part's own publish, components first so the pages that show them go
  live with their new look. A component goes live with the draft variants the pages publishing
  with it show, as the editor's Publish sends them with a page. A change already live is
  skipped, and one that fails is listed while the rest go live. A publish without a review is
  kept as a board (`review` false), so the last ship moves on and history shows it.
- A board's publish names the version the publisher looked at, and one Ship publish runs at a
  time (an advisory lock), so a board is never published twice. Update board drops a change
  deleted or published elsewhere instead of refusing the whole board.
- The board reuses compare's frame for both sides, and each side opens that change's compare,
  or its editor when nothing of it is live yet.
- Reviewers are admins. The demo viewer reads Ship through PRD 114's `maskedJson` in
  `routes.ts`, as notes and design tasks are read: the board's and the list's `createdBy`, each
  decision's `by` and `comment`, `published.by`, each note's `text` (on a board and in the change
  set), and the files' notes of a code change made from a note (`fix`). The title and brief show
  as written: they're design content, not a person's details. The demo-privacy sweep seeds a
  board a real person submitted and decided on.
- Code changes are listed (the task, its files and branch) but Publish never sends them. They
  stay in the agent's branch for part B's pull request.

Open items:

- Part B: done (see below).
- Reviewers through a signed preview link (PRD 81), and an editor role, aren't in yet: reviewers
  are admins only. Pinned comments on a board's compares aren't either; notes stay on components
  (PRD 111).
- Translations and app tokens aren't in the change set. The site's styles have no page of their
  own, so they're drawn on the home page, or on another published page whose draft hasn't
  changed, so only the styles differ.
- Publishing a board whose draft moved after its version sends the draft as it is now. The
  dialog warns, the published result lists what went live, and the audit entry names what moved.
- Draft forms on a page aren't in the change set or sent with it. As with the editor's Publish
  when none are ticked, they need their own publish.

### Part B (2026-12-03)

Where things live:

- **Contracts**: `design-tasks.ts` adds the `ship` preset ("Open a pull request"), a task's
  `board` and `prUrl`, `pullRequestUrlSchema` (https only, one address) on `update_design_task`,
  and the ship task's prompt (`shipPrompt`). `ship.ts` adds a board's `pullRequest`, the Open a
  pull request body and Ship's settings. `audit.ts` adds `design_task.pull_request_requested`
  and `ship.settings_updated`.
- **Database**: `design_tasks.board_id` (to `review_boards`, set null on delete, indexed with
  `created_at`) and `pr_url`; `site_settings.ship_requires_approval`, false by default. One
  migration, numbered at merge (`0108_ship-pull-requests` on the branch).
- **Server**: `design-tasks/service.ts`'s `ship()` makes the task; `ship/service.ts` adds
  `openPullRequest`, `settings`, `saveSettings`, a board's `pullRequest` and the approval check
  in Publish; `ship/routes.ts` adds `GET`/`PUT /api/admin/design/ship/settings` and
  `POST /api/admin/design/ship/pull-request`. `agent-tools/ship-tools.ts` has
  `get_review_bundle` and `write_review_brief`.
- **Web**: `ship/pull-request.tsx` (the dialog, the status on a board, `PullRequestLink`); the
  menu's Open a pull request and its hints in `ship-menu.tsx`; the board's Code changes section
  in `board-page.tsx`; the setting in `reviews-view.tsx`; the link on Explore's task card.

Decisions:

- **A pull request is a design task.** Open a pull request makes a `ship` task, so it reaches
  the agent the way every design task does (`list_design_tasks`, the prompt, Explore's list) and
  the agent reports through `update_design_task` with `prUrl`. The site never holds or asks for
  a GitHub token: the agent commits, pushes and opens the pull request with its own tools.
- **Only code goes in a pull request.** It's refused (409) for a board with no code changes, or
  from the menu when there are none since the last ship: content goes live through Publish.
- **One open task per board.** Asking again while one is open returns it (`created: false`), under
  the same advisory lock that counts the open queue; once it's done or cancelled, asking again
  makes a new one. A board shows its newest; while it's open the board asks again for that task
  alone every 4 s and reloads once it moves, so the link shows when the agent reports it.
- **The bundle** is the board (brief, state, link, each change with its open and compare links
  and screenshot URLs), the code changes with their files, the notes resolved, and a title and
  markdown description for the pull request. Over MCP the 1280 px before and after come inline,
  up to 4 MB in all; every width is an admin-only URL. A task without a board bundles the code
  and notes since the last ship.
- **`write_review_brief`** is a board's own update (a new version, which needs approving again),
  refused once the board is published or has moved past the version the agent sends. It's a
  writer, so it's off until an admin turns it on, and it's audited as `review_board.updated`.
- **"Publish needs an approved review"** is a site setting, off by default, in Design → Reviews.
  Publish reads it inside its advisory lock, past the 10 s settings cache, so turning it on while
  a publish waits still counts. With it on, a publish without a board is refused, and a board's
  is refused unless its state is `approved`: this version approved and no draft moved since. The
  web turns Publish off and says why, but the server is what refuses.
- **The demo viewer** sees that a board has a pull request and its status, not its address, the
  admin's note for the agent or the agent's note (`privacy.drop` and `privacy.text`, on the board
  and on the task in Explore). The audit records that an address came (`prUrl: true`), not the
  address.

Open items:

- The setting gates Ship's Publish only. Each editor's own Publish (a page's, a component's, the
  site styles') is unchanged; the setting says so.
- The agent reports the address once: a task closed without one shows "No pull request reported",
  and Ask again makes a new task. Whether the pull request was merged isn't tracked.

**In production (2026-12-03).** Live in #187 (181040bc) with 188, 189 and 192 in one deploy.
Migration `0108_ship-pull-requests` is applied (109 in all): `design_tasks.board_id` and `pr_url`,
and `site_settings.ship_requires_approval`, which is off. `/api/admin/design/ship/settings`
returns 401 signed out. No template point.
