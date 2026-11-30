/*
 * A recorded clip's manifest.json (PRD 89): what demos:publish reads to put
 * the clip in the media library, checked against the contract it reads.
 */
import {
  type DemoManifest,
  demoFiles,
  demoManifestSchema,
} from "@repo/contracts";

export function clipManifest(
  recipe: { feature: string; title: string; alt: string; docs: string | null },
  recording: { duration: number; recordedAt: Date },
  size: { width: number; height: number },
): DemoManifest {
  return demoManifestSchema.parse({
    feature: recipe.feature,
    title: recipe.title,
    alt: recipe.alt,
    docs: recipe.docs,
    duration: recording.duration,
    width: size.width,
    height: size.height,
    recordedAt: recording.recordedAt.toISOString(),
    files: demoFiles(recipe.feature),
  });
}
