# PRD 75: Media library and uploads

## Goal

Framer has an Assets panel and drag-and-drop images; our image fields offer the template's bundled
pictures or a typed URL, so a buyer can't put their own photo on their own site without a deploy.
Ship uploads end to end: an Admin → Media library, upload from any image field in the editor, drop
an image file on the canvas, responsive sizes served automatically, and private file storage that
forms' file-upload field (this PRD's part B) builds on.

## Locked decisions

- **Storage adapter** in `apps/server/src/modules/media/storage.ts`: S3-compatible (Railway
  Buckets in production, any S3/R2 by env: `S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`,
  `S3_SECRET_ACCESS_KEY`, `S3_REGION`, optional `S3_PUBLIC_URL`), and a local-disk adapter
  (`MEDIA_DIR`, default `.data/media`) for development and tests. Tests never call a network store.
- **Images**: on upload the server reads dimensions, strips metadata, and writes WebP renditions at
  320, 640, 960, 1280, 1920 px wide (never upscaled) with `sharp`; the original is kept. A blur
  placeholder (tiny data URL) and the dominant colour are stored.
- **Table** `media_assets`: kind (image, video, document, other), filename, mime, bytes, width,
  height, alt, focal point, renditions, placeholder, folder, uploaded by, created; `visibility`
  `public | private`. Migration 0044 (regenerated at merge).
- **Limits**: images up to 20 MB (JPEG, PNG, WebP, AVIF, GIF, SVG sanitised or refused), documents
  up to 25 MB (PDF), video up to 100 MB (MP4/WebM, no transcoding). Type checked by magic bytes,
  not the extension.
- **Serving**: public assets at `/media/<id>/<width>.webp` through the API (cache headers one
  year, immutable) or the bucket's public URL when set; private assets only through a short-lived
  signed URL to admins.
- **Admin → Media**: grid and list views, upload by drop or picker with progress, search, filter by
  kind, folders, alt text and focal point editing, copy URL, replace, delete (blocked while a page
  uses it, which the library shows as "Used on").
- **Editor**: every image field gets Upload and Library next to the bundled images; dropping an
  image file on the canvas inserts an Image primitive with it; the Image primitive renders
  `srcset`/`sizes`, width/height and the blur placeholder, with "Load first" kept.
- **Part B (same PRD, next round)**: a private `file` field type for forms (PRD 73) that uploads to
  `private`, size and type limits per field, and links in the inbox, CSV and webhook payloads.
- **Agent tools**: `list_media`, `set_media_alt` (draft-only per PRD 51 modes), so an agent can
  write missing alt text.
- Admin writes audited; uploads admin-only.

## Acceptance criteria

- WHEN an admin drops a JPEG in Admin → Media THEN it SHALL appear with its dimensions and WebP
  renditions, and its URL SHALL serve the image with long-lived cache headers.
- WHEN an admin uploads from an image field in the editor THEN the image SHALL show on the canvas
  and, after publish, the public page SHALL serve it with `srcset`.
- WHEN an image file is dropped on the canvas THEN an Image layer SHALL be inserted where it lands.
- WHEN an asset is used on a page THEN deleting it SHALL be refused with the pages that use it.
- WHEN a file isn't an allowed type by its bytes THEN the upload SHALL be refused with the reason.

## Implementation Notes

Part A built on `autopilot/75-media-library`. Migration `0044_media-library` adds `media_assets`
(kind, visibility, filename, mime, bytes, width, height, alt, focus, folder, renditions,
placeholder, colour, revision, uploaded by), after forms' `0043_form-builder`.

- Storage: `modules/media/storage.ts`, an S3 adapter signed with `aws4fetch` (`S3_BUCKET`,
  `S3_ENDPOINT`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_REGION`, `S3_URL_STYLE`
  `virtual|path`, optional `S3_PUBLIC_URL`) or disk (`MEDIA_DIR`, default `.data/media`). A
  half-set bucket refuses uploads with the missing names; the server still starts. Keys are `<id>/<revision>/<file>`, checked against one pattern.
- Uploads: raw body (`POST /api/admin/media?filename&folder`, replace `PUT /{id}/file`), outside
  the 1 MB app limit, 100 MB route limit. Type by magic bytes (JPEG, PNG, WebP, AVIF, GIF, SVG,
  PDF, MP4, WebM; HEIC, MOV, TIFF, Office files and others refused by name with what to do).
  Images 20 MB, PDF 25 MB, video 100 MB. SVGs with scripts, handlers, foreignObject, entities or
  outside references are refused, not cleaned. sharp: 100 MP cap, EXIF rotation, WebP at
  320/640/960/1280/1920 below the original's width plus the original's width under 1920,
  metadata stripped, 16 px blur placeholder and dominant colour for opaque images.
- Serving: `GET /media/{id}/{file}`, the largest rendition at or below the width asked for;
  `?v=<revision>` is immutable for a year, unversioned 5 minutes; Range for video and PDF; raster
  originals only for admins (`/api/admin/media/{id}/original`). Private files get signed links
  (for part B). Caddy and Vite proxy `/media/*`.
- Pages keep the canonical address. `GET /api/pages` adds `media` (sizes, alt, focus, placeholder,
  srcset by id) for the page, header, footer, running tests' variants and audience content; the
  editor fetches `GET /api/admin/media/manifest?ids=`. `useMediaImage` renders srcset, sizes,
  width/height, placeholder and focal point for the Image layer, section images, backgrounds and
  the nav card, in the server render too.
- Admin → Media: grid and list, drop or Upload with per-file progress (3 at a time), search,
  kind filter with counts, Missing alt text, folders, details with alt, focal point, name,
  folder, Copy address, original download, Used on (pages' drafts and published copies,
  translations, variants, audience content, answers, share image), Replace (same kind) and
  Delete (409 `MEDIA_IN_USE` while used).
- Editor: Upload and Library on every image field (the picker uploads too), dropping image files
  on the canvas inserts an Image layer where it lands; Site settings' share image has Choose from
  library.
- Agent tools `list_media` (read) and `set_media_alt` (write, off until enabled). Audit:
  `media.uploaded`, `media.updated`, `media.replaced`, `media.deleted`.
- sharp 0.35 loads in the production image (checked in a linux/amd64 `node:24-alpine` build).

After review (PR #57):
- Production storage guard: with `NODE_ENV=production`, uploads and replacements answer 503
  `MEDIA_STORAGE_NOT_SET_UP` ("Media storage isn't set up", and what to set) unless a complete
  bucket or an explicit `MEDIA_DIR` is set. The server still starts and serves the site; a
  half-set bucket no longer stops it either. `GET /api/admin/media` returns `storage`, the Media
  page shows "Media storage needs setting up" (no upload, drop or replace; a warning over files
  kept before), the picker hides Upload, and Admin → Setup has a "Media storage" item.
  `S3_FORCE_PATH_STYLE=true` is accepted as `S3_URL_STYLE=path`; Railway's virtual-hosted and
  path-style addresses are tested. `deploy/RAILWAY.md` lists the variables.
- `HEAD` on `/media/{id}/{file}` and `/api/admin/media/{id}/original` answers with headers only and
  never opens the file or the bucket stream.
- `/api/admin/media/{id}/original` is admin-only (viewers 403); the details panel hides the
  download for viewers.
- SVG check: elements with a namespace prefix and character references inside a tag are refused.
  `S3_PUBLIC_URL` is used only for WebP sizes and videos; SVGs and PDFs always go through `/media`
  with their headers.
- Delete guard: also downloads (address, description), forms (drafts and published), authors
  (photo, bio, links), answers' translations and next step, sources and pending agent revision,
  pending page edits, and pending agent tool calls within their expiry. Not searched: profile
  pictures, organisation logos, audit, analytics, alerts.
- Uploads are read by `readUpload`: a `Content-Length` over 100 MB is refused at once, and one over
  the type's limit once the first 4 KB tell the type (413), before the rest is read; without a
  length, reading stops at the limit. `bodyLimit` is gone (it buffered chunked bodies whole). At
  most two images are decoded at once.
- The canonical address is `/media/<id>/original.<ext>` for every kind (raster images serve their
  largest WebP there), so replacing an image never shrinks an embed.
- A failed write waits for every write to settle before cleaning up. A PDF must start with
  `%PDF-` (after at most a BOM and blank space). Animated GIFs and WebPs get one animated WebP
  rendition without metadata.
- Replace removes the old revision's files after 10 minutes (an in-process timer; deleting the
  asset removes them at once; a restart in between leaves them in storage, unreachable).

Production (2026-11-30): live as 3ce74b3 (PR #57), web and server deployed from main. A Railway
Bucket `media` in `ams` (next to the services in europe-west4) is wired to `server` by variable
references (`${{media.BUCKET}}` and the rest), so no key was copied. From inside the production
container a signed PUT, GET, DELETE round trip answered 200, 200 ("ok"), 204, then 404.
`/api/admin/media` answers 401 signed out; for the demo viewer Admin → Media renders empty ("No
files yet") and Admin → Setup shows Media storage "Done, In a bucket", with no page errors.
Railway's credentials call the URL style `virtual-host`, which crashed the env parser before
merge; both `virtual-host` and `virtual-hosted` now read as `virtual`.

Polish (2026-12-03):
- Paused tests were already covered: the page's manifest reads `runningExperimentIds`, which
  takes running and paused tests. The gap was a draft test, which an admin can preview with
  `?experiment=…&variant=…`: the site page now asks the admin manifest route for the images that
  variant shows (`useFetchedMedia` in `editor-media.tsx`, the hook `EditorMedia` now uses),
  only for an admin with a preview open, so visitors never make the request.
- Formatted text: `components.img` in `features/answers/markdown.tsx` is `MarkdownImage`, which
  goes through `useMediaImage` (sizes `(min-width: 800px) 760px, 100vw`, lazy, library alt text
  when the Markdown has none). Articles and product and category descriptions already had a
  manifest around them; answers' `GET /api/answers/{slug}` `media` now lists the body's library
  images (`mediaIdsIn`, public assets only) beside its videos. `.site .answer-body img` keeps an
  image inside the column with its aspect.
- Metadata (`modules/media/metadata.ts`, called from `prepareMediaFile`): an SVG's comments
  (outside CDATA) and `<metadata>` elements come out, and `svgRefusal` then checks what's kept, so
  a removed comment can't join a script tag. An MP4's `udta`, `meta` and XMP `uuid` boxes (top
  level, `moov`, each `trak`) become `free` boxes of the same size, zeroed in the buffer, so no
  chunk offset moves; a box whose size doesn't add up stops the walk. The demo publisher now
  takes a clip's revision from the recorded bytes before preparing them.
- Sweep: `media.sweep()` lists the library's files with when they were written
  (`storage.listLibrary()`: disk walk, or ListObjectsV2 over the whole bucket keeping root
  keys) and removes files of a non-current revision older than a day for an asset unchanged for
  longer than `retireAfterMs`. Files with no row in this database are left alone. `index.ts`
  runs it in production only, at start and every 6 hours, since a development `MEDIA_DIR` can be
  shared by several databases. No migration.

Open:
- An accepted upload is still held in memory while processed (up to its kind's limit).
- PDFs (author, document info) and WebM files (tags) keep their metadata: stripping a PDF means
  re-saving it with a PDF library, which can break signed or unusual files. The handbook says so.
- Glossary term pages and newsletter posts render Markdown without a media manifest, so their
  library images show as written (no srcset). Docs pages are files in the repo.
- With `S3_PUBLIC_URL`, the bucket must serve only `*.webp` and video originals; Railway Buckets
  are private, so the default serves everything through the API.

### Part B: a private file field for forms (built 2026-11-30)

- Contract: `file` joins `formFieldTypes` ("File upload", group Other) with `accept` (image, pdf,
  document), `maxSize` (MB, 1–25, default 10) and `max` (files, 1–10, default 1).
  `formFileTypes` lists JPEG, PNG, WebP, GIF, AVIF, HEIC, PDF, DOCX, XLSX and PPTX;
  `formFileRules`, `formFileHint`, `fileAnswers` and `formFileSchema` serve both sides.
- Storage: a separate `form_files` table (migration 0048), not media assets. Media's mime enums
  exclude Office files, and the library, picker and "Used on" would otherwise show visitors'
  files. Objects share the media bucket under `forms/`; `storage.ts`'s key pattern allows it.
- Server (`modules/forms/files.ts`): upload, sniff, clean the name, store; claim on send inside
  the insert's transaction; admin download (viewers 403); 7-day HMAC links for webhooks; delete
  with answers and forms; an hourly sweep of unsent files after a day. Answers store
  `"<id>/<name>"` so emails, Slack, the CSV and the inbox name files without a lookup.
- Web: `file-field.tsx` (drop or pick, XHR progress, remove, client checks matching the
  server's, the preview fakes uploads), the renderer blocks Next and Send while uploading and
  keeps a step's files when the visitor goes back, the inspector's Files panel, inbox links with
  image previews for admins, names for viewers, and the answer editor shows files read-only.
- Tests: `form-files.test.ts` (server, with a database) and `form-files.spec.ts` (e2e, stubbed).

Decisions:
- Files are private by design: no public URL, admin route only, signed expiring links for
  webhooks. The CSV links to the admin route, so opening one needs a sign-in.
- Viewers see names but can't open files: visitors' files can hold personal data.
- Uploads happen on pick, not on send, so sending stays one small JSON request and the progress
  bar means something.
- Webhook links are signed when each delivery is sent, never stored: the delivery log is open to
  viewers, who mustn't get a working link. Retries and redeliveries get a fresh week.
- Uploads are read into memory, so all in flight together are capped at 200 MB (503 past it).
- A bot's spam (the hidden field, or sent too fast) doesn't keep its files; other spam does, in
  case an admin marks it not spam.


Production (2026-11-30): live as f95d8b4 (PR #62), server and web deployed from main; 49
migrations applied, `form_files` exists and is empty (no forms on production yet).
`POST /api/forms/<unknown>/files` answers 404 "Form not found" without storing anything, the
changelog API lists the entry, and `/docs/forms` documents the File upload question.

Open:
- Image files are kept as sent (no re-encode), so their metadata (camera, location) stays.
- No virus scanning: macro-enabled Office files are refused and types are sniffed, but a
  malicious PDF or image is stored as sent. Admins download files rather than open them inline,
  except the four image types.
