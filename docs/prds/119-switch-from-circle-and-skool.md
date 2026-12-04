# PRD 119: Switch from Circle and Skool in an afternoon

**Parked (2026-12-04).** The user: "i dont really care so much about importing from other platforms right now because its more to upkeep know. but lets deliver everything thats planned". Kept for later; not in the queue.

## Goal

The user's call (2026-12-04):

> what other features are we possibly missing on the newsletter and community front- did we ever get
> events etc? Start up those subsections with autopilot to start delivery on some of the key
> things that we're missing there. Especially when we've got our competitor pages, we should
> start working on how we make our core product better

`docs/MARKET.md`'s switching table names Circle and Skool, but today our comparison pages say
"your agent writes a script". Creators won't move a community they can't bring with them.

## Locked decisions

- Imports read the platforms' own member exports (CSV), checked row by row in a dry run before
  anything is written, like the newsletter import (PRD 100 C1).
- Members get accounts without passwords through Better Auth, the way the course import does
  (PRD 99 C2); they set their own sign-in.
- Skool doesn't export payments, so a paying Skool member is offered a re-subscribe with a free
  bridge period (prepaid plan terms, PRD 93 D2) covering the time they've already paid for.
- Circle members paying through the creator's Stripe are reattached the way newsletter
  subscribers are (PRD 100 C3); Stripe's webhook stays the only writer of subscription state.
- Nobody is emailed by the import itself; the admin sends the welcome when ready.

## Acceptance criteria

1. WHEN an admin uploads a Circle or Skool member export THE SYSTEM SHALL show each row as new,
   matched or a problem, and the spaces or groups mapped to ours, before writing.
2. WHEN the admin imports THE SYSTEM SHALL create the members, give them their spaces' access and
   levels where the export has them, and report what was skipped.
3. WHEN the admin sends the welcome THE SYSTEM SHALL email each imported member a sign-in link,
   and paying Skool members a re-subscribe link with their bridge period.
4. Re-running an import SHALL add only what's new.

## Parts

- **Part A: members** from Circle and Skool, spaces mapping, the welcome and the bridge period.
- **Part B: posts** where an export or API offers them (Circle's posts and comments), with
  authors matched to imported members.

## Tasks

- Read PRD 100 C1 and C3, PRD 99 C2, PRD 93 D2, handbook 45 and the Circle and Skool pages.
- Update the Circle and Skool comparison pages' switching steps when it ships.
