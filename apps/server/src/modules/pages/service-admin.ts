import {
  coursePageSlugs,
  designSourceOf,
  designSources,
  foldersOver,
  hasLockedBlocks,
  inFolder,
  isCommunityPageSlug,
  isMembersPageSlug,
  isModePageSlug,
  isNewsletterPageSlug,
  isOverlaySlug,
  overlayLockedMessage,
  type PageContent,
  type PageCreate,
  type PageSummary,
  type PageUpdate,
  pageHasAddress,
  pageLimits,
  pagePath,
  pageSlugSchema,
  readPageAccess,
  starterPageContent,
  storePageSlugs,
} from "@repo/contracts";
import {
  type Database,
  desc,
  eq,
  inArray,
  like,
  not,
  or,
  type SQL,
  schema,
  sql,
  type Transaction,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import { refuseUnsafeInstanceLinks } from "../components/links.js";
import { settleDeleted } from "../components/settle.js";
import { copyName } from "../experiments/service.js";
import { withoutSplitTests } from "../experiments/tree.js";
import { keepOverlayPause, overlayPages } from "../overlays/site.js";
import { dropEmptyFolderAccess } from "../paywalls/access.js";
import { refuseUnsafeLinks } from "./links.js";
import {
  notFound,
  type PageRow,
  type PagesRuntime,
  refuseBeyondContent,
  summary,
  withSlugCheck,
} from "./service-shared.js";

export function createPagesAdmin(
  runtime: PagesRuntime,
  deps: {
    dropEmptyFolderPasswords: (
      tx: Database | Transaction,
      slugs: string[],
    ) => Promise<void>;
  },
) {
  const {
    db,
    pages,
    pageRedirects,
    pageTranslations,
    now,
    lessons,
    lessonAmong,
    lessonsMove,
    folderPasswords,
    forgetFolderPasswords,
    gateFor,
    folderAccess,
    pageDetail,
    checkAddress,
    find,
    keepOldAddresses,
  } = runtime;
  const { dropEmptyFolderPasswords } = deps;

  /**
   * A new draft page: the starter hero, or the content given. An agent's
   * draft (PRD 59) is marked until a person edits or publishes it.
   */
  async function create(
    actorId: string,
    input: PageCreate,
    draft: {
      description?: string;
      content?: PageContent;
      byAgent?: boolean;
      /** The old site's address an agent imported it from (PRD 66). */
      importedFrom?: string;
      /**
       * What a copy keeps of its page's settings (PRD 80, part G), or a
       * template of its saved ones (part H).
       */
      settings?: Partial<
        Pick<
          PageRow,
          | "headCode"
          | "shareImage"
          | "noindex"
          | "inSiteSearch"
          | "passwordHash"
          | "access"
        >
      >;
    } = {},
  ) {
    await checkAddress(input.slug);
    // However it arrives (an agent's draft, an import, a copy), a page's
    // links are checked as a save checks them.
    refuseUnsafeLinks(draft.content);
    await refuseUnsafeInstanceLinks(db, draft.content);
    const at = now();
    const [row] = await withSlugCheck(() =>
      db.transaction(async (tx) => {
        // An import never changes what's on the site (PRD 66): an old
        // address that redirects keeps working. A person's new page takes
        // the address over from the redirect.
        if (draft.importedFrom) {
          const [moved] = await tx
            .select({ title: pages.title })
            .from(pageRedirects)
            .innerJoin(pages, eq(pages.id, pageRedirects.pageId))
            .where(eq(pageRedirects.fromPath, pagePath(input.slug)));
          if (moved)
            throw new HTTPException(409, {
              message: `${pagePath(input.slug)} redirects to "${moved.title}". Use another address.`,
            });
        }
        await tx
          .delete(pageRedirects)
          .where(eq(pageRedirects.fromPath, pagePath(input.slug)));
        return tx
          .insert(pages)
          .values({
            id: crypto.randomUUID(),
            slug: input.slug,
            title: input.title,
            description: draft.description ?? "",
            // A template or copy holding an instance of a deleted
            // component starts with its layers (PRD 78).
            content: draft.content
              ? await settleDeleted(tx, draft.content, { savedBy: actorId })
              : starterPageContent(input.title),
            agentDraftedAt: draft.byAgent ? at : null,
            importedFrom: draft.importedFrom ?? null,
            ...draft.settings,
            updatedBy: actorId,
            createdAt: at,
            updatedAt: at,
          })
          .returning();
      }),
    );
    if (!row) throw new Error("The page was not created");
    return pageDetail(row);
  }

  /**
   * Locks what deleting a page cascades to, before the delete, in the one
   * order every write that meets components takes rows in (a component's
   * delete and an overlay's rename too): the page, its translations, its
   * split tests, their variants, then its audiences, each by key. The
   * cascade on its own takes the variants before the translations, so a
   * component delete holding the translations and waiting on a variant
   * could wait in a circle with it.
   */
  async function lockForDelete(tx: Transaction, id: string) {
    const { experiments, experimentVariants, pageRules } = schema;
    await tx
      .select({ id: pages.id })
      .from(pages)
      .where(eq(pages.id, id))
      .for("update");
    await tx
      .select({ language: pageTranslations.language })
      .from(pageTranslations)
      .where(eq(pageTranslations.pageId, id))
      .orderBy(pageTranslations.language)
      .for("update");
    const tests = (
      await tx
        .select({ id: experiments.id })
        .from(experiments)
        .where(eq(experiments.pageId, id))
        .orderBy(experiments.id)
        .for("update")
    ).map((test) => test.id);
    if (tests.length > 0)
      await tx
        .select({ id: experimentVariants.id })
        .from(experimentVariants)
        .where(inArray(experimentVariants.experimentId, tests))
        .orderBy(experimentVariants.id)
        .for("update");
    await tx
      .select({ id: pageRules.id })
      .from(pageRules)
      .where(
        tests.length > 0
          ? or(eq(pageRules.pageId, id), inArray(pageRules.experimentId, tests))
          : eq(pageRules.pageId, id),
      )
      .orderBy(pageRules.id)
      .for("update");
  }

  /**
   * `design`: a Designs tab deleting a design (PRD 155, part C; PRD 156,
   * part A2), which checks it may go and names the items moving to the
   * default in the delete's own transaction, with the page locked.
   */
  async function remove(
    id: string,
    { design }: { design?: (tx: Transaction) => Promise<void> } = {},
  ) {
    await db.transaction(async (tx) => {
      // The coming soon and maintenance pages (PRD 92) are what visitors
      // see while the site isn't live: edited, never deleted.
      const [found] = await tx
        .select({ slug: pages.slug })
        .from(pages)
        .where(eq(pages.id, id));
      if (found && isModePageSlug(found.slug))
        throw new HTTPException(400, {
          message:
            "The coming soon and maintenance pages can't be deleted. Edit them instead.",
        });
      // The store's pages show every product and category (PRD 93).
      // Designs says so itself (they're each kind's first design).
      if (
        found &&
        !design &&
        (Object.values(storePageSlugs) as string[]).includes(found.slug)
      )
        throw new HTTPException(400, {
          message:
            "The store's Product and Category pages can't be deleted. Edit them instead.",
        });
      // The courses' pages show every course (PRD 99). Designs says so
      // itself of the Course page (it's courses' first design, PRD 156).
      if (
        found &&
        !design &&
        (Object.values(coursePageSlugs) as string[]).includes(found.slug)
      )
        throw new HTTPException(400, {
          message:
            "The Course and Courses pages can't be deleted. Edit them instead.",
        });
      // The newsletter's pages show every post and the archive (PRD 100).
      if (found && isNewsletterPageSlug(found.slug))
        throw new HTTPException(400, {
          message:
            "The newsletter's Post and Archive pages can't be deleted. Edit them instead.",
        });
      // Members' home is every member's own page, and the Member's page
      // shows every member's profile (PRD 101).
      if (found && isMembersPageSlug(found.slug))
        throw new HTTPException(400, {
          message:
            "Members' home and the Member's page can't be deleted. Edit them instead.",
        });
      // The community's page shows every address under it (PRD 102).
      if (found && isCommunityPageSlug(found.slug))
        throw new HTTPException(400, {
          message: "The community's page can't be deleted. Edit it instead.",
        });
      // A design's events, products or categories move to the default
      // when it goes, and its Designs tab says which (PRD 155, part C;
      // PRD 156, part A2).
      const source = found && designSourceOf(found.slug);
      if (source && !design) {
        const { one, many, area } = designSources[source];
        throw new HTTPException(400, {
          message: `Delete ${one} designs in Admin → ${area} → Designs, which says which ${many} move to the default.`,
        });
      }
      if (found && design) await design(tx);
      await lockForDelete(tx, id);
      const [row] = await tx
        .delete(pages)
        .where(eq(pages.id, id))
        .returning({ slug: pages.slug });
      if (!row) throw notFound();
      // Its folder may have no pages left (PRD 80, part H).
      await dropEmptyFolderPasswords(tx, [row.slug]);
      await dropEmptyFolderAccess(tx, [row.slug]);
    });
    forgetFolderPasswords();
    folderAccess.forget();
    lessons.forget();
  }

  /**
   * Every page, and the folders with a password of their own (PRD 80,
   * part H). Overlays (PRD 79, part C) have their own list.
   */
  async function list() {
    const [rows, folders, schedules, access] = await Promise.all([
      db
        .select()
        .from(pages)
        .where(not(overlayPages))
        .orderBy(desc(pages.updatedAt), pages.id),
      folderPasswords({ fresh: true }),
      db
        .select({
          pageId: schema.pageSchedules.pageId,
          action: schema.pageSchedules.action,
          runAt: schema.pageSchedules.runAt,
          failedAt: schema.pageSchedules.failedAt,
        })
        .from(schema.pageSchedules),
      folderAccess.read({ fresh: true }),
    ]);
    // What each page has scheduled (PRD 81, part B).
    const scheduled = new Map<string, NonNullable<PageSummary["schedule"]>>();
    for (const item of schedules) {
      const entry = scheduled.get(item.pageId) ?? {
        publishAt: null,
        unpublishAt: null,
        failed: false,
      };
      if (item.action === "publish") entry.publishAt = item.runAt.toISOString();
      else entry.unpublishAt = item.runAt.toISOString();
      if (item.failedAt) entry.failed = true;
      scheduled.set(item.pageId, entry);
    }
    return {
      pages: rows.map((row) => {
        const schedule = scheduled.get(row.id);
        return {
          ...summary(row, folders, access),
          ...(schedule ? { schedule } : {}),
        };
      }),
      folderPasswords: [...folders.keys()],
    };
  }

  async function get(id: string) {
    return pageDetail(await find(id));
  }

  /**
   * Saves the draft. `byPerson` marks an edit from the admin, which clears
   * "Drafted by an agent"; agents' writes leave it.
   *
   * `inside` is for a save that has work of its own to do in the same
   * transaction (a version being restored, versions.ts): `first` runs
   * before the page is locked and gives what to save in place of
   * `input`, which has passed this save's link checks (it may change
   * what `input` holds, never add a link); `last` runs once the draft is
   * written, with the row as saved. Either throwing undoes the save.
   */
  async function update(
    actorId: string,
    id: string,
    { baseUpdatedAt, ...input }: PageUpdate,
    {
      byPerson = false,
      contentOnly = false,
      inside,
    }: {
      byPerson?: boolean;
      /**
       * A content editor's save (PRD 83, part B): refused unless it
       * changes only words and pictures in the draft it replaces.
       */
      contentOnly?: boolean;
      inside?: {
        first?: (
          tx: Transaction,
          input: Omit<PageUpdate, "baseUpdatedAt">,
        ) => Promise<Omit<PageUpdate, "baseUpdatedAt">>;
        last?: (tx: Transaction, saved: PageRow) => Promise<void>;
      };
    } = {},
  ) {
    await checkAddress(input.slug);
    // Every write of a page's tree, the editor's and an agent tool's
    // alike, refuses a link the site doesn't allow.
    refuseUnsafeLinks(input.content);
    await refuseUnsafeInstanceLinks(db, input.content);
    let moved = false;
    const [row] = await withSlugCheck(() =>
      db.transaction(async (tx) => {
        if (inside?.first) input = await inside.first(tx, input);
        const [before] = await tx
          .select({
            slug: pages.slug,
            publishedAt: pages.publishedAt,
            updatedAt: pages.updatedAt,
            // An overlay's stored settings, for its paused state.
            overlay: sql<unknown>`${pages.content} #> '{ROOT,props,overlay}'`,
          })
          .from(pages)
          .where(eq(pages.id, id))
          .for("update");
        if (!before) return [];
        // Saved elsewhere since this editor loaded it (an agent's split
        // test, another tab): refused, so nothing is lost silently.
        if (
          baseUpdatedAt &&
          new Date(baseUpdatedAt).getTime() !== before.updatedAt.getTime()
        )
          throw new HTTPException(409, {
            message:
              "This page changed elsewhere since you opened it. Reload to see it.",
            cause: { code: "CONFLICT" },
          });
        // A content editor's, against the draft it replaces: after the
        // check above, so a draft that moved underneath reads as that,
        // not as their change.
        if (contentOnly) await refuseBeyondContent(tx, id, input);
        // An instance of a deleted component (an old version restored,
        // an editor open from before the delete) is saved as plain
        // layers, never put back (PRD 78).
        if (input.content)
          input.content = await settleDeleted(tx, input.content, {
            savedBy: actorId,
          });
        // Pause and Resume (PRD 88, part C) own an overlay's paused
        // state: a save from an editor opened before either keeps it.
        if (input.content)
          input.content = keepOverlayPause(
            before.slug,
            before.overlay,
            input.content,
          );
        // An overlay can't hold a Locked block (PRD 94), known by its
        // address: content sent without its settings is refused too.
        if (
          input.content &&
          isOverlaySlug(before.slug) &&
          hasLockedBlocks(input.content)
        )
          throw new HTTPException(400, { message: overlayLockedMessage });
        moved = input.slug !== undefined && input.slug !== before.slug;
        // The header, footer and not-found page are found by their
        // slugs: none of them moves, and no page takes their place.
        if (moved && !pageHasAddress(before.slug))
          throw new HTTPException(400, {
            message:
              "The header, footer and not-found page keep their addresses.",
          });
        if (moved && input.slug && !pageHasAddress(input.slug))
          throw new HTTPException(400, {
            message: `${pagePath(input.slug)} is kept for the header, footer, not-found page and overlays.`,
          });
        if (moved && (await lessonAmong(tx, [id])))
          throw new HTTPException(400, { message: lessonsMove });
        if (moved && input.slug) {
          // The new address is this page's now, not an old one's.
          await tx
            .delete(pageRedirects)
            .where(eq(pageRedirects.fromPath, pagePath(input.slug)));
          await keepOldAddresses(tx, [{ ...before, id }]);
        }
        const saved = await tx
          .update(pages)
          .set({
            ...input,
            ...(byPerson ? { agentDraftedAt: null } : {}),
            updatedBy: actorId,
            updatedAt: now(),
          })
          .where(eq(pages.id, id))
          .returning();
        // Its old folder may have no pages left (PRD 80, part H).
        if (moved) {
          await dropEmptyFolderPasswords(tx, [before.slug]);
          await dropEmptyFolderAccess(tx, [before.slug]);
        }
        if (saved[0] && inside?.last) await inside.last(tx, saved[0]);
        return saved;
      }),
    );
    if (!row) throw notFound();
    if (moved) {
      forgetFolderPasswords();
      folderAccess.forget();
    }
    return pageDetail(row);
  }

  /**
   * A new draft with the page's draft: its words, sections, head code,
   * share image, search settings and password. Translations, tests (a
   * section under test keeps its original) and the published copy stay
   * with the original.
   */
  async function duplicate(actorId: string, id: string) {
    const source = await find(id);
    if (await lessonAmong(db, [id]))
      throw new HTTPException(400, {
        message: "Add a lesson to its course in Admin → Courses instead.",
      });
    const designSource = designSourceOf(source.slug);
    if (designSource) {
      const { one, area } = designSources[designSource];
      throw new HTTPException(400, {
        message: `Duplicate ${one} designs in Admin → ${area} → Designs, so the copy is a design too.`,
      });
    }
    if (!pageHasAddress(source.slug))
      throw new HTTPException(400, {
        message: "The header, footer and not-found page can't be copied.",
      });
    // A copy that lands outside the folder whose password the page asks
    // for (/blog's copy is /blog-copy) keeps that password as its own,
    // so a duplicate never opens what the page kept private (PRD 80,
    // part H).
    const folderGate = source.passwordHash ? null : await gateFor(source);
    const passwordHash = (slug: string) =>
      folderGate && !inFolder(slug, folderGate.id)
        ? folderGate.passwordHash
        : source.passwordHash;
    // Who gets in (PRD 94) is kept the same way: the page's own setting,
    // or, for a copy that lands outside the folder whose access the page
    // follows, that folder's as its own.
    const followed = readPageAccess(source.access)
      ? null
      : await (async () => {
          const folders = await folderAccess.read();
          const folder = foldersOver(source.slug)
            .reverse()
            .find((each) => folders.has(each));
          return folder ? { folder, access: folders.get(folder) } : null;
        })();
    const access = (slug: string) =>
      followed && !foldersOver(slug).includes(followed.folder)
        ? followed.access
        : source.access;
    // Room for "-copy-99" within an address's 200 characters.
    const trimmed = source.slug
      .replace(/-copy(?:-\d+)?$/, "")
      .slice(0, 190)
      .replace(/[-/]+$/, "");
    // A page kept at an address reserved since (/shop/sale, PRD 93) is
    // copied to the top level (/sale-copy): a new page can't go there.
    const base = pageSlugSchema.safeParse(`${trimmed}-copy`).success
      ? trimmed
      : (trimmed.split("/").at(-1) ?? trimmed);
    if (!pageSlugSchema.safeParse(`${base}-copy`).success)
      throw new HTTPException(400, {
        message: `The app uses ${pagePath(trimmed)}'s address, so it can't be copied. Move it first.`,
      });
    // Someone copying the same page at the same moment takes the next one.
    for (let attempt = 0; ; attempt++) {
      const taken = new Set(
        (
          await db
            .select({ slug: pages.slug })
            .from(pages)
            .where(
              or(
                eq(pages.slug, `${base}-copy`),
                like(pages.slug, `${base}-copy-%`),
              ),
            )
        ).map((row) => row.slug),
      );
      let slug = `${base}-copy`;
      for (let n = 2; taken.has(slug); n++) slug = `${base}-copy-${n}`;
      try {
        return await create(
          actorId,
          { slug, title: copyName(source.title, pageLimits.title) },
          {
            description: source.description,
            content: withoutSplitTests(source.content as PageContent),
            settings: {
              headCode: source.headCode,
              shareImage: source.shareImage,
              noindex: source.noindex,
              inSiteSearch: source.inSiteSearch,
              passwordHash: passwordHash(slug),
              access: access(slug),
            },
          },
        );
      } catch (error) {
        const clash = error instanceof HTTPException && error.status === 409;
        if (!clash || attempt >= 2) throw error;
      }
    }
  }

  /** A page whose address is one of these codes or starts with one. */
  async function pageUnder(prefixes: string[]) {
    if (prefixes.length === 0) return null;
    const [row] = await db
      .select({ slug: pages.slug, title: pages.title })
      .from(pages)
      .where(
        or(
          ...prefixes.flatMap((prefix): SQL[] => [
            eq(pages.slug, prefix),
            like(pages.slug, `${prefix}/%`),
          ]),
        ),
      )
      .orderBy(pages.slug)
      .limit(1);
    return row ?? null;
  }

  return {
    list,
    get,
    create,
    update,
    remove,
    duplicate,
    pageUnder,
  };
}
