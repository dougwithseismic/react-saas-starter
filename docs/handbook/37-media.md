---
title: Media library
summary: Admin → Media and the editor's Upload and Library buttons put the business's own images, PDFs, videos and their captions on its pages, and hold podcast episodes' audio, checked by their bytes, resized to WebP and served with srcset from a bucket or the server's disk.
area: Product
order: 37
---

## What it does

Admins upload their own files and use them on the site without a deploy:

- **Admin → Media** (`/admin/media`) lists every file in a grid or a list, with search (name and
  alt text), a kind filter (images, videos, documents, captions, audio, fonts, with counts), "Missing alt text", and
  folders. Drop files anywhere on the page or use Upload: each file shows straight away as a tile
  with its progress, then "Making sizes…", and a refused file says why with Retry and Dismiss.
- Selecting a file opens its details: the preview (click it to set the focal point, or focus it
  and use the arrow keys), Copy address, open, download the original (admins only), alt text,
  name, folder, type, size, the WebP sizes made, who uploaded it, **Used on** (every page,
  answer, translation, download, form, author, store product or category, setting or site style that
  shows it, and agents' edits and calls waiting for approval, each linking to its editor), Replace file and Delete. Delete is
  offered only while nothing uses the file; otherwise the panel says to take it off those places
  first. The file's changes link to the audit log.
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
`forms/` and organisation logos under `logos/` (see [Auth and organisations](auth-and-organisations)).
`list(folder)` returns the keys in one asset's folder (`logos/<asset>/`; ListObjectsV2 on a
bucket, following continuation tokens), which the logo service uses to delete replaced files.
`listLibrary()` returns every library file (root keys only, never `forms/`, `logos/` or
`design/`) with when it was written, for the sweep (see Replace).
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
**Profiles** folder), whoever uploaded them, an admin's own included. Addresses with the current `?v=` get `Cache-Control: public, max-age=31536000, immutable`;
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
the panel lists the same places under Used on. Not searched: profile pictures and organisation
logos (set by their owners), the audit log, analytics, alerts, and a translation's copy of its
source answer. The search matches `/media/<id>` and, since PRD 97 part B, `media:<id>`, so a
library video placed in an answer or an Article (`::video{src="media:<id>"}`) counts as used
there.

**Replace** (`PUT /api/admin/media/{id}/file`) takes a file of the same kind (409
`MEDIA_KIND_MISMATCH` otherwise), writes it under a new revision and updates the row. Every page
shows the new file at the same address. The old revision's files go 10 minutes later
(`retireAfterMs`), so pages cached with direct bucket links keep working meanwhile; deleting the
asset removes them at once. The timer lives in the server process, so a restart in between leaves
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
`media.updated`, `media.replaced` and `media.deleted`. For uploads the log keeps the file's name,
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
  the error codes.
- `packages/db/src/schema/media.ts`: `media_assets` (migration `0044_media-library`): kind,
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
- `apps/server/src/modules/media/service.ts`: upload, list, update, replace, delete, usage,
  manifests, the sweep of replaced revisions (`sweep`, scheduled in `index.ts`), signed links for private files (`dailyImagePaths`: one that stays the same for a
  day, for profile photos; a browser keeps a private file opened by a signed link while the
  link works, a day at most), reading a file for serving, and `adopt` for the
  demo publisher. `prepareMediaFile`, `mediaFileColumns`, `mediaFilesOf` and `mediaKeysOf` are
  exported so the publisher makes exactly the files and keys an upload would.
- `apps/server/src/modules/media/routes.ts`: `/api/admin/media` (list, upload, `/manifest`,
  `/{id}` read, update and delete, `/{id}/file` replace, `/{id}/original`) behind
  `requireAdmin`, and the public `/media/{id}/{file}`.
- `apps/server/src/config/env.ts`: `MEDIA_DIR` and the `S3_*` settings (`S3_FORCE_PATH_STYLE`
  too); `index.ts` logs whether uploads can be kept, and `modules/setup/service.ts` lists it in
  Admin → Setup.
- `apps/web/src/features/media/`: the library page (`library.tsx`), details (`details.tsx`), a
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
- Uploads and every other write are admin-only (`requireAdmin`; viewers are read-only) and
  audited. Keep the upload routes in `isUpload` and reading through `readUpload`, so their own
  limits apply before the body is read.
- Tests never call a network store: use the disk store in a temporary folder.
- Never make posters or transcode on the server: the browser draws posters, and `pnpm
  demos:record` makes the demo clips' files on the machine that records them.

## Check it

```sh
TEST_DATABASE_URL=postgresql://... pnpm --filter @repo/server exec tsx --test tests/unit/media.test.ts tests/unit/media-metadata.test.ts tests/unit/demo-video.test.ts tests/integration/media.test.ts tests/integration/video-companions.test.ts
pnpm --filter @repo/web exec vitest run tests/ssr-media.test.tsx tests/ssr-video.test.tsx
pnpm --filter @repo/web test:e2e tests/e2e/media.spec.ts tests/e2e/video.spec.ts tests/e2e/experiment-preview.spec.ts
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
- `apps/server/tests/integration/video-companions.test.ts`: captions upload, poster, captions
  and other format set and refused, Used on and delete blocked by them, the manifest's sources
  (and a same-type other format dropped), replace refusing the other format's type both ways,
  and the demo publisher's `applyDemoPlan` end to end on a temporary folder: a dry run that
  writes nothing, apply refused before the upload, created rows, links and audit entries,
  publishing again changing nothing, a lost file found and refused, and a re-recording replacing
  in place with the old files kept. `tests/unit/media.test.ts` covers `head` on both stores.
- `apps/web/tests/ssr-media.test.tsx`: the server render's `srcset`, `width`, `height`, alt text,
  focal point and placeholder, and the same for library images in formatted text.
- `apps/web/tests/e2e/experiment-preview.spec.ts`: an admin previewing a draft test's variant
  gets its library image's sizes from the manifest route; a visitor makes no such request.
- `apps/web/tests/e2e/media.spec.ts`: with the API stubbed, uploading with progress and a refused
  file, alt text saving, Used on blocking delete; the page without storage set up; picking a
  library image in the editor; playing a library video in a Video block and giving it captions
  from the inspector; and a published page's image attributes.
