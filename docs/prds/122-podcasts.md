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
