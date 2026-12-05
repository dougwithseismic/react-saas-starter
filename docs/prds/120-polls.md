# PRD 120: Polls in posts and emails

## Goal

The user's call (2026-12-04):

> what other features are we possibly missing on the newsletter and community front- did we ever get
> events etc? Start up those subsections with autopilot to start delivery on some of the key
> things that we're missing there. Especially when we've got our competitor pages, we should
> start working on how we make our core product better

Skool, Circle, beehiiv and Substack let creators ask their audience a quick question. We can't.

## Locked decisions

- One poll block for community posts and newsletter posts, single or multiple choice, with an
  optional closing time and results shown after voting (or only to admins).
- In a newsletter email each answer is a one-click link with a signed per-subscriber token (like
  unsubscribe), so readers vote without signing in; one vote per subscriber.
- Votes are counted on the server; the read-only demo account sees totals only.

## Acceptance criteria

1. WHEN a member votes in a community post's poll THE SYSTEM SHALL record one vote (changeable
   until it closes) and show the results.
2. WHEN a subscriber clicks an answer in an email THE SYSTEM SHALL record their vote and open the
   post's results page.
3. WHEN an admin opens a poll's results THE SYSTEM SHALL show counts per answer and, for
   community polls, who voted for what unless the poll is anonymous.
4. Agents can add a poll to a draft and read results through agent tools.

## Parts

- **Part A**: polls in community posts and newsletter posts, one-click email voting, results.
- **Part B: polls on show** (2026-12-05, as events got in PRD 102 part E after the user's "If events
  are live, then we need a page and demo usage on the starter"): polls on `/features/community` and
  `/features/newsletter` through a template point, a sample poll in the sample community and on the
  newsletter's first issue, added to existing installs by the site patch, and the docs.

## Tasks

- Read PRD 100 (newsletter tokens, blocks), PRD 102 A (posts) and PRD 97 (the rich text editor).

## Implementation Notes

### Part A (2026-12-04)

Where things live:

- **Contracts**: `packages/contracts/src/polls.ts` (the poll and its input, limits, `settlePoll`,
  `pollEditLosses`, `pollSettingsOf`, the reader's view, the team's tally, the email vote's
  shapes, `pollClosingText`); the poll on community posts and drafts (`community.ts`), on
  newsletter posts and their public shape (`newsletter.ts`, `newsletter-site.ts`), and the
  email's `%%VOTE_<n>%%` slots (`newsletter-email.ts`).
- **Database**: a jsonb `poll` column on `community_posts`, `community_drafts` and
  `newsletter_posts`, and `poll_votes` (poll, answer, voter, user or subscriber, site or email).
  Migration `0130_polls`, generated with drizzle-kit (renumbered from 0125 after PRDs 124, 122,
  118 A, 121 A and 118 B landed).
- **Server**: `modules/polls/service.ts` (counts, votes, edits, tallies, the subscriber's voter);
  the community's poll routes and `pollReaderOf` in `community/`; `newsletter/polls.ts` (the
  page's vote and the email's), the vote links in `sending.ts`, the poll in results; the agent
  tools' `poll` fields and `community_poll_results`.
- **Web**: `features/polls/` (the card, the editors' helpers, the styles), `community/poll.tsx`,
  `newsletter/poll.tsx`, `newsletter/poll-email.tsx` (`/email/poll`) and
  `newsletter/admin/poll-fields.tsx`; the poll section of the newsletter's Results.

Decisions:

- One poll per post, kept on the post's row: a poll has no life of its own, and a post's reads
  already decide who sees it. Votes are rows, so counts are always counted, never stored.
- A voter is `u:<user id>` or `s:<subscriber id>`. A subscriber whose address belongs to a
  verified account votes as that member, so the email and the page share one vote, as the PRD's
  "one vote per subscriber" asks.
- An email's answer links open a page that sends the vote with a `POST`, so the link scanners
  that fetch every link never vote. A click from a scanner's user agent, or within 10 seconds of
  sending (the rule clicks already use), shows the poll without counting. Vote links aren't
  tracked as clicks, so a poll doesn't swell "Clicks by link".
- The poll sits at the end of what each reader gets, the same on the page, in the editor and in
  both copies of the email: after the free part (before a sealed paywall) or after the paid one.
- Community polls can't be edited once posted (members vote on what they read), but can be
  closed early by their author or a moderator. Newsletter polls can be edited, because the
  creator may need to fix a typo after sending: an answer sent back with its id keeps its votes,
  and the editor says what an edit deletes before it's saved.
- The read-only demo sees totals only: the team's counts whatever the poll says, never who
  voted, and it can't vote. In newsletter polls no one sees who voted for what.
- Two votes by one voter at once are serialised with a transaction-level advisory lock, so a
  double click never leaves two answers in a one-answer poll.

### Part A in production (2026-12-05)

- Merged as 67f7536d (#230); server and web deployed 02:41Z. Production has 131 migrations, the
  `poll_votes` table (empty) and a `poll` column on `community_posts`, `community_drafts` and
  `newsletter_posts`.
- Signed out, voting answers 401 on both kinds of post ("Sign in to vote." on a newsletter post),
  community results answer 401, and `/email/poll` loads. No template pages changed; the site
  patch dry run found 115 pages up to date.
- Renumbered at merge from 0125 to 0130 (same SQL), after PRDs 124, 122, 118 A, 121 A and 118 B.
  The rebase onto chat spaces refuses a poll on a chat message (400 "A chat message can't have a
  poll"), keeps chat messages from becoming questions, and sends `poll: null` from the chat
  composer.
- Open: no sample poll on the starter yet. Vote bodies are checked before sign-in, so a malformed
  vote signed out is a 400 rather than a 401.

### Part B (2026-12-05)

- **The feature pages** (template point 68, numbered at merge): `feature-catalogue.ts` names
  polls on `/features/community` (the replies point and the "Let members talk" step) and on
  `/features/newsletter` (a point of its own, "A poll at the end of a post, answered with one
  click from the email or on its page", and the "Write a post" step). Each keeps four points,
  so the newsletter's unsubscribe and sending points are one. The site patch replaces the three
  pages where a site hasn't edited them (`features` shows the points too).
- **The sample polls** (`packages/contracts/src/site-template/polls.ts`, `templatePolls`): a
  post in the sample Announcements space, "Vote on the next live lesson" (a fixed UUID, after
  the past live lesson the sample events have), and a poll at the end of the newsletter's first
  issue, "Which part of the starter should the next issue take apart?". Four answers each, one
  each, results after a vote, never closing, and nobody made up to vote.
- **Adding them** (`apps/server/src/modules/polls/samples.ts`): two independent adds, each once
  under its own advisory lock and audit action (`community.poll_sample_added`,
  `newsletter.poll_sample_added`), so a site with no admin still gets the issue's poll and gets
  the post once it has one. The post goes only to a community with no polls, with the sample
  Announcements space, by the oldest admin who isn't banned; the issue's poll only to a first
  issue that's there, published, without a poll and never edited (`updated_at` still
  `created_at`); adding it sets `updated_at` to the patch's time, so an editor left open on the
  issue gets a conflict rather than saving over the poll. The site patch runs them in its community
  step (after the events) and newsletter step (after the issue); a dry run counts the spaces or
  issue it's adding in the same run. `--skip poll-samples` leaves both out. `site:reset` adds
  them too. The issue's body is unchanged, so existing sites match the template's.
- **The demo**: the post is in `templatePosts` (`community/privacy.ts`), so the read-only demo
  reads its words and answers in full, with its author masked.
- Not added to `demos-stage.ts`, so the community clip's recordings stay as they are.
- Tests: `apps/server/tests/integration/poll-samples.test.ts`.

### Part B in production (2026-12-05)

- Merged as 94aeb4fb (#236); server and web deployed 05:58Z. No migration.
- Template point 69 replaced `/features`, `/features/newsletter` and `/features/community`; a
  second dry run found 115 pages up to date (`/store/product` left alone for its unpublished
  changes). The community page now says members vote in polls, the newsletter page lists a poll
  at the end of a post.
- The patch posted the sample poll in Announcements as post `94c56e56-…`, by the site's first
  admin, with 4 answers and 0 votes; `community.poll_sample_added` is in the audit log once, and
  a second dry run says it was added before.
- The newsletter's poll wasn't added: production's newsletter had posts before the template's
  first issue existed, so that issue isn't there. New sites get both.
- With parts A and B live, the PRD is done.
