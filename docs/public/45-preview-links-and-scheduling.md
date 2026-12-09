---
title: Preview links and scheduled publishing
summary: Share a page's draft with anyone through a link that expires, and publish or take down a page at a time you pick, even when nobody's signed in.
section: Your site
covers-features: preview-and-schedule
sources: apps/server/src/modules/pages/preview-*.ts, apps/server/src/modules/pages/schedule*.ts, packages/contracts/src/page-preview.ts, apps/web/src/features/admin/page-share.tsx, apps/web/src/features/admin/page-schedule.tsx, apps/web/src/features/site/preview.tsx
---

Two ways to get a page out without standing over it. A **preview link** shows someone your draft before it's live, without an account. A **schedule** publishes or unpublishes the page at a time you choose.

::video{demo="preview-and-schedule" title="Preview links and scheduled publishing"}

## Share a preview

- In the page editor, open the menu next to **Publish** (the arrow) and choose **Share preview link…**.
- In **Admin → Pages**, select a page and click **Share preview** under **Preview links**.

Choose how long the link lasts (1 day, 7 days or 30 days) and click **Create link**. The editor saves your changes first. The link is copied for you and shown once, so paste it somewhere before you close the window. Only you see it then: the link itself is never stored, and nobody can look it up later, not even you. Make a new one if you lose it.

Whoever opens the link sees the page's draft as it is when they open it, with the site's header and footer and the draft of the site's styles, without signing in. Keep editing and they see your changes the next time they load the page. A small **Preview — not live** note sits in the corner with when the link expires; they can fold it away.

A preview is only a look:

- Search engines are told never to list it.
- Nobody who opens it is counted in your analytics or A/B tests. Each test shows its original version.
- Forms on it don't send anything, nobody can book a call from it, and overlays, the cookie banner and your custom code don't run.
- It shows the draft even if the page has a password: sharing the link is how you let someone in.

## See and turn off links

The page's live links are listed in the share window and under **Preview links** in Admin → Pages, with when each expires and who made it. Click **Revoke** to turn one off straight away. Anyone who opens it after that, or after it expires, sees a page saying so with a link to your site. A page can have 20 live links at once.

## Schedule a publish or unpublish

- In the page editor, open the menu next to **Publish** and choose **Schedule publish…** or **Schedule unpublish…**.
- In **Admin → Pages**, select a page and use **Schedule** in its details.

Pick a quick time (in an hour, tomorrow at 9:00, Monday at 9:00) or any date and time up to a year ahead. Times are in your computer's time zone, and the window says which. The editor saves your changes first.

When the time comes, the page is published with its draft **as it is then**, so you can keep editing until the last minute. It runs on the server, even if nobody's signed in, and it's published in your name: it shows in the page's history and in **Admin → Audit** as yours.

While it's waiting, the editor shows "Publishes 3 Dec, 09:00" beside the Publish button, and Admin → Pages shows the date by the page's status. In the editor, click it to change the time or cancel; in Admin → Pages, use **Change** or **Cancel** under **Schedule**. A page can have one publish and one unpublish scheduled; to take a page down at the end of a launch, schedule both. To unpublish a page that isn't live yet, schedule its publish first.

If you publish the page by hand before its scheduled time, the scheduled publish is cancelled, so it won't publish your later edits on its own. Unpublishing by hand cancels a scheduled unpublish the same way. **Admin → Audit** notes it on the publish.

## If a schedule doesn't run

If the page can't be published when the time comes, for example because the admin who scheduled it is no longer an admin or has been banned, nothing changes on your site and the schedule is marked **Schedule failed** with the reason. Click **Try again** to pick a new time, or **Dismiss**.

If the server runs into an error, it tries again the next minute. After three failed tries in a row the schedule is marked failed too.

## Good to know

- Admins can share and schedule. Viewers can see a page's links and schedule but can't change them.
- If an admin is banned, their links stop working until the ban ends.
- Links that expired or were revoked more than 30 days ago are deleted.
- Making and revoking links, and scheduling and cancelling, are recorded in **Admin → Audit**. The link itself never is.
- Links preview pages in your site's main language. Translations, the header and footer on their own, and overlays can't be shared this way yet.
- Deleting a page turns off its links and cancels its schedules.
