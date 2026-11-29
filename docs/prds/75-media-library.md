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

(after shipping)
