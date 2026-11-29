---
title: Media library
summary: Admin → Media and the editor's Upload and Library buttons put the business's own images, PDFs and videos on its pages, checked by their bytes, resized to WebP and served with srcset from a bucket or the server's disk.
area: Product
order: 37
---

## What it does

Admins upload their own files and use them on the site without a deploy:

- **Admin → Media** (`/admin/media`) lists every file in a grid or a list, with search (name and
  alt text), a kind filter (images, videos, documents, with counts), "Missing alt text", and
  folders. Drop files anywhere on the page or use Upload: each file shows straight away as a tile
  with its progress, then "Making sizes…", and a refused file says why with Retry and Dismiss.
- Selecting a file opens its details: the preview (click it to set the focal point, or focus it
  and use the arrow keys), Copy address, open, download the original, alt text, name, folder,
  type, size, the WebP sizes made, who uploaded it, **Used on** (every page, answer or setting
  that shows it, each linking to its editor), Replace file and Delete. Delete is offered only
  while nothing uses the file; otherwise the panel says to take it off those pages first. The
  file's changes link to the audit log.
- **Editor**: every image field (the Image layer, section images, a section's background) has
  **Upload** and **Library** next to the template's images. Library opens a picker with search,
  upload and a grid of images. Picking one stores the asset's address and clears the block's own
  alt text, so the library's alt text shows (the Alt text field shows it as a placeholder; typing
  there overrides it for that block).
- **Dropping an image file on the canvas** uploads it and inserts an Image layer where it lands:
  inside the container under the pointer, after the layer under it, or in a new Section when
  dropped between sections. It arrives selected, with the file's aspect ratio and never wider
  than the file.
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
(`use-uploads.ts`). `app.ts` skips its 1 MB body limit for exactly these routes (`isUpload`) and
the route applies its own 100 MB limit. The server then:

1. reads the type from the first bytes (`modules/media/sniff.ts`), never the name or the type the
   browser claimed. It takes JPEG, PNG, WebP, AVIF, GIF, SVG, PDF, MP4 and WebM, and names what
   it refuses ("a HEIC photo", "an MP3 audio file", "a ZIP archive (or a Word, Excel or
   PowerPoint file)") with what to upload instead (415);
2. checks the size for that kind: images 20 MB, PDFs 25 MB, video 100 MB (413), with the same
   message the browser shows before sending (`mediaSizeProblem` in contracts);
3. refuses an SVG with scripts, event handlers, `<foreignObject>`, external references or
   entities rather than trying to clean it (`svgRefusal`, 415). An SVG is served as it is, with a
   `Content-Security-Policy` that runs nothing;
4. for raster images, decodes with `sharp` (`images.ts`): refuses more than 100 million pixels,
   applies the EXIF rotation, and writes WebP at 320, 640, 960, 1280 and 1920 px wide that are
   narrower than the image, plus one at the image's own width when it's under 1920 (never
   upscaled). Renditions carry no metadata. It stores a 16 px blurred WebP as a data URL and the
   dominant colour, for opaque images only. An image sharp can't read is 422;
5. writes the files under `<id>/<revision>/` (`original.<ext>` and `<width>.webp`) and inserts the
   `media_assets` row. If the insert fails, the files are removed.

**Storage** (`modules/media/storage.ts`). With `S3_BUCKET` set, files go to that S3-compatible
bucket, signed with `aws4fetch` (Railway Buckets, S3, R2, MinIO). Otherwise they're kept on disk in
`MEDIA_DIR` (default `.data/media` under the server's working directory). Both check every key
against one pattern first, so a key can't reach outside its asset's folder. Tests use the disk
store in a temporary folder.

**Addresses.** An asset has three:

- `url`, the canonical address pages keep: `/media/<id>/<largest>.webp` for raster images, or
  `/media/<id>/original.<ext>` for SVG, PDF and video. It never changes, even on replace.
- `src`, the current file: the canonical file with `?v=<revision>` (or `S3_PUBLIC_URL/<key>` when
  set). Replacing the file changes the revision, so this can be cached for a year.
- `thumb`, the 640 px rendition for previews.

**Serving** (`GET /media/{id}/{file}`, public). `<width>.webp` serves the largest rendition no
wider than the width asked for, so an address keeps working whatever sizes exist. A raster
image's original is never served here (its largest WebP is): originals keep the uploaded bytes,
metadata and all, and are only downloadable by admins (`/api/admin/media/{id}/original`).
Addresses with the current `?v=` get `Cache-Control: public, max-age=31536000, immutable`;
without it, 5 minutes. Video and PDFs answer Range requests. Responses carry `nosniff` and
`Cross-Origin-Resource-Policy: cross-origin`, so the files can be shown elsewhere. Caddy sends
`/media/*` to the API, as Vite does in development.

**Pages.** Content keeps only the canonical `url`. `GET /api/pages` adds `media`: by asset id,
each library asset the page, header and footer point at, and the variants of its running tests
and its audiences' content (which replace it in the browser), with `width`, `height`, `alt`,
`focus`, `placeholder`, `color`, `src` and `srcset` (`media.siteManifest()` finds ids with
`mediaIdsIn`). The site page puts it in `MediaContext` (`features/site/kit/media.tsx`), and
`useMediaImage` turns an address into the `<img>` attributes. The Image layer, section images
(`EImage`), backgrounds (`BoxImage`) and the navigation's feature card use it. Addresses from
anywhere else render unchanged. `sizes` is `100vw` unless the caller passes its own: lazy
backgrounds use `auto, 100vw` and the navigation card `72px`. `sizes="auto"` also gives an image
a 300 × 150 size until it loads, so it's only safe where the box doesn't depend on the image.

In the editor, `EditorMedia` (`features/media/editor-media.tsx`) collects the ids images ask for
(`want`) and fetches them in one request (`GET /api/admin/media/manifest?ids=a,b`), so a picked or
dropped image shows its sizes straight away. The live editor starts from the page's own `media`.

**Usage.** `usages()` in `service.ts` searches every place an address can be stored: pages'
drafts and published copies (the header and footer as "Site header" and "Site footer"),
translations, test variants, audience content, answers and the site's share image. Delete
answers 409 `MEDIA_IN_USE` naming them, and the panel lists the same places under Used on.

**Replace** (`PUT /api/admin/media/{id}/file`) takes a file of the same kind (409
`MEDIA_KIND_MISMATCH` otherwise), writes it under a new revision, updates the row, then removes
the old files. Every page shows the new file at the same address.

**Audit.** Uploads, edits, replacements and deletions are recorded as `media.uploaded`,
`media.updated`, `media.replaced` and `media.deleted`. For uploads the log keeps the file's name,
type and size, never its bytes.

## Where it lives

- `packages/contracts/src/media.ts`: kinds, accepted types, limits, rendition widths, the DTOs
  (`MediaAsset`, `MediaList`, `MediaManifest`), `mediaIdOf`, `mediaIdsIn`, `mediaSizeProblem` and
  the error codes.
- `packages/db/src/schema/media.ts`: `media_assets` (migration `0044_media-library`): kind,
  visibility (`public`, `private` for forms' file fields), filename, mime, bytes, width, height,
  alt, focus, folder, renditions, placeholder, colour, revision, uploaded by.
- `apps/server/src/modules/media/sniff.ts`: type detection and the SVG check.
- `apps/server/src/modules/media/images.ts`: `sharp`: renditions, placeholder, colour.
- `apps/server/src/modules/media/storage.ts`: the disk and S3 stores and the key pattern.
- `apps/server/src/modules/media/service.ts`: upload, list, update, replace, delete, usage,
  manifests, signed links for private files, and reading a file for serving.
- `apps/server/src/modules/media/routes.ts`: `/api/admin/media` (list, upload, `/manifest`,
  `/{id}` read, update and delete, `/{id}/file` replace, `/{id}/original`) behind
  `requireAdmin`, and the public `/media/{id}/{file}`.
- `apps/server/src/config/env.ts`: `MEDIA_DIR` and the `S3_*` settings; `index.ts` picks the
  store and warns when files would be lost on deploy.
- `apps/web/src/features/media/`: the library page (`library.tsx`), details (`details.tsx`),
  tiles, the file button and drop zone every upload shares (`tiles.tsx`), the picker
  (`picker.tsx`), uploads (`upload.ts`, `use-uploads.ts`), queries and `EditorMedia`.
- `apps/web/src/features/site/kit/media.tsx`: `MediaContext`, `useMediaImage`, `MediaImg`.
- `apps/web/src/features/site/kit/fields.tsx`: the image field's Upload and Library.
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

### Move files to a bucket

Set `S3_BUCKET`, `S3_ENDPOINT`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_REGION` and
`S3_URL_STYLE` (`virtual` or `path`), then copy `MEDIA_DIR`'s folders into the bucket with the same
keys (`<id>/<revision>/<file>`). Rows don't change. On Railway, see `deploy/RAILWAY.md` (Uploads).

## Rules

- Judge a file by its bytes. Never trust the extension or the browser's type, and never serve a
  file with a type other than the one sniffed.
- Refuse unsafe SVGs; don't sanitise them into something else.
- Never serve a raster image's original publicly: it keeps the uploaded metadata (camera,
  location). If you set `S3_PUBLIC_URL`, the bucket or CDN must only serve `*.webp` files and
  non-raster originals, not `*/original.jpg|png|gif|avif|webp`.
- Pages store the canonical `url`, never `src` or a bucket address, so replacing a file and
  moving storage don't touch page content.
- Don't add `sizes="auto"` to an image whose box depends on the image.
- Uploads and every other write are admin-only (`requireAdmin`; viewers are read-only) and
  audited. Keep the upload routes in `isUpload` so their own limit applies.
- Tests never call a network store: use the disk store in a temporary folder.

## Check it

```sh
TEST_DATABASE_URL=postgresql://... pnpm --filter @repo/server exec tsx --test tests/unit/media.test.ts tests/integration/media.test.ts
pnpm --filter @repo/web exec vitest run tests/ssr-media.test.tsx
pnpm --filter @repo/web test:e2e tests/e2e/media.spec.ts
```

- `apps/server/tests/unit/media.test.ts`: type sniffing for every accepted and named type, the
  SVG refusals, rendition widths, upright and metadata-free renditions, the disk store's key
  check and ranges, the bucket store's signed requests (no network), the store chosen from the
  environment, and addresses found in page content.
- `apps/server/tests/integration/media.test.ts`: against a database and a temporary folder: 401
  and 403, upload with renditions and placeholder, the public file's headers and fallbacks, the
  original kept private, refusals (415, 413, 422), list filters and counts, alt text and focus,
  the manifest route, usage blocking delete, replace keeping the address, and the audit
  entries. `tests/unit/agent-tools.test.ts` covers `list_media` and `set_media_alt`.
- `apps/web/tests/ssr-media.test.tsx`: the server render's `srcset`, `width`, `height`, alt text,
  focal point and placeholder.
- `apps/web/tests/e2e/media.spec.ts`: with the API stubbed, uploading with progress and a refused
  file, alt text saving, Used on blocking delete; picking a library image in the editor; and a
  published page's image attributes.
