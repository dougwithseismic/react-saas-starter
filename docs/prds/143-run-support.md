# PRD 143: Run support well: saved replies, ratings, reports and leaving with it

## Goal

Once chats come in, a team needs to answer fast and the same way twice, know how it's doing, and
keep the history when someone leaves. These are what Intercom, Crisp and Help Scout buyers expect
before they'd switch (`docs/MARKET.md`, Support chat).

## Locked decisions

- **Saved replies**: titled snippets with `{first_name}`, inserted with `/` in the composer;
  shared by the team; an agent tool lists them.
- **Assignment**: round-robin among admins marked available, or none; a conversation unanswered
  for 10 minutes in office hours emails the assignee or every admin once.
- **Rating**: after a conversation is resolved, the customer's panel and the reply email ask
  "How did we do?" (good, okay, bad, and a comment), once per conversation.
- **Reports**: Admin → Support → Reports: conversations by day, first response time and time to
  resolve (median and 90th percentile, in office hours), ratings, and per admin; CSV.
- **Leaving with it**: conversations in PRD 134's owner export, an import of past conversations
  from a CSV in a documented shape, and a transcript the customer can email themselves. Account
  deletion removes the person's conversations' messages and keeps the team's counts.
- **Snooze**: a conversation can be snoozed until a time, then comes back as Open.

## Acceptance criteria

To be written when the PRD is reached (after PRD 140 B).

## Implementation Notes

(Filled in after shipping.)
