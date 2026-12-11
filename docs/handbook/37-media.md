---
title: Media library
summary: Admin → Media and the editor's Upload and Library buttons put the business's own images, PDFs, videos and their captions on its pages, and hold podcast episodes' audio, checked by their bytes, resized to WebP and served with srcset from a bucket or the server's disk.
area: Product
order: 37
---

## What it does

Admins upload their own files and use them on the site without a deploy:

- **Admin → Media** (`/admin/media`) lists every file in a grid or a list, with search (name and
  alt text), a kind filter (images, videos, documents, captions, audio, fonts, with counts), "Missing alt text", a
  **Used** filter (Any use, In use, Unused) and folders. Drop files anywhere on the page or use Upload: each file shows straight away as a tile
  with its progress, then "Making sizes…", and a refused file says why with Retry and Dismiss.
- **Several files at once** (PRD 131, part A). A tile's tick box, a ⌘/Ctrl-click or a ⇧-click
  (every file from the last one ticked) ticks files; **Select all** ticks every file the filters
  show, across pages. A bar says how many, with **Move to folder**, **Delete** and Clear. Delete
  asks once, with the server's own count ("Move 14 files to the bin? 3 are in use and will be
  kept"), moves the files nothing uses to the **bin**, keeps every file in use and every file
  uploaded in the last day, and then lists each kept file with why: the places it's used, each
  linking to its editor, or "Uploaded in the last day". There is no "delete anyway". Changing a
  filter clears the ticks, so a delete never takes a file the list isn't showing. A tile in use
  carries an **In use** mark, here and in the editor's picker.
- **The bin.** A binned file is hidden from the library, the pickers and the agent tools, and
  still works at every address it had. **Bin** (shown once something is in it) lists the binned
  files with the day each is removed, 30 days after it was binned, and what uses it, if
  anything; **Restore** brings back one or many, each with the companions binned with it. After
  30 days a file is removed for good, unless something is found using it then, when it goes
  back to the library instead. **Empty the bin** does the same now, for everything in it.
- **Replace everywhere** (PRD 131, part B), in a used file's details: pick another library file
  of the same kind, see every place that will change (each linking to its editor), the places
  to change by hand and anything that refuses it, and confirm. Every place then shows the other
  file, drafts and published pages alike. Each of those places counts as saved, so a page,
  component, form, answer, glossary term, course, newsletter post, product or category (or a
  translation of one) that's open in an editor elsewhere is refused its next save until it's
  reloaded, instead of putting the first file back. Nothing else checks, and the dialog says
  to reload any other admin tab before saving there. An older version of a page or a
  component restored afterwards shows the other file too.
- **Keys**: Escape clears the ticks, and ⌘/Ctrl+A ticks what the filters show.
- A video's details also have a **Description** and **Plays with** (PRD 89): its **Poster**
  (an image shown before it plays: Capture this frame takes the frame the preview is paused on,
  or upload or pick one), its **Captions** (a WebVTT file: upload or pick) and its **Other
  format** (a WebM beside an MP4, or the other way round, which browsers choose between). Each
  is a library file of its own, linked by id, and opens in its own details. Uploading a video
  captures a poster about a second in, in the browser (`features/media/poster.ts`): the server
  has no ffmpeg. A format the browser can't decode goes without, and the panel says so. The
  preview and Capture this frame load the current revision's address (`?v=<revision>`,
  `currentFile` in `poster.ts`), so after Replace file they never show the old, cached video.
- Until storage is set up in production (see [Set up storage](#set-up-storage)), the page says
  "Media storage needs setting up" with what to set, and offers no upload, drop or replace.
  Files kept before still show, under a warning.
- **Editor**: every image field (the Image layer, section images, a section's background) has
  **Upload** and **Library** next to the template's images. Library opens a picker with search,
  upload and a grid of images. Picking one stores the asset's address and clears the block's own
  alt text, so the library's alt text shows (the Alt text field shows it as a placeholder; typing
  there overrides it for that block).
- **Dropping an image file on the canvas** uploads it and inserts an Image layer where it lands:
  inside the container under the pointer, after the layer under it, or in a new Section when
  dropped between sections. It arrives selected, with the file's aspect ratio and never wider
  than the file.
- **Formatted text** (an answer's body, an Article, a product's or category's description; PRD
  97) puts in images from the same picker with the asset's alt text, stored as
  `![alt](<asset url>)`. Image files pasted or dropped into the text upload through
  `uploadMedia` in place, with progress and a cancel button, and then ask for alt text. Usage
  finds them through the fields it already searches. On the site those images get their sizes
  like any other (see Pages).
- Admin → Site settings' share image has "Choose from library".
- Visitors get `srcset` and `sizes`, `width` and `height` (so the box is kept before the file
  arrives), a blurred placeholder, and the focal point as `object-position`, in the server
  render too. "Load first" still makes an image eager with `fetchpriority="high"`.

Agents can find images without alt text and write it: `list_media` and `set_media_alt` (see
[Agent tools](agent-tools)).

## How it works

**Upload.** The browser sends the file itself as the request body (`POST
/api/admin/media?filename=…&folder=…`, `application/octet-stream`) through `XMLHttpRequest`, so it
can report progress (`features/media/upload.ts`). Three files go at a time
(`use-uploads.ts`). `app.ts` skips its 1 MB body limit for exactly these routes (`isUpload`);
`readUpload` in `routes.ts` reads the body itself. The server then:

1. refuses the upload with 503 `MEDIA_STORAGE_NOT_SET_UP` ("Media storage isn't set up", and what
   to set) before reading a byte, when there's nowhere lasting to keep it (see Storage);
2. refuses a `Content-Length` over 100 MB at once, and reads the type from the first 4 KB
   (`modules/media/sniff.ts`), never the name or the type the browser claimed. It takes JPEG,
   PNG, WebP, AVIF, GIF, SVG, PDF, MP4, WebM, WebVTT captions (a file whose first line is
   `WEBVTT`, after at most a byte-order mark), MP3 (an ID3 tag or an MPEG Layer III frame) and
   M4A audio (an MP4 whose brand is `M4A ` or `M4B `, or that lists `M4A ` and isn't an Apple
   `M4V ` video) for podcast episodes, and WOFF2, WOFF,
   TrueType and OpenType fonts (by
   their first four bytes: `wOF2`, `wOFF`, `OTTO`, `00 01 00 00` or `true`), and names what it refuses (an SRT file is told to
   export WebVTT instead, and WAV, Ogg, FLAC, raw AAC and protected M4P audio to export MP3 or
   M4A) ("a HEIC photo", "a WAV audio file", "a ZIP archive (or a Word, Excel or PowerPoint
   file)") with what to upload
   instead (415). A PDF must start with `%PDF-` (after at most a byte-order mark and blank space);
3. checks the size for that kind, images 20 MB, PDFs 25 MB, video and audio 100 MB, fonts 5 MB (413), from the
   `Content-Length` before reading the rest, or while reading when there's none, with the same
   message the browser shows before sending (`mediaSizeProblem` in contracts). With a length, the
   body is read into one buffer of that size;
4. refuses an SVG with scripts, event handlers, `<foreignObject>`, external references,
   entities, elements with a namespace prefix (`<s:script>`) or character references inside a tag
   (`href="jav&#97;script:…"`), rather than trying to clean it (`svgRefusal`, 415). An SVG is
   served as it is, with a `Content-Security-Policy` that runs nothing;
5. reads captions whole (1 MB at most): UTF-8, and WebVTT a browser would show, line by line
   (`parseVtt` in `packages/contracts/src/captions.ts`: the header, every timing, a cue that ends
   after it starts, no STYLE or REGION after the first cue, at least one cue). A file that isn't
   is 415 with the line that's wrong. Captions are served as `text/vtt; charset=utf-8` with a
   `Content-Security-Policy` that runs nothing;
6. for raster images, decodes with `sharp` (`images.ts`), at most two images at a time
   (`limitConcurrency`) so a burst of uploads can't exhaust memory: refuses more than 100 million
   pixels, applies the EXIF rotation, and writes WebP at 320, 640, 960, 1280 and 1920 px wide that
   are narrower than the image, plus one at the image's own width when it's under 1920 (never
   upscaled). It stores a 16 px blurred WebP as a data URL and the dominant colour, for opaque
   images only. An animated GIF or WebP gets one animated WebP at its own width (up to 1920),
   every frame kept. An image sharp can't read is 422;
7. writes the files under `<id>/<revision>/` (`original.<ext>` and `<width>.webp`) and inserts the
   `media_assets` row. If a write or the insert fails, it waits for every write to settle, then
   removes what was written.

**Metadata.** Every WebP the library makes, animated ones too, carries no metadata (camera,
location). Files served as they were uploaded lose what can come off without changing how they
show (`modules/media/metadata.ts`, from `prepareMediaFile`, so uploads, Replace and the demo
publisher alike):

- an SVG loses its comments (an editor's name, a path on someone's computer) and its
  `<metadata>` elements (Inkscape's and Illustrator's author and licence), CDATA left as it is,
  and the SVG check then reads what's kept, so taking a comment out can't join `<scr` and
  `ipt>` into a script (`stripSvgMetadata`);
- an MP4's `udta` and `meta` boxes (in the file, the movie and each track) and its XMP `uuid` box
  become `free` boxes of the same size full of zeros (`blankMp4Metadata`). That takes off a phone
  video's location, device and tags without moving a byte, so the frames' offsets stay right. A
  box whose size doesn't add up stops the walk and leaves the rest as it is.

PDFs (the author and the document info) and WebM files (tags) keep theirs: strip them before
uploading when that matters. Raster originals, which keep everything, are never public.

**Storage** (`modules/media/storage.ts`). With `S3_BUCKET` set, files go to that S3-compatible
bucket, signed with `aws4fetch` (Railway Buckets, S3, R2, MinIO), at
`https://<bucket>.<endpoint host>/<key>`, or `<endpoint>/<bucket>/<key>` with `S3_URL_STYLE=path`
or `S3_FORCE_PATH_STYLE=true`. Otherwise they're kept on disk in `MEDIA_DIR` (`.data/media` under
the server's working directory when unset). Both check every key against one pattern first, so a
key can't reach outside its asset's folder. Library files sit at the root, form uploads under
`forms/`, organisation logos under `logos/` (see [Auth and organisations](auth-and-organisations))
and support chat's files under `support/` (private, opened only through the support routes; see
[Support](support)).
`list(folder)` returns the keys in one asset's folder (`logos/<asset>/`; ListObjectsV2 on a
bucket, following continuation tokens), which the logo service uses to delete replaced files.
`listLibrary()` returns every library file (root keys only, never `forms/`, `logos/`,
`design/` or `support/`) with when it was written, for the sweep (see Replace).
Tests use the disk store in a temporary folder.

`mediaStorageStatus()` says whether uploads can be kept. In production (`NODE_ENV=production`)
they need a complete bucket or an explicit `MEDIA_DIR` (a folder on a persistent volume): the
server's own disk is replaced on every deploy. Without either, or with `S3_BUCKET` set but another
`S3_*` setting missing, the server still starts and serves the site, logs a warning, and uploads
and replacements answer 503 with what to set. `GET /api/admin/media` carries the same status as
`storage` (`ready`, `kind`, `problem`) for the Media page, and Admin → Setup lists it as "Media
storage".

**Addresses.** An asset has three:

- `url`, the canonical address pages keep: `/media/<id>/original.<ext>`. For raster images it
  serves the largest WebP (never the original), so it doesn't name a width and replacing the file
  with a smaller one never shrinks an embed. Replacing keeps it working: `/media/<id>/original.<any
  extension>` answers with the current file, even after a JPEG is replaced by a PNG or an SVG.
- `src`, the current file: the largest WebP or the original, with `?v=<revision>`. Replacing the
  file changes the revision, so this can be cached for a year. With `S3_PUBLIC_URL` set, WebP
  sizes and videos load from there (`S3_PUBLIC_URL/<key>`); SVGs and PDFs always go through
  `/media`, which adds their sandboxing headers.
- `thumb`, the 640 px rendition for previews.

**Audio** (PRD 122, part A) is a podcast episode's. `/media` never serves it (`open` answers
404 for kind `audio`): the podcast routes do, checking on each request who may hear it (see
[Newsletter](newsletter)). Admins hear it at `/api/admin/media/<id>/original`. Its bucket key
holds the asset's random id, which no public address shows, and `src` never points at
`S3_PUBLIC_URL` for it. **Used on** lists the post it's the episode of, and the show's artwork
says "Podcast artwork".

**Videos** (PRD 89). A video row points at up to three other library files by id:
`poster_id` (an image), `captions_id` (a captions file) and `alternate_id` (the same video in the
other format). `PATCH /api/admin/media/{id}` sets them with `poster`, `captions` and `alternate`
(an id, or null to take it off) and checks each: only a video has them, each must be the right
kind, never the video itself, and the other format must be the other type (400
`INVALID_REQUEST` with what's wrong). The asset's `video` carries each as a small `MediaLinked`
(id, kind, name, addresses). Deleting a companion file is refused while a video points at it
(Used on says "clip.mp4 (its poster)"); deleting the video leaves its companions in the library.
Replacing a video with a file of its other format's type is refused too (see Replace), and a
manifest never offers an other format of the video's own type: one set straight in the database
is dropped from `video.sources`. The three columns are indexed, since usage and delete look
videos up by them.

**Serving** (`GET /media/{id}/{file}`, public). `<width>.webp` serves the largest rendition no
wider than the width asked for, so an address keeps working whatever sizes exist. A raster
image's original is never served here (its largest WebP is): originals keep the uploaded bytes,
metadata and all, and only admins can download them (`/api/admin/media/{id}/original`; viewers
get 403). A viewer's library and `list_media` hold only the site's files, an admin's or the demo
seed's uploads (`siteMedia` in `media/service.ts`): members' uploads, a community post's
picture, are left out, and their detail answers 404 (PRD 114). So are profile photos (the
**Profiles** folder), whoever uploaded them, an admin's own included. A content editor's list,
detail, Select all and manifest hold only the public files outside the bin (`publicOnly` from `scopeOf` in
`media/routes.ts`, PRD 83 part B): private files and their signed links, and the bin, are left
out, and their detail answers 404. Addresses with the current `?v=` get `Cache-Control: public, max-age=31536000, immutable`;
without it, 5 minutes. Video and PDFs answer Range requests. `HEAD` answers with the headers
alone and never opens the file or the bucket stream (Hono runs the GET handler for HEAD and drops
the body without closing it, so the handlers check `c.req.method`). Responses carry `nosniff` and
`Cross-Origin-Resource-Policy: cross-origin`, so the files can be shown elsewhere. Caddy sends
`/media/*` to the API, as Vite does in development.

**Pages.** Content keeps only the canonical `url`. `GET /api/pages` adds `media`: by asset id,
each library asset the page, header and footer point at, the variants of its running and
paused tests and its audiences' content (which replace it in the browser), its overlays, and the published
screens of the forms it shows (a form's Thank you, Error and Closed screens), with `width`, `height`, `alt`,
`focus`, `placeholder`, `color`, `src` and `srcset` (`media.siteManifest()` finds ids with
`mediaIdsIn`). The page, its parts and overlays come with reusable components' instances expanded
already (PRD 78); `siteManifest` expands those in the tests' variants and audiences' content with
the published components (`expandTrees` with `components.live()`, passed in as `components`)
before it looks, so their images get sizes too. A video's entry also has `video`: its `sources` (the WebM first, then the MP4), its
poster's `url`, its captions' address and `uploadedAt`; the poster gets an entry of its own, so
it shows with `srcset` like any image. Only public companions are included. The site page puts it in `MediaContext` (`features/site/kit/media.tsx`), and
`useMediaImage` turns an address into the `<img>` attributes. The Image layer, section images
(`EImage`), backgrounds (`BoxImage`) and the navigation's feature card use it. Addresses from
anywhere else render unchanged. `sizes` is `100vw` unless the caller passes its own: lazy
backgrounds use `auto, 100vw`, the navigation card `72px` and images in formatted text
`(min-width: 800px) 760px, 100vw`. `sizes="auto"` also gives an image
a 300 × 150 size until it loads, so it's only safe where the box doesn't depend on the image.

Images in formatted text (`![alt](/media/<id>/…)` in an Article, an answer, a product's or a
category's description) go through `useMediaImage` too (`MarkdownImage` in
`features/answers/markdown.tsx`), lazy, with the library's alt text when the Markdown has none.
They find their entries in whatever `MediaContext` is around them: the page's manifest for an
Article, the store's for products and categories, and, for answers, `GET /api/answers/{slug}`'s
`media`, which lists the body's library images (`mediaIdsIn`) beside its videos.

A draft test isn't in the page's manifest. When an admin previews one of its variants on the
live site (`?experiment=…&variant=…`), the site page asks for the images that variant shows
through the editor's manifest route (`useFetchedMedia`, the hook `EditorMedia` uses), so the
preview shows them as visitors will. Visitors never make that request.

In the editor, `EditorMedia` (`features/media/editor-media.tsx`) collects the ids images ask for
(`want`) and fetches them in one request (`GET /api/admin/media/manifest?ids=a,b`), so a picked or
dropped image shows its sizes straight away. The live editor starts from the page's own `media`.

**Usage.** `usages()` in `service.ts` searches every place an address can be stored: pages'
drafts and published copies (the header and footer as "Site header" and "Site footer"), their
translations, test variants, audience content, agents' page edits waiting for review, answers
(text, next step, sources and an agent's pending revision) and their translations, the site's
share image, downloads (address and description), forms (drafts and published copies: images,
links and where they send people after, and their designed screens, draft and live), authors (photo, bio and links), store
products (images, share image, description, each variant's image and a digital product's file,
as "<title> (product)", linking to `/admin/store/products/<id>`) and categories (image and description, linking to
`/admin/store/categories?category=<id>`), and agents' tool calls
waiting for approval (within their expiry), videos it's the poster, captions or other format of
(`media`), and public docs whose `::video` lines play it (`doc`, from `publicDocs.videoUses()`,
passed in as `docVideos`; a failure there is logged and left out), and reusable components (PRD 78:
a component's draft and published copy, as "<name> (component)", linking to the editor of a page
it's placed on, else `/admin/pages`; a deleted one is left out). Delete answers 409 `MEDIA_IN_USE` naming them, and
the panel lists the same places under Used on. The search matches `/media/<id>` and, since PRD 97 part B, `media:<id>`, so a
library video placed in an answer or an Article (`::video{src="media:<id>"}`) counts as used
there.

**Every place, in one list** (PRD 131). A bulk delete removes whatever nothing uses, so
"nothing" has to mean the whole database. `usage-sources.ts` lists every table that can keep a
file's address (`mediaSources`): the ones above, which `coreUsages()` names itself, and the
places beyond the site's pages, each with a `describe` that names its row: courses, their
translations, words, modules and lessons (`course`); community posts, drafts, events, repeating
events, spaces and settings (`community`); glossary terms and their translations (`term`);
newsletter posts' covers and words, their translations, and a send that's queued, sending or
paused, which renders from its own copy (`post`); welcome emails, automations' steps, email
templates and an account email's unpublished draft on the canvas (`email`); a form's
destinations; redirects (`/brochure` to a PDF), status incidents and site files (`site`); saved
page templates, topics, tests, affiliates' links and groups, newsletter recommendations,
referral rewards and settings (`other`); an order's items (`order`); and members' profiles,
whose photo is kept by id in `member_profiles.avatar_id` (`member`). Each source's rows are
searched whole, as text (`<table>::text`), so a column added to a searched table is covered the
day it's added.

A file is named three ways, and all three count: its address (`/media/<id>/…`), a video's
`media:<id>`, and its place in storage, `<id>/<revision>/<file>`, which is how a bucket's
public address ends (`S3_PUBLIC_URL`: a size's address copied from a page into Markdown or
head code). Storage keys are matched by shape, whatever the host.

Every source that names a file gets a place for it in Used on. A page's own head code (draft
or published, naming the file by its `/media` address or its place in a bucket) is a place of
its own beside the page: "<title>: custom code", with the id `<page id>:code`, linking to the
page's editor, where the code is under the page's settings. A file in both a page's pictures
and its head code shows both. When the file is in a column nothing describes (a page's
description), the place is the source's own name ("A page"), so a file's other places never
hide it: a poster that is also in a page's head code shows its video and the page's code.
Whether a file can be deleted is decided from the index itself, not from that list.

The same file lists every other column of text or JSON under `unsearched`, table by table,
with why none of it is a place a file shows: history and copies of what was sent (page,
component and email versions, sent newsletters, the audit log; a version is put through the
replacements made since when it's restored, see Replace everywhere), the record of those
replacements itself (`media_replacements`), what people write to each other (messages,
comments, form answers), accounts (an account's picture and an organisation's logo are their
owners'), money and orders, product feeds (built from products), logs and queues, and settings
shown as plain text. `tests/unit/media-usage-sources.test.ts` reads the schema and fails for a
text or JSON column that is in neither list, and for a foreign key to `media_assets` that no
source reads by id. A new table, a new column on a table that isn't searched, or a new link
to a file can't be missed: someone has to decide.

**The index.** `buildUsageIndex()` (`usage-index.ts`) reads every source once: one query per
table, whatever the number of files, four sources at a time (the pool has ten connections),
with the names picked out in the database (`regexp_matches` over the row as text): addresses,
storage keys, and demo clips named by their feature's key (`"demo": "forms"` on a block,
`::video{demo="forms"}` in Markdown), whose file id is made from the key (`demoClipId`) and so
never appears in the text. A clip that's used holds its poster, captions and formats through
the library's own links. Then the columns that keep a file by its bare id (a video's
companions, whether the video is in the library or the bin; a profile photo; an episode's
audio; the podcast's artwork) and the files the docs name: the videos they play and any
library file their Markdown names, by its `/media` address or its place in a bucket (an image, a link to a PDF). `knownUses()` keeps one reading (`usageCacheMs`, 15 seconds; 0
under test):

- A list, the In use marks and a file's details use the reading there is. When it's older than
  15 seconds a new one is started and waited for, for half a second at most (`usageWaitMs`):
  it usually arrives, so the marks are right the first time. When it doesn't, the list is
  answered from the old reading with `usageBehind: true`, the new one carries on behind it,
  and the browser asks again a moment later, so a mark that was missing appears by itself.
  Only the very first read of a server's life waits for as long as it takes, and `app.ts`
  starts that one at boot (`warmUses`).
- The Unused filter, Select all and the question before a delete wait for a reading no more
  than 15 seconds old.
- A bulk delete reads its own, every time. The single delete reads only what could name its
  file: the rows naming its id, and the rows naming any demo clip.

`usagesFrom()` then names the places only for the files the index holds, asking only the
sources that name them, four at a time, so a file nothing uses costs no query.

**Failing closed.** When the docs' videos can't be read, a plain list and a file's details
leave them out, with a warning in the log. A delete (single or bulk), the question before a
bulk delete, the Unused filter and Select all under it answer 503 `MEDIA_USAGE_UNKNOWN`
instead, and nothing is deleted: counting the docs' files as unused would let them go. The
docs are read once per reading of the index and handed on, never read a second time. A
missing `docs/public` folder is "no docs" only for an install that never had one: the docs
service notes at start whether the folder is there (`hadDocs`). If it was and can't be found
now, a delete's read throws. An install whose buyer removed the folder, or that passes
`dir: null`, has no docs to ask and deletes as normal.

**Several at once** (PRD 131, part A). `GET /api/admin/media?used=used|unused` is the Used
filter: every file the other filters show, checked against the index, then paged; the total is
the filtered count, across pages. `GET /api/admin/media/ids` takes the same filters and
answers every matching file's id with `inUse`, newest first, up to 2,000
(`mediaSelectAllLimit`), with the `total`: Select all. A viewer's answers leave out members'
files, as their list does.

`POST /api/admin/media/bulk/delete` takes up to 2,000 ids (`mediaBulkLimit`), so everything
Select all can tick is decided as a whole, and answers `deleted` (now in the bin), `kept` (each
with its `filename`, `why` and `usedOn`) and `missing` (not in the library any more).
`removeMany()` removes nothing:

1. it reads the index itself, fresh (never the kept one, never the browser's list);
2. it keeps every file under a day old (`mediaRecentMs`, `why: "recent"`): it may be on a page
   nobody has saved yet;
3. it keeps every file any source but the library names (`why: "used"`). A file only other
   library files point at (a video's poster) goes if every one of those goes in the same
   request, whatever order they were sent in (`goingAmong`);
4. it sets `deleted_at` on the rest, reads the index again, and clears `deleted_at` on any file
   put to use meanwhile, which is reported as kept. No transaction is held open across that
   reading: a file is only ever in the bin for those moments, still served.

The body is strict: there is no flag that bins a file in use.
`POST /api/admin/media/bulk/delete/check` takes the same body and answers what a delete would
do (`deletable`, `inUse`, `recent`, `missing`) from a reading no more than 15 seconds old, for
the question before it; it changes nothing and isn't audited.
`POST /api/admin/media/bulk/move` sets one folder on up to 2,000 files ("" takes them out of
theirs) and answers `moved` and `missing`.

**The bin** (PRD 131). `media_assets.deleted_at` is when a file went to the bin; null is the
library. A binned file's row and stored files are untouched, so everything that serves it
keeps working: `/media/<id>/…`, its sizes, a bucket's public address, a page's manifest, a
video's poster, captions and formats. A use the search missed costs nothing. What changes is
where it's listed: `list()`, `selection()`, the counts and folders, the pickers (they ask the
list) and `list_media` hold only the library; `GET /api/admin/media?binned=true` holds only the
bin, with `counts.binned` for the button. A binned video still holds its companions: they read
as in use, can follow it to the bin (a bulk delete counts a binned video as going), and are
never removed for good while it might come back. A binned file isn't moved to a folder, and
`DELETE /api/admin/media/{id}` on one answers 409: it leaves the bin by Restore, the purge or
Empty the bin, each of which looks after a video's companions.

`POST /api/admin/media/bulk/restore` clears `deleted_at` for the files asked for and for the
companions binned with them (a video's poster, captions and other format, and theirs), and
answers `restored` and `missing`.

`purgeBin()` removes the files binned over 30 days ago (`mediaBinDays`), oldest first, 100 a
run, each through `removeUnused()`, the single delete's own code: usage is read for that file
first.

- A file in use isn't removed. It goes back to the library with the companions binned with it
  (`restoreFiles`), and the job logs it and records `media.restored` with the places.
- A file held only by a video that's itself in the bin isn't picked: it waits. If the video
  turns out to be in use on a later run, its poster and captions are still there to come back
  with it; once the video has been removed, they go on the run after.
- Each delete is conditional on the row still being binned before the cutoff, so a file an
  admin restored while the run was going is left.
- Two videos that are each other's other format (an MP4 whose other format is a WebM that
  names the MP4 back) hold each other, so they're judged as one: both go if nothing else uses
  either, both come back if something does, and they wait if one isn't due yet.
- `onPurged` and `onRestored` are called as each file is done, so the audit entries
  (`media.purged`, `media.restored`) are written then, not at the end.
- When usage can't be read at all (the docs: 503), the run stops there, what went before is
  already recorded, and the job's run is marked failed; the next run carries on. Any other
  error is that one file's: it's logged, returned in `errors`, and the run goes on to the
  next file, so one bad row never blocks the bin. A file that went but couldn't be recorded
  (the audit log refused) is said as that, not as a file that couldn't be removed.
- A pair of formats that a third binned video also holds waits for that video, as a single
  file would.

The job is `media.purge-bin`, hourly at 17 past, on the jobs runner (`withStarterJobs` in
`index.ts`), so one server runs it and Admin → Developers shows its runs and can run it now.
Each file costs a read of every source, so a run takes 100 files and has the longest time a
job may (five minutes, `jobLimits.maxTimeoutMs`); a large bin drains over the next runs. It
has a docs reader of its own, so a file only the docs name isn't purged. It runs in
production only, for the sweep's reason and one more: a development `MEDIA_DIR` can be shared
by several databases, and a demo clip has the same id, and so the same stored files, in each.
Anywhere `NODE_ENV` isn't `production` (a developer's machine, a test run) the bin fills and
nothing leaves it by itself; **Empty the bin** and Restore still work there.

**Empty the bin now** (part B). `POST /api/admin/media/bin/empty` runs `purgeBin({ all: true })`
for up to 100 files a request (`mediaBinEmptyBatch`) and about 20 seconds (`budgetMs`): the
same per-file usage check, whatever the file's age. It answers how many were `purged`, the
files `restored` because something uses them, with where, the files it couldn't handle
(`failed`, each with why; they stay in the bin) and how many are `left`. The browser asks again
while a request still removes or restores something, then says what went, what came back, what
failed and what's left; it's a warning, not a success, when anything is stuck. A file that
fails is met again by the next request, and is said once. One audit entry
a request, `media.bin_emptied`, naming the files.

**Replace everywhere** (part B). `GET /api/admin/media/{id}/uses/replace?with=<id>` is the
plan and `POST` the same path does it; both are the admin's (a viewer gets 403: the plan names
places a read-only account doesn't see). The other file must be a different, public file of
the same kind that isn't in the bin (409 otherwise: a private file opens only through a signed
link, so a page couldn't show it).

Both run `replaceIn()`, which does the write in a transaction. For the plan the transaction is
rolled back, so **the plan is the write**: `rewritten` is the places that stopped using the
file, `manual` the places that still use it afterwards. It can't promise a change the write
doesn't make. What the write does, in every source in `usage-sources.ts` not marked `manual`
or `blocks`, in every text and JSON column of the rows that hold one of these forms (a row
that names the file only some other way isn't written, so nothing about it changes):

- its address `/media/<id>/original.<ext>`, with the `?v=` it was cached under, becomes the
  other file's canonical address, which serves its largest size. Only real file names match,
  so a full stop after an address in a sentence is left alone;
- a size, `/media/<id>/<width>.webp`, stays that width on the other file when the other file
  has sizes (a width it doesn't have is answered with the nearest smaller one, as `open`
  does), so a thumbnail doesn't start loading the largest image. A file without sizes (an
  SVG) gives its own address;
- a video's `media:<id>` becomes the other's;
- its place in a bucket, `<id>/<revision>/<width>.webp` and nothing looser, becomes the other
  file's current revision at the same width, the host left as it was. A bucket address names
  a stored file outright, so a width the other file doesn't have becomes the size that
  answers for it, by the rule `/media` serves with (`answeringWidth` in `rewrite.ts`): its
  widest size that isn't wider, or its smallest when all are wider. A 320 thumbnail stays a
  320 thumbnail and never becomes the 1920 image. `<id>/<revision>/original.<ext>` becomes
  its largest size (an image's original never loads from a bucket) or, for a video, its own
  file. Only when the other file has sizes or is a video: a file served through `/media`
  for its headers (an SVG, a PDF) has no bucket address to give, so the first file's is left
  and the place is listed to change by hand;
- a video that had it as poster, captions or other format points at the other file, where
  the other file may be that: an other format is the other type of video and never the video
  itself, as `linkChanges` requires.

Not written, and so listed under `manual` with a link: a file kept by id outside the library
(a podcast episode's audio, whose length the post's own editor reads; the podcast's artwork; a
member's profile photo), a demo clip named by its key, the docs (files in the repo), and the
`manual` sources (a member's community post or draft and profile, an order's item, a
newsletter being sent).

The patterns are made in one place, `mediaRewrite()` in `rewrite.ts`: each form with what it
becomes, in the order they're applied. Postgres applies them to rows (`regexp_replace`) and
the server applies the same list to a version being restored (`rewriteText`), so there is
one rewrite, not two that agree.

A place can change in part. A page's pictures are rewritten and its head code still holds a
form that isn't: "About" is under `rewritten` and "About: custom code", a place of its own,
under `manual`. A place whose row changed and still names the file is in both lists under
its own name: a head code with one address that's written and one that isn't, or a row that
still names the file in a column nothing describes (a page's description), which is kept as
the place it was rather than dropped or shown as "A page". The dialog marks those "(in
part)" and the button is there whenever anything changes.

Which places changed is worked out from the rows the write returns, as the places Used on
gives them (`type:id`): a source that names its own rows by `describe`, a page by its id
(and `<id>:code` when its head code changed, read before the write by `pageParts`), and the
other sources `usages()` names by `places` in `usage-sources.ts`, where a row's place isn't
its own id: a page's translation and an audience's content are their page, a test's variant
its test's page, an answer's translation `<answer id>/<language>`, a product's variant its
product. So a translation or a variant that changes in part is listed as itself, never
under its answer or as "A test's variant", and a page's head code isn't marked as changed
because the page's translation was.

The plan's transaction sets `lock_timeout` (2 s) and `statement_timeout` (5 s) for itself: it
holds what it writes until it's undone, so it never queues behind someone's save. Each way
of giving up answers 409 `CONFLICT` with its own message, and nothing is changed: waiting
for a row someone is saving (Postgres 55P03) says "Something that uses this file is being
saved just now", and a statement that ran out of time (57014) says "Checking where this
file is used took too long". `previewTimeouts` on `createMedia` sets both for tests. The
replace itself sets neither: it waits for the save. Inside a transaction every usage read
goes one query at a time (`allOf`, `inTurn` with one): it has one connection, and queries
queued on it would outlive a failure.

**Locks.** The replace writes many tables in one transaction, in the order of the sources. A
row saved with another (`parent`: a product's variant, a course's module or lesson) has that
row locked first, `FOR NO KEY UPDATE` in id order, before its own rows are written: the
product's own save takes the product and then its variants, and the other way round the two
would wait on each other. Where a save and the replace still each hold a row the other wants,
Postgres undoes one (40P01). When it's the replace, or its preview, it answers the same 409
"being saved just now" as a save in the preview's way, and nothing is changed.
When it's the other request (a publish, a component being deleted or restored), the server's
error handler answers 503 `TRY_AGAIN` with `Retry-After: 1` for any request Postgres undid
that way (`isDeadlock`, `middleware/error-handler.ts`), not a 500 and not a 409, which
editors read as "changed elsewhere, reload". The replace's own row writes aren't taken in id
order (only the parents are), so that meeting is still possible.

The replace itself (not its preview, which keeps nothing) also holds one advisory lock from
before its first write until it commits, and the restore of a version holds the same lock,
shared with other restores, from before it reads the replacements until its draft is saved
(`replaceLock`, `awaitReplaces`). Both take it before any row. So a restore never reads the
record of replacements while a replace is half done, and a replace that follows a restore
finds the restored draft and rewrites it.

Refusing it (409 `MEDIA_REPLACE_BLOCKED`, checked inside the same transaction): an agent's page
edit or tool call waiting for review that names the file, and an agent's revision of an answer
or a glossary term, which is kept on the row (`agent_revision`) with the date it was based on.
Rewriting under one would make it unpublishable; an approval afterwards would bring the old
file back.

**A written row counts as saved** (`stamps()` in `service.ts`). `updated_at` moves on every
row the replace writes and `updated_by` becomes the admin wherever the table keeps it. Every
editor that guards against a stale save compares `updated_at` with the one it loaded
(`baseUpdatedAt`; a form's `updatedAt`), so a page, a component, a form, an answer, a
glossary term, a course, a newsletter post, a product or a category, or a translation of a
page, an answer, a term, a course or a post, that was open before the replace is refused
its save with 409 and reloads, instead of saving the first file back.

That is every editor with such a check, and no more. Site settings, the site's styles, a
test's variant, an audience's content, authors, downloads, community events and spaces,
email templates and the rest have none: their rows get the new date and nothing compares
it, so a tab open on one of those from before the replace can still save the first file
back. (An automation's save checks a base only when an agent sends one; the admin's editor
doesn't.) The dialog promises the refusal only for the guarded list and says to reload any
other admin tab; the public doc says the same.

What happens to `published_at` on a table that has one is said per source, by `published` in
`usage-sources.ts`, and a guard test fails for a rewritten source with both dates that
doesn't say:

| `published` | What `published_at` is | On a replace | Sources |
| --- | --- | --- | --- |
| `"copy"` | When the published copy kept beside the draft last went live. "Updated after it was published" reads as unpublished changes (by the dates alone for an answer's or a term's translation) | Moves with `updated_at` when the two were in step, in the same statement, so nothing reads as unpublished that wasn't. A row that had unpublished changes keeps its date, and them | pages, page translations, answer translations, glossary term translations, forms, site styles, components, course translations, newsletter post translations |
| `"first"` | The day the row first went live; it's edited in place and a save never moves it | Stays. `updated_at` alone moves, as after any save (an answer shows "Updated" with the day) | answers, glossary terms, newsletter posts, products, courses, community events |
| (no `published_at`) | | `updated_at` moves where the table has one | test variants, tests, site settings, downloads, authors, product variants, categories, course words, community spaces, event series and settings, newsletter recommendations, welcome emails, referral rewards and settings, automations, form destinations, saved page templates, site files, redirects, status incidents, affiliates' links and groups |
| (no dates) | | Nothing to move | audiences' content, course modules and lessons, email templates, topics, status incidents' updates |

Dates are compared as the server reads them, to the millisecond. A row saved with another
row names it as `parent`: a product's variant, and a course's module or lesson, move their
product's or course's `updated_at` (and `updated_by`), because that is the row the editor's
stale-save check is on.

Two kinds of waiting change were read against a row as it stood, and stay ready when they
don't name the file (one that does has already refused the replace): an agent's page edit
(`page_edits.base_updated_at`) and an agent's revision kept on an answer or a term
(`agent_revision.baseUpdatedAt`). Each is moved to the row's new date only when it matched
the old one, so one that was already stale stays stale. The revision's date is set on the
revision as the write leaves it, in one expression with the rewrite of its addresses, never
on the stored one in its place. An agent's tool call waiting for approval is different: one
that carries the base date of a row the replace wrote (an automation's, a newsletter post's,
an overlay's) is refused with 409 when it's approved, as any call made from an older copy
is. It's listed in the PRD as open.

A page's published copy changes in place with its draft, as Replace file changes it, and no
version is added to its history. A translation marked as matching its original still reads
as matching: that's compared by the words, and the copy it keeps of the original is
rewritten with it. There's no undo; replacing the other way round would also move the places
that already used the other file.

**History, and restoring a version.** Page versions and component versions aren't rewritten:
they're what was published. Instead each replace is recorded in `media_replacements`
(`from_id`, `to_id`, `created_at`, `created_by`; migration `0140_media-replacements`), in the
replace's own transaction, so a preview's is undone with the rest. Neither id is a foreign
key: the first file is usually deleted straight after, and the record must outlive it. Its
`created_at` is taken when the row is written, after the replace's other writes, not when
the replace began: a version published while the replace waited for that page's row holds
the first file and is dated before the record, so restoring it still goes through it.

A deleted component's kept copy is rewritten too (`rewrites: "all"` on its source), though
it's no place a file shows and isn't listed: an old page version that holds an instance of
it gets that copy as plain layers when it's restored (`settleDeleted`).

When a version is restored, `restoredWith(value, since)` takes its content through the
replacements made after the version was published (`since`):

1. each file the content names is followed through the record, oldest first: A replaced
   with B, then B with C, gives C. Each step must be later than the one before, so a chain
   that comes back round (A to B, then B to A) ends where the last replace left it, and at
   most 25 steps are followed (`replacementChain`). A replacement made before the version
   was published isn't applied: a file put back on a page after it was replaced was put
   there on purpose;
2. where that ends at another file that's still there (in the library or the bin), the
   content gets the rewrite the rows got (`mediaRewrite`, `rewriteText`), every file at
   once. One whose last replacement has been deleted is left as it was;
3. it answers the content and `replaced` (from, to and the file's name). It writes
   nothing.

The two restores that bring back content holding addresses use it: a page's version
(`restore` in `modules/pages/versions.ts`, which covers the header, the footer and overlays,
all pages) and a component's (`restore` in `modules/components/service.ts`). Each is one
transaction, the save's own (a page's through `inside` on `pages.update`):

1. `awaitReplaces(tx)`, first, before any row is locked: a replace under way commits first;
2. `restoredWith(…, tx)` reads the replacements, all of them now, and the draft is saved
   with what it gives. A component's restore has no base date to be refused by, so this is
   what stops it saving the first file back;
3. `standing(saved draft, tx)` reads the files the draft names that are in the bin or gone,
   from the draft as saved, once instances of deleted components have become their layers:
   those layers' files were never in the version;
4. `unbin(…, tx)` brings the binned ones back with their companions, since the draft uses
   them again. If that fails the draft isn't saved either: a restore never answers with an
   error after it happened.

The answer carries `media` beside the page or the component: `replaced`, `unbinned` and
`missing` (`mediaRestoredSchema`). A file that's gone doesn't stop the restore. The browser
says it in a notice of its own after the restore (`features/media/restored.ts`): a warning
with the addresses when files are missing, otherwise a line for the ones replaced or brought
back, and the library's lists are read again when a file came back. The audit entry carries
the counts. Before a restore, `GET …/versions/{versionId}` answers `replacedSince`, how many
of the version's files were replaced since, and the history's list of changes says "1 file
here was replaced since; restoring keeps the replacement" above the differences: the
version's preview shows the file as it was.
Answers, glossary terms, translations, posts and courses keep no versions to restore; a
community post's edit history is the member's own words, which a replace never rewrites.

Nothing in the library's own caches needs clearing by hand: the replace is an admin write, so
`clearRendered` in `app.ts` clears the rendered pages and the components and published
copies kept in memory with it, as after any save.

It answers `changed` and `left`. One audit entry, `media.uses_replaced`, on the file, with
the other file and the places. The kept reading of usage is dropped after it (and after a
bulk delete, a restore, a single delete and Empty the bin), so the next list shows the file
as it now stands. A reading that was under way when it was dropped began before the change:
it's answered to whoever was waiting and not kept (`generation` in `forgetUses`).

**The single delete** (`DELETE /api/admin/media/{id}`, and the purge) is still immediate.
`removeUnused()` reads usage, deletes the row in a transaction with its stored files' keys
written to `media_removals`, and then removes them (`drainRemovals`): eight at a time, each
tried three times. A key the store let go leaves the queue; one it refused stays, and the
sweep removes it later, so a deleted file isn't left in the bucket for good by a store that
refuses or a server that stops part-way. Once the row has gone, a failure while removing
files is logged, not answered. The keys come from the row as it was deleted (`returning`),
so a Replace that lands mid-delete has its new revision removed, not orphaned. Until its
objects are removed, a deleted file can still be read at the bucket's own public address
(`S3_PUBLIC_URL`), by anyone who has that address: `/media` stops serving it at once.

In the browser, `library.tsx` holds the ticked ids and clears them whenever a filter changes,
by a click or by Back, and switches between the library and the bin (`?bin=true`). `bulk.tsx`
has the bar (Restore, in the bin), the question (asked of the server each time it opens), the
folder dialog and the report. In the bin only the search and the kind filter the list (a
folder, missing alt text and use are the library's questions, and are dropped on the way in);
a tile says when its file will be removed, with why it might not be on hover, and has its
own Restore; a binned file's details open with where it stands and Restore; and an empty bin
leads back to the library. Past 2,000 files it sends more than one request; if one fails,
the report says what the earlier ones did and only the files that went leave the selection.

**Replace** (`PUT /api/admin/media/{id}/file`) takes a file of the same kind (409
`MEDIA_KIND_MISMATCH` otherwise), writes it under a new revision and updates the row. Every page
shows the new file at the same address. The old revision's files go 10 minutes later
(`retireAfterMs`), so pages cached with direct bucket links keep working meanwhile; deleting the
asset removes them at once. The sweep also empties `media_removals`: deleted files the store
hadn't let go of, the least tried first and then the oldest, 500 a run, once they've waited a
quarter of an hour, so a key the store keeps refusing doesn't hold up the rest. A queued key
whose file and revision have a row again is taken off the queue and never removed, checked
for the batch and once more for each key just before it goes: a demo clip's id and revision
are made from what it shows, so publishing it again gives it the same ones. The timer lives in the server process, so a restart in between leaves
those files in storage, unused and unreachable through `/media`. In production `media.sweep()`
(started from `index.ts` when the server starts, then every 6 hours) removes them: files of a
revision other than the asset's current one, written more than a day ago (`sweepAfterMs`), for an
asset that hasn't changed for longer than `retireAfterMs`. It only looks at assets this
database has a row for, so a file with no row (a deleted asset whose removal failed, or another
database's) is left alone, and a revision still being written isn't a day old. It doesn't run in
development, where one `MEDIA_DIR` can serve several databases. A video can't become the same
type as its other format (an MP4 whose other format is an MP4): replace refuses with 409
`MEDIA_KIND_MISMATCH`, naming the other file and what to do.

**Published demo clips** (PRD 89). `pnpm demos:publish` (see [Testing](testing), "Record and
publish the demos") uploads a clip's files to storage itself, then `adopt(id, …, { apply })` in
`service.ts` points the clip's fixed id at that revision: it checks every file of the revision
is in storage (`storage.head`), and creates the row, replaces its revision, renames it or keeps
it. With `apply: false` it only says which, and which files are missing; with `apply: true` a
missing file refuses with 409 `MEDIA_FILES_MISSING` (even for a row it would keep), and a row
that changed meanwhile with 409 `CONFLICT`. It never deletes the old revision's files: the
publisher removes them on a publish at least 10 minutes later, like Replace. Only
`applyDemoPlan` (`modules/demo/publish.ts`) calls it. Files uploaded but not adopted for over a
day may be swept (see Replace); the apply then refuses with `MEDIA_FILES_MISSING`, and
publishing again uploads them again.

**Clips by key** (PRD 91). Site blocks and docs name a demo clip by its feature's key
(`demo: "forms"`, `::video{demo="forms"}`), never by upload. Because a clip's ids are fixed,
`demoClipId` (`packages/contracts/src/demo-clip.ts`) works them out in the browser and on the
server alike, the same as `demoMediaId` (a unit test holds them equal). A page's media manifest
(`/api/pages`) adds the clips its blocks name (`demoClipIdsIn`) to the images and videos it
uses. A clip that isn't published has no row, so it isn't in the manifest and the page shows
nothing in its place; once `demos:publish` adopts it, every page and doc that names it plays it,
with no page edit.

**Audit.** Uploads, edits, replacements and deletions are recorded as `media.uploaded`,
`media.updated`, `media.replaced` and `media.deleted`. A bulk delete that binned something is
one `media.bulk_deleted` entry ("Moved files to the bin") with the files binned and kept (id
and name); one that binned nothing isn't recorded. A restore is one `media.bulk_restored`, a
bulk move one `media.bulk_moved` with the folder and the files' ids. The purge records
`media.purged` for each file it removes and `media.restored` for each it found in use, as
"Media bin". Emptying the bin is `media.bin_emptied`, and a Replace everywhere
`media.uses_replaced`. For uploads the log keeps the file's name,
type and size, never its bytes. The demo publisher records its writes the same way, as
`demo-publisher` ("Demo publisher"): `media.uploaded` for a new file, `media.replaced` (with the
revision it replaced as `from`) and `media.updated` for a new name or a video's companions.

**Fonts (PRD 77, part B).** A font is kind `font`, kept and served as uploaded like a PDF (no
sizes made). The site's styles use one by its address (see [Site editor](site-editor)): the
Styles tab's "Use uploaded" picks one, and "Add Google font" copies a Google family's WOFF2
files into the **Fonts** folder, named `<family>-<weight>[-italic]-<subset>.woff2`, uploaded
by the admin who asked. A font the styles' draft or published copy uses shows "Site styles" in
Used on, so it can't be deleted.

## Where it lives

- `packages/contracts/src/media.ts`: kinds, accepted types, limits, rendition widths, the DTOs
  (`MediaAsset`, `MediaList`, `MediaManifest`), `mediaIdOf`, `mediaIdsIn`, `mediaSizeProblem` and
  the error codes; the Used filter, `MediaSelection` and the bulk delete and move bodies and
  results (PRD 131).
- `packages/db/src/schema/media.ts`: `media_removals` (migration `0139_media-bin`, which also
  adds `media_assets.deleted_at` and indexes `member_profiles.avatar_id`): stored files waiting
  to be removed, by key. `media_replacements` (migration `0140_media-replacements`): each
  Replace everywhere, for versions restored later. And `media_assets` (migration `0044_media-library`): kind,
  visibility (`public`, `private` for forms' file fields and members' profile photos in the
  **Profiles** folder, PRD 101), filename, mime, bytes, width, height,
  alt, focus, folder, renditions, placeholder, colour, revision, uploaded by, and a video's
  `poster_id`, `captions_id` and `alternate_id`, each indexed (migration `0063_video-companions`).
- `packages/contracts/src/captions.ts`: `parseVtt`, `formatVtt`, `vttTime`.
- `apps/server/src/modules/media/sniff.ts`: type detection (fonts too) and the SVG check.
- `apps/server/src/modules/media/images.ts`: `sharp`: renditions, placeholder, colour.
- `apps/server/src/modules/media/storage.ts`: the disk and S3 stores (`put`, `get`, `head`,
  `remove`, `list`, `listLibrary`) and the key and folder patterns.
- `apps/server/src/modules/media/metadata.ts`: `stripSvgMetadata` and `blankMp4Metadata`.
- `apps/server/src/modules/media/service.ts`: the media service coordinator and public
  re-export barrel (`prepareMediaFile`, `mediaFileColumns`, `mediaFilesOf`, `mediaKeysOf`,
  `createMedia`, `Media`, `RestoringMedia`), composing focused sub-modules inside
  `apps/server/src/modules/media/`: `shared.ts` (types, constants, file preparation, key helpers,
  signed-link signing and asset/manifest mappers), `usage-core.ts` (`coreUsages` across pages,
  answers, forms, products, components, podcasts and docs), `usage.ts` (usage index cache,
  `knownUses`, `usagesFrom`, `warmUses`, `usageChanged`), `files.ts` (storage writes, deferred
  retirement of replaced revisions, `media_removals` queue/drain, `deleteRow` and `sweep`),
  `bin.ts` (`remove`, `checkMany`, `removeMany`, `restoreMany`, `purgeBin`, `emptyBin`, `unbin`),
  `replace.ts` (Replace everywhere: `replacePlan` and `replaceUses` with `stamps`, `pageParts`
  and `replaceLock`), `restore.ts` (version restore rewriting: `awaitReplaces`, `restoredWith`
  and `standing`), `library.ts` (`list`, `selection`, `get`, `upload`, `replace`, `update`,
  `adopt` for the demo publisher and `moveMany`), and `delivery.ts` (`manifestOf`,
  `siteManifest`, `open`, `original`, `dailyImagePaths` and `read`).
- `apps/server/src/modules/media/usage-sources.ts`: every table that can keep a file's address
  (`mediaSources`) and every table with text or JSON that can't, with why (`unsearched`).
  Each source also says what Replace everywhere needs of it: `manual` or `blocks`,
  `published` (what its published date is), `parent` (the row it's saved with, locked
  first), `rewrites` (rows beyond the ones that count as a use) and `places` (the place a
  row is part of). `usage-index.ts`: the index (`buildUsageIndex`),
  `describeSource`, which names a source's rows, and `addressedIn`, the files a text names
  with the address each is named by.
- `apps/server/src/modules/media/rewrite.ts`: what Replace everywhere writes, as patterns
  (`mediaRewrite`), the same list applied in the server (`rewriteText`), and the rule for
  which size answers a width (`answeringWidth`, `widthBands`, `numberRange`).
- `apps/server/src/modules/pages/versions.ts` and `modules/components/service.ts`: the two
  version restores, which take what they restore through `restoredWith` and `unbin`.
- `apps/server/src/modules/media/routes.ts`: `/api/admin/media` (list, upload, `/manifest`,
  `/ids`, `/bulk/delete`, `/bulk/delete/check`, `/bulk/restore`, `/bulk/move`, `/bin/empty`,
  `/{id}/uses/replace`,
  `/{id}` read, update and delete, `/{id}/file` replace, `/{id}/original`) behind
  `requireAdmin`, and the public `/media/{id}/{file}`.
- `apps/server/src/config/env.ts`: `MEDIA_DIR` and the `S3_*` settings (`S3_FORCE_PATH_STYLE`
  too); `index.ts` logs whether uploads can be kept, and `modules/setup/service.ts` lists it in
  Admin → Setup.
- `apps/web/src/features/media/`: the library page (`library.tsx`), the bar, folder dialog,
  report and Empty the bin for several files (`bulk.tsx`), Replace everywhere
  (`replace-uses.tsx`), the notice after a version is restored (`restored.ts`), a usage's
  icon, link and list (`usage.tsx`), details (`details.tsx`), a
  video's Plays with rows (`video-details.tsx`), the poster captured in the browser (`poster.ts`),
  tiles, the file button and drop zone every upload shares (`tiles.tsx`), the picker
  (`picker.tsx`), uploads (`upload.ts`, `use-uploads.ts`), queries, and `EditorMedia` with
  `useFetchedMedia` (`editor-media.tsx`).
- `apps/web/src/features/answers/markdown.tsx`: `MarkdownImage`, a library image in formatted text.
- `apps/web/src/features/site/kit/media.tsx`: `MediaContext`, `useMediaImage`, `MediaImg`.
- `apps/web/src/features/site/kit/fields.tsx`: the image field's Upload and Library;
  `kit/video-field.tsx`, the Video block's Source (link or library); `kit/video.tsx`,
  `LibraryVideo`, the player pages and docs share (see [Site editor](site-editor)).
- `apps/web/src/features/editor/image-drop.tsx`: dropping image files on the canvas;
  `imageElement` in `editor/blocks.tsx` builds the layer.

## Change it

### Take another file type

1. Add it to `mediaTypes` in `packages/contracts/src/media.ts` with its kind, extension and label.
2. Recognise its first bytes in `sniff.ts` (and remove it from the refusals if it's named there).
3. If it's a raster image sharp reads, it gets renditions automatically; otherwise it's served as
   it is. Check `Content-Type` and any `Content-Security-Policy` it needs in `routes.ts`.
4. Add a case to `apps/server/tests/unit/media.test.ts`.

### Change the sizes or limits

Edit `mediaWidths` or `mediaLimits` in `packages/contracts/src/media.ts`. New widths apply to new
uploads and replacements; existing files keep theirs and `/media/<id>/<width>.webp` still answers
with the nearest smaller one.

### Set up storage

In production, set one of these on the server, then redeploy:

- a bucket: `S3_BUCKET`, `S3_ENDPOINT`, `S3_ACCESS_KEY_ID` and `S3_SECRET_ACCESS_KEY`, with
  `S3_REGION` (default `auto`) and `S3_URL_STYLE` (`virtual`, the default, or `path`;
  `S3_FORCE_PATH_STYLE=true` also means path). A Railway Bucket is private and S3-compatible: its
  endpoint comes from the bucket (`https://t3.storageapi.dev` today), and production reads every
  value through `${{media.…}}` variable references.
  See `deploy/RAILWAY.md` (Uploads).
- or `MEDIA_DIR`: a folder on a persistent volume.

Admin → Setup shows "Media storage" as done once either is set.

### Move files to a bucket

Set the bucket's variables as above, then copy `MEDIA_DIR`'s folders into the bucket with the same
keys (`<id>/<revision>/<file>`, with the `forms/` and `logos/` folders as they are). Rows don't
change.

## Rules

- Judge a file by its bytes. Never trust the extension or the browser's type, and never serve a
  file with a type other than the one sniffed.
- Refuse unsafe SVGs; don't sanitise them into something else.
- Never serve a raster image's original publicly: it keeps the uploaded metadata (camera,
  location). Only admins download originals. Never link an SVG or a PDF straight to the bucket:
  `/media` adds the headers that keep them from running anything. If you set `S3_PUBLIC_URL`, the
  bucket or CDN must serve only `*.webp` files and video originals (`original.mp4`,
  `original.webm`): asset ids and revisions are public, so anything else it serves can be found.
  Captions always go through `/media`, like SVGs.
- Refuse uploads you can't keep: in production, never fall back to the server's own disk.
- In production, give each database its own bucket or `MEDIA_DIR`. The sweep only touches files
  of assets its own database knows, but two databases sharing one id would share files.
- Pages store the canonical `url`, never `src` or a bucket address, so replacing a file and
  moving storage don't touch page content.
- Don't add `sizes="auto"` to an image whose box depends on the image.
- A bulk delete removes nothing: it bins. It never bins a file in use and takes no flag that
  would. Usage is read on the server, fresh, never taken from the browser or the kept index.
- A binned file is served exactly as before. Never make `/media`, a manifest or a companion
  link check `deleted_at`: the bin exists so that a use nobody found keeps working.
- Only the single delete, the purge and Empty the bin remove a file for good, and all read
  usage first, file by file.
- A source whose rows aren't the admin's to rewrite (a member's words, a record of what was
  bought or sent) is `manual` in `usage-sources.ts`; an agent's pending change is `blocks`.
  Replace everywhere rewrites everything else, so a new source is rewritten unless it says
  otherwise.
- Replace everywhere moves `updated_at` on every row it writes. Never write a row's
  addresses and leave its date: an editor opened before would save the first file back. A
  source whose table has `published_at` beside `updated_at` says which it is (`published`),
  and a row whose editor saves it with another names that row (`parent`).
- History isn't rewritten. A restore that brings back content holding addresses does it in
  one transaction: `awaitReplaces` before any row is locked, `restoredWith`, the save, then
  `standing` and `unbin` on what was saved. A new kind of version restore does the same.
- Replace everywhere locks a row's `parent` before the row, and takes its advisory lock
  before anything. Don't add a write to it that takes rows in another order than their own
  save does.
- Promise a refused save only where an editor checks one. A source added to
  `usage-sources.ts` whose editor has no stale-save check is in "reload the tab", not in the
  dialog's list.
- There is one rewrite: add or change a form in `mediaRewrite`, never in a query or in the
  restore alone. Keep its patterns to what Postgres and JavaScript both read the same way.
- A new table or column of text or JSON goes in `usage-sources.ts` in the same change: its
  table as a source if it can keep a library address or an address someone follows (a
  redirect's target, a link's destination), or the column under `unsearched` with why it
  can't. A foreign key to `media_assets` goes in its source's `ids`. The guard test fails
  until then. When in doubt, search it: a source costs one query, a miss costs a file.
- Stored files are removed only through the queue (`queueRemovals` in the transaction that
  deletes the row, then `drainRemovals`), never straight after a delete, and never for a key
  whose file and revision have a row.
- When what uses a file can't be worked out (the docs can't be read), deletes and the Unused
  filter refuse. Never treat "couldn't check" as "unused".
- Uploads and every other write are admin-only (`requireAdmin`; viewers are read-only) and
  audited. Keep the upload routes in `isUpload` and reading through `readUpload`, so their own
  limits apply before the body is read.
- Tests never call a network store: use the disk store in a temporary folder.
- Never make posters or transcode on the server: the browser draws posters, and `pnpm
  demos:record` makes the demo clips' files on the machine that records them.

## Check it

```sh
TEST_DATABASE_URL=postgresql://... pnpm --filter @repo/server exec tsx --test tests/unit/media.test.ts tests/unit/media-usage-sources.test.ts tests/unit/media-rewrite.test.ts tests/unit/media-metadata.test.ts tests/unit/demo-video.test.ts tests/integration/media.test.ts tests/integration/media-bulk.test.ts tests/integration/media-replace.test.ts tests/integration/video-companions.test.ts
pnpm --filter @repo/web exec vitest run tests/ssr-media.test.tsx tests/ssr-video.test.tsx tests/media-restored.test.ts
pnpm --filter @repo/web test:e2e tests/e2e/media.spec.ts tests/e2e/page-versions.spec.ts tests/e2e/video.spec.ts tests/e2e/experiment-preview.spec.ts
```

- `apps/server/tests/unit/media.test.ts`: type sniffing for every accepted and named type (a
  PDF only from its first bytes), the SVG refusals (namespace prefixes and character references
  too), rendition widths, upright and metadata-free renditions and animations, the disk store's
  key check and ranges, the bucket store's signed requests (no network), the store and its status
  chosen from the environment (production without a bucket or `MEDIA_DIR` refuses with 503;
  Railway's virtual-hosted and path-style addresses), uploads refused by size before the rest is
  read, `HEAD` opening no file, image work two at a time, and addresses found in page content.
- `apps/server/tests/unit/media-metadata.test.ts`: an SVG's comments and `<metadata>` taken out
  (CDATA kept, byte for byte otherwise) and a script joined by a removed comment refused; an
  MP4's tags blanked in place (sizes kept, other `uuid` boxes kept, a broken box left alone, 64-bit
  sizes); `listLibrary` on disk and on a bucket (every page, library keys only).
- `apps/server/tests/integration/media.test.ts`: against a database and a temporary folder: 401
  and 403, upload with renditions and placeholder, the public file's headers, fallbacks and
  `HEAD`, the original kept private and admin-only (viewers 403), refusals (415, 413, 422), list
  filters, counts and storage status, alt text and focus, the manifest route, every kind of
  reference blocking delete (pages, downloads, forms, authors, answer translations, pending agent
  edits and calls, a store product's images, share image and variant image, a category's
  image), an answer's `media` listing its body's images, replace keeping the address and removing
  the old files after the delay, the sweep removing only a replaced revision old enough (not the
  current one, a recent replacement, a revision being written or a file with no row), and
  the audit entries. `tests/integration/site-styles.test.ts` covers a Google font landing in
  the Fonts folder and the site's styles keeping it. `tests/integration/setup.test.ts` covers the "Media storage" item. `tests/unit/agent-tools.test.ts` covers `list_media` and `set_media_alt`.
- `apps/server/tests/unit/media-usage-sources.test.ts` (PRD 131): every text or JSON column in
  the schema is in a searched table or listed as not searched with why; every foreign key to
  `media_assets` is read by a source; the list names real columns once; every source that
  names its rows gives a place Used on can show; a file named by address, by `media:` id and
  by its place in a bucket; sources read a few at a time, in order; the docs' files (a video,
  an image and a PDF link) with the folder gone (an error for a delete) and for an install
  without docs (none); the starter's job beside the buyer's; and every source Replace
  everywhere writes saying what its published date is, a `parent` being a source with an id
  and a date, and `media_replacements` listed as not searched.
- `apps/server/tests/unit/media-rewrite.test.ts` (PRD 131): a pattern for a range of numbers
  matching every number in it and no other; each size answering for the widths up to the
  next; a place in a bucket keeping its width, taking the nearest size when the other file
  lacks it, its own file becoming the largest size or the video, and left alone for a file
  with no bucket address; and the `/media` forms, with a sentence's full stop left alone.
- `apps/server/tests/integration/media-replace.test.ts` (PRD 131): through the API, an answer,
  its translation, a glossary term, its translation, a page and a component, each loaded
  before a replace, refused their save after it (409 `CONFLICT`) and saved once reloaded; an
  answer's first-published day kept and its translation's published date moved with it; a
  translation that matched what was live not reading as having unpublished changes, one
  that had them keeping them, and neither reading as behind its original; an agent's
  revision and an agent's page edit that don't name the file still ready, and the revision
  published; a page's first version restored after its file was replaced twice (the chain),
  one of its files binned and one deleted: the last file in the draft, the binned one back
  in the library, the deleted one's address in `missing`, the kept version untouched and
  the audit entry's counts; a file put back after its replacement left alone by a later
  version; a component's version restored the same way; and the preview answering 409 "being
  saved just now" after two seconds while another connection holds the page's row `FOR
  UPDATE`, then answering once it lets go, leaving no record. On the service: bucket
  addresses in a page's head code and in prose written by Postgres exactly as `rewriteText`
  writes them; a statement that runs out of time answering "took too long", and a lock
  "being saved just now"; an answer's translation and a test's variant that change in part
  listed as themselves; a page's translation changing while its head code is what's left; a
  product's variant and a course's module moving their product's and course's dates; the
  record kept with who made it; a chain that comes back round; two files at once that
  exchange ends; and a replacement since deleted leaving the version as it was. From the
  review of part D: a version's `replacedSince`; a page version holding an instance of a
  deleted component restored after a replace (the component's kept copy rewritten, a file
  it holds that's gone named in `missing`); a component's restore waiting for a replace
  held half-way, then saving the other file; a product's save writing its variant while a
  replace waits for the product; a deadlock answered as 409 "being saved just now" with
  nothing changed or recorded; a version published while a replace waited for its page
  still going through that replacement; and a restore whose file can't leave the bin
  leaving the draft unsaved.
- `apps/server/tests/integration/media-bulk.test.ts` (PRD 131): 401 and 403 on the bulk, bin
  and restore routes (a viewer looks and changes nothing, and never sees members' files, under
  the Used filter too; a member is refused the bin); a course's cover, a profile photo, a
  community post's picture, a welcome email, an automation's step, a glossary term, a topic, a
  saved page template and a redirect in Used on, each named, and refusing a single delete;
  every source's own query running; the Used filter across pages and with a search; Select
  all's ids and `inUse`; what a delete would do, with a poster counted as going with its file;
  a file uploaded in the last day kept; bodies refused (none, over 2,000, a bad id, a slash in
  a folder, an extra `force`); the routes answering 503 with the docs unreadable; a bulk
  delete that bins the unused, keeps everything in use and a file that became used after it
  was listed, and names an id that's gone; every row and stored file still there afterwards;
  a binned file answering 200 at its address, its current file and its sizes; binned files
  absent from the list, the picker's list, Select all and the Unused filter, and present in
  the bin; Restore bringing a file back with its companion; a poster kept while its file
  stays; moving to a folder and out of one; and the audit entries (none for a delete that
  binned nothing). On the service: a file put on a page while its batch went to the bin comes
  back out; with the docs unreadable, deletes, the question, the Unused filter and Select all
  under it refuse and a plain list works; 452 files in one request, a poster first and its
  video last; a poster that's also in a page's head code kept under the page's name
  ("…: custom code", a place of its own) while its video goes; a bucket address in a page; a newsletter paused part-way, then sent; demo clips named
  by key on a block and in Markdown, with a poster; the purge removing a file binned 31 days
  ago, restoring one that's in use and leaving one binned 5 days ago; a binned video in use
  coming back with its poster while an unused one goes and its poster follows a run later; a
  poster of a binned video refusing a single delete, binned or not, and following it to the
  bin; binned files not moved or deleted singly; the bulk re-check bringing a video back with
  its poster; a file restored mid-purge left alone; a usage read failing part-way with the
  earlier file already recorded; a store that refuses
  leaving a deleted file's keys queued, the sweep waiting a quarter of an hour and never
  removing a key whose file is live; Replace everywhere planning and rewriting a page's draft
  and published copy, a topic's Markdown and a video's poster, leaving a newsletter being
  sent for the admin, and refusing itself, another kind, a missing file, a file in the bin
  and a file an agent's page edit is waiting on; Empty the bin removing what nothing uses and
  restoring what something does, and stopping when it's out of time; a place that changes in
  part in both lists (a page's head code among them), a width kept, a bucket address moved
  only to a file that has one, a loose file name left alone, the written row counting as
  saved and `updated_by` on the rows that changed and no others; a
  transaction never sending two queries at once (pg's own warning); a list showing the
  reading it has and reading again behind it; a reading under way when usage changes not
  being kept; and lists sharing one kept reading while a delete reads its own. The routes for both
  are refused to viewers and members, and audited.
- `apps/server/tests/integration/video-companions.test.ts`: captions upload, poster, captions
  and other format set and refused, Used on and delete blocked by them, the manifest's sources
  (and a same-type other format dropped), replace refusing the other format's type both ways,
  and the demo publisher's `applyDemoPlan` end to end on a temporary folder: a dry run that
  writes nothing, apply refused before the upload, created rows, links and audit entries,
  publishing again changing nothing, a lost file found and refused, and a re-recording replacing
  in place with the old files kept. `tests/unit/media.test.ts` covers `head` on both stores.
- `apps/web/tests/media-restored.test.ts` and `apps/web/tests/e2e/page-versions.spec.ts` (PRD
  131): the notice after a version is restored: nothing when its files are as they were, a
  line for files replaced since or back from the bin, and a warning with the addresses of
  files deleted since; and the note in the history's list of changes for a version that
  names a file replaced since.
- `apps/web/tests/ssr-media.test.tsx`: the server render's `srcset`, `width`, `height`, alt text,
  focal point and placeholder, and the same for library images in formatted text.
- `apps/web/tests/e2e/experiment-preview.spec.ts`: an admin previewing a draft test's variant
  gets its library image's sizes from the manifest route; a visitor makes no such request.
- `apps/web/tests/e2e/media.spec.ts`: with the API stubbed, uploading with progress and a refused
  file, alt text saving, Used on blocking delete; ticking files by box, ⌘/Ctrl-click and
  ⇧-click, a filter change (and Back) clearing the ticks, the Used filter in the address,
  Select all, the question before a delete as the server answers it, the report of kept files
  (in use, with links to their editors, and uploaded in the last day), moving to a new folder,
  and the Bin with Restore; ⌘/Ctrl+A and Escape, Replace everywhere from a file's details
  (the picker's In use mark, the plan, which editors it says are refused a stale save and
  that every other tab should be reloaded, older versions, the result) and Empty the bin; the page without storage set up; picking a
  library image in the editor; playing a library video in a Video block and giving it captions
  from the inspector; and a published page's image attributes.
