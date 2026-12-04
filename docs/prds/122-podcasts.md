# PRD 122: Podcasts, with a private feed for paying members

## Goal

The user's call (2026-12-04):

> what other features are we possibly missing on the newsletter and community front- did we ever get
> events etc? Start up those subsections with autopilot to start delivery on some of the key
> things that we're missing there. Especially when we've got our competitor pages, we should
> start working on how we make our core product better

Substack, Patreon and Kajabi host podcasts with a private feed per paying member. Our Substack
import skips podcast episodes because there's nowhere to put them.

## Locked decisions

- An episode is a newsletter post with an audio file from the media library, so it gets the
  archive, the paywall and the email for free.
- A public feed carries free episodes with the tags Apple Podcasts and Spotify read; each paying
  member gets a private feed address, signed like the events calendar feed, that they can reset.
- The Substack import brings podcast episodes once this ships.

## Acceptance criteria

1. WHEN an admin publishes an episode THE SYSTEM SHALL show it with a player on its page and add
   it to the right feed.
2. WHEN a paying member opens **Listen in your podcast app** THE SYSTEM SHALL give them their
   private feed address; a cancelled member's feed SHALL stop carrying paid episodes.
3. The public feed validates against Apple's podcast requirements.

## Parts

- **Part A**: episodes, the player, public and private feeds, and Substack podcast import.

## Tasks

- Read PRD 100 (posts, paywall, imports), the media library and the events signed feed.
