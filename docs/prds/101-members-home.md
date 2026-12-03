# PRD 101: Members' home

## Goal

The user, 2026-12-01: "One place for a member's courses, downloads, membership, orders and email
settings. Member profiles. Comments on lessons and posts, with moderation: the first taste of
community."

Today a buyer lands in the SaaS app shell after signing in. That's right for a software product,
but wrong for someone who joined a creator's membership. Members' home is the member's side of
the site:
- it uses the site's own header, footer and styles;
- it holds everything they've bought or joined;
- it's where they first meet other members, through comments.

## Market gaps this aims at

(From `docs/MARKET.md`, creator platforms, 2026-12-01.)

- **Members live in the platform's app, not the creator's.** Skool and Kajabi put many creators in
  one app. An app under the creator's own brand costs $399 a month on Kajabi and needs custom
  pricing on Circle and Mighty Networks. Here it's the creator's own site, with no app fee.
- **Shared homes confuse members.** Podia's June 2026 rebuild drew complaints about accounts and
  notifications mixed across creators. Here there's one creator per site.
- **Cancelling is painful** on Substack and Skool. Members' home puts orders, receipts,
  cancellation and email settings in one self-serve place.
- **Events and live rooms open in a web view** in Kajabi's app. Ours are pages of the site.

## Locked decisions

### Members' home

- `/home` (the address can be changed in site settings) is rendered with the site's header, footer
  and styles. It's an editor-designed system page, so it looks like the site, and server-rendered
  for the signed-in member.
- Signing in from the site returns there, unless the member came from a page they should go back
  to.
- The SaaS app shell is still where an organisation's admins and product users go. The site owner
  chooses where members land: members' home, the app, or the page they came from.
- Sections show only when they have something in them:
  - **Continue:** the course and lesson to resume (PRD 99), with the video position.
  - **Courses:** enrolled courses with progress, and those a plan includes but they haven't
    started.
  - **Downloads:** digital products (PRD 93C) with fresh expiring links, and gated downloads
    from the audience.
  - **Membership:** their plan, what it includes, renewal date, and a Manage billing button
    (Stripe's billing portal), plus upgrade options read from billing's plans. Cancelling is
    never hidden: "Cancel membership" is in plain sight and takes two steps.
  - **Orders:** store orders with status, items, receipts and tracking (PRD 93C).
  - **Email:** newsletter topics and frequency, digest settings (PRD 102), and unsubscribe from
    all.
  - **Profile:** see below.
- Empty states are useful, not apologetic. A member with nothing yet sees what the site offers:
  free courses, the newsletter and products.
- On a phone it reads as an app home: a big Continue card, then sections, with the site's mobile
  navigation.

### Profiles

- Each member has a **profile**:
  - display name, avatar (uploaded to the media library's private bucket, cropped), short bio,
    location (optional) and links;
  - visibility: **members only** (default), **public**, or **hidden**.
- Profiles show on comments (and later in PRD 102's community and directory).
  - A public profile has a page at `/members/<handle>`, not indexed by default.
  - Handles are unique and can be changed once a month. The old handle redirects.
- Admins can edit or reset a profile that breaks the rules. This is audited.

### Comments on lessons and posts

- A **Comments** section on course lessons (PRD 99) and newsletter posts (PRD 100). Site owners
  can turn it on or off per course, per post or for all.
- Who can comment:
  - **Lessons:** members with access to the course.
  - **Posts:** signed-in members, or paid members only (a setting).
- Comments:
  - are written in a compact version of PRD 97's editor (bold, italic, links, code, lists, no
    headings or images);
  - are threaded one level deep;
  - can be edited for 15 minutes, with an "edited" mark after that;
  - can be deleted by their author.
- **Reactions:** one "helpful" reaction (a heart), with a real count.
- The teacher's or author's comments are marked as theirs. A comment can be pinned.
- Comments are rendered on the server for posts (good for readers and search, with the commenter's
  name only). For lessons they're behind access like the lesson.

### Moderation

- **Settings:**
  - hold a member's first comment for approval (on by default);
  - a blocked words list;
  - links held for review from members under N days old;
  - rate limits (e.g. 5 comments in 10 minutes).
- **Reporting:** a Report menu on every comment, with a reason.
- **Admin → Comments:**
  - a queue of held and reported comments, plus all comments with filters;
  - one-key actions: approve, hide, delete, and mute a member for a day, a week or for good.
  - Every action is audited.
- **Notifications:**
  - Replies to your comment, and comments on your post or lesson (for authors and teachers),
    send an email, which members can turn off in Email settings.
  - New held comments notify admins in Admin and by the alert channels (PRD 82).
- **Spam:** a honeypot, the rate limits, and a disposable email check at sign-up. Commenting
  needs a confirmed email.

### Agents

MCP tools:
- `list_comments` (with filters);
- `moderation_queue`;
- `moderate_comment`, which needs `role` admin;
- `summarise_feedback` (read-only, to draft a lesson update from what members asked).

## Acceptance criteria

- WHEN a member signs in from the site THEN they SHALL land on members' home in the site's look,
  with Continue showing their last lesson and video position.
- WHEN a member has orders, downloads, a plan and courses THEN each section SHALL list them. A
  download link SHALL be fresh and expire.
- WHEN a member has nothing THEN members' home SHALL show what the site offers instead of empty
  sections.
- WHEN a member sets their profile to public THEN `/members/<handle>` SHALL show it, with
  `noindex`. WHEN set to hidden THEN their comments SHALL show their display name only, with no
  link.
- WHEN a new member posts their first comment THEN it SHALL be held for approval and visible only
  to them, marked "Waiting for approval".
- WHEN a comment is reported THEN it SHALL appear in Admin → Comments' queue. Hiding it SHALL
  remove it for everyone else at once, AND the action SHALL be audited.
- WHEN someone replies to a member's comment THEN that member SHALL get one email, unless they've
  turned replies off.
- WHEN members' home and comments are used on a 390px phone THEN nothing SHALL overflow. Comment
  actions SHALL be reachable with one thumb.

## Parts

- **Part A: members' home and profiles.**
  - `/home` with Continue, Courses, Membership, Email and Profile.
  - Downloads and Orders show when PRD 93C is live.
  - Profiles and `/members/<handle>`.
  - The landing choice.
  - Docs and changelog.
- **Part B: comments and moderation.**
  - Comments on lessons and posts.
  - Reactions and pins.
  - Moderation settings, Admin → Comments, reports, mutes and the audit.
  - Reply emails.
  - Agent tools.

Part A depends on PRD 99 part A. Part B needs PRD 99A and PRD 100A.

## Implementation Notes

### Part A1 in production

Live 2026-12-02 as f6d58abb (#139). Migration 0086_members-home adds `site_settings.members_home`.

- `/home` is a system page (`account/members-home`) built from blocks in the page editor. The site patch added it in production (template point 39), and `/api/site/members-home` reports `{"path":"/home","landing":"home","ready":true}`.
- Landing after sign-in is decided by `apps/web/src/features/members/landing.ts`:
  - sign-ins that start on the site go to `/home` once its page is published, and to the app until then;
  - admins and viewers always land in the app;
  - social, emailed-link and SSO sign-ins pass through `/sign-in/done`, which uses `safeRedirect`. `signInOrigin` rejects anything not starting with `/` and anything starting with `//`.
- Upgrade bills the workspace the paywall would bill. Subscribe needs a verified address.
- Checked in production as the demo viewer: `/home` shows the welcome, Account, the newsletter card (unverified address), and Start here with the store's products.
- Handbook: `docs/handbook/44-members-home.md`.
- Open: part A2 (profiles and `/members/<handle>`). Whether staff should be able to opt in to landing on `/home` is a question for the user.

### Part A2 built

Profiles and `/members/<handle>`. Migration 0098_member-profiles adds `member_profiles` (one row per member who saved, deleted with the account) and `member_handle_redirects`. Template point 46 adds the Member's page (`account/member-profile`) and a Profile section on members' home; the site patch adds the page and replaces members' home only where it's unedited.

- Members edit their profile in members' home's **Profile** section (`MembersProfile` block): photo, display name, handle, bio (300), location, up to five https links, and who sees it (members only by default, public, hidden). A1 had no Profile section, so A2 added the block to the template.
- The photo is uploaded to the media library as a private file in the **Profiles** folder, cropped on the server to a 512 px square WebP without metadata. Its link is signed for that one file and stays the same until the end of the next day, so a public profile's photo shows to signed-out visitors and pages cache, without opening any other private file.
- `/members/<handle>` is served by the Member's page with `noindex` and `public, max-age=60`; it holds no one's details. The browser reads `GET /api/members/profiles/{handle}`, which answers the profile as that visitor may see it, `moved` for an old handle (to whoever may see the profile), or 404 without saying whether it exists; the page then replaces the address. No old handle gets a real 301, which browsers keep, since a handle can be live again (taken back, or freed by a reset).
- Who sees it: members only shows to signed-in accounts (not the read-only demo login, PRD 114, except the demo's own members), public to anyone, hidden to the member and admins only. A banned member's page shows to admins only.
- Handles: unique across current and old handles (claimed under an advisory lock), reserved words refused, a change at most once in 30 days with the old one redirecting. A member can take back their own old handle.
- Community posts (PRD 102) show the author's profile name, and its photo (or, without one, the account's picture) and a link as it allows; hidden shows the name only. This is the acceptance criterion's "display name only, with no link", ahead of part B's comments. Mentions, the mention picker and the reactions list still use account names.
- Admin → Users has a Profile section. Admins change any field, take the photo off or reset the profile (new `member-…` handle, old addresses gone, visibility kept); each is audited (`user.profile_updated` with the fields' names, `user.profile_reset` with the old handle). A `viewer` gets a real member's names by their initials, the handle by its first letter, visibility and dates, with the bio, location, links and photo masked by the server through PRD 114's `privacyOf`; the demo's sample members read in full. Community authors drop the profile link for it, and Admin → Media leaves the Profiles folder out for it.
- Decisions: an admin's handle change leaves no redirect and doesn't start the member's month. A missing or private profile renders the page's "No profile here" text with a 200 and `noindex`, so the page can be designed in the editor. Page comment threads (which can now belong to a component, PRD 111A) don't show profiles yet; that's part B.
- Known gaps: a deleted account's photo stays in the media library (its uploader set to none) until deleted there.
- Handbook: `docs/handbook/44-members-home.md` (Profiles), with notes in 45 (community), 37 (media) and 22 (admin panel), and `docs/public/50-the-admin-panel.md`.

### Part B built

Comments on lessons and posts, Admin → Comments, reports, mutes, reply emails and agent tools. Migration 0110_comments adds `comments`, `comment_reactions`, `comment_reports` and `comment_settings`, and three switches with defaults: `courses.comments`, `newsletter_posts.comments` and `community_member_settings.comment_emails`. Template point 52 (51 is the GBP change to `/pricing`'s prices, from billing.ts): the section itself is part of the lesson player and the post block, not a page block, but the new `comment.held` alert adds a line to `/integrations/slack`'s list of alerts, so the site patch brings that page up to date where it's still the template's copy.

- **Who reads and writes.** A lesson's comments are read with the lesson: its course's access or a free preview, else a 404 and no section. A published web post's are read by anyone. Writing needs a confirmed email address, an account that isn't read-only, and no community mute or ban. Lessons also need access. Posts are open to anyone signed in, or to paid plans, as Settings says.
- **Holds.** A first comment, a blocked word or a link from a new account waits. Admins, teachers and post authors never wait. The rate limit is the setting (5 in 10 minutes by default) under a fixed 30 in 10 minutes per address. A honeypot field drops a bot's comment silently.
- **Reports and mutes reuse the community's (PRD 102 part A2).** Reports use the community's reasons and report form. A comment report never names who reported. Admin → Comments' Mute writes `community_mutes` everywhere, so one list says who can't write.
- **Server render.** A post's comments come with the page's server render, read as someone signed out: display names only, no write box. The browser reads them again with the session (`staleTime: 0`) and only then shows the write box and actions. `When` suppresses the hydration warning for relative times. Lessons aren't prefetched.
- **Admin → Comments** (`/admin/comments`, after Community, with a warning count of held plus reported):
  - the queue, with keys A, H, L, P, D, J and K;
  - All, with state, kind and search in the URL;
  - Settings.
  - Every action is audited (`comment.*`). `moderate_comment` adds the same `comment.*` entry beside its `agent_tool.called`. A held comment raises the `comment.held` alert.
- **Emails.** Reply and comment emails are a fourth stage of `community/mail.ts`, through the newsletter's sending, claimed once each. Members turn them off in members' home (**Comments** card) or by one-click topic (`reply`, `comments`).
- **The read-only demo login** gets real members by initials, with bodies hidden, in the section, Admin → Comments and the agent tools (`comments/privacy.ts`).
- **Agent tools:**
  - `list_comments`, `comment_moderation_queue` (renamed from the PRD's `moderation_queue` beside the community's `community_moderation_queue`), `moderate_comment` (writes, off until turned on) and `summarise_feedback`.
  - All are for admins.
- **Decisions:**
  - pins are admin-only (teachers and authors are marked but don't pin);
  - turning comments off hides the section from members and deletes nothing, and admins still see what's there, marked "Comments are off here";
  - a held reply closes its composer and shows in place, marked "Waiting for approval";
  - a lesson's comments open with the lesson: its timing (PRD 40, part B1) seals the thread as it seals the lesson (`courses.lessonReleased`);
  - a heart is joining in, so only someone who can write there hearts (a muted member can't); taking one back always works.
- **Known gaps:** a lesson or post shows its first 200 top-level comments, with a note when there are more. The comment emails send nothing until the newsletter's sending is set up. Comments' mutes write the community's `community_mutes` rows themselves (with day choices of their own) rather than through the community service's mute.
- Handbook: `docs/handbook/44-members-home.md` (Comments), with notes in 45 (community: shared mutes, the email stage), 32 (agent tools), 22 (admin panel: waiting counts, read-only masking), 40 (courses' switch) and 41 (posts' switch). Public docs: 24 (courses) and 56 (newsletter).

**Part B in production (2026-12-03).** Live in #195 (7a8736ab); server and web deployed. Production has 111 migrations and the `comments`, `comment_reactions`, `comment_reports` and `comment_settings` tables. The site patch replaced `/pricing` (template point 51, the GBP prices from billing.ts, which #191 changed without recording a point) and `/integrations/slack` (point 52); the dry run after it found 113 pages up to date. Signed out, `/api/admin/comments`, `/api/admin/comments/settings` and `/api/comments/email-settings` return 401, and `/pricing` shows £0, £15 and £8. Before merging, the comments e2e failed once on a phone: Save moved while the setting changes applied, so the test now waits for both changes before pressing it.
