// Feature demo clips (PRD 89). `pnpm demos:record` records each feature's
// clip from its recipe into demos/out/<feature>/ (an MP4, a WebM, a poster
// and WebVTT captions) with a manifest.json saying what it is; `pnpm
// demos:publish` puts those files in the media library and records what it
// published in demos/published.json, which the docs check reads. See
// docs/handbook/31-testing.md, "Record and publish the demos".

import { z } from "zod";
import { demoFeaturePattern, docVideoLimits } from "./doc-video.js";
import { mediaIdPattern, mediaLimits } from "./media.js";

export const demoFeatureSchema = z
  .string()
  .max(docVideoLimits.feature)
  .regex(demoFeaturePattern, "Use lower-case words joined by hyphens");

/** The files a clip is published as, each its own library file. */
export const demoRoles = ["video", "webm", "poster", "captions"] as const;
export type DemoRole = (typeof demoRoles)[number];

/** What each file in demos/out/<feature>/ is called. */
export const demoFiles = (feature: string): Record<DemoRole, string> => ({
  video: `${feature}.mp4`,
  webm: `${feature}.webm`,
  poster: `${feature}-poster.jpg`,
  captions: `${feature}.vtt`,
});

const docsSlug = z
  .string()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
  .nullable();

/** demos/out/<feature>/manifest.json, written by the recorder. */
export const demoManifestSchema = z.object({
  feature: demoFeatureSchema,
  title: z.string().trim().min(1).max(docVideoLimits.title),
  /** What the clip shows, in a sentence: its description in the library. */
  alt: z.string().trim().min(1).max(mediaLimits.alt),
  /** The public docs page it belongs on, by slug, or null. */
  docs: docsSlug,
  /** Seconds. */
  duration: z.number().positive(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  recordedAt: z.string(),
  /** Each file's name in the same folder. */
  files: z.object({
    video: z.string().min(1),
    webm: z.string().min(1),
    poster: z.string().min(1),
    captions: z.string().min(1),
  }),
});
export type DemoManifest = z.infer<typeof demoManifestSchema>;

const publishedFile = z.object({
  id: z.string().regex(mediaIdPattern),
  /** A hash of the bytes, so publishing the same file again changes nothing. */
  revision: z.string().min(1),
  bytes: z.number().int().nonnegative(),
});
/**
 * The site the docs ship to: demos/published.json lists only clips
 * published there, and docs only play those.
 */
export const demosProductionSite = "starter.withseismic.com";
/** The audit log's actor for what `pnpm demos:publish` writes. */
export const demosActorId = "demo-publisher";

export const publishedDemoSchema = z.object({
  /** The host of the site whose library has it, like starter.withseismic.com. */
  site: z.string().min(1),
  title: z.string(),
  alt: z.string(),
  docs: docsSlug,
  duration: z.number().positive(),
  files: z.object({
    video: publishedFile,
    webm: publishedFile,
    poster: publishedFile,
    captions: publishedFile,
  }),
  publishedAt: z.string(),
});
export type PublishedDemo = z.infer<typeof publishedDemoSchema>;

/**
 * demos/published.json: the clips live in production, by feature. It's
 * committed, so the docs check knows which videos a doc may play. A
 * publish to any other site writes demos/out/published.<site>.json.
 */
export const demosPublishedSchema = z.record(
  demoFeatureSchema,
  publishedDemoSchema,
);
export type DemosPublished = z.infer<typeof demosPublishedSchema>;

/** The address a Video block keeps for a published clip. */
export const demoVideoAddress = (demo: PublishedDemo) =>
  `/media/${demo.files.video.id}/original.mp4`;
