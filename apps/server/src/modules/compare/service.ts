/*
 * Compare (PRD 110): one side of a page, as the compare view draws it in a
 * frame. Read at request time; never cached.
 *
 * - The draft between the header's and footer's drafts in the draft styles
 *   (as a preview link opens it), and an agent's suggested edit (PRD 58)
 *   applied to that draft, as accepting it would write it.
 * - The live copy, a saved version (PRD 81) or an experiment's variant
 *   (PRD 22) between the published header and footer in the published
 *   styles, as visitors see them today.
 */
import {
  type CompareComponentSide,
  type ComparePageSide,
  type ComparePageSideData,
  type CompareShare,
  type CompareSideKind,
  compareSideKind,
  componentVariantOf,
  controlKey,
  editIdOf,
  type LinkTerm,
  type MediaManifest,
  type PageContent,
  type PublicPage,
  runsOnEveryPage,
  type SitePage,
  type SiteStore,
  setTextAt,
  sitePartSlugs,
  siteParts,
  type TextTree,
  variantOf,
  variantTree,
  versionIdOf,
} from "@repo/contracts";
import { and, type Database, eq, inArray, schema } from "@repo/db";
import { HTTPException } from "hono/http-exception";
import type { Components } from "../components/service.js";
import { textAt } from "../pages/edits.js";
import { draftOf } from "../pages/preview-links.js";
import type { PageVersions } from "../pages/versions.js";
import type { SiteStylesStore } from "../site-styles/service.js";

type PageRow = typeof schema.pages.$inferSelect;
type Copy = { title: string; description: string; content: unknown };

const notFound = (message: string) => new HTTPException(404, { message });

/** A published copy of a page: what's live, or a saved version. */
function copyOf(slug: string, copy: Copy, at: Date | string): PublicPage {
  return {
    slug,
    title: copy.title,
    description: copy.description,
    content: copy.content as PageContent,
    publishedAt: typeof at === "string" ? at : at.toISOString(),
    noindex: true,
  };
}

/** What visitors see of a page, or null while it isn't published. */
function liveOf(row: PageRow): PublicPage | null {
  return row.published && row.publishedAt
    ? copyOf(row.slug, row.published, row.publishedAt)
    : null;
}

/** Sides drawn as the next publish would show them, rather than as now. */
const drafted = new Set<CompareSideKind>(["draft", "proposal"]);

/** One side, read and checked, before its images and terms are added. */
export type SideBody = Omit<ComparePageSideData, "media" | "terms">;

export function createCompare(
  db: Database,
  {
    versions,
    styles,
    media,
    terms,
    expand,
    components,
    productStore,
  }: {
    versions: Pick<PageVersions, "get">;
    styles: Pick<SiteStylesStore, "state">;
    // The library images a side shows (PRD 75), for srcset and alt text.
    media?: (site: SitePage) => Promise<MediaManifest>;
    // The glossary terms its page mentions or links (PRD 96).
    terms?: (content: PageContent) => Promise<LinkTerm[]>;
    // Component instances (PRD 78) as plain layers: the draft with the
    // components' drafts (as a preview link shows it), the live copy or a
    // version with what's published. The site renderer draws no instance.
    expand?: <T>(value: T, drafts: boolean) => Promise<T>;
    // Reusable components (PRD 78), for a component's sides.
    components?: Pick<Components, "get" | "live">;
    // What one product's store page shows visitors (PRD 93), for a test
    // of that product's page; null when they can't see it.
    productStore?: (productId: string) => Promise<SiteStore | null>;
  },
) {
  /**
   * A reusable component's published main in the published styles, as
   * visitors see it (Ship's review boards, PRD 112). One that was never
   * published is 404.
   */
  async function liveComponent(
    componentId: string,
  ): Promise<ComparePageSideData> {
    if (!components) throw notFound("Components aren't available here");
    const [component, live, state] = await Promise.all([
      components.get(componentId),
      components.live(),
      styles.state(),
    ]);
    const copy = live.get(componentId);
    if (!copy)
      throw notFound(
        "This component isn't published, so nothing of it is live yet",
      );
    return drawComponent("live", {
      title: component.name,
      content: variantTree(copy, null) as PageContent,
      publishedAt: copy.publishedAt.toISOString(),
      styles: state.published,
    });
  }

  /**
   * A component's tree drawn as a page of its own, with any instance of
   * another component in it as the side has it (published for `live`,
   * drafts otherwise).
   */
  async function drawComponent(
    kind: "live" | "draft" | "variant",
    {
      title,
      content,
      publishedAt,
      styles: drawnStyles,
    }: Pick<PublicPage, "title" | "content" | "publishedAt"> & {
      styles: ComparePageSideData["styles"];
    },
  ): Promise<ComparePageSideData> {
    const drawn = {
      page: {
        slug: "",
        title,
        description: "",
        content,
        publishedAt,
        noindex: true,
      },
      header: null,
      footer: null,
    };
    const site = expand ? await expand(drawn, kind !== "live") : drawn;
    const assets = media ? await media(site) : {};
    return {
      kind,
      ...site,
      styles: drawnStyles,
      ...(Object.keys(assets).length ? { media: assets } : {}),
    };
  }

  /** An agent's edit of this page, while it's waiting for a decision. */
  async function waitingEdit(pageId: string, editId: string) {
    const [edit] = await db
      .select()
      .from(schema.pageEdits)
      .where(
        and(
          eq(schema.pageEdits.id, editId),
          eq(schema.pageEdits.pageId, pageId),
        ),
      );
    if (!edit) throw notFound("That suggested edit doesn't exist");
    if (edit.status !== "pending")
      throw notFound(
        "That suggested edit was already decided, so there's nothing left to compare",
      );
    return edit;
  }

  /**
   * An experiment's variant shown on this page: the experiment's own page,
   * or for a section test in the header or footer, any page, since it runs
   * on all of them.
   */
  async function variantOnPage(
    pageId: string,
    { experimentId, key }: { experimentId: string; key: string },
  ) {
    const [found] = await db
      .select({
        experimentId: schema.experiments.id,
        kind: schema.experiments.kind,
        pageId: schema.experiments.pageId,
        pageSlug: schema.pages.slug,
        productId: schema.experiments.productId,
        name: schema.experimentVariants.name,
        content: schema.experimentVariants.content,
      })
      .from(schema.experimentVariants)
      .innerJoin(
        schema.experiments,
        eq(schema.experiments.id, schema.experimentVariants.experimentId),
      )
      .innerJoin(schema.pages, eq(schema.pages.id, schema.experiments.pageId))
      .where(
        and(
          eq(schema.experimentVariants.experimentId, experimentId),
          eq(schema.experimentVariants.key, key),
        ),
      );
    if (!found) throw notFound("That experiment or variant doesn't exist");
    if (found.pageId !== pageId && !runsOnEveryPage(found))
      throw notFound("That experiment doesn't run on this page");
    return found;
  }

  /**
   * What one side of a page is and draws, read and checked: the page alone,
   * without the header, footer and styles around it.
   */
  async function read(pageId: string, side: ComparePageSide) {
    const kind = compareSideKind(side);
    const versionId = versionIdOf(side);
    const editId = editIdOf(side);
    const variant = variantOf(side);
    const [[row], version, edit, tested] = await Promise.all([
      db.select().from(schema.pages).where(eq(schema.pages.id, pageId)),
      versionId ? versions.get(pageId, versionId) : null,
      editId ? waitingEdit(pageId, editId) : null,
      variant ? variantOnPage(pageId, variant) : null,
    ]);
    if (!row) throw notFound("That page doesn't exist");
    const live = liveOf(row);
    let page: PublicPage | null;
    let label: string;
    let arms: Record<string, string> | undefined;
    if (kind === "draft") {
      page = draftOf(row);
      label = "Draft";
    } else if (edit) {
      // What accepting it now would write: each waiting field whose text
      // still reads as the agent read it.
      page = draftOf(row);
      const tree = structuredClone(page.content) as TextTree;
      for (const field of edit.fields)
        if (
          field.status === "pending" &&
          textAt(tree, field.key) === field.before
        )
          setTextAt(tree, field.key, field.text);
      page = { ...page, content: tree as PageContent };
      label = "Suggested edit";
    } else if (version) {
      page = copyOf(version.slug, version, version.createdAt);
      label = `Version ${version.number}`;
    } else if (tested && variant) {
      // Experiments run on the published page.
      page = live;
      label = tested.name;
      if (tested.kind === "block")
        arms = { [tested.experimentId]: variant.key };
      else if (live && variant.key !== controlKey && tested.content)
        page = { ...live, content: tested.content as PageContent };
    } else {
      page = live;
      label = "Live";
    }
    if (!page)
      throw notFound("This page isn't published, so nothing of it is live yet");
    // A test of one product's page shows on that product only.
    const productId = tested?.productId ?? null;
    return { kind, label, page, slug: row.slug, arms, productId };
  }

  /** One side of a page, read and checked, with all it's drawn between. */
  async function resolve(
    pageId: string,
    side: ComparePageSide,
  ): Promise<SideBody> {
    const reading = read(pageId, side);
    const [{ kind, page, slug, arms }, store, state, parts] = await Promise.all(
      [
        reading,
        // The product it's tested on, as visitors see it; the general
        // Product page while they can't.
        reading.then(({ productId }) =>
          productId && productStore ? productStore(productId) : null,
        ),
        styles.state(),
        db
          .select()
          .from(schema.pages)
          .where(
            inArray(schema.pages.slug, [siteParts.header, siteParts.footer]),
          ),
      ],
    );
    const fromDraft = drafted.has(kind);
    // The header and footer draw alone.
    const part = (partSlug: string) => {
      const found = sitePartSlugs.includes(slug)
        ? undefined
        : parts.find((item) => item.slug === partSlug);
      if (!found) return null;
      return fromDraft ? draftOf(found) : liveOf(found);
    };
    return {
      kind,
      page,
      header: part(siteParts.header),
      footer: part(siteParts.footer),
      styles: fromDraft ? state.draft : state.published,
      ...(arms ? { arms } : {}),
      ...(store ? { store } : {}),
    };
  }

  /**
   * What a side is and is called ("Draft", "Version 3", "Variant B"),
   * refused as `pageSide` refuses it: a share link checks both its sides
   * this way before it's made.
   */
  async function describe(pageId: string, side: ComparePageSide) {
    const { kind, label } = await read(pageId, side);
    return { kind, label };
  }

  return {
    /**
     * One side of a page. A page that doesn't exist, a version or edit of
     * another page, an edit already decided, an experiment that doesn't
     * run on the page, and the live side (or a variant) of a page that
     * isn't published are 404. `seal` locks members-only content (PRD 94)
     * before the images and terms are read, so none of it shows through.
     */
    async pageSide(
      pageId: string,
      side: ComparePageSide,
      seal?: (data: SideBody) => Promise<SideBody>,
    ): Promise<ComparePageSideData> {
      const body = await resolve(pageId, side);
      const data = seal ? await seal(body) : body;
      // Component instances as plain layers, after the seal, as a preview
      // link draws them: with the components' drafts on a drafted side.
      const drawn = {
        page: data.page,
        header: data.header,
        footer: data.footer,
      };
      const site = expand ? await expand(drawn, drafted.has(data.kind)) : drawn;
      const [assets, mentioned] = await Promise.all([
        media ? media(site) : {},
        terms ? terms(site.page.content) : undefined,
      ]);
      return {
        ...data,
        ...site,
        ...(Object.keys(assets).length ? { media: assets } : {}),
        ...(mentioned?.length ? { terms: mentioned } : {}),
      };
    },

    describe,

    /**
     * One side of a reusable component (PRD 111, part A): its main as the
     * draft has it, or one of its variants on that main (PRD 109), drawn
     * as a page whose content is the component, in the draft styles. A
     * component that doesn't exist, or a variant it doesn't have, is 404.
     * `live` is its published main (liveComponent).
     */
    async componentSide(
      componentId: string,
      side: CompareComponentSide,
    ): Promise<ComparePageSideData> {
      if (!components) throw notFound("Components aren't available here");
      if (side === "live") return liveComponent(componentId);
      const [component, state] = await Promise.all([
        components.get(componentId),
        styles.state(),
      ]);
      const variantId = componentVariantOf(side);
      const variant = variantId
        ? component.variants.find((each) => each.id === variantId)
        : null;
      if (variantId && !variant)
        throw notFound("That variant isn't on this component any more");
      return drawComponent(variant ? "variant" : "draft", {
        title: variant ? `${component.name}: ${variant.name}` : component.name,
        content: variantTree(component, variant ?? null) as PageContent,
        publishedAt: component.updatedAt,
        styles: state.draft,
      });
    },

    /**
     * What a share link opens before its sides: their names, and whether
     * the site has a dark mode. A side that no longer draws (its version
     * pruned, its edit decided) is still named, and its frame says why.
     */
    async share(link: {
      pageId: string;
      title: string;
      before: ComparePageSide;
      after: ComparePageSide;
      expiresAt: string;
    }): Promise<CompareShare> {
      const name = (side: ComparePageSide) =>
        describe(link.pageId, side).catch(() => ({
          kind: compareSideKind(side),
          label: "No longer available",
        }));
      const [before, after, state] = await Promise.all([
        name(link.before),
        name(link.after),
        styles.state(),
      ]);
      return {
        title: link.title,
        before,
        after,
        expiresAt: link.expiresAt,
        dark: Boolean(state.draft.dark || state.published.dark),
      };
    },
  };
}
export type Compare = ReturnType<typeof createCompare>;
