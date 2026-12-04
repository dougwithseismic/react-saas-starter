# PRD 124: Questions before joining, and profile fields you choose

## Goal

The user's call (2026-12-04):

> what other features are we possibly missing on the newsletter and community front- did we ever get
> events etc? Start up those subsections with autopilot to start delivery on some of the key
> things that we're missing there. Especially when we've got our competitor pages, we should
> start working on how we make our core product better

Skool, Circle and Mighty let owners ask questions before someone joins and approve them, and
let them add their own fields to member profiles. Ours can do neither.

## Locked decisions

- Join questions apply to the whole community or to one space; answers go to an approval queue
  in Admin → Community, beside the moderation queue.
- Profile fields are text, a choice or a link, set in Admin → Community, shown on profiles and
  in the member directory, and filterable there. Each can be private to admins.
- Approval and fields are checked on the server; Better Auth still owns sign-up.

## Acceptance criteria

1. WHEN someone asks to join a community or space with questions THE SYSTEM SHALL collect their
   answers and hold them until approved; approving or declining SHALL tell them.
2. WHEN an admin adds a profile field THE SYSTEM SHALL ask members for it on their profile and
   show it in the directory, with a filter.
3. The read-only demo account sees questions and fields but not members' answers.

## Parts

- **Part A**: join questions with approval, and custom profile fields.

## Tasks

- Read PRD 101 (profiles), PRD 102 (spaces, directory, moderation queue) and handbook 45.

## Notes (part A)

- Requests wait in the community's own moderation queue (`/community/moderation`, **Asking to
  join**), not a second list in Admin: a space's moderators decide that space's requests and
  most of them never open Admin. Admin → Community → **Joining** shows how many wait and links
  to the queue.
- Turning approval on lets in everyone already taking part (the community's visitors, or a
  space's authors and readers), so it never shuts out an active member. Turning it off lets in
  everyone waiting. A decline holds for 7 days (`joinRetryDays`).
- The read-only demo account isn't asked and can't moderate, so it has no queue. On a member's
  page it sees which fields there are with the answers hidden (`privacyFor`), and in Admin →
  Users the same.
- A directory filter on a private or deleted field is ignored rather than matching nobody, so an
  old link still works and says nothing about private answers.
- Handbook: [Community → Joining](../handbook/45-community.md#joining) and
  [Members' home → Profiles](../handbook/44-members-home.md#profiles).

### Part A in production (2026-12-04)

- Merged as b7cb86b3 (#224); server and web deployed 21:43Z. Production has 126 migrations, the
  `community_join_requests`, `member_profile_fields` and `member_profile_values` tables, and the
  `join` column on `community_settings` and `community_spaces`. No requests or fields yet:
  approval is off until an owner turns it on.
- `/api/admin/members/profile-fields` answers 401 signed out; `/docs/the-community` describes
  asking to join and profile fields.
- Fixed after the lead's review, before merge: showing a private field clears its answers (they
  were given as private), and turning on a space's approval also lets in its followers, people
  who reacted or answered its events, and every visitor its rule lets read it now.
- Left open: level-locked courses ignore community approval (levels are also earned from
  courses), and members-only profiles open to any signed-in account (this predates the PRD).
