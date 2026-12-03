---
title: Community
summary: The members' community at /community (an address Site settings can change), in the site's look. Spaces of discussion, announcements or a course's students, readable by plan, feature or enrolment. Posts with replies one level deep, quotes, @mentions, answers, reactions, unread markers and search. Version history, and soft delete a moderator can undo for 30 days. The header's bell. Moderators per space or for all, checked on the server and audited. Admin → Community for spaces, groups and moderators. Sample spaces and a welcome post for a community with none. Part A2 - notification settings, mention and reply emails, the digest, reports with escalation, slow mode, first posts held, mutes, bans, agent drafts and tools, Analytics → Community and live updates.
area: Product
order: 45
---

## What it does

The community is where members talk to each other and to the team, on the site's own domain,
with the site's members, plans and courses. Part A1 of PRD 102 is the talking; part A2 adds
emails, the digest, reports, muting, slow mode, holds and bans. Events come in part B, levels and
the member directory in part C, and the installable app in part D.

Members get, at `/community`:

- **the home feed**: recent posts from every space they can read, newest activity first, with
  "N new posts since your last visit" and a New badge on each;
- **the spaces** beside it (a drawer on phones). A space they can't read still shows, locked,
  and opening it says what unlocks it ("For Pro members…", "For students of Launch it. Start
  the course to join in."). Its posts are never sent to them;
- **a space** at `/community/<space>`, with its pinned posts first;
- **a thread** at `/community/<space>/<post id>`. A post has a title (optional in discussion
  spaces), a body in the formatted text editor (PRD 97) with images, and an optional link
  preview. Replies are one level deep, and a reply can quote another. A post can be marked as
  a question, and its author or a moderator marks one reply as the answer;
- **@mentions**: the Mention button, or `@` in the editor's link box, finds people who can read
  the space. A mention shows the member's current name, never the text typed. A link written to
  look like a mention of someone the post didn't mention shows as plain text. A member's
  mentions notify at most 40 people in 10 minutes, and nobody hears about the same member more
  than once a minute;
- **reactions** from a fixed set (👍 ❤️ 🎉 💡 😂), with real counts and who reacted;
- **profiles** (PRD 101, part A2): an author with a profile shows with its name, and with its
  photo and a link to their page at `/members/<handle>` when their profile allows it (see
  [Members' home](members-home#profiles)). Mentions, the mention picker and the reactions list
  still show account names;
- **unread markers** on each post and a count on each space, cleared when the thread is opened;
- **search** over the posts and replies in the spaces they can read (`?q=` in the address);
- **edits**: free for 15 minutes, then the post or reply says "edited". Every earlier version is
  kept, and the author and moderators can read them under Earlier versions;
- **the bell** in the site header: replies to them, mentions, and reactions to their posts
  (grouped: "Ana and 4 others reacted to your post"), new posts in spaces they follow, and what
  a moderator did with a post they reported or wrote ("A moderator checked your report and left
  the post up"). It's read every minute and whenever the tab comes back. Opening one marks it
  read. Its foot links to Notifications;
- **live updates** (part A2): an open thread is read again every 15 seconds, so new replies
  appear, and the feed checks every 30 seconds (and when the tab comes back) and shows a
  **New activity** button rather than moving what's being read;
- **Notifications** at `/community/settings` (the gear in the toolbar, part A2): the digest
  (every day, every week or never), mention emails, reply emails, and for each space they can
  read what they hear in the bell and by email, apart: new posts, replies and mentions; only
  replies and mentions (the default); or nothing. "Nothing" in a space also stops its mention
  and reply emails. Each change saves at once. Members' home's Email section has the digest
  choice too, with a link here;
- **Report** on someone else's post or reply (part A2), with a reason (spam or a scam,
  harassment or hate, off topic, something else) and an optional note. A second report of the
  same post by the same member is taken as already done. Moderators don't get the button.

Nobody signed out reads anything: the community asks them to sign in or create an account. The
read-only demo account can read but can't post, reply, react or mark anything read. It reads
real members by their initials, without avatars or a link to their profile's page, and what they wrote, its picture and its
link preview hidden (`community/privacy.ts`, PRD 114). A real reply on a template post is
still hidden, and its search matches a reply by the reply's own id and author.

**Moderators** are members an admin names in Admin → Community, for one space or for all of
them. Admins moderate every space. In the spaces they moderate they can hide and show again,
delete and restore (for 30 days), pin, close to replies and move posts. They see hidden and
deleted posts, marked, where members don't. A moderator of one space who tries any of this in
another is refused, and the refusal is in the audit log. In a space they can't read, they're
told the post isn't there, as anyone is, and that's in the audit log too.

Members' home (PRD 101) links to the community, at its current address, once the member can
read one of its spaces. The two can't overlap: members' home refuses an address at or under the
community's base, and the community refuses a base at or above members' home.

**Moderation, part A2.** Moderators and admins get a **Moderation** link in the toolbar, with
how many items wait, opening `/community/moderation`:

- **reports**, grouped per post: how many, the reasons with counts, up to five notes and when
  the first came, never who reported it. **Leave it up** dismisses them, **Hide** or **Delete**
  acts on the post; either way every open report on it closes, and each reporter hears the
  outcome in the bell, never from whom. A report nobody acts on is **Sent to admins** after the
  community's limit (`escalateHours`, 24 to start with, 1 to 168), by email too; in a space with
  no moderator of its own it goes to admins at once;
- **held posts**: with **Hold new members' first post** on, a member's first post or reply
  waits (`held_at`) until a moderator approves or declines it. Only its author (marked "Waiting
  for approval") and the moderators see it, and nobody is notified until it's approved.
  Moderators and admins are never held;
- **Mute**: a moderator mutes a member in a space they moderate, or everywhere if they moderate
  every space, for 1, 3, 7 or 30 days or until unmuted, with a reason only moderators see. A
  muted member still reads, but can't post, reply or react there, and the composer says until
  when. Admins and the space's moderators can't be muted. The queue lists the mutes, each with
  Unmute. A mute everywhere also stops comments on lessons and posts (PRD 101 part B), and
  Admin → Comments' Mute writes the same mute, so one place says who can't write;
- **Ban** (admins only, from the queue or Admin → Community → Banned by email): every space
  closes to them and they read "You can't take part in this community". It removes their
  moderator roles. Their account, plan and courses stay. Admins can't be banned.

**Slow mode** is per space (Off, 10 or 30 seconds, 1, 5 or 15 minutes, or an hour): a member
waits that long between posts and replies there, and a refusal (429) says how long is left.
Moderators and admins aren't slowed. The composer says when it's on.

**Admins**, in Admin → Community (`/admin/community`):

- make **spaces**: a name, an address, an emoji, a description, a type and who can read it:
  - types: **discussion** (anyone who can read it posts), **announcements** (only admins and
    moderators post; members reply) and **course** (for a course's students);
  - who reads it: everyone signed in, any paid plan, some plans, or a feature (the paywall's
    rules, PRD 94), or the students of a course. "Free with your email" isn't offered: everyone
    here is signed in;
- put spaces in **groups**, and order both;
- add and remove **moderators** by email, for a space or all spaces;
- set each space's **slow mode** (part A2);
- in **Moderation** (part A2): what's waiting, a link to the queue, how many hours before a
  report goes to admins, and Hold new members' first post;
- publish or discard **Drafts from agents** (part A2): posts an agent drafted with
  `draft_community_post`, published as the admin's own post (`#drafts` on the page);
- **Banned** (part A2): who's banned, Unban, and ban by email with a reason;
- add the community's page from the template if it's missing.

**Analytics → Community** (`/admin/analytics?view=community`, part A2): active members
(posted, replied or reacted), posts and replies this week and for each of the last 12 weeks, how
many members who joined one to eight weeks ago took part in their first week, and, over the last
90 days, paying organisations whose members took part beside quiet ones: how many, how many
cancelled and what they paid. Hidden, deleted and held posts don't count.

Admin → Site settings → Community (`/admin/site/community`) changes the address, to one or
two parts the app doesn't use (`/club` or `/talk/members`). It's refused while a page has that
address or one under it, and once it's moved Admin → Pages refuses a page there or under it.

**Sample spaces.** A new site's community isn't empty. The site patch, `site:reset` and demo
staging add three spaces to a community that has none: Announcements (only admins and
moderators post), Introductions and Questions, all for everyone signed in. Announcements has a
pinned welcome post, and the other two a starter thread each, posted by the site's first admin,
who can edit them as their own. Nothing else is made up: no replies, reactions or members. They
come once. A community with spaces, or where an admin has added or deleted one, never gets them,
and spaces an owner removes don't come back. With no admin yet, the spaces come without the
posts. Like any space, one holding a post can't be deleted: move the post first, or lock the
space to admins.

The community's page is a system page designed in the editor, like the newsletter's: the
Community block with its heading and intro. The pages list badges it Community, and it can't be
deleted. Its feed is never invented: the editor's canvas says what members see, and an empty
space says so plainly.

## How it works

**The page.** `GET /api/pages?path=/community/...` asks the community hook in
`pages/routes.ts` (after members' home, the store, courses and the newsletter). For any address
under the community's base it answers with the `community/home` system page and
`community: { path, at }`, where `at` is the home, a space or a post (`communityAddress`). The
hook is asked even for an address a page could have, because the base can be moved to one. Site
settings refuses a base a page already has, and `checkCommunityBase` in `pages/service.ts`
refuses to make, rename, move or duplicate a page to the base or under it (409, "/talk is the
community's address…"), so no page is ever hidden behind it. `/community` itself is reserved
like the app's other addresses. Members' home is asked first, so if it's given an address under
the base it answers there. The page carries no posts: the block reads them in the browser with
the member's own session, so nothing private is ever in the server's HTML or cache, and the
server render shows the frame only. Community pages are `noindex`.

**Who reads a space.** `service.ts` builds a scope from the session: the member's plans (their
organisation's subscription), their course enrolments (`viewerOf` from courses) and whether
they're staff, plus the spaces they moderate. `spaceOpens` in the contracts decides:

- staff and the space's moderators always;
- nobody signed out;
- a course space: an enrolment in a course that still opens for them (a lapsed plan closes it
  again);
- otherwise the paywall's `passes`. A rule this build can't read opens for no one else.

Every read goes through it: the feeds, a thread, search, reactions, history, the members picker
and the bell. A post in a space the member can't read is a 404 (403 with what unlocks it for a
space's own feed), so its existence doesn't leak. A reply is judged by its thread's space, never
by its own row's `space_id`: opening, reacting, searching and moderating all look at the thread. The bell checks again when it's read, so a
notification from a space that has since closed for them disappears.

**Posts and replies** are one table, `community_posts`: a reply has `parent_id`, and `quote_id`
when it quotes a reply in the same thread. A reply to a reply is refused. A reply locks its
thread's row (`FOR UPDATE`) and takes the thread's space as it is then; a move locks the post
before it moves the post and its replies. So a reply sent while its thread moves lands where the
thread went.

Bodies are checked like other Markdown (`communityBodyProblem`): links to the site, https,
mailto or tel, and images from the media library or https. Quotes and lists nest 10 deep at
most (`communityLimits.nesting`), and a body holds at most 1,000 formatting marks (`*`, `_` and
`~` outside code blocks, `communityLimits.marks`). Thousands of levels overflow the Markdown
parser's stack, and emphasis takes time that grows with the square of its marks. So the check
scans each line's quote and list markers before it parses anything, never throws (a stack
overflow while parsing is a refusal too), and answers 400. In the browser a body past those
limits (saved before them) isn't parsed at all: the same line scan (`communityBodyUnsafe`) says
"This post can't be shown." in its place, and every other body renders inside an error boundary
that says the same if it still can't be drawn. Either way the rest of the thread works. Images
upload to the media library's Community folder.
A link preview is read once when the post is saved (`link-preview.ts`), through the webhooks'
address guard: public https addresses only, no redirects, no cookies, at most 256 KB within
4 seconds. No image is taken from the page, and when anything fails the preview is the site's
name.

**Edits and history.** Every edit keeps the text it replaces in `community_post_versions`; one
more than 15 minutes after posting also sets `edited_at`. The edit reads the row with
`SELECT … FOR UPDATE` in its transaction and saves the version from that, so two edits at once
each keep the text the other replaced. Only the author edits.

**Removal.** Hiding sets `hidden_at`; deleting sets `deleted_at`. Members stop seeing it
everywhere (feeds, search, the thread, the bell, counts), and a deleted post takes its replies
with it. A moderator restores a deleted post or reply within 30 days; after that, restoring is
refused (410) and it leaves the moderators' view too: opening it by its id is a 404 for them as
for everyone. Authors can delete their own; that isn't moderation and isn't audited.

**Mentions** are links to `#member-<id>` (`mentionMarkdown`). Saving a post, reply or edit
records each person mentioned in `community_mentions`, once per post, and only if they can read
the space. Each new row notifies them once, so an edit never notifies twice. A reply notifies the
post's author, and the author of the reply it quotes, unless the reply mentions them (that's
its own notification) or they wrote it.

Two limits keep mentions from becoming spam. A member's mentions notify at most 40 people per
10 minutes (`communityLimits.mentionNotices`, `communityMentionWindowMs`), counted from their
mention notifications. A post, reply or edit that would go over is refused (429) before anything
is saved; a mention the post already had doesn't count again. And nobody is told about the same
member's replies or mentions more than once a minute (`communityNoticeGapMs`): the mention is
kept, the notification skipped. A thread's `names` holds only the people its posts recorded, and
the browser shows a `#member-` link to anyone else as plain text, so a link can't pass itself
off as a mention.

**Reactions** are one row per member, post and emoji (`community_reactions`), so a second
reaction with the same emoji changes nothing. Counts are counted, not stored. Reactions to a post
group into one notification for its author (`group_key`), with the latest names first.

**Unread and visits.** `community_reads` holds when each member last opened each thread; a post
is unread when its last activity is later (or, never opened, later than their first visit).
`community_visits` holds each member's visit: one starts after 30 minutes away, and "new since
your last visit" counts posts by others since the visit before.

**Notifications** (`community_notifications`) have `kind` (reply, mention, reaction, and in
part A2 post and outcome), `actors`, a `group_key` for grouping, `detail` (an outcome's:
approved, declined, hidden, deleted, report acted or dismissed), `read_at` and `emailed_at`. A
new post notifies everyone whose level for its space is "all" in the app or by email; the bell
shows only what their app level for the space lets through (`bellRows`: nothing but outcomes
from a space set to "none", new posts only from one set to "all"), so a member who wants new
posts by email only gets the email and no bell row. An outcome never names the moderator.

**Emails** (part A2, `mail.ts`). The server's ticker runs `createCommunityMail(...).run()` every
minute. Everything goes through the newsletter's sending (PRD 100): its transport, its block (no
provider, records not passing, sending paused) and its suppression list
(`newsletter_suppressions`; that's the only list it reads). While sending is blocked nothing is
claimed, and an instant email older than two days is let go, so a site without a provider builds
up no backlog. Each run:

1. **instant emails**: unread mention, reply and new-post notifications not yet looked at
   (`emailed_at` null), for people whose settings ask for one and who can still read the space.
   Each is claimed in `community_emails` on a unique `(user_id, key)` before it's sent, and
   `emailed_at` is set, so two servers never send one twice; a send the provider was too busy
   for gives its claim back and the next tick tries again with the same idempotency key;
2. **digests** after 08:00 UTC, daily each day and weekly on Mondays, within a day of when they
   were due: up to 200 a run. The digest is the five most active posts since the period began
   in spaces the member can read, not their own (`topPosts`: replies and reactions since then,
   then newness). It goes to members who have opened the community at least once (they have a
   `community_visits` row). It's skipped, and the period settled, when they've visited since it
   began or when there's nothing to show;
3. **report alerts**: open reports past the limit get `escalated_at`, and each such post emails
   every admin once per round of reports (`report-post:<post>:<the round's first report>`), so a
   post reported again after its reports were settled alerts again; an admin whose send is
   retried still gets it. With a link to the queue;
4. **comment emails** (PRD 101 part B): a reply to someone's comment on a lesson or post (their
   reply emails, this setting shared) and a comment on a lesson someone teaches or a post they
   wrote (`community_member_settings.comment_emails`), read from the comments service's queue
   (`comments.unmailed`), never to whoever wrote it and only to someone who can still read it,
   claimed as `comment:<id>:<reply|comment>` like the instant emails. Their one-click topic is
   `reply` or `comments`.

Every email carries `List-Unsubscribe` with a one-click POST
(`/api/community/email/unsubscribe/one-click`) and a "turn these off" link to
`/email/community?token=…`, a page in the site's look that turns that topic off on arrival with
no sign-in and links to Notifications. The token is an HMAC of the member and the topic (the
digest, mention emails, reply emails, comments on what they teach or wrote, or one space's new
posts) with `BETTER_AUTH_SECRET`.
Claims older than 180 days are pruned once a day.

**Moderation** routes (`/api/community/posts/{id}/hide`, `pin`, `close`, `move`, `restore`, and
`DELETE` on the post) check the member moderates the post's space (and, for a move, the space it
goes to) on the server. A refusal throws `CommunityRefusal`; the route records
`community.moderation_refused` in the audit log with the post, the space, the action and
whether they moderate anywhere, then answers with the refusal's status: 403, or 404 when the
post is in a space the actor can't read, so the probe learns nothing it couldn't see. Someone
who moderates nowhere gets that same 404 unaudited, like any member. Successful moderation is
audited by the audit middleware's rules in `audit/actions.ts` (`everyone: true`, since
moderators aren't admins), and so is every Admin → Community write.

**Sample spaces** (the A1 follow-up). `templateCommunity` in `site-template/community.ts` holds
them: spaces with `sample_space_` ids, and posts with fixed UUIDs, since a thread's address needs
one. `installCommunitySamples` in `samples.ts` adds them in one transaction, under an advisory
lock, with a `community.samples_added` audit entry. It adds nothing when that entry, a
`community.space_created` or `community.space_deleted` entry, or any space is there. The posts
are by the oldest admin who isn't banned (demo staging names its admin), and are marked read for
them, as their own posts are; with no admin, there are none. The site patch runs it where the
template is or is being added, like the sample products, and prints one line ("Community: added
3 sample spaces, a welcome post and 2 starter threads, posted by …", or "Community: no sample
spaces added, because …"). `--skip community-samples` leaves them out.

**Limits.** Each member's writes are rate limited per server: 20 posts, 60 replies, 300
reactions, 30 images and 200 moderation actions per 10 minutes. The Mention box's lookups
(`GET /api/community/members`) are limited to 60 a minute. The read-only middleware refuses
every write from the demo account, and the queue, reports and mutes it reads are masked like
everything else it reads (`communityView(...).queue`).

**Part A2's tables** (migration `0105_community-run`): `community_member_settings` (digest,
mention and reply emails), `community_space_settings` (each member's app and email level per
space), `community_reports`, `community_mutes`, `community_bans`, `community_drafts` and
`community_emails`; with `held_at` on posts, `slow_mode_seconds` on spaces, `escalate_hours`
and `hold_first_posts` on the settings, and `detail` on notifications. Report outcomes,
approvals and declines, mutes, bans, the settings and drafts published or discarded are audited
(`audit/actions.ts`); a member's report itself isn't, so the log never shows who reported.

**Agent tools** (part A2, `agent-tools/community-tools.ts`): `community_digest` (the last
seven days, admins), `draft_community_post` (admins; a draft for an admin to publish, never a
post), `community_moderation_queue` (moderators and admins) and `community_moderate` (admins
only, since every agent write here is an admin's). See [Agent tools](agent-tools).

## Where it lives

- `packages/contracts/src/community.ts`: limits, space types and access (`spaceOpens`,
  `spaceLockText`), reserved space addresses, the community's address (`communityPathSchema`,
  `communityAddress`, `communityHref`), mentions, body checks, every request and response
  schema, and the bell's sentences.
- `packages/contracts/src/site-template/pages/community.ts`: the template's `community/home`
  page.
- `packages/contracts/src/site-template/community.ts`: the sample spaces and posts.
- `packages/db/src/schema/community.ts` and migration `0087_community.sql`: settings, groups,
  spaces, posts, versions, reactions, mentions, moderators, reads, visits and notifications.
- `apps/server/src/modules/community/service.ts`: everything above, and Admin → Community.
- `apps/server/src/modules/community/routes.ts`: `/api/community/...` for members and
  `/api/admin/community/...` for admins, the rate limits and the audited refusals.
- `apps/server/src/modules/community/link-preview.ts`: link previews.
- `apps/server/src/modules/community/mail.ts`: instant emails, digests, report alerts and the
  one-click tokens; `analytics.ts`: Analytics → Community; ticked from `src/index.ts`.
- `apps/server/src/modules/agent-tools/community-tools.ts`: the four agent tools.
- `packages/db/drizzle/0105_community-run.sql`: part A2's tables and columns.
- `apps/server/src/modules/community/samples.ts`: adding the sample spaces and posts, and the
  site patch's line about them; `site-patch.ts`, `scripts/site-reset.ts` and
  `scripts/demos-stage.ts` call it.
- `apps/server/scripts/demos-stage-community.ts`: the community clip's activity, on demo
  staging only: a question by the sample people with replies, reactions, a mention and its
  answer marked; a reply Jordan reported; and a first post held for approval, so the clip's
  thread and queue aren't empty. The `community` recipe in `apps/web/tests/demos/recipes/teach.ts`
  opens that question by name.
- `apps/server/src/modules/pages/routes.ts`: the community hook in the pages API;
  `pages/service.ts`: `checkCommunityBase`, no page at or under the base.
- `apps/server/src/modules/audit/actions.ts`: the `community.*` audit rules.
- `apps/web/src/features/community/`: the Community block (`block.tsx`), feeds (`feed.tsx`),
  the thread (`thread.tsx`), the composer (`composer.tsx`), bodies, avatars and reactions
  (`body.tsx`), the bell (`bell.tsx`, in `site/blocks/nav.tsx`), queries, and `admin/` for Admin
  → Community and the address card in Site settings. Part A2: Notifications (`settings.tsx`),
  Report, Mute, approvals and the queue (`moderation.tsx`), the email link's page
  (`email-link.tsx`), and `admin/moderation.tsx` for the Moderation, Drafts and Banned cards.
- `apps/web/src/features/admin/community-report.tsx`: Analytics → Community.
- `apps/web/src/features/members/email.tsx`: the digest card on members' home, shown when `GET /api/community/preferences` lists a space they can read.
- `apps/web/src/features/members/blocks.tsx`: the Community link in members' home's welcome.
- `apps/server/src/modules/members/profiles.ts`: `cards`, the profiles laid over authors
  (`createCommunity(db, { profiles })`); `AuthorName` in `body.tsx` links to the page.

## Change it

### Add a space type

1. Add it to `spaceTypes` and `spaceTypeLabels` in `community.ts`.
2. Decide who posts in `service.ts` (look for `announcements`), and what the composer asks for
   (`titleNeeded` in `composer.tsx`).
3. Add it to Admin → Community's type picker in `admin/page.tsx`, and a case to the integration
   test.

### Add a way to open a space (part C's levels)

1. Add the rule to `spaceAccessSchema`, and a case to `spaceOpens`, `spaceLockText` and
   `spaceAccessSentence`.
2. Give the scope what it needs in `scopeFor` in `service.ts`.
3. Add it to Admin → Community, and test that a member below it sees the lock and none of the
   posts.

### Add a notification kind

1. Add it to `communityNotificationKinds` and `communityNotificationSentence`.
2. Write it with `notify` in `service.ts` only for people `readsSpace` lets in.
3. Add a case to the bell's test in the integration test.

## Rules

- Every read checks the space on the server. Never return a post, reply, count, name or
  notification from a space the member can't read, and answer 404 for one, not 403.
- Judge a reply by its thread's space, never its own `space_id`.
- The page response carries no posts. Members' data is read in the browser with their session.
- Moderation is checked against the post's space on the server, and every refusal by someone
  who moderates anywhere is audited, 404s included.
- A body is checked before it's parsed, and a check never throws: keep new body rules out of
  the parser's recursion, or catch it.
- Lock the row (`FOR UPDATE`) before writing what depends on it: the thread for a reply, the
  post for a move or an edit.
- Never invent activity: counts are counted, empty states say so, and the editor shows no sample
  posts. The sample spaces' posts are the first admin's, with nothing around them.
- Don't hand-edit the migration journal. Generate migrations with `pnpm db:generate`.
- Send community mail only from `mail.ts`, through the newsletter's sending and its
  suppressions, and claim each email in `community_emails` before it goes.
- Never tell a member who reported a post or which moderator acted.
- A held post is no one's but its author's and the moderators' until it's approved: keep
  `held_at` out of every other read, count and notification (`visibleSql`).
- Agents draft; they never post as anyone.

## Check it

- `pnpm --filter @repo/server exec tsx --test tests/unit/community.test.ts`: addresses, who a
  space opens for, mentions, bodies (nesting and formatting marks, thousands deep refused
  without throwing), the bell's sentences, link previews, the sample spaces' copy and the site
  patch's line about them.
- `TEST_DATABASE_URL=... pnpm --filter @repo/server exec tsx --test --test-concurrency=1
  tests/integration/community.test.ts`: Admin → Community, pages refused under a moved base,
  who reads what, a locked space's posts kept out of every route (a moderator's probe a 404,
  audited), deep bodies a 400, mentions with their budget and once-a-minute rule, reactions,
  edits at once each keeping a version, moderators (a moderator of one space refused in
  another, and audited), a reply sent mid-move, a reply judged by its thread's space, soft
  delete and restore (gone for moderators too after 30 days), the members lookup limit, and the
  demo account.
- `TEST_DATABASE_URL=... pnpm --filter @repo/server exec tsx --test --test-concurrency=1
  tests/integration/community-run.test.ts` (part A2): settings and levels, instant emails once
  each, nothing claimed while sending is blocked, the digest (skipped after a visit, for another
  choice or with nothing to show), the one-click link (the demo account too), reports (never who
  reported, outcomes in the bell, admins at once with no space moderator), a moderator refused
  in another space, escalation and the admins' email, mutes, slow mode, holds, bans, drafts,
  analytics and the agent tools.
- `TEST_DATABASE_URL=... pnpm --filter @repo/server exec tsx --test
  tests/integration/community-samples.test.ts`: the sample spaces, on a database of their own:
  kept out by spaces already there or added or deleted before, the spaces without posts when
  there's no admin, the site patch's dry run and line, the add by the first admin, a member's
  view, a second run adding nothing, and the owner's spaces left alone.
- `pnpm --filter @repo/web exec playwright test community`: a member posts, another replies and
  mentions them and the bell shows it; a moderator hides a post; a body that can't be drawn and
  a made-up mention; a locked space; desktop and mobile, with no sideways scrolling at 390px.
  `members-home` checks the Community link at a moved address.
- By hand: in Admin → Community make a space for everyone signed in and name a member as its
  moderator, then open `/community` as that member in another browser.
