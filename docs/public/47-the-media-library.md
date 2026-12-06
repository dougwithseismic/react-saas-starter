---
title: The media library
summary: Upload images, PDFs, videos and captions to Admin → Media once and use them anywhere. Images come in every size a screen needs, alt text is written once, and replacing a file updates every page that shows it.
section: Your site
covers-features: media
covers-screens: /admin/media
covers-tools: list_media, set_media_alt
covers-env: MEDIA_DIR, S3_BUCKET, S3_ENDPOINT, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY, S3_REGION, S3_URL_STYLE, S3_FORCE_PATH_STYLE, S3_PUBLIC_URL
sources: apps/server/src/modules/media/**, packages/contracts/src/media.ts, packages/contracts/src/captions.ts, apps/web/src/features/media/**
---

**Admin → Media** keeps your site's own files: images, PDFs, videos and their captions. Upload a file once and use it on any page, answer or form. Each image is made in several sizes, so phones and laptops each load the one they need, and replacing a file changes it everywhere it's used, at the same address.

::video{demo="media" title="Media library"}

## Upload files

Drop files anywhere on **Admin → Media**, or choose **Upload**. Each file shows straight away as a tile with its progress, then "Making sizes…" while images are resized. A file that's refused says why, with **Retry** and a button to dismiss it.

| Kind | Types | Largest file |
| --- | --- | --- |
| Images | JPEG, PNG, WebP, AVIF, GIF, SVG | 20 MB |
| Documents | PDF | 25 MB |
| Videos | MP4, WebM | 100 MB |
| Audio | MP3, M4A | 100 MB |
| Captions | WebVTT (`.vtt`) | 1 MB |
| Fonts | WOFF2, WOFF, TrueType, OpenType, for your site's styles | 5 MB |

A file is judged by what's in it, not by its name. Anything else, like a HEIC photo, a WAV recording or a ZIP or Office file, is refused with what to upload instead. An SRT captions file is refused with a note to export WebVTT. An SVG that could run code or load other files is refused rather than cleaned up, and a captions file a browser couldn't show is refused with the line that's wrong.

Find files with the search (it matches names and alt text), the **All**, **Images**, **Videos**, **Documents**, **Captions**, **Fonts** and **Audio** filters (each shows once there's a file of that kind), **In use** or **Unused**, and folders. Switch between a grid and a list at the top. A file something uses carries an **In use** mark, in the library and in the editor's picker.

Audio is for podcast episodes (see [The newsletter](/docs/the-newsletter#podcasts)). It has no public address of its own: it plays on the episode's page and in podcast apps, only for the listeners the episode is for.

## Use a file on a page

In the page editor, every image field (the Image layer, section images and backgrounds) shows the image it holds as a thumbnail with its name. Click it to choose another by looking: the template's art and your library are shown as pictures, never as a list of file names. The **⋯** beside it takes an address instead, or removes an optional image. Every field also has **Upload** and **Library** under it. **Library** opens a picker with search, upload and your images. You can also drop an image file straight onto the canvas: it uploads and lands as an Image layer where you dropped it, in the file's shape and never wider than the file.

A Video block plays library videos too; see [Videos, maps, tabs and slideshows](/docs/embeds-tabs-and-slideshows). The site's share image in Admin → Site settings has **Choose from library**.

## What visitors get

Every image is saved as WebP at 320, 640, 960, 1280 and 1920 pixels wide, up to its own width and never enlarged. The page offers them all, and each browser loads the smallest that fills the space. The page keeps the image's space while it loads, so nothing jumps, and images without transparency show a blurred preview until they arrive. An animated GIF or WebP becomes one animated WebP, every frame kept.

The WebP copies carry no camera or location data. The original JPEG, PNG, WebP, AVIF or GIF you uploaded is never public: only admins can download it.

## Alt text and the focal point

Select a file to open its details. **Alt text** says what the image shows, for people who can't see it. Write it once and every page that shows the image uses it, unless a block sets its own. **Missing alt text** at the top lists the images that still need it.

To keep the subject in view when a layout crops the image, click it in the preview, or focus the preview and use the arrow keys. **Centre** puts the focal point back in the middle.

A connected agent can do the alt text for you: `list_media` finds images without it, and `set_media_alt` saves what the agent writes. Like every tool that writes, it's off until you turn it on in Admin → Agents. See [Agents and the API](/docs/agents-and-the-api).

## Videos

A video's details also have a **Description**, its name for screen readers and in search results unless a block names it, and **Plays with**:

- **Poster**: the still shown before it plays. One is made from a frame about a second in when you upload. To use another frame, pause the preview on it and choose **Use this frame**, or pick or upload an image.
- **Captions**: a WebVTT file shown over the video.
- **Other format**: the same video as WebM beside an MP4, or the other way round. Browsers play the smaller one they can.

Each of these is a library file of its own, with its own details. Videos play from your own storage, with no other company involved. If your browser can't read a video's frames, the panel says so; choose an image for the poster instead.

## Replace or delete a file

**Replace file** swaps in a new file of the same kind at the same address, so every page shows the new one straight away. The old file is removed 10 minutes later, so pages already open keep working.

**Used on** lists everywhere a file appears: pages and their translations, answers, downloads, forms, authors, site settings, these docs, the video it's the poster or captions for, agents' edits waiting for approval, courses, community posts, events and spaces, glossary terms, newsletter posts and welcome emails, a newsletter still being sent, automations' emails, email templates, redirects, saved page templates, orders and members' profile photos. A file counts as used however it's named: by its address on your site or, if you serve files from a bucket, by its address there. A file in a page's custom head code is listed as that page with "custom code" after its name, beside the page itself if its pictures use the file too; the code is in the page's settings in the editor. Each one links to where you'd change it. **Delete file** is only offered when nothing uses the file; until then, take it off those places first. Deleting can't be undone, and the file's address stops working.

## Work on several files at once

Tick a file with the box on its tile, or ⌘-click it (Ctrl-click on Windows). ⇧-click ticks every file from the last one you ticked to this one. **Select all** ticks every file the filters show, on every page of the list, up to 2,000. A bar at the bottom says how many are ticked, with **Move to folder**, **Delete** and a button to clear the selection.

To clear out what you no longer need, choose **Unused**, then **Select all**, then **Delete**. **Unused** lists only the files nothing uses.

**Delete** asks once, and says how many of the ticked files will be kept. It moves the files nothing uses to the bin and keeps the rest in the library:

- every file that's **in use**. There's no way to bin a file in use from here;
- every file **uploaded in the last day**, in use or not, in case it's on a page that hasn't been saved yet.

Afterwards it lists each file it kept with why: the places that use it, each a link to where you'd take it off, or "Uploaded in the last day". The kept files stay ticked, so you can try again once they're free.

Each file is checked again at the moment of deleting, so a file someone put on a page a minute ago is kept even if your list still showed it as unused. A video's poster or captions go with the video when you delete both together. Changing a filter clears your ticks, so a delete only ever takes files you can see in the list.

If the library can't work out where files are used (for instance, the docs can't be read), it changes nothing and says so. Try again in a moment.

### The bin

Deleted files go to a bin for 30 days and keep working until then. A file in the bin is gone from your library and the editor's picker, but its address still works, so if it was on a page after all, that page still shows it.

**Bin**, at the top of the library once something is in it, lists the binned files with the day each will be removed and what uses it, if anything. You can search it and filter it by kind. To put a file back, point at its tile and choose **Restore**, open it and restore it from its details, or tick several and choose **Restore** in the bar. A video comes back with the poster and captions that went with it.

After 30 days a file is removed for good. It's checked once more first: if something is using it by then, it goes back to your library instead, with its poster and captions if it's a video, and **Admin → Audit** records that.

**Empty the bin** removes everything in it now instead of waiting. Each file gets the same check: one that something uses isn't removed, and goes back to your library. A big bin is emptied in steps; if a file can't be removed it says which and why, and leaves it in the bin for another try.

**Delete file** in a file's details is different: it removes that one file straight away, and is only offered when nothing uses it.

### Keys

Escape clears your ticks. ⌘A (Ctrl+A on Windows) ticks every file the filters show.

**Move to folder** puts the ticked files in a folder you choose, a new one, or no folder. Folders only sort the library: a file's address and the pages using it don't change.

## Replace a file everywhere

**Replace file** puts new contents at the same address. **Replace everywhere**, in the details of a file that's in use, does the other thing: it points every place that uses this file at another file already in your library, of the same kind.

Choose **Replace everywhere…**, pick the other file, and you'll see:

- **Will change**: every place that will show the other file, each a link to where it's edited. Pages change on their drafts and their published copies at once, so visitors see the other file straight away. The list is worked out by trying the change, so it's exactly what will happen.
- **Change these by hand**: places that aren't rewritten for you, such as a member's own community post, an order's record, a newsletter that's being sent, a podcast episode's audio, or these docs. A place that changes only in part is in both lists under its own name, marked **(in part)** under Will change: some of what it holds changes, and something else on it is left for you. A page's custom head code is listed apart from the page.
- **Waiting for review**: if an agent's edit or revision is waiting on a place the file is used, approve or dismiss it first. Nothing is replaced until then.

Confirm, and it's done in one step, recorded in **Admin → Audit**. The file you replaced stays in the library; once nothing uses it you can delete it.

Things to know:

- **Reload other open tabs.** Every place that changes counts as saved. A page, component, form, answer, glossary term, course, newsletter post, product or category (or a translation of one) that someone had open in an editor before the replace is refused its next save and asked to reload, so an old tab can't put the replaced file back. Nothing else checks: if you have another admin tab open on something that uses the file, such as site settings, the site's styles, a test's variant, an author or an email template, reload it before you save there. Nothing new shows as waiting to be published: a page or translation that matched what was live still does.
- **Older versions follow.** The versions in a page's or a component's history aren't changed, but when you restore one, it shows the file its pictures were replaced with rather than the one you replaced. See [Page history](/docs/page-history).
- **Sizes are kept.** A thumbnail stays a thumbnail: an address for one size of the old image becomes the same size of the new one, or the nearest it has. That goes for an address copied from your bucket too.
- **There's no undo.** Replacing the other way round would also move the places that already used the other file.
- You can't pick a private file (a member's own upload) as the replacement.

The list is worked out by trying the change. If something that uses the file is being saved at that moment, or the check takes too long, it says which and changes nothing: try again in a moment. The replace itself can meet a save the same way, and says the same.

## Set up storage

On your own machine, files are kept on the server's disk with nothing to set up. A deployed server's disk is replaced on every deploy, so in production the library needs somewhere lasting: an S3-compatible bucket (a Railway Bucket, Amazon S3, Cloudflare R2 or MinIO) or a folder on a persistent volume.

Until one is set, Admin → Media says "Media storage needs setting up" and shows what to set, uploads and replacements are off, and **Admin → Setup** lists **Media storage** as still to do. The site keeps working meanwhile, and files you already have still show.

### In a bucket

Set these on the server for any S3-compatible bucket. Once `S3_BUCKET` is set with its endpoint and both keys, uploads go to the bucket instead of the disk.

| Setting | What it is | Unset |
| --- | --- | --- |
| `S3_BUCKET` | The bucket's name | Files stay on the disk |
| `S3_ENDPOINT` | The provider's S3 address, such as `https://t3.storageapi.dev` for a Railway Bucket | Needed with `S3_BUCKET` |
| `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | The bucket's key pair | Needed with `S3_BUCKET` |
| `S3_REGION` | The bucket's region | `auto` |
| `S3_URL_STYLE` | How the server addresses files: `virtual` puts the bucket in the host name (`https://<bucket>.<endpoint host>/<file>`), `path` puts it in the path (`<endpoint>/<bucket>/<file>`), which MinIO and some other providers need. `virtual-host` and `virtual-hosted` are read as `virtual` | `virtual` |
| `S3_FORCE_PATH_STYLE` | `true` does the same as `S3_URL_STYLE=path`, for providers whose guides name it that way | `false` |
| `S3_PUBLIC_URL` | The bucket's public address or CDN, if it has one | Every file comes through your site at `/media/...` |

`S3_BUCKET` without the endpoint or a key doesn't stop the server. Uploads are refused instead, and Admin → Media names the settings still missing.

With `S3_PUBLIC_URL` set, pages load the WebP sizes and videos straight from that address. SVGs, PDFs and private files still come through `/media/...`, with headers that stop an SVG or PDF from running anything. Leave it unset for a private bucket, such as a Railway Bucket: files are then served through your site, and browsers keep each version of a file for a year. `deploy/RAILWAY.md` walks through creating a Railway Bucket and pointing the server at it.

### In a folder

`MEDIA_DIR` is the folder uploads are kept in when no bucket is set: `.data/media` under the server's working folder by default, so on your own machine there's nothing to set. In production, uploads go to a folder only once `MEDIA_DIR` names one. Point it at a persistent volume mounted on the server; a folder anywhere else is lost on the next deploy. The Docker Compose deploy sets it to `/workspace/.data/media`, on a volume of its own.

## Good to know

- Admins upload, change and delete files. Viewers can look through the library but can't change anything or download originals.
- Uploads, changes, replacements and deletions are recorded in **Admin → Audit**, with the file's name, type and size, never the file itself. Deleting or moving several files at once is one entry that names them.
- Deleting several files at once sends them to the bin for 30 days. **Delete file** on one file removes it at once.
- Page history, emails already sent, and people's own messages and comments aren't counted as uses. Restoring an old version of a page can point at an image you've since deleted.
- Lists and the **In use** marks can be a little behind a change made elsewhere; the next look catches up. Deleting always checks afresh.
- When a file is removed for good, your site stops serving it at once. If you serve files from a bucket with a public address, the file itself can stay readable at that address for a while, until the library has finished removing it from storage (it retries if your storage refuses).
- PDFs, SVGs and videos are served as you uploaded them, so they keep any data inside them, such as a PDF's author or the place a phone video was shot. Remove it before uploading if that matters.
- Images can be up to 100 million pixels.
- Files people send with a form aren't public: they open from the form's inbox for admins only. See [Forms](/docs/forms).
