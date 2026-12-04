---
title: Comments and presence
summary: Pin comments to any block in the page editor, mention a teammate to email them, and see who else has the page open, with a calm warning when someone else is editing it.
section: Your site
covers-features: comments
covers-api: Page comments
sources: apps/server/src/modules/pages/comment*.ts, apps/server/src/modules/pages/presence.ts, packages/contracts/src/page-comments.ts, apps/web/src/features/editor/comments/**
---

Leave feedback where it belongs: on the block itself. Comments sit on the page in the editor, next to the heading, image or button they're about, and visitors never see them. The editor also shows who else has the page open, so two people don't overwrite each other's work.

::video{demo="comments" title="Comments and presence"}

## Leave a comment

1. Open a page in the editor.
2. Click the **Comment** button (the speech bubble beside Select) at the bottom of the canvas, or press **C**.
3. Click anywhere on the page. A pin drops there and a box opens for your comment.
4. Type your comment and press **Enter** to post it. **Shift+Enter** starts a new line.

If a comment, reply or edit doesn't save (say the connection drops), you'll see why and your text comes back so you can try again. Pressing **Escape** in a box you've typed in doesn't throw the text away: the first press leaves the box and keeps it, a second closes. Clicking elsewhere on the page while a new comment is half-written takes you back to it instead of starting another.

While comment mode is on, clicks drop pins instead of selecting or editing blocks, dropped images aren't added to the page, and the right panel lists the page's comments. Press **Escape**, or click **Select**, to go back to editing.

A comment is pinned to the block you clicked and to the width you were looking at (Desktop, Tablet or Phone), so it shows at that width, follows the block when the layout changes and stays put as you scroll. If the block is later deleted, the pin stays where it was and says it's **on a removed block**.

Comments are plain text, up to 2,000 characters. Web addresses become links. A page can have up to 500 open comment threads; resolved ones don't count, so resolve some to make room.

## Mention a teammate

Type **@** and start typing a name. Pick an admin from the list with the arrow keys and **Enter**, or click them. When you post, everyone you mention gets an email with your comment and a link that opens the editor right at that comment.

- You never get an email for your own comment.
- Editing a comment to add a mention emails only the people you added.
- Only admins can be mentioned. If someone you mentioned later stops being an admin, their name stays in the comment as plain text.
- Mention emails need email to be set up on your server; without it, the comment is still posted and nobody is emailed.

## Reply, resolve and tidy up

Click a pin to open its thread. Reply at the bottom, the same way you post.

- **Resolve** (the tick) when it's dealt with. Resolved threads leave the page and the list; turn on **Show resolved** in the comments panel to see them again, and **Reopen** one if it needs more work.
- **Edit** or **Delete** your own comments from the **⋯** menu. Deleting the first comment in a thread deletes the whole thread, after you confirm.
- Any admin can delete a whole thread once it's resolved, or when the person who started it has left or is no longer an admin, so old threads can always be cleared up.
- A blue dot on a pin, in the list and on the Comment button means someone replied since you last looked. Opening the thread clears it.

Click a thread in the comments panel to jump to it: the canvas switches to the right width, scrolls to the pin and selects its block. The address in your browser includes the open thread, so you can copy it and send it to a teammate.

## See who's here

When someone else has the page open in the editor, their avatar appears in the top bar, beside the save status. Hover it to see whether they're **editing** or just **viewing**; a green dot means editing. In **Admin → Pages**, a page someone has open shows their avatar on its row.

Avatars update every 20 seconds or so, and someone disappears a minute after they close the page.

## When someone else is editing

If you open a page while another admin is editing it, the editor opens for viewing first, under a banner such as "Grace is editing this page — your changes may clash". You can look around, switch widths and comment, and the page updates as they save. The side panels stay in view but faded, and **Publish** and **History → Restore** wait until you choose to edit. When they stop, you can edit as normal.

To edit straight away, click **Edit anyway**. The editor loads their latest changes first, so you start from what they saved. If someone starts editing while you are, you get the same banner with a dismiss button and keep going.

The banner is a warning, not a lock: if you both save changes to the same draft, the editor still tells whoever saved second that the page changed elsewhere, so no one's work is silently lost.

## Good to know

- Comments are for each page's own draft. Translations and A/B test variants don't have their own comments yet.
- Deleting a page deletes its comments.
- Adding, replying to, editing, deleting, resolving and reopening comments is recorded in **Admin → Audit**.
- Viewers can read comments and see who's here, but can't comment, reply or resolve.
- Comments don't appear in Preview or on the live site.
