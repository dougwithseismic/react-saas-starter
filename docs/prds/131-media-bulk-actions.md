# PRD 131: Bulk actions in the media library, safe for what's in use

## Goal

The user, 2026-12-06: "We'll want to be able to bulk edit from somewhere like the images because
sometimes you just want to … delete them all, but then they might be used elsewhere. There are
lots to think about there."

Admin → Media handles one file at a time. Each file already knows where it's used (**Used on**,
`usages()` in `modules/media/service.ts`), and deleting one in use is refused with 409
`MEDIA_IN_USE` naming the places. Clearing out a library is still file by file.

## Locked decisions

- **Usage decides, in bulk as it does singly.** A bulk delete removes the files nothing uses and
  holds back every file in use. No "delete anyway" in the first part.
- **Say what was held back, and where.** The result lists each held file with the places it's
  used, each linking to its editor, so the admin can take it off those pages and try again.
- **Checked on the server, per file, at delete time.** The list a browser sent may be stale;
  the server re-checks each file's usage inside the delete, as the single delete does.
- **Undo is the bin, not a toast.** Deleting files is permanent in the bucket. Part B looks at a
  30-day bin before bulk delete takes "delete anyway".

### Part A: select, filter, delete the unused

- Tiles take ⌘/Ctrl-click and ⇧-click, "Select all" selects what the filter shows, and a bar
  says how many are selected with Delete, Move to folder and Clear.
- A **Used** filter: All, In use, Unused. Unused is computed on the server.
- Bulk delete asks once ("Delete 14 files? 3 are in use and will be kept"), then reports what
  was deleted and what was kept, with where each kept file is used.
- The editor's picker and the Insert tab's images show the same In use mark.

### Part B: the bin, and replacing in bulk

- Deleted files go to a bin for 30 days, restorable, their addresses kept.
- "Replace everywhere" for one file's uses with another file, in one step with a preview.

## Acceptance criteria (part A)

- WHEN several files are selected and Delete is confirmed, the system SHALL delete those no page,
  answer, form, setting or pending agent edit uses, keep the rest, and list each kept file with
  its uses.
- WHEN a file becomes used between the selection and the delete, the system SHALL keep it.
- WHEN the Unused filter is on, the list SHALL hold only files with no use, across pages.
- WHEN a viewer (not an admin) calls the bulk routes, the system SHALL answer 403.

## Tasks

Written in full when reached.

## Implementation Notes

(filled in after shipping)
