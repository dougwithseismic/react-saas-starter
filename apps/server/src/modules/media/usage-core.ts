/**
 * Core "Used on" usage resolver for the media library (PRD 44, 78, 89, 131).
 *
 * Queries the primary product tables (pages, translations, test variants,
 * audience rules, pending agent edits, answers, site settings/styles,
 * downloads, forms, authors, proposals, video companions, store products &
 * categories, reusable components, podcast episodes/artwork, and docs) to
 * describe where specific asset IDs appear.
 */
import {
  agentProposalLimits,
  answerPath,
  authorPath,
  categoryPath,
  componentIdsIn,
  isOverlaySlug,
  isPartSlug,
  type MediaUsage,
  mediaIdsIn,
  mediaVideoLinks,
  type PageContent,
  pagePath,
  podcastFeedPath,
  postPath,
  productPath,
  siteParts,
} from "@repo/contracts";
import {
  and,
  asc,
  eq,
  gt,
  inArray,
  isNull,
  or,
  type SQL,
  schema,
  sql,
} from "@repo/db";
import {
  allOf,
  codePlace,
  type DocVideoUse,
  linkColumns,
  linkNames,
  type MediaRuntime,
  type Reader,
} from "./shared.js";
import { idsNamedIn } from "./usage-index.js";

const { mediaAssets } = schema;

/** A page holding an instance of each of these components, by component. */
async function pagesWith(componentIds: string[], on: Reader) {
  const found = new Map<string, string>();
  if (!componentIds.length) return found;
  const { pages } = schema;
  // A cheap text match first; the tree says which.
  const rows = await on
    .select({ id: pages.id, content: pages.content })
    .from(pages)
    .where(
      or(
        ...componentIds.map(
          (id) => sql`${pages.content}::text like ${`%${id}%`}`,
        ),
      ),
    )
    .orderBy(asc(pages.createdAt), asc(pages.id));
  // The first page for each, in that order.
  const wanted = new Set(componentIds);
  for (const row of rows)
    for (const id of componentIdsIn(row.content as PageContent))
      if (wanted.has(id) && !found.has(id)) found.set(id, row.id);
  return found;
}

/**
 * The places named here, by asset id: pages (draft, published,
 * each translation, its own head code, test variants, audience content
 * and agents' pending edits), reusable components (draft and published; a deleted one's left
 * out), answers and their translations, the site's share image, downloads,
 * forms (drafts and published), authors, store products and categories,
 * the docs, a video's companions, and agents' proposals waiting for
 * approval. A regular expression over the stored text and JSON, naming
 * only the ids asked about, picks the rows; the ids are read from them
 * here. Only called for files the index says one of these sources names
 * (see usagesFrom).
 */
export async function coreUsages(
  runtime: MediaRuntime,
  ids: string[],
  docs: DocVideoUse[],
  on: Reader = runtime.db,
): Promise<Map<string, MediaUsage[]>> {
  const { db, now } = runtime;
  const found = new Map<string, MediaUsage[]>();
  if (!ids.length) return found;
  const wanted = new Set(ids);
  // Ids come from rows (32 hex characters), so they're safe in a pattern.
  // A file's address, or a video directive's media:<id> (PRD 97 part B).
  const pattern = `(/media/|media:)(${ids.join("|")})`;
  const has = (column: SQL | SQL.Aliased | unknown) =>
    sql`${column}::text ~ ${pattern}`;
  // Custom code is where an address copied from a live page lands, so
  // there a file is also found by its place in a bucket.
  const inCode = (column: SQL | SQL.Aliased | unknown) =>
    sql`${column} ~ ${`${pattern}|(${ids.join("|")})/[0-9a-f]{8}/`}`;
  const addId = (id: string, usage: MediaUsage) => {
    if (!wanted.has(id)) return;
    const list = found.get(id) ?? [];
    if (!list.some((each) => each.type === usage.type && each.id === usage.id))
      list.push(usage);
    found.set(id, list);
  };
  const add = (value: unknown, usage: MediaUsage) => {
    for (const id of mediaIdsIn(value)) addId(id, usage);
  };
  const {
    pages,
    pageTranslations,
    pageEdits,
    experiments,
    experimentVariants,
    pageRules,
    answers,
    answerTranslations,
    siteSettings,
    downloads,
    forms,
    authors,
    agentToolProposals,
    storeProducts,
    storeVariants,
    storeCategories,
    siteStyles,
    siteComponents,
    newsletterPosts,
    newsletterPodcast,
  } = schema;
  const proposalsSince = new Date(
    now().getTime() - agentProposalLimits.days * 24 * 60 * 60 * 1000,
  );
  const page = (row: {
    id: string;
    slug: string;
    title: string;
  }): MediaUsage => {
    const part = isPartSlug(row.slug);
    return {
      type: "page",
      id: row.id,
      title:
        row.slug === siteParts.footer
          ? "Site footer"
          : row.slug === siteParts.header
            ? "Site header"
            : isOverlaySlug(row.slug)
              ? `Overlay: ${row.title}`
              : row.title,
      path: part ? "/" : pagePath(row.slug),
      edit: `/admin/pages/${encodeURIComponent(row.id)}/edit`,
    };
  };
  const pageColumns = { id: pages.id, slug: pages.slug, title: pages.title };
  const [
    own,
    translated,
    variants,
    rules,
    edits,
    answerRows,
    answerTranslated,
    settings,
    downloadRows,
    formRows,
    authorRows,
    proposalRows,
    videoRows,
    docRows,
    productRows,
    variantRows,
    categoryRows,
    styleRows,
    componentRows,
    episodeRows,
    podcastRows,
  ] = await allOf(on !== db, [
    on
      .select({
        ...pageColumns,
        content: pages.content,
        published: pages.published,
        shareImage: pages.shareImage,
        headCode: pages.headCode,
      })
      .from(pages)
      .where(
        or(
          has(pages.content),
          has(pages.published),
          has(pages.shareImage),
          inCode(pages.headCode),
          inCode(sql`${pages.published}->>'headCode'`),
        ),
      ),
    on
      .select({
        ...pageColumns,
        content: pageTranslations.content,
        published: pageTranslations.published,
      })
      .from(pageTranslations)
      .innerJoin(pages, eq(pages.id, pageTranslations.pageId))
      .where(
        or(has(pageTranslations.content), has(pageTranslations.published)),
      ),
    on
      .select({ ...pageColumns, content: experimentVariants.content })
      .from(experimentVariants)
      .innerJoin(
        experiments,
        eq(experiments.id, experimentVariants.experimentId),
      )
      .innerJoin(pages, eq(pages.id, experiments.pageId))
      .where(has(experimentVariants.content)),
    on
      .select({ ...pageColumns, content: pageRules.content })
      .from(pageRules)
      .innerJoin(pages, eq(pages.id, pageRules.pageId))
      .where(has(pageRules.content)),
    // An agent's edit waiting for review would put the file back.
    on
      .select({
        ...pageColumns,
        edit: pageEdits.id,
        fields: pageEdits.fields,
      })
      .from(pageEdits)
      .innerJoin(pages, eq(pages.id, pageEdits.pageId))
      .where(and(eq(pageEdits.status, "pending"), has(pageEdits.fields))),
    on
      .select({
        id: answers.id,
        slug: answers.slug,
        question: answers.question,
        shortAnswer: answers.shortAnswer,
        body: answers.body,
        nextStep: answers.nextStep,
        sources: answers.sources,
        revision: answers.agentRevision,
      })
      .from(answers)
      .where(
        or(
          has(answers.shortAnswer),
          has(answers.body),
          has(answers.nextStep),
          has(answers.sources),
          has(answers.agentRevision),
        ),
      ),
    on
      .select({
        id: answers.id,
        slug: answers.slug,
        language: answerTranslations.language,
        question: answerTranslations.question,
        shortAnswer: answerTranslations.shortAnswer,
        body: answerTranslations.body,
        published: answerTranslations.published,
      })
      .from(answerTranslations)
      .innerJoin(answers, eq(answers.id, answerTranslations.answerId))
      .where(
        or(
          has(answerTranslations.shortAnswer),
          has(answerTranslations.body),
          has(answerTranslations.published),
        ),
      ),
    on
      .select({
        shareImage: siteSettings.shareImage,
        favicon: siteSettings.favicon,
        appIcon: siteSettings.appIcon,
      })
      .from(siteSettings)
      .where(
        or(
          has(siteSettings.shareImage),
          has(siteSettings.favicon),
          has(siteSettings.appIcon),
        ),
      ),
    on
      .select({
        id: downloads.id,
        title: downloads.title,
        url: downloads.url,
        description: downloads.description,
      })
      .from(downloads)
      .where(or(has(downloads.url), has(downloads.description))),
    // A form's questions, images and where it sends people after, its
    // designed screens (PRD 87, part A) and the blocks between its
    // fields (part B).
    on
      .select({
        id: forms.id,
        name: forms.name,
        draft: forms.draft,
        published: forms.published,
        screens: forms.screens,
        publishedScreens: forms.publishedScreens,
        layout: forms.layout,
        publishedLayout: forms.publishedLayout,
      })
      .from(forms)
      .where(
        or(
          has(forms.draft),
          has(forms.published),
          has(forms.screens),
          has(forms.publishedScreens),
          has(forms.layout),
          has(forms.publishedLayout),
        ),
      ),
    on
      .select({
        id: authors.id,
        slug: authors.slug,
        name: authors.name,
        photoUrl: authors.photoUrl,
        bio: authors.bio,
        links: authors.links,
      })
      .from(authors)
      .where(or(has(authors.photoUrl), has(authors.bio), has(authors.links))),
    // A call waiting for approval would put the file on a page once approved.
    on
      .select({
        id: agentToolProposals.id,
        tool: agentToolProposals.tool,
        input: agentToolProposals.input,
      })
      .from(agentToolProposals)
      .where(
        and(
          eq(agentToolProposals.status, "pending"),
          gt(agentToolProposals.createdAt, proposalsSince),
          has(agentToolProposals.input),
        ),
      ),
    // Videos it's the poster, captions or other format of (PRD 89).
    on
      .select({
        id: mediaAssets.id,
        filename: mediaAssets.filename,
        posterId: mediaAssets.posterId,
        captionsId: mediaAssets.captionsId,
        alternateId: mediaAssets.alternateId,
      })
      .from(mediaAssets)
      .where(
        or(
          inArray(mediaAssets.posterId, ids),
          inArray(mediaAssets.captionsId, ids),
          inArray(mediaAssets.alternateId, ids),
        ),
      ),
    // Public docs that play it, from their ::video lines, as the index
    // read them (see readUses): never read a second time here.
    docs,
    // Store products (PRD 93): their images, share image, the image
    // each variant shows and a digital product's file (part C).
    on
      .select({
        id: storeProducts.id,
        slug: storeProducts.slug,
        title: storeProducts.title,
        media: storeProducts.media,
        shareImage: storeProducts.shareImage,
        description: storeProducts.description,
        download: storeProducts.download,
      })
      .from(storeProducts)
      .where(
        or(
          has(storeProducts.media),
          has(storeProducts.shareImage),
          has(storeProducts.description),
          has(storeProducts.download),
          sql`exists (select 1 from ${storeVariants} where ${storeVariants.productId} = ${storeProducts.id} and ${has(storeVariants.image)})`,
        ),
      ),
    on
      .select({
        productId: storeVariants.productId,
        image: storeVariants.image,
      })
      .from(storeVariants)
      .where(has(storeVariants.image)),
    on
      .select({
        id: storeCategories.id,
        slug: storeCategories.slug,
        title: storeCategories.title,
        image: storeCategories.image,
        description: storeCategories.description,
      })
      .from(storeCategories)
      .where(or(has(storeCategories.image), has(storeCategories.description))),
    // The site's styles (PRD 77, part B): a font's files.
    on
      .select({ draft: siteStyles.draft, published: siteStyles.published })
      .from(siteStyles)
      .where(or(has(siteStyles.draft), has(siteStyles.published))),
    // Reusable components (PRD 78): every instance shows the main, so a
    // file in one is on every page it's placed on, or will be.
    on
      .select({
        id: siteComponents.id,
        name: siteComponents.name,
        draft: siteComponents.draft,
        published: siteComponents.published,
      })
      .from(siteComponents)
      .where(
        and(
          isNull(siteComponents.deletedAt),
          or(has(siteComponents.draft), has(siteComponents.published)),
        ),
      ),
    // Podcast episodes (PRD 122): a post's audio, and the show's artwork.
    on
      .select({
        id: newsletterPosts.id,
        slug: newsletterPosts.slug,
        title: newsletterPosts.title,
        audioId: sql<string>`${newsletterPosts.episode}->>'audioId'`,
      })
      .from(newsletterPosts)
      .where(inArray(sql`${newsletterPosts.episode}->>'audioId'`, ids)),
    on
      .select({
        artworkId: sql<string>`${newsletterPodcast.show}->>'artworkId'`,
      })
      .from(newsletterPodcast)
      .where(inArray(sql`${newsletterPodcast.show}->>'artworkId'`, ids)),
  ]);
  for (const row of own) {
    const { headCode, ...shown } = row.published ?? {};
    add([row.content, shown, row.shareImage], page(row));
    // Only in the page's own head code (its settings in the editor):
    // said, so it isn't looked for on the page.
    // A place of its own, beside the page: a file can be in both.
    for (const id of idsNamedIn(`${row.headCode}\n${headCode ?? ""}`))
      addId(id, {
        ...page(row),
        id: `${row.id}${codePlace}`,
        title: `${page(row).title}: custom code`,
      });
  }
  for (const row of translated) add([row.content, row.published], page(row));
  for (const row of [...variants, ...rules]) add(row.content, page(row));
  for (const row of edits)
    add(row.fields, {
      ...page(row),
      id: row.edit,
      title: `${page(row).title} (an agent's suggested edit)`,
    });
  for (const row of answerRows)
    add([row.shortAnswer, row.body, row.nextStep, row.sources, row.revision], {
      type: "answer",
      id: row.id,
      title: row.question,
      path: answerPath(row.slug),
      edit: `/admin/answers/${encodeURIComponent(row.id)}/edit`,
    });
  for (const row of answerTranslated)
    add([row.shortAnswer, row.body, row.published], {
      type: "answer",
      id: `${row.id}/${row.language}`,
      title: `${row.question} (${row.language})`,
      path: `/${row.language}${answerPath(row.slug)}`,
      edit: `/admin/answers/${encodeURIComponent(row.id)}/translations/${encodeURIComponent(row.language)}`,
    });
  for (const row of settings)
    add([row.shareImage, row.favicon, row.appIcon], {
      type: "site",
      id: "site",
      title: "Site settings (share image and icons)",
      path: "/",
      edit: "/admin/site",
    });
  for (const row of downloadRows)
    add([row.url, row.description], {
      type: "download",
      id: row.id,
      title: `${row.title} (download)`,
      path: "",
      edit: "/admin/audience",
    });
  for (const row of formRows)
    add(
      [
        row.draft,
        row.published,
        row.screens,
        row.publishedScreens,
        row.layout,
        row.publishedLayout,
      ],
      {
        type: "form",
        id: row.id,
        title: `${row.name} (form)`,
        path: "",
        edit: `/admin/forms/${encodeURIComponent(row.id)}`,
      },
    );
  for (const row of authorRows)
    add([row.photoUrl, row.bio, row.links], {
      type: "author",
      id: row.id,
      title: `${row.name} (author)`,
      path: authorPath(row.slug),
      edit: "/admin/answers",
    });
  for (const row of proposalRows)
    add(row.input, {
      type: "proposal",
      id: row.id,
      title: `An agent's ${row.tool} call waiting for approval`,
      path: "",
      edit: "/admin/agents",
    });
  for (const row of videoRows)
    for (const link of mediaVideoLinks) {
      const id = row[linkColumns[link]];
      if (id)
        addId(id, {
          type: "media",
          id: row.id,
          title: `${row.filename} (${linkNames[link]})`,
          path: "",
          edit: `/admin/media?selected=${row.id}`,
        });
    }
  for (const row of productRows)
    add(
      [
        row.media,
        row.shareImage,
        row.description,
        row.download,
        variantRows
          .filter((variant) => variant.productId === row.id)
          .map((variant) => variant.image),
      ],
      {
        type: "product",
        id: row.id,
        title: `${row.title} (product)`,
        path: productPath(row.slug),
        edit: `/admin/store/products/${encodeURIComponent(row.id)}`,
      },
    );
  for (const row of categoryRows)
    add([row.image, row.description], {
      type: "category",
      id: row.id,
      title: `${row.title} (category)`,
      path: categoryPath(row.slug),
      edit: `/admin/store/categories?category=${encodeURIComponent(row.id)}`,
    });
  for (const row of styleRows)
    add([row.draft, row.published], {
      type: "site",
      id: "site-styles",
      title: "Site styles (a font, in the editor's Styles tab)",
      path: "/",
      edit: "/admin/pages",
    });
  // A component opens from the editor of a page it's on; one on no page
  // yet, from the pages list.
  const placed = await pagesWith(
    componentRows.map((row) => row.id),
    on,
  );
  for (const row of componentRows) {
    const holder = placed.get(row.id);
    add([row.draft, row.published], {
      type: "page",
      id: row.id,
      title: `${row.name} (component)`,
      path: "",
      edit: holder
        ? `/admin/pages/${encodeURIComponent(holder)}/edit`
        : "/admin/pages",
    });
  }
  for (const row of episodeRows)
    addId(row.audioId, {
      type: "post",
      id: row.id,
      title: `${row.title} (episode)`,
      path: postPath(row.slug),
      edit: `/admin/newsletter/${encodeURIComponent(row.id)}`,
    });
  for (const row of podcastRows)
    addId(row.artworkId, {
      type: "site",
      id: "podcast",
      title: "Podcast artwork",
      path: podcastFeedPath,
      edit: "/admin/newsletter/podcast",
    });
  for (const doc of docRows)
    for (const id of doc.ids)
      addId(id, {
        type: "doc",
        id: doc.slug,
        title: `${doc.title} (docs)`,
        path: doc.path,
        edit: doc.path,
      });
  return found;
}
