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
