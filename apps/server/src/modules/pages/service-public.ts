import {
  type AccessViewer,
  anyPageSlugSchema,
  asksForEmail,
  everyoneViewer,
  formIdsIn,
  localisedPath,
  nextLockLift,
  type PageContent,
  type PageMeter,
  pageAlternates,
  pageHasAddress,
  pageSlugSchema,
  type SitePage,
  siteParts,
  slugFromPath,
  splitLanguage,
  withMeterNote,
} from "@repo/contracts";
import { and, eq, inArray, isNotNull, ne, schema, sql } from "@repo/db";
import { lessonLockOf } from "../courses/locks.js";
import { runningExperimentIds } from "../experiments/service.js";
import {
  carriedOverlays,
  inPlaceOverlays,
  overlaysInLanguage,
  publishedOverlays,
  withDiscountCodes,
  withoutStaleFacts,
} from "../overlays/site.js";
import {
  anyLocks,
  meterOpen,
  paywallsFor,
  sealTrees,
} from "../paywalls/site.js";
import { locks, type PageAllows } from "./gate.js";
import {
  earliest,
  gateIn,
  lockedPage,
  notFound,
  type PageRow,
  type PagesRuntime,
  type Published,
  pageSeo,
  publicPage,
} from "./service-shared.js";

export function createPagesPublic(runtime: PagesRuntime) {
  const {
    db,
    pages,
    pageTranslations,
    languages,
    now,
    lessons,
    siteFacts,
    discountCodes,
    pageLock,
    folderPasswords,
    folderAccess,
  } = runtime;

  /**
   * The published screens and layouts of the forms in some content (PRD
   * 87): a link on a Thank you screen, or on a button between a form's
   * fields, can open an overlay as a page's can.
   */
  async function formScreensIn(contents: unknown[]): Promise<unknown[]> {
    const ids = [...formIdsIn(contents)].slice(0, 20);
    if (!ids.length) return [];
    const rows = await db
      .select({
        screens: schema.forms.publishedScreens,
        layout: schema.forms.publishedLayout,
      })
      .from(schema.forms)
      .where(
        and(inArray(schema.forms.id, ids), ne(schema.forms.status, "draft")),
      );
    return rows.flatMap((row) => [
      ...(row.screens && typeof row.screens === "object"
        ? Object.values(row.screens)
        : []),
      ...(row.layout && typeof row.layout === "object" ? [row.layout] : []),
    ]);
  }

  /**
   * Every published page with an address of its own (not the header,
   * footer or not-found page), for the sitemap and the llms files, with
   * its published translations into the site's languages (PRD 54).
   */
  async function publishedPages() {
    const site = await languages();
    const [rows, folders, copies, access, cachedLocks] = await Promise.all([
      db.select().from(pages),
      folderPasswords(),
      site.languages.length === 0
        ? []
        : db
            .select({
              pageId: pageTranslations.pageId,
              language: pageTranslations.language,
              published: pageTranslations.published,
              publishedAt: pageTranslations.publishedAt,
            })
            .from(pageTranslations)
            .where(
              and(
                inArray(pageTranslations.language, site.languages),
                isNotNull(pageTranslations.publishedAt),
              ),
            ),
      folderAccess.read(),
      lessons.read(),
    ]);
    const lessonLocks = await lessons.of(rows, cachedLocks);
    const byPage = new Map<string, typeof copies>();
    for (const copy of copies)
      if (copy.published)
        byPage.set(copy.pageId, [...(byPage.get(copy.pageId) ?? []), copy]);
    const order = (language: string) =>
      site.languages.indexOf(language as never);
    // Every published tree of a row: its own and its translations'.
    const treesOf = (row: PageRow) => [
      (row.published as Published | null)?.content,
      ...(byPage.get(row.id) ?? []).map(
        (copy) => (copy.published as Published).content,
      ),
    ];
    // A Locked block in the header or footer, in any language, decides
    // what a visitor sees on every page (PRD 94).
    const partsLock = rows.some(
      (row) =>
        (row.slug === siteParts.header || row.slug === siteParts.footer) &&
        anyLocks(null, treesOf(row)),
    );
    // When an early-access lock in the header or footer lifts (part B).
    const at = now();
    const partsLift = nextLockLift(
      rows
        .filter(
          (row) =>
            row.slug === siteParts.header || row.slug === siteParts.footer,
        )
        .flatMap(treesOf),
      at,
    );
    return rows
      .filter(
        (row) => row.published && row.publishedAt && pageHasAddress(row.slug),
      )
      .map((row) => {
        // Members-only content (PRD 94): search, the sitemap's readers and
        // the llms files get what everyone sees, never what's locked.
        const lock = pageLock(row, access, lessonLocks);
        // A lesson that isn't a free preview (PRD 99) isn't indexed.
        const lesson = lessonLockOf(row, lessonLocks);
        const asEveryone = (content: PageContent) =>
          sealTrees(everyoneViewer, lock, [content]).contents[0] as PageContent;
        const translations = (byPage.get(row.id) ?? [])
          .sort((a, b) => order(a.language) - order(b.language))
          .map((copy) => ({
            language: copy.language,
            title: (copy.published as Published).title,
            description: (copy.published as Published).description,
            content: asEveryone(
              (copy.published as Published).content as PageContent,
            ),
            updatedAt: (copy.publishedAt as Date).toISOString(),
          }));
        // Its own password or its folder's (PRD 80, parts C and H).
        const asksForPassword = gateIn(row, folders) !== null;
        const own = publicPage(row);
        return {
          ...own,
          content: asEveryone(own.content),
          // Whether a lock decides what a visitor sees here: its own or
          // its folder's, or a Locked block on it, in a translation of
          // it, or in the header or footer.
          locked: partsLock || anyLocks(lock, treesOf(row)),
          // Part B: whether its lock lets visitors use a free read, and
          // the next moment an early-access lock on it lifts (its own or
          // its folder's, a Locked block's, the header's or footer's),
          // when what's kept of it must be read again.
          metered: !!lock?.rule && lock.meter === true && !lesson,
          lifts: earliest([
            lock?.opensAt ?? null,
            nextLockLift(treesOf(row), at),
            partsLift,
          ]),
          ...pageSeo(row, asksForPassword || lesson !== undefined),
          asksForPassword,
          // Its translations too (PRD 80, part F). A draft course's
          // lessons (PRD 99) aren't found either.
          inSiteSearch:
            row.published?.inSiteSearch !== false && !lesson?.hidden,
          updatedAt: (row.publishedAt as Date).toISOString(),
          translations,
          alternates: pageAlternates(
            row.slug,
            site.defaultLanguage,
            translations.map((copy) => copy.language),
          ),
        };
      })
      .sort((a, b) => a.slug.localeCompare(b.slug));
  }

  /**
   * A published page with the site's shared header and footer. With a
   * language (PRD 54), the page's published translation into it, and the
   * header and footer's where they have one.
   */
  async function site(
    slug: string,
    {
      language = null,
      orDefault = false,
      allows,
      viewer,
      meter,
      productId = null,
    }: {
      language?: string | null;
      // A system page shown in a language it isn't translated into (a
      // course's page, PRD 99 part C2): its default copy, with the
      // header and footer in the language where they have it.
      orDefault?: boolean;
      // The product the store's product page shows (PRD 93, part D2), so
      // that product's own page test runs on it.
      productId?: string | null;
      // Whether this visitor may see a password-protected page (PRD 80,
      // part C). Without it, none may.
      allows?: PageAllows;
      // Who's looking, asked only when something on the page is locked
      // (PRD 94), with whether a lock asks for an email. Without it,
      // they're seen as everyone: signed out.
      viewer?: (needs?: { email?: boolean }) => Promise<AccessViewer>;
      // Free reads (PRD 94, part B): asked, with the page's id, only when
      // its lock allows one and doesn't pass the visitor. Uses a read on
      // it, or says they're used up; null when the meter doesn't apply
      // (a bot, an admin, free reads off). Without it, nobody gets one.
      meter?: (target: string) => Promise<PageMeter | null>;
    } = {},
  ): Promise<SitePage> {
    if (slug === siteParts.header || slug === siteParts.footer)
      throw notFound();
    const [rows, siteSettings, folders, access, cachedLocks] =
      await Promise.all([
        db
          .select()
          .from(pages)
          .where(
            inArray(pages.slug, [slug, siteParts.header, siteParts.footer]),
          ),
        languages(),
        folderPasswords(),
        folderAccess.read(),
        lessons.read(),
      ]);
    const lessonLocks = await lessons.of(rows, cachedLocks);
    const findSlug = (wanted: string) =>
      rows.find((row) => row.slug === wanted && row.published);
    const page = findSlug(slug);
    if (!page) throw notFound();
    if (language && !siteSettings.languages.includes(language as never))
      throw notFound();
    const addressed = pageHasAddress(slug);
    const published = isNotNull(pageTranslations.publishedAt);
    // Its own password or its folder's (PRD 80, parts C and H).
    const gate = gateIn(page, folders);
    const [translated, copies, locked, overlayRows] = await Promise.all([
      // The languages the page is published in, for the switcher.
      addressed && siteSettings.languages.length > 0
        ? db
            .select({ language: pageTranslations.language })
            .from(pageTranslations)
            .where(
              and(
                eq(pageTranslations.pageId, page.id),
                inArray(pageTranslations.language, siteSettings.languages),
                published,
              ),
            )
        : [],
      // This language's copies of the page, header and footer.
      language
        ? db
            .select({
              pageId: pageTranslations.pageId,
              published: pageTranslations.published,
              publishedAt: pageTranslations.publishedAt,
            })
            .from(pageTranslations)
            .where(
              and(
                inArray(
                  pageTranslations.pageId,
                  rows.map((row) => row.id),
                ),
                eq(pageTranslations.language, language),
                published,
              ),
            )
        : [],
      locks(gate, allows),
      // In the page's language where they're translated (PRD 88, part C).
      publishedOverlays(db)
        .then((overlayList) => overlaysInLanguage(db, overlayList, language))
        .then((overlayList) => withDiscountCodes(overlayList, discountCodes)),
    ]);
    const inLanguage = (row: PageRow) => {
      const copy = copies.find((item) => item.pageId === row.id);
      return copy?.published ? { ...row, ...copy } : null;
    };
    const shown = language
      ? (inLanguage(page) ?? (orDefault ? page : null))
      : page;
    if (!shown) throw notFound();
    // The header and footer, in the page's language where they have it.
    const parts = [findSlug(siteParts.header), findSlug(siteParts.footer)];
    const [unsealedHeader = null, unsealedFooter = null] = parts.map((row) =>
      row ? publicPage((language && inLanguage(row)) || row) : null,
    );
    // Every language the page is published in, when there's more than one.
    const alternates = pageAlternates(
      slug,
      siteSettings.defaultLanguage,
      siteSettings.languages.filter((code) =>
        translated.some((row) => row.language === code),
      ),
    );
    const localised = {
      language: language ?? siteSettings.defaultLanguage,
      path: localisedPath(language, slug),
      ...(alternates.length > 1 ? { alternates } : {}),
    };
    // A translated page is never in a test or shown to an audience: its
    // variants would be in the default language.
    // Custom code (PRD 80): the site's, and the page's own as published.
    // Asking for the password, only the site's (analytics, chat).
    const code = {
      siteHead: siteSettings.code?.headCode ?? "",
      siteBodyEnd: siteSettings.code?.bodyEndCode ?? "",
      pageHead: locked ? "" : (page.published?.headCode ?? ""),
    };
    const pageCode = Object.values(code).some(Boolean) ? { code } : {};
    // Members-only content (PRD 94): what this visitor doesn't pass is
    // cut out of the page (its own lock or its folder's, and its Locked
    // blocks) and the header and footer, before anything reads them.
    const unsealed = publicPage(shown);
    const lock = addressed ? pageLock(page, access, lessonLocks) : null;
    const trees = [
      unsealed.content,
      unsealedHeader?.content,
      unsealedFooter?.content,
    ];
    const paywalled = anyLocks(lock, trees);
    const who =
      paywalled && !locked
        ? ((await viewer?.({ email: asksForEmail(lock, trees) })) ??
          everyoneViewer)
        : everyoneViewer;
    // Free reads (part B): a read opens the lock as for a member, with a
    // note where its paywall would be.
    const { read } = locked
      ? { read: null }
      : await meterOpen(lock, who, meter && (() => meter(page.id)));
    const sealing = sealTrees(
      who,
      locked || read?.opened ? null : lock,
      trees,
      now(),
    );
    const sealed = locked ? [] : sealing.sealed;
    const [openedContent, headerContent, footerContent] = sealing.contents;
    const sealedContent =
      read?.opened && lock
        ? withMeterNote(openedContent as PageContent, lock)
        : openedContent;
    const header = unsealedHeader && {
      ...unsealedHeader,
      content: headerContent as PageContent,
    };
    const footer = unsealedFooter && {
      ...unsealedFooter,
      content: footerContent as PageContent,
    };
    const paywalls = await paywallsFor(db, sealed, overlayRows);
    const paywallParts = {
      ...(paywalled
        ? {
            paywalled: true,
            signedIn: who.signedIn,
            timeZone: siteSettings.timeZone || "UTC",
          }
        : {}),
      ...(paywalls.length ? { paywalls } : {}),
      ...(read ? { meter: read } : {}),
    };
    if (locked)
      return {
        ...localised,
        ...pageCode,
        page: lockedPage(slug, page),
        header,
        footer,
        experiments: [],
        personalised: false,
        locked: true,
      };
    const shownPage = {
      ...unsealed,
      content: sealedContent as PageContent,
      // A lesson that isn't a free preview (PRD 99) isn't indexed.
      ...pageSeo(
        page,
        gate !== null || lessonLockOf(page, lessonLocks) !== undefined,
      ),
    };
    // In-place overlays (PRD 95): the page draws each where it sits, in
    // whichever version of the page the visitor gets.
    // Not those with stale news or no count to show (PRD 95, part B).
    const shownOverlays = await withoutStaleFacts(
      overlayRows,
      siteFacts,
      now(),
    );
    const inPlace = addressed
      ? inPlaceOverlays(
          shownOverlays,
          slug,
          siteSettings.overlayRules?.order ?? [],
        )
      : [];
    const inPlaceParts = inPlace.length ? { inPlace } : {};
    // Highest priority first, with the site-wide rules (PRD 88, part B).
    const carry = (contents: unknown[]) =>
      carriedOverlays(
        shownOverlays,
        slug,
        contents,
        siteSettings.overlayRules?.order ?? [],
      );
    const overlayRules = {
      quiet: siteSettings.overlayRules?.quiet ?? "off",
      minutes: siteSettings.overlayRules?.minutes ?? 10,
      timeZone: siteSettings.timeZone ?? "UTC",
    } as const;
    // Overlays it shows, or that a link on it opens (PRD 79, part C),
    // its forms' screens and layouts included (PRD 87).
    const shownContents = [
      shownPage.content,
      header?.content,
      footer?.content,
      ...inPlace.map((overlay) => overlay.content),
    ];
    const contents = overlayRows.length
      ? [
          ...shownContents,
          ...(await formScreensIn([
            ...shownContents,
            ...carry(shownContents).map((overlay) => overlay.content),
          ])),
        ]
      : shownContents;
    if (language) {
      const overlays = carry(contents);
      return {
        ...pageCode,
        page: shownPage,
        header,
        footer,
        experiments: [],
        personalised: false,
        ...localised,
        ...(overlays.length ? { overlays, overlayRules } : {}),
        ...paywallParts,
        ...inPlaceParts,
      };
    }
    const [experiments, rules] = await Promise.all([
      // Ids only, so the response stays the same for every visitor. A
      // section under test inside an overlay counts too.
      // A section under test in a paywall counts too (PRD 94).
      runningExperimentIds(
        db,
        page.id,
        [
          ...contents,
          ...carry(contents).map((overlay) => overlay.content),
          ...paywalls.map((paywall) => paywall.content),
        ],
        productId,
      ),
      // Its audiences' content matters only with overlays to find in it.
      overlayRows.length
        ? db
            .select({ content: schema.pageRules.content })
            .from(schema.pageRules)
            .where(eq(schema.pageRules.pageId, page.id))
        : db
            .select({ content: sql<null>`null` })
            .from(schema.pageRules)
            .where(eq(schema.pageRules.pageId, page.id))
            .limit(1),
    ]);
    // A test's variant or an audience's content can link an overlay too.
    const variants =
      experiments.length && overlayRows.length
        ? await db
            .select({ content: schema.experimentVariants.content })
            .from(schema.experimentVariants)
            .where(inArray(schema.experimentVariants.experimentId, experiments))
        : [];
    const overlays = carry([
      ...contents,
      ...variants.map((row) => row.content),
      ...rules.map((row) => row.content),
    ]);
    return {
      ...localised,
      ...pageCode,
      ...(overlays.length ? { overlays, overlayRules } : {}),
      page: shownPage,
      header,
      footer,
      experiments,
      personalised: rules.length > 0,
      ...paywallParts,
      ...inPlaceParts,
    };
  }

  /**
   * The other trees a published page can show a visitor in place of its
   * own: its running tests' variants and its audiences' content, as
   * everyone sees them (Locked blocks cut out). The glossary reads their
   * terms (PRD 96), so a variant's mentions link too.
   */
  async function alternateContents(
    slug: string,
    experiments: readonly string[],
  ) {
    const [variants, rules] = await Promise.all([
      experiments.length
        ? db
            .select({ content: schema.experimentVariants.content })
            .from(schema.experimentVariants)
            .where(
              inArray(schema.experimentVariants.experimentId, [...experiments]),
            )
        : [],
      db
        .select({ content: schema.pageRules.content })
        .from(schema.pageRules)
        .innerJoin(pages, eq(pages.id, schema.pageRules.pageId))
        .where(eq(pages.slug, slug)),
    ]);
    return sealTrees(
      everyoneViewer,
      null,
      [...variants, ...rules].map((row) => row.content as PageContent | null),
    ).contents.filter((content): content is PageContent => Boolean(content));
  }

  /**
   * The page slug and language at a public address (`/fr/pricing` is the
   * French pricing page, PRD 54), or null when it can't be a page's.
   */
  async function address(path: string) {
    const at = splitLanguage(path, (await languages()).languages);
    const slug = pageSlugSchema.safeParse(slugFromPath(at.path));
    if (slug.success) return { slug: slug.data, language: at.language };
    // A page made before the app reserved its address (the store's /shop
    // and /products, PRD 93) keeps answering there, in front of whatever
    // took the address since. Only one that has an address of its own:
    // never the header, an overlay or a system page.
    const kept = anyPageSlugSchema.safeParse(slugFromPath(at.path));
    if (!kept.success || !pageHasAddress(kept.data)) return null;
    const [row] = await db
      .select({ id: pages.id })
      .from(pages)
      .where(eq(pages.slug, kept.data))
      .limit(1);
    return row ? { slug: kept.data, language: at.language } : null;
  }

  /**
   * Whether the page with this slug is published, a system page without
   * an address of its own included (the Booking type page, PRD 156 D).
   */
  async function isPublished(slug: string) {
    const [row] = await db
      .select({ id: pages.id })
      .from(pages)
      .where(and(eq(pages.slug, slug), isNotNull(pages.publishedAt)))
      .limit(1);
    return !!row;
  }

  return {
    publishedPages,
    site,
    alternateContents,
    address,
    isPublished,
  };
}
