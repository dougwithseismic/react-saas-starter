/**
 * Media library service coordinator and public facade (PRD 44, 89, 101, 131).
 *
 * Composes the domain sub-modules (`shared`, `usage-core`, `usage`, `files`,
 * `bin`, `replace`, `restore`, `library`, `delivery`) and re-exports every
 * public type and helper so external callers depend only on
 * `modules/media/service.js`.
 */
import type { Database } from "@repo/db";
import { createMediaBin } from "./bin.js";
import { createMediaDelivery } from "./delivery.js";
import { createMediaFiles } from "./files.js";
import { createMediaLibrary } from "./library.js";
import { createMediaReplace } from "./replace.js";
import { createMediaRestore } from "./restore.js";
import { createMediaRuntime, type MediaOptions } from "./shared.js";
import { createMediaUsage } from "./usage.js";

export {
  type DocVideoUse,
  type MediaAdoptAction,
  type MediaFileColumns,
  type MediaOptions,
  type MediaScope,
  mediaFileColumns,
  mediaFilesOf,
  mediaKeysOf,
  type PreparedMediaFile,
  type PurgedFile,
  prepareMediaFile,
  type RestoredFile,
} from "./shared.js";

export function createMedia(db: Database, options: MediaOptions) {
  const runtime = createMediaRuntime(db, options);
  const usage = createMediaUsage(runtime);
  const files = createMediaFiles(runtime);
  const delivery = createMediaDelivery(runtime);
  const bin = createMediaBin(runtime, usage, files);
  const replace = createMediaReplace(runtime, usage);
  const restore = createMediaRestore(runtime);
  const library = createMediaLibrary(runtime, usage, files);

  return {
    list: library.list,
    selection: library.selection,
    get: library.get,
    upload: library.upload,
    replace: library.replace,
    update: library.update,
    adopt: library.adopt,
    remove: bin.remove,
    warmUses: usage.warmUses,
    checkMany: bin.checkMany,
    removeMany: bin.removeMany,
    restoreMany: bin.restoreMany,
    purgeBin: bin.purgeBin,
    emptyBin: bin.emptyBin,
    replacePlan: replace.replacePlan,
    replaceUses: replace.replaceUses,
    awaitReplaces: restore.awaitReplaces,
    restoredWith: restore.restoredWith,
    standing: restore.standing,
    unbin: bin.unbin,
    usageChanged: usage.usageChanged,
    moveMany: library.moveMany,
    sweep: files.sweep,
    siteManifest: delivery.siteManifest,
    manifestOf: delivery.manifestOf,
    open: delivery.open,
    original: delivery.original,
    dailyImagePaths: delivery.dailyImagePaths,
    read: delivery.read,
    signedPath: runtime.signedPath,
    /** Whether uploads can be kept, and what to set while they can't. */
    status: runtime.status,
    assertWritable: runtime.assertWritable,
  };
}

export type Media = ReturnType<typeof createMedia>;
/** What the restore of a version needs of the library (see restoredWith). */
export type RestoringMedia = Pick<
  Media,
  "awaitReplaces" | "restoredWith" | "standing" | "unbin" | "usageChanged"
>;
