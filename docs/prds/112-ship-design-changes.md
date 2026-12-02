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

(Filled in as each part ships.)
