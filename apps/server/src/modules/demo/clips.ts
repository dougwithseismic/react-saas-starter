/*
 * Feature demo clips (PRD 89): what `pnpm demos:publish` puts in the media
 * library, and the docs check that keeps docs from playing a clip that was
 * never published.
 *
 * Each clip's files get fixed library ids, made from the feature and the
 * file's role, so a clip has the same ids on every machine and in
 * production: publishing again replaces files in place, and a doc's
 * `::video{demo="affiliates"}` finds its video anywhere it was published.
 * A file's revision is a hash of its bytes, so publishing an unchanged
 * file changes nothing.
 */
import { createHash } from "node:crypto";
import {
  type DemoManifest,
  type DemoRole,
  type DemosPublished,
  demosProductionSite,
  docVideosIn,
  featureClipKeys,
  type PublishedDemo,
} from "@repo/contracts";

/** The library id a clip's file always has. */
export const demoMediaId = (feature: string, role: DemoRole) =>
  createHash("sha256")
    .update(`demo-clip:${feature}:${role}`)
    .digest("hex")
    .slice(0, 32);

/** A file's revision: the start of a hash of its bytes (8 hex characters). */
export const demoRevision = (bytes: Uint8Array) =>
  createHash("sha256").update(bytes).digest("hex").slice(0, 8);

/** The library folder published clips go in. */
export const demoFolder = "Demos";

/** A clip's file as published: its library id, revision and size. */
export type PublishedDemoFile = { id: string; revision: string; bytes: number };

/**
 * A clip's entry in a published record (demos/published.json for
 * production) once its files are in the site's library.
 */
export function publishedEntry(
  manifest: DemoManifest,
  files: Record<DemoRole, PublishedDemoFile>,
  { site, publishedAt }: { site: string; publishedAt: string },
): PublishedDemo {
  const file = (role: DemoRole) => {
    const found = files[role];
    if (!found)
      throw new Error(`The ${role} of ${manifest.feature} is missing`);
    return { id: found.id, revision: found.revision, bytes: found.bytes };
  };
  return {
    site,
    title: manifest.title,
    alt: manifest.alt,
    docs: manifest.docs,
    duration: manifest.duration,
    files: {
      video: file("video"),
      webm: file("webm"),
      poster: file("poster"),
      captions: file("captions"),
    },
    publishedAt,
  };
}

/**
 * The library video a doc's `::video` line plays: a published clip's by its
 * feature, or the id it names.
 */
export const docVideoId = (video: { id?: string; demo?: string }) =>
  video.id ?? demoMediaId(video.demo ?? "", "video");

/**
 * What's wrong with the docs' videos, a line each: a `::video` line that
 * doesn't parse, a demo that isn't one of the site's clips (the feature
 * catalogue's, `featureClipKeys`), or a media id that isn't a production
 * clip's video. A demo that's in the catalogue but not published yet is
 * fine (PRD 91): the doc leaves it out until it is, like a page's clip
 * slot. Docs ship with the code, so a media id may only be one that
 * demos/published.json says production (demosProductionSite) has; an entry
 * for any other site doesn't count.
 */
export function checkDocVideos(
  docs: { source: string; markdown: string }[],
  published: DemosPublished,
) {
  const live = Object.fromEntries(
    Object.entries(published).filter(
      ([, demo]) => demo.site === demosProductionSite,
    ),
  );
  const videoIds = new Set(
    Object.values(live).map((demo) => demo.files.video.id),
  );
  const clips = new Set(featureClipKeys);
  const problems: string[] = [];
  for (const [feature, demo] of Object.entries(published))
    if (demo.site !== demosProductionSite)
      problems.push(
        `demos/published.json: "${feature}" was published to ${demo.site}, not ${demosProductionSite}. Only production's clips belong in it: publish to production, or take the entry out.`,
      );
  for (const doc of docs) {
    const { videos, problems: unreadable } = docVideosIn(doc.markdown);
    for (const each of unreadable)
      problems.push(`${doc.source}:${each.line}: ${each.problem}`);
    for (const video of videos) {
      if (video.demo && !clips.has(video.demo))
        problems.push(
          `${doc.source}:${video.line}: there's no "${video.demo}" clip. Use a feature's clip key from packages/contracts/src/feature-catalogue.ts, or add the feature there with a recipe in apps/web/tests/demos/recipes.ts.`,
        );
      if (video.id && !videoIds.has(video.id))
        problems.push(
          `${doc.source}:${video.line}: media:${video.id} isn't a published demo's video. Docs can only play what demos/published.json lists.`,
        );
    }
  }
  return problems;
}
