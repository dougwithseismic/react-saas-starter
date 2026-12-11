/**
 * Pages service coordinator and public facade (PRD 54, 66, 78, 79, 80, 81,
 * 83, 88, 92, 93, 94, 95, 99, 100, 101, 102, 106, 155, 156).
 *
 * Composes the domain sub-modules (`service-shared`, `service-access`,
 * `service-admin`, `service-publish`, `service-redirects`, `service-public`,
 * `service-template`) and re-exports every public type and helper so external
 * callers depend only on `modules/pages/service.js`.
 */
import type { Database } from "@repo/db";
import { createPagesAccess } from "./service-access.js";
import { createPagesAdmin } from "./service-admin.js";
import { createPagesPublic } from "./service-public.js";
import { createPagesPublish } from "./service-publish.js";
import { createPagesRedirects } from "./service-redirects.js";
import {
  type CreatePagesOptions,
  createPagesRuntime,
} from "./service-shared.js";
import { createPagesTemplate } from "./service-template.js";

export {
  assertStoriesApproved,
  draftState,
  type PublishAlongside,
  publishedCopy,
  type ScheduleCleared,
} from "./service-shared.js";

export function createPages(db: Database, options: CreatePagesOptions = {}) {
  const runtime = createPagesRuntime(db, options);
  const access = createPagesAccess(runtime);
  const admin = createPagesAdmin(runtime, {
    dropEmptyFolderPasswords: access.dropEmptyFolderPasswords,
  });
  const publish = createPagesPublish(runtime, {
    remove: admin.remove,
    dropEmptyFolderPasswords: access.dropEmptyFolderPasswords,
    renameFolderPasswords: access.renameFolderPasswords,
  });
  const redirects = createPagesRedirects(runtime);
  const pub = createPagesPublic(runtime);
  const template = createPagesTemplate(runtime);

  return {
    /** The site's languages, as Site settings has them. */
    languages: runtime.languages,
    list: admin.list,
    get: admin.get,
    create: admin.create,
    update: admin.update,
    redirects: redirects.redirects,
    redirectMap: redirects.redirectMap,
    redirectImport: redirects.redirectImport,
    removeRedirect: redirects.removeRedirect,
    publish: publish.publish,
    unpublish: publish.unpublish,
    remove: admin.remove,
    bulk: publish.bulk,
    move: publish.move,
    duplicate: admin.duplicate,
    pageUnder: admin.pageUnder,
    publishedPages: pub.publishedPages,
    site: pub.site,
    alternateContents: pub.alternateContents,
    address: pub.address,
    isPublished: pub.isPublished,
    /**
     * What the published page with this slug asks for, if anything (PRD 80,
     * parts C and H).
     */
    gate: runtime.gate,
    gateFor: runtime.gateFor,
    /** Forgets the folders with a password, after an admin change elsewhere. */
    forgetFolderPasswords: runtime.forgetFolderPasswords,
    /** The folders that set access (PRD 94). */
    folderAccess: runtime.folderAccess,
    lockOf: access.lockOf,
    /** Courses' lessons' locks (PRD 99), to forget after a course's change. */
    lessons: runtime.lessons,
    closedLocks: access.closedLocks,
    setPassword: access.setPassword,
    setFolderPassword: access.setFolderPassword,
    unlock: access.unlock,
    installTemplate: template.installTemplate,
  };
}

export type Pages = ReturnType<typeof createPages>;
