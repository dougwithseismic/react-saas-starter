# PRD 122: Podcasts, with a private feed for paying members

## Goal

The user's call (2026-12-04):

> what other features are we possibly missing on the newsletter and community front- did we ever get
> events etc? Start up those subsections with autopilot to start delivery on some of the key
> things that we're missing there. Especially when we've got our competitor pages, we should
> start working on how we make our core product better

Substack, Patreon and Kajabi host podcasts with a private feed per paying member. We can't host
one.

## Locked decisions

- An episode is a newsletter post with an audio file from the media library, so it gets the
  archive, the paywall and the email for free.
- A public feed carries free episodes with the tags Apple Podcasts and Spotify read; each paying
  member gets a private feed address, signed like the events calendar feed, that they can reset.

## Acceptance criteria

1. WHEN an admin publishes an episode THE SYSTEM SHALL show it with a player on its page and add
   it to the right feed.
2. WHEN a paying member opens **Listen in your podcast app** THE SYSTEM SHALL give them their
   private feed address; a cancelled member's feed SHALL stop carrying paid episodes.
3. The public feed validates against Apple's podcast requirements.

## Parts

- **Part A**: episodes, the player, and the public and private feeds. (Importing episodes from
  Substack is parked with the other imports, the user's call 2026-12-04.)

## Tasks

- Read PRD 100 (posts, paywall), the media library and the events signed feed.

## Implementation Notes

### Part A built (2026-12-04)

- An episode is `newsletter_posts.episode` (jsonb, `episodeSchema`), not its own table, so the
  post's save, publish, archive, paywall and email carry it. Migration `0126_podcasts` adds the
  column, `newsletter_podcast` (the show, one row) and `newsletter_podcast_feeds` (a nonce per
  member). No new environment variables: private feed addresses are signed with the server's
  secret, as the events calendar feed's are.
- Audio is a new media kind (`audio`: MP3, and M4A by its `M4A `/`M4B ` brand; 100 MB), and
  `/media` refuses it, so every play goes through `/newsletter/podcast/…`, which checks the lock
  on each request. That is what makes acceptance criterion 2 hold for audio links already in a
  podcast app, not only for the feed's list.
- The private feed reads the member's plan on every fetch (`viewers.ofMember`, the paywall's
  own check), so cancelling drops paid episodes with no job or webhook listener of its own.
- Criterion 3 is checked in the unit test (well-formed XML, the channel and item tags Apple
  requires, `true`/`false` explicit, escaping) and by Admin → Podcast's checks (description,
  1400 px artwork, a category from Apple's list, a free episode). It hasn't been through Apple's
  own validator, which needs the show live on a public domain.
- Different from the PRD as written: the email links to the post's player instead of carrying
  audio; the demo login (read-only) gets no private feed; feeds answer 404 until the newsletter's
  post page is published. No `/features` page or demo recipe (the PRD asks for neither).
- Parked: importing episodes from Substack (the user's call, 2026-12-04).

### Part A in production (2026-12-04)

- Merged as 8253650e (#223); server and web deployed 22:25Z. Production has 127 migrations
  (`0126_podcasts`, renumbered at merge after PRD 124's 0125), the `newsletter_podcast` and
  `newsletter_podcast_feeds` tables and `newsletter_posts.episode`. No episodes yet.
- `/newsletter/podcast.xml` answers 200 as `application/rss+xml` with the show's channel (no items
  until an episode is published); `/api/newsletter/podcast` gives the feed address;
  `/api/admin/newsletter/podcast` answers 401 signed out; `/docs/the-newsletter` covers podcasts.
- Fixed after the lead's review, before merge: M4V exports sniff as video before the M4A check,
  podcast audio and artwork carry the media library's cross-origin resource policy, artwork is
  re-sniffed and decoded under the media pixel limit in the image queue (a failure is retried
  after 10 minutes), the first private feed address is the same for two tabs at once, and free
  audio caches for 5 minutes.

