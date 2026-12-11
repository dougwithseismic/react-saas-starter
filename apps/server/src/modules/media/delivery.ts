/**
 * Media delivery, manifests, and signed file access (PRD 44, 89, 101):
 * public asset manifests (`manifestOf`, `siteManifest`), resolving served
 * files and responsive WebP sizes (`open`), admin original downloads
 * (`original`), daily signed profile photo links (`dailyImagePaths`), and
 * byte reads (`read`).
 */
import {
  demoClipIdsIn,
  formIdsIn,
  type MediaManifest,
  mediaIdsIn,
  type SitePage,
} from "@repo/contracts";
import { and, eq, inArray, ne, schema } from "@repo/db";
import { expandTrees } from "../components/live.js";
import { answeringWidth } from "./rewrite.js";
import {
  filePattern,
  inLibrary,
  keyOf,
  largestFile,
  type MediaRuntime,
  type MediaScope,
  notFound,
  originalFile,
  type Row,
  webpFile,
} from "./shared.js";

const { mediaAssets } = schema;

export function createMediaDelivery(runtime: MediaRuntime) {
  const {
    db,
    options,
    storage,
    dailyPath,
    validSignature,
    companionsOf,
    manifestEntry,
    find,
  } = runtime;

  /** Sizes, alt text and placeholder for public assets, by id. */
  // A video's entry carries its player; its poster gets an entry of its own,
  // so the page shows it with srcset like any image (PRD 89).
  // With `publicOnly` (a content editor's), not the bin's files either.
  async function manifestOf(
    ids: string[],
    { publicOnly = false }: Pick<MediaScope, "publicOnly"> = {},
  ): Promise<MediaManifest> {
    if (!ids.length) return {};
    const rows = await db
      .select()
      .from(mediaAssets)
      .where(
        and(
          inArray(mediaAssets.id, ids),
          eq(mediaAssets.visibility, "public"),
          publicOnly ? inLibrary : undefined,
        ),
      );
    const companions = await companionsOf(rows, { publicOnly: true });
    const manifest: MediaManifest = {};
    for (const row of rows) {
      manifest[row.id] = manifestEntry(row, companions);
      const posterId = row.kind === "video" ? row.posterId : null;
      const poster = posterId ? companions.get(posterId) : undefined;
      if (poster?.kind === "image" && !manifest[poster.id])
        manifest[poster.id] = manifestEntry(poster);
    }
    return manifest;
  }

  /**
   * Sizes, alt text and placeholders for every public asset a public page
   * may show: its content, header and footer, and the variants of its
   * running tests and its audiences' content, which replace it in the
   * browser, with their components' instances as the published layers
   * they show (the page's own come expanded already).
   */
  async function siteManifest(site: SitePage): Promise<MediaManifest> {
    const { experimentVariants, forms, pageRules, pages } = schema;
    const [storedVariants, storedRules] = await Promise.all([
      site.experiments?.length
        ? db
            .select({ content: experimentVariants.content })
            .from(experimentVariants)
            .where(inArray(experimentVariants.experimentId, site.experiments))
        : [],
      site.personalised
        ? db
            .select({ content: pageRules.content })
            .from(pageRules)
            .innerJoin(pages, eq(pages.id, pageRules.pageId))
            .where(eq(pages.slug, site.page.slug))
        : [],
    ]);
    const live =
      options.components && (storedVariants.length || storedRules.length)
        ? await options.components.live()
        : null;
    const [variants, rules] = live
      ? expandTrees([storedVariants, storedRules] as const, live, {
          drafts: false,
        })
      : [storedVariants, storedRules];
    // Overlays' images too (PRD 79, part C), the screens and the blocks
    // between the fields of the forms it shows (PRD 87), and the product
    // or category a store page shows (PRD 93).
    const shown = [
      site.page,
      site.header,
      site.footer,
      site.overlays,
      variants,
      rules,
      site.store,
    ];
    const formIds = [...formIdsIn(shown)].slice(0, 20);
    const screens = formIds.length
      ? await db
          .select({
            screens: forms.publishedScreens,
            layout: forms.publishedLayout,
          })
          .from(forms)
          .where(and(inArray(forms.id, formIds), ne(forms.status, "draft")))
      : [];
    const all = [
      ...shown,
      screens.map((row) => row.screens),
      screens.map((row) => row.layout),
    ];
    // And the demo clips it names by key (PRD 91): a clip that isn't
    // published has no row, so it isn't in the manifest and doesn't show.
    return manifestOf([
      ...new Set([...mediaIdsIn(all), ...demoClipIdsIn(all)]),
    ]);
  }

  /**
   * The stored file a public address resolves to: the largest WebP no
   * wider than asked (else the smallest), or the original for files
   * served as they are. Private files need a valid signature.
   */
  async function open(
    id: string,
    file: string,
    access: { exp?: string; sig?: string } = {},
  ): Promise<{
    row: Row;
    key: string;
    mime: string;
    size: number;
    file: string;
  } | null> {
    if (!filePattern.test(file)) return null;
    const row = await find(id);
    // Audio is a podcast's (PRD 122): it's served only by the podcast
    // routes, which check who may listen.
    if (!row || row.kind === "audio") return null;
    if (
      row.visibility === "private" &&
      !validSignature(id, file, access.exp, access.sig)
    )
      return null;
    if (!row.renditions.length)
      return {
        row,
        key: keyOf(row, originalFile(row)),
        mime: row.mime,
        size: row.bytes,
        file: originalFile(row),
      };
    const asked = /^(\d+)\.webp$/.exec(file)?.[1];
    const width = asked ? Number(asked) : Number.POSITIVE_INFINITY;
    // That width, else the widest that isn't wider, else the smallest.
    const answering = answeringWidth(
      row.renditions.map((each) => each.width),
      width,
    );
    const pick = row.renditions.find((each) => each.width === answering);
    if (!pick) return null;
    return {
      row,
      key: keyOf(row, webpFile(pick.width)),
      mime: "image/webp",
      size: pick.bytes,
      file: webpFile(pick.width),
    };
  }

  /** The uploaded bytes as they came, for admins. */
  async function original(id: string) {
    const row = await find(id);
    if (!row) throw notFound();
    return {
      row,
      key: keyOf(row, originalFile(row)),
      mime: row.mime,
      size: row.bytes,
    };
  }

  /**
   * Links to private images' largest sizes that stay the same all day
   * (see dailyPath), by id; one that's gone or isn't an image has none.
   * Each link opens that one file only.
   */
  async function dailyImagePaths(ids: string[]) {
    const links = new Map<string, string>();
    const unique = [...new Set(ids)];
    if (!unique.length) return links;
    const rows = await db
      .select()
      .from(mediaAssets)
      .where(inArray(mediaAssets.id, unique));
    for (const row of rows)
      if (row.kind === "image" && row.renditions.length)
        links.set(row.id, dailyPath(row, largestFile(row)));
    return links;
  }

  const read = (key: string, range?: { start: number; end: number }) =>
    storage.get(key, range);

  return {
    manifestOf,
    siteManifest,
    open,
    original,
    dailyImagePaths,
    read,
  };
}

export type MediaDeliveryService = ReturnType<typeof createMediaDelivery>;
