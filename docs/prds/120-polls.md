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

## Tasks

- Read PRD 100 (newsletter tokens, blocks), PRD 102 A (posts) and PRD 97 (the rich text editor).
