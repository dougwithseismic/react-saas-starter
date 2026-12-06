---
title: Page history
summary: Every time you publish a page it's kept as a version. Compare any version with your draft or the live page, see exactly what changed, and restore it to the draft.
section: Your site
covers-features: page-history
covers-api: Compare
sources: apps/server/src/modules/pages/version*.ts, packages/contracts/src/page-versions.ts, packages/contracts/src/tree-diff.ts, apps/web/src/features/admin/page-history*.tsx
---

Each time you publish a page, the page as visitors saw it is kept as a version: its content, title, description and its search and sharing settings, with who published it and when. The header, footer and not-found page keep versions too. Nothing changes for visitors until you publish, so you can look back and bring an old version back without any risk.

::video{demo="page-history" title="Page history"}

## Open a page's history

- In the page editor, click the **History** button (the clock) in the top bar.
- In **Admin → Pages**, select a page. Its details show the latest three versions under **History**; click one, or **Open history** for all of them.

The list shows the newest version first, grouped by day. Each version says when it was published, who published it and what changed since the one before, such as "Changed 3 blocks, title". The version visitors see now has a **Live** badge.

Move through the list with the up and down arrow keys. The address in your browser includes the version you're looking at, so you can share it with another admin or come back to it.

## Compare a version

Select a version to see it next to your draft, laid out at the same width so they scroll together. Every block that differs is outlined:

- **Amber**: changed (its text, link, image or style);
- **Green**: only on the right, added since;
- **Red**: only in the version, taken out since;
- **Dashed blue**: moved.

Switch **Compare with** to **Live** to see the version next to what visitors see now instead of your draft. Use the Desktop, Tablet and Phone buttons to compare at another width.

Next to the previews (under the **differences** button on smaller screens), the list of changes shows each page setting that differs, before and after, and each block that differs. Click a block to scroll both previews to it.

## Restore a version

Click **Restore to draft**. The version's content, title, description and search and sharing settings replace your draft; the page's address stays as it is. Nothing goes live yet: you'll see "Restored to draft — publish to make it live", and the editor shows the restored page so you can check it or keep editing. Publish when you're ready.

Changed your mind? Click **Undo** in that message to put your draft back as it was. If someone changed the draft after the restore, Undo won't overwrite their change.

Restoring is recorded in **Admin → Audit**. The button is greyed out when your draft already matches the version.

### Images and files in an old version

A version keeps the addresses of the images and files the page used then. The [media library](/docs/the-media-library) may have moved on since, so a restore checks each one:

- A file you've since **replaced everywhere** comes back as the file you replaced it with, even if it was replaced more than once. If you deliberately put the old file back on the page and published again, versions from then on keep it.
- A file that's in the **bin** is taken out of the bin, with its poster or captions, since your draft uses it again.
- A file that's been **deleted** can't come back. The restore still goes through, and a notice tells you how many files are missing and their addresses, so you can pick others before you publish.

The versions themselves are never changed, only the draft you restore into. So a version's preview still shows a replaced file as it was, and counts it as a difference. When that's the case, a line above the list of changes says how many files were replaced since and that restoring keeps the replacement.

## Good to know

- The last 100 versions of each page are kept. Older ones are cleared out once a week.
- Publishing a page again without changing anything doesn't add a version.
- Pages that were live before history was kept start their history the next time you publish them: what visitors saw until then becomes version 1, so you can always go back to it.
- Deleting a page deletes its history too.
- Translations of a page don't have their own history yet.
- Admins and viewers can look through history; only admins can restore.
- A scheduled publish is kept as a version like any other, in the name of the admin who scheduled it. See [Preview links and scheduled publishing](/docs/preview-links-and-scheduling).
