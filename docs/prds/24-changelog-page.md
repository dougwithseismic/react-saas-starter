# PRD 24: Public changelog page and "what's new" marker

## Goal

Buyers judge a starter by whether it's alive. The repo already keeps `CHANGELOG.md`, one entry
per user-visible change, written in the same commit as the change. Show that list on the public
site, and tell returning visitors and signed-in users when something new has shipped, without
keeping a second copy anywhere.

## Locked decisions

- **One source.** The page reads `CHANGELOG.md` at run time through the server. Its entries
  aren't editable in the page editor; the labels around them are.
- **Public endpoint.** `GET /api/changelog` returns days newest first, each with entries
  (`title`, `kind` New/Improved/Fixed, `points`, `tryIt`). PRD numbers are dropped from titles.
  Cached for five minutes. DTOs and the parser live in `packages/contracts/src/changelog.ts`.
- **A site page like the others.** A `ChangelogFeed` block and a `changelog` template page at
  `/changelog`, linked from the header and the footer's Resources column. The header drops its
  "Home" link to make room (the logo links home).
- **The marker is a UI preference.** The latest day seen is kept in `useUiStore`
  (`changelogSeen`, persisted). Links to the changelog show "New" while the latest day is under
  30 days old and newer than what this browser has seen; opening the page clears it.

## Acceptance criteria

- WHEN anyone opens `/changelog` the system SHALL list every day in `CHANGELOG.md`, newest
  first, each entry with its kind, headline, bullets and where to try it.
- WHEN `CHANGELOG.md` is missing the system SHALL serve an empty list and the page SHALL say so.
- WHEN the latest day is under 30 days old and newer than the visitor's last visit to the page
  the system SHALL mark the header's Changelog link and the app sidebar's "What's new" link.
- WHEN the visitor opens the changelog the system SHALL clear the marker until a newer day ships.
- WHEN a new entry is merged and deployed the page SHALL show it with no other change.

## Implementation Notes

Shipped 2026-11-28 (9ef2113), live at https://starter.withseismic.com/changelog.

- `parseChangelog` in contracts; `apps/server/src/modules/changelog` serves `GET /api/changelog`
  (`public, max-age=300`), reading the file once (every request in development). The server
  image copies `CHANGELOG.md`.
- `ChangelogFeed` block and the `changelog` template page; the header's Home link made way for
  Changelog, which also sits under Resources in the footer.
- Only bullets that start with "Try it:" become `tryIt`; one that mentions it midway stays a
  point so its sentence reads whole.
- Production: the page was inserted and the header and footer patched (draft and published)
  through `railway ssh`, with Doug's admin as `updated_by`. 2 days, 14 entries on launch.
- Found while checking: the editor's Sections list offered SiteNav and SiteFooter, so a page could
  hold a second header (the local home page had one). Fixed in 09832d0: not insertable, and
  public rendering drops them from page bodies.
- Open: no agent tool reads the changelog yet; the editor still shows a stray header block in a
  page so an admin can delete it.
