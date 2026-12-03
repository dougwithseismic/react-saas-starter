/*
 * Building a feed (PRD 103, parts A and C1): the catalogue in, the
 * destination's rows out, one per variant, each checked against its rules
 * (destinations.ts). A row that would fail is held back with its reasons and
 * the rest still go; a product a rule leaves out says which. Pure: the
 * service loads the catalogue and keeps the files.
 */
import { createHash } from "node:crypto";
import {
  currencyDecimals,
  type FeedDestination,
  type FeedLabel,
  type FeedProductDetails,
  type FeedProductReport,
  type FeedRow,
  type FeedRules,
  feedItemId,
  feedLimits,
  feedTakesDigital,
  formatPrice,
  plainText,
  productPath,
  variantCompareAt,
  variantInStock,
  variantPrice,
} from "@repo/contracts";
import { type DestinationSpec, destinations } from "./destinations.js";

export type CatalogueVariant = {
  id: string;
  sku: string;
  options: string[];
  price: number | null;
  compareAtPrice: number | null;
  stock: number;
  image: string | null;
  available: boolean;
};
export type CatalogueProduct = {
  id: string;
  slug: string;
  title: string;
  description: string;
  status: string;
  kind: string;
  media: { src: string; alt: string }[];
  price: number | null;
  compareAtPrice: number | null;
  tags: string[];
  options: { name: string; values: string[] }[];
  trackStock: boolean;
  sellWhenOut: boolean;
  variants: CatalogueVariant[];
  /** In the product's own order. */
  categoryIds: string[];
  /**
   * A bundle's items as a feed needs them (PRD 93, part D2): whether one
   * is posted (else the bundle is digital), how many could be bought with
   * the best picks (null: no limit; 0 when an item is off sale), and
   * whether it starts a subscription.
   */
  bundle?: { physical: boolean; units: number | null; subscribes: boolean };
};
export type CatalogueCategory = {
  id: string;
  title: string;
  parentId: string | null;
  googleCategory: string;
};
export type Catalogue = {
  products: CatalogueProduct[];
  categories: Map<string, CatalogueCategory>;
  details: Map<string, FeedProductDetails>;
  currency: string;
  siteName: string;
  /** The site's origin, for absolute links: https://example.com. */
  origin: string;
  /** Units sold in paid orders per product, by the days counted back. */
  sales: Map<number, Map<string, number>>;
};
export type FeedConfig = {
  id: string;
  name: string;
  destination: FeedDestination;
  rules: FeedRules;
  titleTemplate: string;
  descriptionTemplate: string;
  labels: FeedLabel[];
};
export type FeedBuild = {
  rows: FeedRow[];
  report: FeedProductReport[];
  counts: { rows: number; held: number; excluded: number };
};

// Option names the destinations have fields for.
const optionFields: Record<string, "color" | "size" | "material" | "pattern"> =
  {
    colour: "color",
    color: "color",
    size: "size",
    material: "material",
    pattern: "pattern",
  };
const additionalImages = 10;

export const noDetails: FeedProductDetails = {
  brand: "",
  condition: "new",
  gender: "",
  ageGroup: "",
  googleCategory: "",
  allowDigital: false,
  titleTemplate: "",
  descriptionTemplate: "",
  identifiers: {},
};

// --- Text ---------------------------------------------------------------

/** Text cut to `max` characters, at a word where one is near. */
export function cut(text: string, max: number) {
  if (text.length <= max) return text;
  const head = text.slice(0, max);
  const space = head.lastIndexOf(" ");
  return (space > max * 0.6 ? head.slice(0, space) : head).trim();
}

const separators = "\\s,;|/·:\\-–—";
const gone = "\u0000";

/**
 * A title or description template filled in: `{product}, {colour}, {size}`
 * becomes "Default alive tee, Bone, M". Placeholders are matched without
 * regard to case; an empty one drops out with the separator before it.
 */
export function renderTemplate(
  template: string,
  values: Record<string, string>,
) {
  const filled = template.replace(/\{([^{}]{1,40})\}/g, (_, name: string) => {
    const value = values[name.trim().toLowerCase()]?.trim() ?? "";
    return value ? value.replaceAll(gone, "") : gone;
  });
  return filled
    .replace(new RegExp(`[${separators}]*${gone}`, "g"), "")
    .replace(new RegExp(`^[${separators}]+|[${separators}]+$`, "g"), "")
    .replace(/\s+/g, " ")
    .trim();
}

/** What a template's placeholders stand for, for one variant. */
function templateValues(
  product: CatalogueProduct,
  variant: CatalogueVariant,
  extra: { brand: string; category: string; description: string },
): Record<string, string> {
  const values: Record<string, string> = {};
  product.options.forEach((option, index) => {
    const value = variant.options[index] ?? "";
    values[option.name.trim().toLowerCase()] = value;
    const field = optionFields[option.name.trim().toLowerCase()];
    if (field) {
      values[field] = value;
      if (field === "color") values.colour = value;
    }
  });
  return {
    ...values,
    product: product.title,
    brand: extra.brand,
    category: extra.category,
    description: extra.description,
  };
}

/** An amount as Meta reads a price: "12.50 GBP". */
export function metaPrice(amount: number, currency: string) {
  const decimals = currencyDecimals(currency);
  return `${(amount / 10 ** decimals).toFixed(decimals)} ${currency.toUpperCase()}`;
}

/** An amount in major units, as Meta's events take a value. */
export function majorUnits(amount: number, currency: string) {
  return amount / 10 ** currencyDecimals(currency);
}

function shortPrice(amount: number, currency: string) {
  return formatPrice(amount, currency).replace(/[.,]0+(?=\D*$)/, "");
}

/** An image's address as Meta fetches it, or null when it can't be one. */
export function absoluteImage(src: string, origin: string) {
  if (src.startsWith("/") && !src.startsWith("//")) {
    const url = URL.parse(src, origin);
    return url ? url.href : null;
  }
  const url = URL.parse(src);
  return url && (url.protocol === "https:" || url.protocol === "http:")
    ? url.href
    : null;
}

// --- Categories ---------------------------------------------------------

/** A category and those above it, nearest first; a loop stops it. */
function trail(categories: Map<string, CatalogueCategory>, id: string) {
  const found: CatalogueCategory[] = [];
  const seen = new Set<string>();
  let next: string | null = id;
  while (next && !seen.has(next)) {
    seen.add(next);
    const category = categories.get(next);
    if (!category) break;
    found.push(category);
    next = category.parentId;
  }
  return found;
}

/** The Google category a product gets from its categories, if any has one. */
export function inheritedGoogleCategory(
  categories: Map<string, CatalogueCategory>,
  categoryIds: string[],
) {
  for (const id of categoryIds)
    for (const category of trail(categories, id))
      if (category.googleCategory) return category.googleCategory;
  return "";
}

// --- Labels -------------------------------------------------------------

/** The products a bestseller label marks: the top sellers in its window. */
export function topSellers(
  catalogue: Catalogue,
  label: { days: number; top: number },
) {
  const sold = catalogue.sales.get(label.days) ?? new Map<string, number>();
  return new Set(
    [...sold.entries()]
      .filter(([, units]) => units > 0)
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, label.top)
      .map(([id]) => id),
  );
}

function labelFor(
  label: FeedLabel,
  context: {
    product: CatalogueProduct;
    price: number;
    topCategory: string;
    catalogue: Catalogue;
    /** A bestseller label's top sellers, worked out once per build. */
    top: Set<string> | null;
  },
): string {
  switch (label.source) {
    case "none":
      return "";
    case "text":
      return label.text;
    case "category":
      return context.topCategory;
    case "tag": {
      const prefix = label.prefix.toLowerCase();
      const tag = context.product.tags.find((each) =>
        each.toLowerCase().startsWith(prefix),
      );
      return tag ? tag.slice(prefix.length).trim() : "";
    }
    case "price_band": {
      const { bands } = label;
      const currency = context.catalogue.currency;
      const first = bands[0] ?? 0;
      const last = bands.at(-1) ?? 0;
      if (context.price < first) return `Under ${shortPrice(first, currency)}`;
      if (context.price >= last)
        return `${shortPrice(last, currency)} and over`;
      for (let i = 0; i < bands.length - 1; i++) {
        const low = bands[i] ?? 0;
        const high = bands[i + 1] ?? 0;
        if (context.price >= low && context.price < high)
          return `${shortPrice(low, currency)} to ${shortPrice(high, currency)}`;
      }
      return "";
    }
    case "bestseller":
      return (context.top ?? topSellers(context.catalogue, label)).has(
        context.product.id,
      )
        ? "bestseller"
        : "";
  }
}

// --- Rules --------------------------------------------------------------

/** Digital as feeds count it: a bundle is when it has nothing to post. */
const isDigital = (product: CatalogueProduct) =>
  product.kind === "digital" ||
  (product.kind === "bundle" && !product.bundle?.physical);

/** In stock: a bundle while its items are (part D2). */
const inStock = (product: CatalogueProduct, variant: CatalogueVariant) =>
  product.kind === "bundle"
    ? (product.bundle?.units ?? null) !== 0
    : variantInStock(product, variant);

/** Why a rule leaves the product out, or null when the rules let it in. */
function ruledOut(
  product: CatalogueProduct,
  rules: FeedRules,
  details: FeedProductDetails,
  categories: Map<string, CatalogueCategory>,
  spec: DestinationSpec,
) {
  if (product.status === "draft") return "A draft: it isn't on sale yet";
  if (product.kind === "bundle" && product.bundle?.subscribes)
    return "A bundle that starts a subscription: feeds carry one-time prices only";
  if (isDigital(product)) {
    const what =
      product.kind === "bundle"
        ? "Digital (a bundle with nothing to post)"
        : "Digital";
    if (!feedTakesDigital(spec.destination))
      return `${what}: Google's Shopping policy doesn't allow it, so it never goes in a Google feed`;
    if (!details.allowDigital)
      return `${what}: left out of feeds unless you opt it in on the product`;
    if (!rules.digital) return "Digital products are off in this feed's rules";
  }
  if (rules.categories.length) {
    const wanted = new Set(rules.categories);
    const within = product.categoryIds.some((id) =>
      trail(categories, id).some((category) => wanted.has(category.id)),
    );
    if (!within) return "Not in the feed's categories";
  }
  if (rules.tags.length) {
    const wanted = new Set(rules.tags.map((tag) => tag.toLowerCase()));
    if (!product.tags.some((tag) => wanted.has(tag.toLowerCase())))
      return "Not tagged with the feed's tags";
  }
  return null;
}

// --- The build ------------------------------------------------------------

/** A variant in words: its options ("Ink / L"), or its SKU. */
const variantName = (variant: CatalogueVariant) =>
  variant.options.filter(Boolean).join(" / ") || variant.sku || variant.id;

/** The campaign name a feed's links carry: its name, as an address would. */
export function campaignOf(feed: { id: string; name: string }) {
  const slug = feed.name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return slug || feed.id;
}

export function buildFeed(feed: FeedConfig, catalogue: Catalogue): FeedBuild {
  const { rules } = feed;
  const spec = destinations[feed.destination];
  const { limits } = spec;
  const currency = catalogue.currency;
  const campaign = campaignOf(feed);
  type Draft = { productId: string; row: FeedRow; problems: string[] };
  const drafts: Draft[] = [];
  const reports = new Map<string, FeedProductReport>();
  // Each bestseller label's top sellers, once for the whole build.
  const tops = feed.labels.map((label) =>
    label.source === "bestseller" ? topSellers(catalogue, label) : null,
  );

  for (const product of catalogue.products) {
    const details = catalogue.details.get(product.id) ?? noDetails;
    const report: FeedProductReport = {
      productId: product.id,
      title: product.title,
      status: "excluded",
      rows: 0,
      reasons: [],
      warnings: [],
    };
    reports.set(product.id, report);
    const out = ruledOut(product, rules, details, catalogue.categories, spec);
    if (out) {
      report.reasons.push(out);
      continue;
    }
    // Opted in: Pinterest and TikTok publish no rule either way.
    if (isDigital(product) && spec.destination !== "meta")
      report.warnings.push(
        `Digital: ${spec.name} doesn't say whether its catalogue takes digital products, so check its diagnostics after its next fetch`,
      );
    const archived = product.status !== "active";
    // A destination with no way to say "stopped" drops it at its next fetch.
    const dropsStopped = spec.stopped === "left out";
    // Variants the price and stock rules keep.
    const kept = product.variants.filter((variant) => {
      const price = variantPrice(product, variant) ?? 0;
      if (rules.minPrice !== null && price < rules.minPrice) return false;
      if (rules.maxPrice !== null && price > rules.maxPrice) return false;
      if (dropsStopped && (archived || !variant.available)) return false;
      if (
        rules.inStockOnly &&
        (archived || !variant.available || !inStock(product, variant))
      )
        return false;
      return true;
    });
    if (!kept.length) {
      report.reasons.push(
        !product.variants.length
          ? "It has no variants"
          : dropsStopped &&
              (archived || product.variants.every((each) => !each.available))
            ? `Archived or switched off: left out, so ${spec.name} drops it at its next fetch`
            : rules.inStockOnly
              ? "Out of stock, or outside the feed's price range"
              : "Outside the feed's price range",
      );
      continue;
    }
    // Its other variants go in: say which were left out, and why.
    const switchedOff = dropsStopped
      ? product.variants.filter((variant) => !variant.available)
      : [];
    if (switchedOff.length)
      report.warnings.push(
        `Switched off, so left out and ${spec.name} drops it at its next fetch: ${switchedOff.map(variantName).join(", ")}`,
      );

    const firstCategory = product.categoryIds[0];
    const path = firstCategory
      ? trail(catalogue.categories, firstCategory).reverse()
      : [];
    const topCategory = path[0]?.title ?? "";
    const productType = path
      .slice(0, limits.typeLevels ?? path.length)
      .map((category) => category.title)
      .join(" > ");
    const googleCategory =
      details.googleCategory ||
      inheritedGoogleCategory(catalogue.categories, product.categoryIds);
    const brand = cut(details.brand || catalogue.siteName, limits.brand);
    const description = plainText(product.description);
    const common: string[] = [];
    if (!brand && spec.needsBrand)
      common.push("Missing brand: add one, or the site's name");
    if (limits.id && product.id.length > limits.id)
      common.push(
        `The product's id is over ${spec.name}'s ${limits.id} characters`,
      );
    const titleTemplate = details.titleTemplate || feed.titleTemplate;
    const descriptionTemplate =
      details.descriptionTemplate || feed.descriptionTemplate;

    for (const variant of kept) {
      const problems = [...common];
      const id = feedItemId(variant);
      if (limits.id && id.length > limits.id)
        problems.push(
          `Id ${id} is over ${spec.name}'s ${limits.id} characters: shorten the SKU`,
        );
      const values = templateValues(product, variant, {
        brand,
        category: path.at(-1)?.title ?? "",
        description,
      });
      const fullTitle = renderTemplate(titleTemplate, values) || product.title;
      const title = cut(fullTitle, limits.title);
      if (title !== fullTitle)
        report.warnings.push(
          `Title cut to ${limits.title} characters: shorten the template`,
        );
      const fullDescription =
        renderTemplate(descriptionTemplate, values) || description;
      const text = cut(fullDescription, limits.description);
      if (!text) problems.push("No description");

      const selling = variantPrice(product, variant);
      const was = variantCompareAt(product, variant);
      if (selling === null) problems.push("No price");
      else if (selling <= 0) problems.push("Price is zero");

      const imageSrc = variant.image || product.media[0]?.src || "";
      const image = imageSrc ? absoluteImage(imageSrc, catalogue.origin) : null;
      if (!imageSrc) problems.push("No image");
      else if (!image) problems.push("Broken image address");
      const more = product.media
        .map((item) => item.src)
        .filter((src) => src !== imageSrc)
        .map((src) => absoluteImage(src, catalogue.origin))
        .filter((src): src is string => src !== null)
        .slice(0, additionalImages)
        .map((src) => src.replaceAll(",", "%2C"));

      const link = new URL(productPath(product.slug), catalogue.origin);
      if (product.variants.length > 1)
        link.searchParams.set("variant", variant.id);
      link.searchParams.set("utm_source", spec.destination);
      link.searchParams.set("utm_medium", "catalog");
      link.searchParams.set("utm_campaign", campaign);

      const stopped = archived || !variant.available;
      const stocked = !stopped && inStock(product, variant);
      const identifiers = details.identifiers[variant.id];
      const gtin = identifiers?.gtin ?? "";
      const mpn = identifiers?.mpn ?? "";
      const row: FeedRow = {
        id,
        // Google's is for variants: a product with one goes without.
        ...(product.variants.length > 1 || !spec.groupsVariantsOnly
          ? { item_group_id: product.id }
          : {}),
        title,
        description: text,
        availability: stocked ? "in stock" : "out of stock",
        condition: details.condition,
        price: metaPrice(was ?? selling ?? 0, currency),
        link: link.href,
        image_link: image ?? "",
        brand,
        status: stopped ? "archived" : "active",
      };
      if (was !== null && selling !== null)
        row.sale_price = metaPrice(selling, currency);
      if (more.length) row.additional_image_link = more.join(",");
      if (googleCategory) row.google_product_category = googleCategory;
      if (productType) row.product_type = cut(productType, 750);
      for (const field of ["color", "size", "material", "pattern"] as const)
        if (values[field]) row[field] = cut(values[field], limits.attribute);
      if (details.gender) row.gender = details.gender;
      if (details.ageGroup) row.age_group = details.ageGroup;
      if (gtin) row.gtin = gtin;
      if (mpn) row.mpn = mpn;
      if (!gtin && !mpn) row.identifier_exists = "no";
      feed.labels.forEach((label, index) => {
        const value = cut(
          labelFor(label, {
            product,
            price: selling ?? 0,
            topCategory,
            catalogue,
            top: tops[index] ?? null,
          }),
          feedLimits.label,
        );
        if (value) row[`custom_label_${index}`] = value;
      });
      const checked = spec.check?.(row);
      if (checked) {
        problems.push(...checked.problems);
        report.warnings.push(...checked.warnings);
      }
      drafts.push({ productId: product.id, row, problems });
    }
  }

  // An id twice: Meta keeps one of them, so neither goes.
  const seen = new Map<string, number>();
  for (const draft of drafts)
    seen.set(draft.row.id ?? "", (seen.get(draft.row.id ?? "") ?? 0) + 1);
  const rows: FeedRow[] = [];
  const heldRows = new Map<string, number>();
  for (const draft of drafts) {
    const report = reports.get(draft.productId);
    if (!report) continue;
    const id = draft.row.id ?? "";
    if ((seen.get(id) ?? 0) > 1)
      draft.problems.push(`Another variant has the same SKU (${id})`);
    if (draft.problems.length) {
      heldRows.set(draft.productId, (heldRows.get(draft.productId) ?? 0) + 1);
      const variant = [
        draft.row.color,
        draft.row.size,
        draft.row.material,
        draft.row.pattern,
      ]
        .filter(Boolean)
        .join(", ");
      for (const problem of draft.problems) {
        const reason = variant ? `${variant}: ${problem}` : problem;
        if (!report.reasons.includes(reason)) report.reasons.push(reason);
      }
      continue;
    }
    report.rows += 1;
    rows.push(spec.write(draft.row));
  }
  let held = 0;
  let excluded = 0;
  for (const report of reports.values()) {
    report.warnings = [...new Set(report.warnings)];
    if (report.rows > 0) report.status = "in";
    else if (heldRows.has(report.productId)) report.status = "held";
    if (report.status === "excluded") excluded += 1;
    if (report.status === "held") held += 1;
    // Some variants in, some held: still in, the held ones noted.
    if (report.status === "in" && report.reasons.length) {
      report.warnings.push(
        ...report.reasons.map((reason) => `Held back: ${reason}`),
      );
      report.reasons = [];
    }
  }
  return {
    rows,
    report: [...reports.values()],
    counts: { rows: rows.length, held, excluded },
  };
}

// --- Files ----------------------------------------------------------------

// Characters XML 1.0 can't carry, which a pasted description may hold.
const notXml =
  // biome-ignore lint/suspicious/noControlCharactersInRegex: the allowed ranges are XML's own
  /[^\u0009\u000A\u000D\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu;

export function escapeXml(text: string) {
  return text
    .replace(notXml, "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

type Channel = { title: string; link: string; description: string };

/**
 * RSS 2.0 with Google's namespace, which Google and Meta read. Google takes
 * each extra image as its own element; Meta, one list.
 */
export function toXml(
  rows: FeedRow[],
  channel: Channel,
  spec: DestinationSpec = destinations.meta,
) {
  const element = (field: string, value: string) =>
    `<g:${field}>${escapeXml(value)}</g:${field}>`;
  const items = rows.map((row) => {
    const fields = spec.fields
      .filter((field) => row[field])
      .flatMap((field) =>
        spec.repeatImages && field === "additional_image_link"
          ? (row[field] ?? "").split(",").map((src) => element(field, src))
          : [element(field, row[field] ?? "")],
      );
    return `<item>\n${fields.join("\n")}\n</item>`;
  });
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss xmlns:g="http://base.google.com/ns/1.0" version="2.0">',
    "<channel>",
    `<title>${escapeXml(channel.title)}</title>`,
    `<link>${escapeXml(channel.link)}</link>`,
    `<description>${escapeXml(channel.description)}</description>`,
    ...items,
    "</channel>",
    "</rss>",
    "",
  ].join("\n");
}

/**
 * One CSV cell: one line, quoted when it must be, never a formula. Every
 * column is guarded, ids, SKUs and MPNs included: any of them can come
 * from what an admin typed.
 */
export function csvCell(value: string, quote = false) {
  const text = oneLine(value);
  return quote || /[",\s]/.test(text)
    ? `"${text.replaceAll('"', '""')}"`
    : text;
}

/**
 * A cell on one line with no control characters (tabs and line breaks
 * become spaces; C0 and C1 controls, NEL included, go), never a formula:
 * a cell that starts like one gets a leading space.
 */
function oneLine(value: string, formula = /^[=+\-@]/) {
  const text = value
    // biome-ignore lint/suspicious/noControlCharactersInRegex: stripping them is the point
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g, "")
    .replace(/\s+/g, " ");
  return formula.test(text) ? ` ${text}` : text;
}

/**
 * One TSV cell. Unquoted, so a cell that opens with a double quote is
 * guarded too: spreadsheets strip a wrapping quote on import and would run
 * the formula inside ("=HYPERLINK(...)").
 */
export const tsvCell = (value: string) => oneLine(value, /^[=+\-@"]/);

export function toCsv(
  rows: FeedRow[],
  spec: DestinationSpec = destinations.meta,
) {
  const cell = (value: string) => csvCell(value, spec.quoteAll);
  const lines = [spec.fields.map(cell).join(",")];
  for (const row of rows)
    lines.push(spec.fields.map((field) => cell(row[field] ?? "")).join(","));
  return `${lines.join("\r\n")}\r\n`;
}

/** Tab-separated text, as Google reads it: no tab or line break in a cell. */
export function toTsv(rows: FeedRow[], spec: DestinationSpec) {
  const lines = [spec.fields.join("\t")];
  for (const row of rows)
    lines.push(
      spec.fields.map((field) => tsvCell(row[field] ?? "")).join("\t"),
    );
  return `${lines.join("\r\n")}\r\n`;
}

/**
 * The files a destination reads: the XML where it takes one, and its
 * delimited text (CSV, or Google's TSV), which the preview reads back.
 */
export function feedFiles(
  rows: FeedRow[],
  channel: Channel,
  spec: DestinationSpec,
) {
  return {
    xml: spec.formats.includes("xml") ? toXml(rows, channel, spec) : null,
    text: spec.formats.includes("tsv") ? toTsv(rows, spec) : toCsv(rows, spec),
  };
}

export const hashOf = (text: string) =>
  createHash("sha256").update(text).digest("hex");

/** Each row's hash by its id, so a push sends only what changed. */
export function rowHashes(rows: FeedRow[]) {
  return Object.fromEntries(
    rows.map((row) => [row.id ?? "", hashOf(JSON.stringify(row))]),
  );
}
