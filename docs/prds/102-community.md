# PRD 102: Community

## Goal

The user, 2026-12-01:
- "Spaces, posts, threads and reactions."
- "Notifications in the app and as an email digest."
- "Events with a calendar, whose replays become lessons."
- "A member directory, levels like Skool's, and moderation roles."
- "A web app that installs on phones before a native app."

The community is the top rung of the creator ladder, and the one creators pay Circle, Skool or
Mighty Networks for. It's also the stickiest: members who talk to each other stay subscribed.
Here it shares the site's members, plans, courses, profiles (PRD 101) and analytics. So:
- a space can be included in a plan;
- a course can unlock at a level;
- an event replay becomes a lesson;
- churn and revenue can be read next to activity.

The bar is classy. It looks like the site, it's quick on a phone, and it never shows fake
activity: no invented "online now" counts or seeded posts from pretend members.

## Market gaps this aims at

(From `docs/MARKET.md`, creator platforms, 2026-12-01.)

- **Skool's levels reward likes, not help.**
  - Members get 1 point per like on a post or comment, and owners can't change the values.
  - Levels 1–9 need 0 to 33,015 points, counted per group.
  - Reviewers complain about content locked behind levels.
  Ours reward answers, finished courses and events attended as well as reactions, and owners can
  tune them.
- **Notification overload.** Kajabi's per-channel all, mentions or none setting is the bar.
  Digests are on by default, and instant emails only for what's about you.
- **Content goes missing.** Mighty Networks and Circle have reports of deleted content. Posts here
  keep version history and are soft-deleted, so they can be restored.
- **Admin on a phone lags** on Circle and Skool. Moderation works one-handed on a phone.
- **Social proof that can't be checked.** Circle's member reviews (November 2026) don't say how
  they're verified. We count only real members and real activity.
- **The mobile bar to match:**
  - bottom tabs (Skool);
  - a recently viewed card (Kajabi);
  - push for replies, mentions and events with per-space controls;
  - one-tap RSVP (Skool).
  On iOS, web push only works after the app is added to the home screen, so the install prompt
  matters.

## Locked decisions

### Spaces, posts and threads

- `/community` is the community home: a feed of recent posts across the spaces a member can see,
  with a space list beside it (a drawer on phones). The address can be changed in site settings.
- A **space** has a name, an emoji or icon, a description, and a type:
  - **discussion** (posts and threads);
  - **announcements** (only admins and moderators post);
  - **events**;
  - **course** (attached to a PRD 99 course for its students).
  Access is everyone signed in, these plans or features (PRD 94's rules), enrolled in a course,
  or level N and above (part C). Spaces can be grouped and ordered.
- A **post** has a title (optional in discussion), a body in PRD 97's editor, images, a link
  preview and an optional poll. Posts can be pinned, closed to replies or moved.
- **Threads:**
  - replies are one level deep, with quoted replies;
  - @mentions of members;
  - "Mark as answer" in question posts;
  - unread markers per post and per space, and "new since your last visit".
- **Reactions:** a small fixed set (👍 ❤️ 🎉 💡 😂). Counts are real, and you can see who reacted.
- Search covers posts and replies within the spaces you can see.
- Posts and replies keep their version history and are soft-deleted. Moderators can restore them
  for 30 days.
- Editing works as in comments (PRD 101): free for 15 minutes, then an "edited" mark.

### Notifications

- **Per space:** members choose all, mentions only, or none, for the app and for email.
- **In the app:**
  - a bell in the site header for signed-in members;
  - replies, mentions, reactions (grouped), new posts in followed spaces, event reminders and
    moderation outcomes;
  - live updates on the page while it's open.
- **Email:**
  - instant emails for mentions and replies, each one switchable;
  - a **digest** (daily or weekly, chosen in members' home) with the best posts from the
    member's spaces, ranked by real activity;
  - digests skip members who've been active since the last one, and are never sent when empty.
- Notification and digest email uses PRD 100's sending, suppression and one-click unsubscribe.
- **Web push** on installed apps (part D), opt-in only after a member taps a "Turn on
  notifications" prompt, never on first load.

### Events (part B)

- An **event** has:
  - a title, description, cover, start, end and time zone (each member sees their own time);
  - a place: online (a meeting link revealed to attendees 15 minutes before, or a live stream
    URL) or in person (an address);
  - a host;
  - access rules like spaces.
- **RSVP:** going, maybe or not, with an optional capacity and a waitlist.
- **Calendar files:** `.ics` downloads and add-to-calendar links, plus a member's personal
  calendar feed URL.
- **Reminders** by email and in the app, 24 hours and 1 hour before.
- `/community/events` shows a calendar (month on desktop, an agenda on phones) and past events.
- **Replays:**
  - after an event, the host uploads the recording to the media library or links it;
  - one click turns it into a **lesson** in a chosen PRD 99 course and module, as a lesson page
    with the Video block, the event's notes and its chat summary if given;
  - the event page then links to the replay lesson.

### Directory and levels (part C)

- **Member directory** (`/community/members`):
  - lists members whose profile is visible to members (PRD 101);
  - filters by location, level and joined date, plus search;
  - each card links to the profile and their recent posts.
- **Levels, like Skool's:**
  - Points come from real contributions, with values the owner can tune:
    - a reaction received on your post or reply: 1 point each, not from yourself, capped per
      giver per day;
    - a reply marked as the answer: 5 points;
    - finishing a course: 10 points;
    - attending an event: 3 points.
  - Nine levels with thresholds the owner can rename and tune.
  - Levels show on profiles and posts.
  - A level can unlock a space or a course ("Unlocks at level 3").
  - A **leaderboard** for 7 days, 30 days and all time, which the owner can turn off.
  - Points are explained to members.
  - Admins can see and correct points, with an audit.
  - Point farming (reaction rings) is flagged in moderation.

### Moderation roles

- Roles:
  - **owner and admin:** the user's `role`, as today;
  - **moderator:** for chosen spaces or all of them, assigned in Admin → Community;
  - **member**.
- Moderators can:
  - hide and delete posts and replies;
  - close, pin and move posts;
  - mute members in their spaces;
  - work the reports queue for their spaces.
- They cannot change settings, roles or billing. All of it is checked on the server and audited.
- Admins get everything in PRD 101's moderation, plus:
  - slow mode per space;
  - "new members' first post held";
  - ban from the community (keeps billing and courses; that's the owner's call).
- Reports from members go to the space's moderators, then to admins if no one acts within a set
  time.

### The installable web app (part D)

- The site is a PWA:
  - a manifest with the site's name, icons and theme colour;
  - a service worker that caches the app shell and recent pages, and shows an offline page with
    the member's last-opened lesson text where it's cached;
  - an "Add to home screen" prompt shown once a member has come back a few times, never on
    first visit.
- **Installed experience:**
  - a bottom tab bar on phones: Home, Community, Courses, Notifications and Profile;
  - full-screen video;
  - quick start from the home screen;
  - web push for the notifications above.
- iOS gets the same through Safari's installed web apps, with a short "Share → Add to Home
  Screen" guide.
- A native app wrapper is a later decision, after the PWA's numbers.

### Admin, analytics and agents

- Admin → Community: spaces, roles, moderation, levels, events and settings. Every write is
  audited.
- Analytics adds community numbers:
  - weekly active members, posts and replies;
  - members active in their first week;
  - churn and revenue for active versus quiet members, so the owner can see if community keeps
    people subscribed.
- MCP tools:
  - `community_digest` (what happened this week);
  - `draft_post` in a space, which needs an admin to publish;
  - `create_event`;
  - `moderation_queue`;
  - `moderate`, which needs a moderator or admin.
  Agents never post as members.

## Acceptance criteria

- WHEN a member opens `/community` THEN they SHALL see only posts from spaces their plan, course or
  level allows, AND a locked space SHALL show what unlocks it.
- WHEN a member is @mentioned THEN they SHALL get one in-app notification at once and one email,
  unless they've turned mention emails off.
- WHEN the weekly digest runs THEN each member SHALL get at most one, with real posts from their
  spaces, AND members with nothing to show SHALL get none.
- WHEN an event ends and the host turns its recording into a lesson THEN the lesson SHALL appear
  in the chosen course module with the video, AND the event SHALL link to it.
- WHEN a member's post gets reactions from others THEN their points SHALL rise by one per reactor
  (not themselves, capped per day). Reaching a level that unlocks a space SHALL open it.
- WHEN a moderator of one space tries to hide a post in another THEN the server SHALL refuse it.
- WHEN the site is installed on a phone and the member opens it offline THEN they SHALL see the
  app shell and their cached last lesson, not a browser error.
- WHEN any community page is checked THEN it SHALL show no invented counts, members or activity.

## Parts

- **Part A: talk.**
  - Spaces, posts, threads, reactions, mentions, unread, search.
  - In-app notifications and instant emails.
  - The digest.
  - Moderation roles and the reports flow.
  - Admin → Community.
  - Agent tools.
  - Docs and changelog.
- **Part B: meet.** Events with RSVP, calendar files, reminders, the events calendar, and replays
  into lessons.
- **Part C: belong.** The member directory, levels and points, unlocks and the leaderboard.
- **Part D: install.** The PWA, the phone tab bar, offline, and web push.
- **Part E: events on show** (the user, 2026-12-04: "If events are live, then we need a page and
  demo usage on the starter"). A public `/features/events` page with its catalogue entry and
  public docs page; recurring events (weekly, fortnightly or monthly series), so a sample never
  goes stale; sample events on a new site, hosted by the first admin like the sample spaces (an
  upcoming series and a past event with a replay); and an events demo clip on `/demos`.

Part A depends on PRD 101 (profiles and moderation basics). Part B's replays need PRD 99A. Part D
can follow any part.

## Implementation Notes

(Filled in as each part ships.)

### Part A1 (talk: spaces, posts, threads, the bell and moderators)

- **Shape.** Contracts in `packages/contracts/src/community.ts`, tables in
  `packages/db/src/schema/community.ts` (migration `0087_community`), the module in
  `apps/server/src/modules/community/`, the web in `apps/web/src/features/community/`. The
  handbook page is `docs/handbook/45-community.md`.
- **One page for every address.** `/community` (and whatever Site settings moves it to) is a
  system page, `community/home`, with the Community block. The pages API's community hook
  answers every address under the base with that page and `{ path, at }`; the block reads posts
  in the browser with the member's session, so no member's data is in the server's HTML or
  cache. The hook is asked even for addresses a page could have, so moving the base works;
  Site settings refuses a base a page has or has pages under (409), and the pages service
  refuses a page made, renamed, moved or duplicated to the base or under it (409). Members'
  home is asked before the community. Template point 40.
- **No public spaces.** Everything needs a sign-in, so a space's rules are PRD 94's minus
  "Free with your email", plus `{ course }`. Course spaces need an enrolment in a course that
  still opens for the member. Staff and the space's moderators always read. `{ level }` is
  part C's, added to `spaceAccessSchema` and `spaceOpens`.
- **Leaks.** A post in a space the member can't read is a 404 on every route (thread, replies,
  reactions, history, edit, moderation); a locked space's feed is a 403 with what opens it.
  The bell re-checks visibility when read. Mentions only notify people who can read the space.
  A reply is judged by its thread's space everywhere (reading, reacting, search, moderation),
  and a post deleted more than 30 days ago is a 404 for moderators too.
- **Moderation.** Checked on the server against the post's space (both spaces for a move).
  Successes are audited by the audit middleware (`everyone: true` rules); refusals by the
  routes (`community.moderation_refused`, with whether they moderate anywhere), including the
  404 a moderator of another space gets for a post in a space they can't read. An author
  deleting their own post isn't moderation and isn't audited.
- **Review fixes.** Bodies nest quotes and lists 10 deep and hold 1,000 formatting marks at
  most, checked by a line scan before parsing; a parser stack overflow is a 400, and the
  browser skips parsing a body past the limits and draws the rest in an error boundary
  (either way, "This post can't be shown."). A reply locks
  its thread and takes its space; a move locks the post first; an edit locks the row and saves
  the version from it. A member's mentions notify 40 people per 10 minutes at most (429 past
  that), the same person hears of the same member once a minute at most, and the members
  lookup is limited to 60 a minute. A `#member-` link to someone a post didn't record renders
  as plain text. Indexes on `community_mentions.user_id` and
  `community_notifications (actor_id, created_at)`.
- **Notifications for A2.** `community_notifications` has `kind`, `actors`, `group_key`,
  `read_at` and `emailed_at`, so emails and the digest send the same rows without a new
  migration. Reactions group per post; mentions notify once per person per post (an edit
  never notifies twice); a reply mentioning the post's author is one mention, not two.
- **The demo account** reads but never writes: the read-only middleware refuses its writes, and
  the community skips its visit, read and notification writes.
- **Tests.** `apps/server/tests/unit/community.test.ts`,
  `apps/server/tests/integration/community.test.ts` and
  `apps/web/tests/e2e/community.spec.ts` (desktop and mobile WebKit).
- **Left for A2.** Instant emails and per-space notification settings, the digest, reports and
  escalation, mute, slow mode, first post held, bans, MCP tools, analytics, live updates.
  Members' home's welcome links to the community once the member can read a space. Members'
  home can still be given an address under the community's base (it wins there); a check both
  ways is for A2. Community's entry in the
  feature catalogue (PRD 104: its index entry and copy, a public docs page, a clip recipe) is
  for when the feature is complete; until then it has no feature page or menu entry.

### Part A1 follow-up (sample spaces)

- **Sample spaces.** The site patch, `site:reset` and demo staging add Announcements, Introductions
  and Questions (everyone signed in) to a community with no spaces, with a pinned welcome post
  and a starter thread in each of the other two, posted by the first admin (the oldest admin who
  isn't banned; demo staging names Avery). The copy is `templateCommunity` in
  `packages/contracts/src/site-template/community.ts`; the add is `installCommunitySamples` in
  `apps/server/src/modules/community/samples.ts`. Spaces have `sample_space_` ids and posts fixed
  UUIDs (a thread's address needs one), so no migration. Once only: a `community.samples_added`
  audit entry, a `community.space_created` or `community.space_deleted` entry, or any space keeps
  them out, and the patch says which. With no admin, the spaces come without posts. No removal
  action: courses have none, so the store's audited Remove sample products isn't a pattern every
  sample follows. A space holding a post can't be deleted, as before. Tests:
  `apps/server/tests/integration/community-samples.test.ts` and a case in
  `tests/unit/community.test.ts`.

### Part A1 in production

Live 2026-12-02 as b5f4bc46 (#143). Migration 0087_community; the site patch added the community
page at `community/home` (template point 40) and replaced `/` and `/customers/this-site`, which
were unedited copies of an older template.

- A review before merge found one medium issue (deeply nested Markdown overflowed the parser,
  giving a 500 on save and breaking the thread) and several smaller ones (a reply racing a move,
  mention floods, concurrent edits losing history, unaudited refusals, faked mention links, pages
  under a moved community address, old deleted posts, two missing indexes). All were fixed before
  merge; see the PR.
- Read-only checks as the demo viewer: `/api/community` answers 200 with `path` `/community` and
  no spaces; `/community` renders the site's header, "All posts", search, and says the account
  can read but not post. There are no spaces in production yet, so the page says "The community
  has no spaces yet."
- Open: sample spaces in the site patch (the A1 follow-up, now live; see below), so a buyer sees
  a working community on day one; an owner can still give members' home an address under a moved community address
  (members' home wins there), left for A2; then part A2.

### Part A1 follow-up in production: sample spaces

Live 2026-12-02 as 606f74a1 (#149), no migration. The site patch, `site:reset` and demo staging
add three sample spaces (Announcements, Introductions, Questions), a pinned welcome post and two
starter threads, once, to a community with no spaces. They never come back after a
`community.samples_added` audit entry, or after an admin added or deleted a space.
`--skip community-samples` leaves them out.

- Gates ran locally (GitHub Actions is off): `pnpm verify` passed, and the full e2e run passed
  once 68 timeouts from machine load were re-run on their own.
- Production: the site patch's dry run said it would add 3 spaces, a welcome post and 2 threads
  posted by the first admin (the owner's account); `--apply` added them. `/api/community` lists
  `announcements`, `introductions`, `questions`. As the demo viewer, `/community` shows the three
  spaces and the welcome post leading the feed, and says the account can read but not post.
- Found while checking: the search icon sat over the search field's text, and the composer's
  fields had no border, because the sections' bare-controls reset in `pages.css`
  (`.site .pages-block :where(input, select, textarea):not(…)`, specificity 0,3,0) beat the
  community's own rules (0,2,0 and 0,2,1). The fix leaves `.cm-root *` out of that reset, as the
  Form block and the store already are. Live as c86f0a4d (#150): in production the search field
  now has 36px left padding, a 1px border and its 40px height.
- Open: a space holding a post still can't be deleted, so an owner can only move, edit or lock
  the samples; Admin → Pages → Install site template doesn't add them.

### Part A2 (the community runs itself: emails, the digest and moderation)

Built 2026-12-03 on `autopilot/102a2-community-run`. Migration `0105_community-run` (renumber
it if another 0105 merges first): `community_member_settings`, `community_space_settings`,
`community_reports`, `community_mutes`, `community_bans`, `community_drafts`,
`community_emails`; `held_at` on posts, `slow_mode_seconds` on spaces, `escalate_hours` and
`hold_first_posts` on the settings, `detail` on notifications; indexes for unmailed
notifications and for mutes by member. Template point 49: the community's feature page at
`features/community`, plus the home hero's badges, the features index, pricing and demos, which
list the catalogue.

- **Notifications** at the community's `/settings`: the digest (daily, weekly by default, or
  never), mention and reply emails, and per space an app and an email level (all, replies and
  mentions by default, or nothing). The bell links there, and members' home has the digest choice.
- **Emails** (`mail.ts`, ticked each minute): instant mention, reply and new-post emails, the
  digest after 08:00 UTC (weekly on Mondays) with the five most active posts, skipped after a
  visit or with nothing to show, and report alerts to admins. All through PRD 100's sending: its
  provider, its block and its `newsletter_suppressions` (the only suppression list it reads).
  Nothing is claimed while sending is blocked, and an instant email over two days old is let go,
  so production (no provider yet) builds up no backlog. Each email is claimed on a unique
  `(user, key)` first, so two servers never send one twice. `List-Unsubscribe` one-click POST
  and `/email/community?token=…`, an HMAC of member and topic with `BETTER_AUTH_SECRET`.
- **Reports**: a reason and a note, one open report per member per post; grouped per post in the queue,
  never with who reported. Leave it up, hide or delete settles every open report on the post and
  tells each reporter in the bell, never by whom. A report waits `escalateHours` (24, from 1 to
  168) before it goes to admins by email; a space with no moderator of its own sends it at once.
- **Holds, slow mode, mutes, bans**: a new member's first post or reply waits for approval when
  the setting is on (no notification until approved); slow mode per space, 10 seconds to an hour
  (429 with the time left); mutes per space or everywhere for 1, 3, 7 or 30 days or until lifted
  (admins and the space's moderators can't be muted); bans close every space and remove moderator
  roles (admins can't be banned).
- **Agents**: `community_digest`, `draft_community_post` (a draft an admin publishes as their
  own from Admin → Community; agents never post), `community_moderation_queue` and
  `community_moderate`. The last is admin-only: agent writes act as an admin, so a moderator's
  agent can read the queue but not act on it.
- **Analytics → Community**: weekly active members, posts and replies for 12 weeks, first-week
  participation, and 90-day retention and revenue of paying organisations whose members took part
  beside quiet ones. Counted, never estimated.
- **Live updates**: a thread polls every 15 seconds; the feed checks every 30 seconds and offers
  New activity instead of moving the list.
- **The catalogue**: the community's index entry and copy, `docs/public/25-the-community.md`
  with its clip line, and the recipe in `tests/demos/recipes/teach.ts`. The template's Community
  header link, which waits for the feature, now shows.
- **The address check both ways**: members' home refuses an address at or under the community's
  base, and the community refuses a base at or above members' home.
- **The demo account** reads the queue and its own settings masked like the rest of the
  community; every A2 write is refused by the read-only middleware.
- **UX pass**: the queue offered Mute and Ban on an admin's own post (the server refused both),
  so it now gets the author's role and offers neither; a report sent to admins at once read
  "Waiting longer than the limit", now "Sent to admins"; the report and mute popovers ran 3px
  past a phone's edge; the toolbar's settings link used a bell beside the header's bell, now a
  gear; Analytics' retention tiles read "— cancelled; paid —" with no customers.
- **Tests**: `apps/server/tests/integration/community-run.test.ts`, and stubbed Playwright cases
  in `apps/web/tests/e2e/community.spec.ts` (desktop and mobile).
- **Left open**: mention, reply and digest emails need PRD 100's provider keys in production; a
  moderator's agent can't moderate (see Agents); "Earlier versions" shows on a fresh post (A1);
  an "Every space" mute on a member who moderates one space applies everywhere but there; the
  digest goes only to members who have opened the community at least once.

### Part A2 in production

Merged as 1b4443ef (#186) on 2026-12-03; server and web deployed. The database holds 106
migrations, ending at 0105_community-run, with the seven new tables (bans, drafts, emails, member
settings, mutes, reports, space settings). The site patch to template point 49 added
`/features/community` and replaced /, /features, /demos and /pricing; a second dry run showed 112
pages up to date (the store product page left alone for its unpublished changes). Preferences,
the moderation queue and Admin → Community analytics answer 401 signed out; an unknown
unsubscribe token is refused. No emails go out until PRD 100's provider is configured.

### Part B (meet: events, RSVPs, reminders, calendars and replays)

Built 2026-12-03 on `autopilot/102b-events`, on top of part A of PRD 116. Migration
`0115_community-events` (numbered at merge):
`community_events`, `community_event_rsvps`, `community_event_notices`; `event_emails` and
`calendar_token` on `community_member_settings`.
The Circle comparison and the community's catalogue entry now say events are here, so the
template moves to point 57 (`template-versions.json`, refreshed at merge).

- **Access**: an event takes its space's rule (no separate access rules: a space already has
  plans, features and courses, and part C's levels will come through it too). A ban closes every
  event; drafts are staff-only; a locked event is a 403 like a locked space, a draft a 404.
- **RSVP**: going, maybe or not; a capacity makes going past it the waitlist, ordered by when
  they asked. The event's row is locked while an answer is worked out, so two people can't take
  the last place; leaving going, or more places, promotes the next in line, who is told. Ended
  and cancelled events refuse answers.
- **The meeting's link** shows to who's going, the host and the space's moderators from 15
  minutes before to the end, and never in a list, an email, a calendar file or the feed. A stream's
  link shows to anyone who sees the event.
- **Reminders** a day before (skipped when under two hours are left, so a late event isn't
  reminded twice at once) and an hour before, to going and maybe; cancelled and moved notices to
  everyone who answered, the waitlist too. Notices are claimed on `(user, key)`, keyed by the
  start, so a moved event is reminded again and two servers never make one twice. The bell shows
  them as kind `event`; `mail.ts` emails them (one setting, **Events you answered**, on by
  default) through PRD 100's sending, never with the meeting's link.
- **Calendars**: `.ics` per event (RFC 5545 escaping and 75-octet folding, `STATUS:CANCELLED`),
  Google and Outlook links, and a private feed at `/api/community/calendar/<nonce>.<hmac>.ics`
  (the nonce stored, signed with `BETTER_AUTH_SECRET`, compared in constant time; **Make a new
  address** replaces it). The feed has the events the member answered going, maybe or the
  waitlist to, coming up and from the last 60 days, in spaces they still read.
- **Calendar page**: a month grid above 810px (`?month=YYYY-MM`), an agenda by day below,
  past events under both; times in the member's own zone, the event's own beside it when it
  reads differently. An event past midnight shows on each day, its time on the first.
- **Replays**: after it ends, the recording (a media library video or a video link), notes and
  the chat's summary on the event, then **Replay as a lesson**: a published lesson at the end of
  the chosen course module with a Video block (`src` for a library video, `url` for a link) and
  the notes, through the courses service (`addLesson` takes the content). The event's row is
  locked so a double click makes one lesson; the event links to it.
- **Admin → Community → Events**: list with status, space, time and counts; the form (time zone
  defaults to the site's; moving the start keeps the length); Who answered with Copy who's going;
  Cancel (kept, marked) and Delete, both confirmed. Deleting an answered event still to come is
  refused until it's cancelled, since its notices go with it. Writes are audited (`community.event_*`).
- **Agents**: `create_community_event` (admins, writes, off until turned on) makes an unpublished
  event in a space by its address, for an admin to publish.
- **The demo account** reads real events with their words, place, cover, host and links hidden
  (`communityEventsView`), and can't answer or make a feed address.
- **UX pass**: the month grid's cells cut titles to a few letters and repeated "…" on later days,
  so the time now sits on its own line, titles wrap to three lines and later days show the
  title alone; Admin's status badge tinted every event alike, now only published upcoming or
  live ones.
- **Tests**: `apps/server/tests/unit/community-events.test.ts`,
  `apps/server/tests/integration/community-events.test.ts`, `apps/web/tests/community-events.test.ts`
  and `apps/web/tests/e2e/community-events.spec.ts` (desktop and mobile).
- **Left open**: no sample events on a new site (an event needs a real time and link, and
  invented ones would go stale); the month grid shows only the next 200 and last 50 events;
  recurring events; reminders by email need PRD 100's provider in production; a host who isn't
  an admin sees the meeting's link but not Who answered, which is Admin's; moving an event to
  another space keeps every answer, so members the new space doesn't open for still hold their
  places (they no longer see it, the bell or its emails).
- **Left for later, from review**: an open event's page polls every minute while it's upcoming
  or live, where it could wait for the link's 15 minutes; old event notices aren't pruned; the
  mail tick works out each
  member's scope per email kind rather than once; Admin → Community's select styling is
  copied, not a shared primitive.

### Part B in production (2026-12-04)

Live in #204 (0489ae97), deployed with #205; server and web deployed.
- Migration 0115_community-events is applied (116 in all): `community_events`,
  `community_event_rsvps` and `community_event_notices` exist and are empty, and
  `community_member_settings` has `event_emails` and `calendar_token`.
- Template point 57: the site patch replaced `/features`, `/features/community` and
  `/compare/starter-vs-circle`, and the dry run after it found 113 pages up to date.
- `/api/community/events` answers signed out with empty lists and `signedIn: false`,
  `/api/admin/community/events` answers 401, and `/community/events` loads.
- No sample events are seeded. Event emails go out once the email settings are set (BACKLOG,
  Needs you); the bell works without them.

### Part C (belong: points, levels, the directory and the leaderboard)

Built 2026-12-04 on `autopilot/102c-belong`, rebased onto main after part B (#204). Migration
`0116_community-levels`: `levels` (jsonb) on `community_settings`,
`answered_at` on `community_posts`, `community_point_adjustments` and
`community_point_reviews`. The Skool, Circle and Kajabi comparisons now say points, levels, the
leaderboard and the directory are here (Skool's example session now adds a way to earn points),
so the template moves a point: 59 (renumbered at merge, after the Ghost comparison fix took 58).

- **Points are counted, never stored** (`points.ts`, one `counted` CTE): a reaction from someone
  else on a live post or reply, up to the owner's cap of one giver's reactions to one member in a
  UTC day; a live reply marked as the answer to someone else's question (a self-answer earns
  nothing), dated by the new `answered_at`; a course's `first_completed_at`; a published,
  uncancelled event said going to, once it has ended; and an admin's corrections, the only stored
  points. Hiding, deleting or holding a post, taking a reaction back or unmarking an answer takes
  its points with it, and changing a value applies to everything already earned.
- **Levels**: nine names and thresholds in `community_settings.levels`, read through
  `readCommunityLevels` (defaults: Skool's thresholds, 1/5/10/3 points, a cap of 5, the
  leaderboard on). Level 1 is everyone, so it isn't a rule.
- **What a level opens**: spaces take `{ level: 2–9 }` as a fourth rule and courses a `level`
  beside plans and features. The level comes through the viewer (`AccessViewer.level`, from
  `levelOfUser` in the community scope, the course viewer and the paywall viewer), so
  `spaceOpens` and `rulesOpen` decide with no new paths; staff pass as before.
- **Where levels show**: a badge on authors in the feed and threads, the profile (PRD 101) and
  the directory's cards; the levels page lists each level with the spaces and courses it opens
  (only ones the member can see the names of) and explains what earns points.
- **Directory** at `/community/members`, API `/api/community/directory` (`/api/community/members`
  was already the mentions lookup): members whose profile shows to members, searched and filtered
  by location, level and joined date in the URL, 24 a page, each card with the bio, role, level
  and newest three posts in spaces the viewer reads.
- **Leaderboard** at `/community/leaderboard?window=week|month|all`: the top ten by points earned
  in the window (a day's reaction cap counts from that day's start), with the member's own rank
  and `listed` when they're already in the ten. Off when the owner turns it off. Banned members
  are left out of the directory and the leaderboard, and can't open either.
- **Admin → Community**: a **Levels** card (names, thresholds, values, the cap, the leaderboard
  switch; `community.levels_updated`) and **Members' points** (find a member, see the breakdown
  and corrections, add one with a reason; `community.points_adjusted`).
- **Reaction rings**: a pair reacting to each other's posts 10 or more times each way in 7 days
  shows to admins in Moderation as **Possible reaction rings** with **Correct points** and
  **Looks fine** (`community.point_flag_dismissed`, hidden for 7 days).
- **The demo account** sees the directory, leaderboard and admin points with names, bios,
  locations and posts masked (`privacyOf`), and can't save levels or corrections.
- **UX pass**: the progress bar measured from 0, so a member just into level 5 looked nearly
  through it, now it runs from the level's start; the member's own row showed again under the
  ten when they were already in it, now only when they aren't (`listed`). Left: level names
  default to "Level N" until the owner names them.
- **Tests**: `apps/server/tests/unit/community-levels.test.ts`,
  `apps/server/tests/integration/community-levels.test.ts`, the demo-privacy sweep, and
  `apps/web/tests/e2e/community-levels.spec.ts` (desktop and mobile). The member picture
  (`community/body#Avatar`) is now imported by five files, so it has a workshop
  (`body.workshop.tsx`).
- **Left open**: no agent tools for levels or corrections; the leaderboard, directory levels and
  levels page count points per request with no cache (fine at hundreds of members, worth a
  materialized total past that); ring detection counts every reaction row, so five kinds on one
  post count five times; the directory has no map.
- **Cost**: each process keeps the levels setting for 10 seconds (saving writes through), so
  another server shows a change within that; a page's paywall counts a member's points only for a
  course's lessons, and search results and the bell don't count them.
- **Left for later, from review**: the community's and courses' viewers count the member's points
  on every request even when nothing unlocks at a level; a course opened by a level records
  the enrolment's source as `plan`, there being no `level` source; a lesson of a level-only course
  locks with the account rule, so a signed-in member below the level reads "Sign up… or sign in"
  on the lesson (email courses already do the same).

### Part C in production (2026-12-04)

Live in #207 (c0eacdbe); server and web deployed.
- Migration 0116_community-levels is applied (117 in all). `community_settings.levels`,
  `community_point_adjustments` and `community_point_reviews` exist.
- `/api/community/levels`, `/api/community/directory` and the admin levels and point-flag routes
  answer 401 signed out.
- Template point 59: the site patch replaced `/compare/starter-vs-kajabi`, `/compare/starter-vs-skool`
  and `/compare/starter-vs-circle`, and the dry run after it found 113 pages up to date. The Skool
  comparison names levels, the leaderboard and the member directory.
- Open, from the build: the levels setting is cached per process for 10 s; points are counted on
  every request and the leaderboard, directory and levels page aren't cached (worth a stored total
  past hundreds of members); there are no agent tools for levels or corrections.

### Part C follow-ups (2026-12-09)

- **Stored counts** (migration `0161_community-point-totals`): what posts earned (reactions and
  answers) is kept per member in `community_point_totals` as counts, with the cap they were
  counted with. The community's own writes mark the people they touch stale (an account deleted
  marks whoever it reacted to); `standingsOf` and the all-time leaderboard, the directory and
  Admin's points search recount what's due first, and a row a day old is due anyway. Courses,
  events and corrections are still counted on each read; the 7- and 30-day leaderboards still
  count their window. The backfill only adds a stale row for every author, so the first read
  counts them with the code every recount uses.
- **Agent tools**: `community_levels` (read), `community_set_levels` and
  `community_correct_points` (writes, off until turned on), admins' only, audited as Admin's
  `community.levels_updated` and `community.points_adjusted`.
- **Left open**: the demo's sample removal and scripts don't mark, so they're right within a day;
  windowed leaderboards still count per request.

### Part D (install: the PWA, the phone tab bar, offline and web push)

Built 2026-12-04 on `autopilot/102d-install`. Migration `0119_community-push` (numbered at
merge): `pushed_at` on `community_notifications` and `community_event_notices`, and
`community_push_subscriptions`. The Circle and Kajabi comparisons now say members add the site to
their home screen with notifications (`partly` against app-store apps), so the template moves a
point: 61 (numbered at merge).

- **The manifest** at `/manifest.webmanifest` (`seo/manifest.ts`, served with `X-Render: on`):
  the site's name (a 12-character short name), its summary, members' home as `start_url`
  (`/dashboard` until it's published),
  Primary as `theme_color` and Page as `background_color` (alpha dropped), and the App icon when
  it's a square public image in the media library, at its measured size, before the starter's
  192, 512 and maskable icons at sizes it doesn't cover. The renderer adds a theme-color meta.
- **The service worker** (`public/sw.js`): navigations network-first, keeping only `ok`,
  same-origin HTML that isn't `private` or `no-store` (30 pages); `/assets/` cache-first (200
  kept); the offline page, manifest and icons fetched fresh with the cache as fallback; what the
  server answers (`/api`, `/r`, `/media`, `/feeds`, `/l` and the rest) never touched. Registered on load,
  never in a frame; Playwright blocks it except in the offline test.
- **Offline page** (`public/offline.html`): the last lesson from `localStorage` (written for a
  lesson read in full, not a preview or a locked one), the kept pages' titles and the site's
  name and colour, all with `textContent`. Sign-out or sign-in (`useResetAuthState`) forgets the
  lesson and empties the kept pages, and unsubscribes push unless the member who turned it on
  (`push-owner`) is the one signed in now.
- **Add to home screen** (`features/install/install-prompt.tsx`): phones only, signed in, from
  the third visit (`lib/visit.ts` now dispatches `site:visit-started`), after the cookie banner,
  away for 60 days after Not now. Chrome's `beforeinstallprompt` is held for the Install button;
  iOS gets Safari's Share → Add to Home Screen steps.
- **The tab bar** (`features/install/tab-bar.tsx`): in standalone display mode on a phone, signed
  in, not in `/admin`. Home is members' home (or `/dashboard`), Community and Notifications come
  from the bell's count, which now carries the community's `path`, Courses is `coursesPath`,
  Profile is the saved profile, else members' home. The lesson player's bar and the cookie
  banner move above it. Full-screen video already worked (native controls, iframes with
  `allowFullScreen`), and the manifest sets no orientation.
- **The Notifications page** opens with **Recent** (the bell's list, shared through
  `useNotificationList` and `NotificationItems`) and **On this device** (`on-device.tsx`).
- **Web push** (`push.ts`, `push-routes.ts`, web-push 4): a subscription is taken only from a
  known push service over https (`communityPushEndpointOk`), unique by endpoint, 10 per member;
  the read-only middleware refuses the demo account. The minute tick claims unpushed rows from
  the last hour (`pushed_at`), reads `community.notifications(scope)` and pushes only unread
  ones it claimed (one says what the bell says; several say "N new notifications"), skips the
  demo account, banned members and anyone with no open space, and deletes an endpoint on 404 or
  410. Without all three `VAPID_*` settings there's no sender: GET says off, POST answers 409
  with `communityPushOffText`, the tick does nothing and production logs `pushSetupHint` once.
  `pnpm --filter @repo/server push:keys` prints a pair.
- **Tests**: `apps/server/tests/unit/community-install.test.ts`,
  `apps/server/tests/integration/community-push.test.ts`, `apps/web/tests/e2e/install.spec.ts`
  (desktop and mobile; offline in Chromium only), and additions to `community.spec.ts` and
  `courses.spec.ts`.
- **Production needs**: the VAPID keys, set on the server service on 2026-12-04 at the user's request.
- **Left open**: no push for the newsletter or orders; no per-space push setting apart from the
  bell's (push follows the bell); the offline page keeps one lesson, not a course; no install
  numbers in Analytics yet (a native wrapper waits on them).

### Part D in production (2026-12-04)

Live in #215 (2dc9c3f0); server and web deployed.
- Migration 0122_community-push is applied (123 in all); `community_push_subscriptions` exists.
- The three `VAPID_*` settings are set, so GET `/api/community/push` says push is on.
  `/manifest.webmanifest` and `/sw.js` are served.
- Template point 62: the site patch replaced the Kajabi and Circle comparisons.
- Fixed after launch in #216 (df42677a): the manifest's `short_name` took the first word of any
  name over 12 characters, and production's name carries a tagline, so phones labelled the site
  "React". `shortName` now stops at the tagline (`:`, `|` or a spaced dash) and keeps whole words
  up to 12 characters ("React SaaS").

### Part E (events on show: the feature page, series, sample events and the clip)

Built 2026-12-04 on `autopilot/102e-events-on-show`. Migration `0123_community-event-series`
(numbered at merge): `community_event_series` and `community_event_series_rsvps`; `series_id`
and `series_index` on `community_events` (unique together). Template point 63
(`template-versions.json`, refreshed at merge) for the new `features/events` page and the
changed community and demos pages. Closes part B's "recurring events" and "no sample events"
items.

- **The feature page**: `/features/events` in the catalogue (`feature-catalogue.ts`,
  `feature-index.ts`), the site template's feature page and `docs/public/63-events.md`, linked
  from `/features`, `/features/community` and the community's docs page; what members and
  admins can do, and the clip's slot (`::video{demo="events"}`).
- **Series**: weekly, fortnightly or monthly, picked in Admin → Community → Events when an
  event is made, with an optional last date. Each date is its own `community_events` row, so
  part B's answers, reminders, notices, replay and feed work on a date unchanged. Dates are made
  eight ahead (`seriesAhead`) by `extendSeriesIn` in the mail tick, before the reminders, at the
  anchor's wall-clock time in the series' zone (17:00 stays 17:00 over the clocks changing; a
  monthly fifth week reads as the last).
- **Answers**: **Answer for** picks **This date** or **Every date**. Every date answers each
  date still to come and the ones made later (a full date puts Going on its waitlist); one date
  can still be changed. The series row is locked first, then the dates in index order.
- **Changing a series**, the way Google Calendar does it: **This date** or **This date and the
  ones after it**. The admin form sends only the fields that changed. Following applies them to
  this date and the later ones that haven't started, never their notes, the chat's summary or
  the recording; a new time re-anchors the series there; a new last date cancels later dates
  people answered (they're told) and deletes the rest. Cancel and Delete ask the same and end
  the series at the date before. How often it repeats can't change after it's made (end it and
  start another), and agent drafts can't repeat.
- **Calendar files**: one VEVENT per date in the `.ics` and the feed, no RRULE, so a changed or
  cancelled date reads right in every calendar app.
- **The event page**: a past event shows **What was covered** (its notes, and the chat's summary
  under **From the chat**); an online event with no link yet says the host hasn't added it.
  The meeting and the replay sit in `EventStage`, the slot a live room (PRD 118 part C) can fill.
- **Sample events** (`event-samples.ts`, from `templateCommunity.events`): after the sample
  spaces, the site patch, `site:reset` and demo staging add **Office hours**, weekly on Thursday
  at 17:00 in the site's zone, in Questions, and a **Live lesson** six days ago in Announcements
  with notes, the chat's summary and the sample course's first lesson as its replay when that
  lesson exists. Hosted by the oldest admin who isn't banned. The honest option: both are online
  with no meeting link (the owner adds theirs), no stream and nobody made up to answer, so no
  third-party address is invented. Once only: skipped when any event exists, an admin has ever
  added or deleted one (the audit log), or they were added before; `--skip event-samples`
  leaves them out. The read-only demo reads their words only while they're still the
  template's (an owner's own words, links and the host stay hidden).
- **Tests**: `apps/server/tests/unit/community-events.test.ts` (series dates, labels, input),
  `apps/server/tests/integration/community-event-series.test.ts`,
  `apps/server/tests/integration/community-event-samples.test.ts`, `site-patch.test.ts`, and two
  new tests in `apps/web/tests/e2e/community-events.spec.ts`.
- **Left open**: a series' frequency can't change; an agent can't make a series; a series'
  dates past the eight ahead aren't in a member's feed until they're made; an every-date answer
  carried onto a new date doesn't recheck that the member can still read the space; clearing a
  series' last date can make again a date an admin deleted on its own; for a stream-only event
  the demo account sees "the host hasn't added the link" (its links are hidden); the demo masks
  the sample replay lesson's title.

### Part E in production (2026-12-04)

Merged as 87e90fcd (#219) and deployed. Production has 125 migrations (0124_community-event-series
adds `community_event_series`). The site patch applied template point 64: `/features/events` added
and seven pages replaced (home, features, demos, pricing, community, and the Circle and Kajabi
comparisons). Sample events: 9 rows, 8 of them in the weekly Office hours series, plus the past
live lesson with its replay. `/features/events` and `/docs/events` return 200. Signed out,
`/api/community/events` returns empty lists, as designed: no space is public.

The events clip (recipe `events` in `apps/web/tests/demos/recipes/teach.ts`, 18.1 s, recorded as
the admin) was published the same day with `pnpm demos:publish events --apply`: 9 files, 3.0 MB.
`/features/events` and `/docs/events` play it, and its MP4, WebM and captions load from `/media/`.
