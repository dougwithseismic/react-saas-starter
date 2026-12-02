/*
 * Where a feed goes (PRD 103, part C1): each destination's columns, words,
 * limits and rules, as its own docs gave them on 2026-12-02 (sources in
 * docs/MARKET.md, "Google Merchant Center, Pinterest and TikTok"). build.ts
 * makes each variant's row in our own terms, which are Meta's field names
 * (the others mostly share them), asks the destination what it would refuse,
 * and writes the row its way. meta.ts is Meta's Graph adapter, not its feed.
 */
import {
  type FeedDestination,
  type FeedFormat,
  type FeedRow,
  feedDestinationFormats,
  feedLimits,
  feedTitleLimits,
} from "@repo/contracts";

export type DestinationSpec = {
  destination: FeedDestination;
  /** The platform, in reasons: "Google". */
  name: string;
  /** The files it reads. */
  formats: readonly FeedFormat[];
  /** Its columns in order, by its own names. */
  fields: readonly string[];
  /** In characters; null where the platform states none. */
  limits: {
    id: number | null;
    title: number;
    description: number;
    brand: number;
    /** Each of colour, size, material and pattern. */
    attribute: number;
    /** Levels of the category path in product_type. */
    typeLevels: number | null;
  };
  /** A row without a brand is held back. */
  needsBrand: boolean;
  /**
   * What a stopped variant (an archived product, a switched-off variant)
   * becomes: Meta's `archived` status, TikTok's `discontinued`, or left out
   * where the platform has neither, so its next fetch drops it.
   */
  stopped: "archived" | "discontinued" | "left out";
  /** Every CSV cell in double quotes, as Pinterest asks. */
  quoteAll?: boolean;
  /** XML repeats additional_image_link per image (Google), not one list. */
  repeatImages?: boolean;
  /** item_group_id only for a product with more than one variant (Google). */
  groupsVariantsOnly?: boolean;
  /** The row in the platform's names and words. */
  write(row: FeedRow): FeedRow;
  /** What it would refuse (held back), and what it may mark down. */
  check?(row: FeedRow): { problems: string[]; warnings: string[] };
};

const labels = [0, 1, 2, 3, 4].map((n) => `custom_label_${n}`);

/** Meta's fields, in the order the CSV's columns go: our own terms. */
export const metaFields = [
  "id",
  "item_group_id",
  "title",
  "description",
  "availability",
  "condition",
  "price",
  "sale_price",
  "link",
  "image_link",
  "additional_image_link",
  "brand",
  "google_product_category",
  "product_type",
  "color",
  "size",
  "material",
  "pattern",
  "gender",
  "age_group",
  "gtin",
  "mpn",
  "identifier_exists",
  ...labels,
  "status",
] as const;

/** Google's, Pinterest's and TikTok's ages: newborn to adult, no "teen" or "all ages". */
function fiveAges(ageGroup: string | undefined) {
  if (ageGroup === "teen") return "adult";
  if (ageGroup === "all ages") return undefined;
  return ageGroup;
}

/** The row with only these fields, each set. */
function only(row: FeedRow, fields: readonly string[]) {
  return Object.fromEntries(
    fields.flatMap((field) => (row[field] ? [[field, row[field]]] : [])),
  );
}

/**
 * Whether a GTIN's last digit is the GS1 check digit for the rest. Google
 * asks for it to be "present and correct" and may limit a product whose
 * GTIN is wrong.
 */
export function gtinChecks(gtin: string) {
  if (!/^(\d{8}|\d{12,14})$/.test(gtin)) return false;
  const digits = [...gtin].map(Number);
  const check = digits.pop();
  const sum = digits
    .reverse()
    .reduce((total, digit, i) => total + digit * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === check;
}

// Brands Google refuses: "Don't submit values such as N/A, Generic, No brand,
// or Does not exist."
const notBrands = new Set([
  "n/a",
  "na",
  "generic",
  "no brand",
  "does not exist",
]);

const googleFields = [
  "id",
  "item_group_id",
  "title",
  "description",
  "link",
  "image_link",
  "additional_image_link",
  "availability",
  "price",
  "sale_price",
  "brand",
  "gtin",
  "mpn",
  "identifier_exists",
  "condition",
  "google_product_category",
  "product_type",
  "color",
  "size",
  "material",
  "pattern",
  "gender",
  "age_group",
  ...labels,
] as const;

const pinterestFields = [
  "id",
  "item_group_id",
  "title",
  "description",
  "link",
  "image_link",
  "additional_image_link",
  "price",
  "sale_price",
  "availability",
  "brand",
  "condition",
  "google_product_category",
  "product_type",
  "color",
  "size",
  "material",
  "pattern",
  "gender",
  "age_group",
  "gtin",
  "mpn",
  ...labels,
] as const;

const tiktokFields = [
  "sku_id",
  "item_group_id",
  "title",
  "description",
  "availability",
  "condition",
  "price",
  "sale_price",
  "link",
  "image_link",
  "additional_image_link",
  "brand",
  "google_product_category",
  "product_type",
  "gtin",
  "mpn",
  "color",
  "size",
  "gender",
  "age_group",
  "material",
  "pattern",
  ...labels,
] as const;

export const destinations: Record<FeedDestination, DestinationSpec> = {
  meta: {
    destination: "meta",
    name: "Meta",
    formats: feedDestinationFormats.meta,
    fields: metaFields,
    limits: {
      id: null,
      title: feedTitleLimits.meta,
      description: feedLimits.description,
      brand: feedLimits.brand,
      attribute: feedLimits.title,
      typeLevels: null,
    },
    needsBrand: true,
    stopped: "archived",
    write: (row) => row,
  },

  google: {
    destination: "google",
    name: "Google",
    formats: feedDestinationFormats.google,
    fields: googleFields,
    limits: {
      id: 50,
      title: feedTitleLimits.google,
      description: 5000,
      brand: 70,
      attribute: 100,
      typeLevels: null,
    },
    needsBrand: true,
    stopped: "left out",
    repeatImages: true,
    groupsVariantsOnly: true,
    write: (row) =>
      only(
        {
          ...row,
          availability:
            row.availability === "in stock" ? "in_stock" : "out_of_stock",
          age_group: fiveAges(row.age_group) ?? "",
        },
        googleFields,
      ),
    check(row) {
      const problems: string[] = [];
      const warnings: string[] = [];
      // The site's name fills an empty brand, so it may be the refused one:
      // the fix is always a real brand.
      if (notBrands.has((row.brand ?? "").trim().toLowerCase()))
        problems.push(
          `Google refuses "${row.brand}" as a brand: set the product's real brand in Feed details`,
        );
      // Google wants all three for clothing in the UK, US, Brazil, France,
      // Germany and Japan. Only a category given by name can be told apart.
      const missing = [
        row.gender ? "" : "gender",
        fiveAges(row.age_group) ? "" : "age group",
        row.color ? "" : "colour",
      ].filter(Boolean);
      if (
        /^apparel\s*&\s*accessories\b/i.test(
          row.google_product_category ?? "",
        ) &&
        missing.length
      )
        problems.push(
          `Google needs a gender, an age group (newborn to adult) and a colour for clothing, and this has no ${missing.join(" or ")}: set gender and age group in Feed details, and colour as a Colour option on the product`,
        );
      if (row.gtin && !gtinChecks(row.gtin))
        warnings.push(
          `GTIN ${row.gtin} has the wrong check digit, so Google may limit it: check it in Feed details`,
        );
      return { problems, warnings };
    },
  },

  pinterest: {
    destination: "pinterest",
    name: "Pinterest",
    formats: feedDestinationFormats.pinterest,
    fields: pinterestFields,
    limits: {
      id: 127,
      title: feedTitleLimits.pinterest,
      description: 10_000,
      brand: 100,
      attribute: 30,
      typeLevels: 5,
    },
    // Optional on Pinterest: a row without one still goes.
    needsBrand: false,
    stopped: "left out",
    quoteAll: true,
    write: (row) =>
      only(
        { ...row, age_group: fiveAges(row.age_group) ?? "" },
        pinterestFields,
      ),
  },

  tiktok: {
    destination: "tiktok",
    name: "TikTok",
    formats: feedDestinationFormats.tiktok,
    fields: tiktokFields,
    // TikTok states no lengths but its labels' 100: Meta's are kept.
    limits: {
      id: null,
      title: feedTitleLimits.tiktok,
      description: feedLimits.description,
      brand: feedLimits.brand,
      attribute: feedLimits.title,
      typeLevels: null,
    },
    needsBrand: true,
    stopped: "discontinued",
    write: (row) =>
      only(
        {
          ...row,
          sku_id: row.id ?? "",
          availability:
            row.status === "archived"
              ? "discontinued"
              : (row.availability ?? ""),
          age_group: fiveAges(row.age_group) ?? "",
          // "Three levels max."
          google_product_category: (row.google_product_category ?? "")
            .split(">")
            .slice(0, 3)
            .map((level) => level.trim())
            .join(" > "),
        },
        tiktokFields,
      ),
    check(row) {
      // TikTok asks for an image address ending in JPG or PNG; the store's
      // own images are WebP, which TikTok may still take.
      const path = URL.parse(row.image_link ?? "")?.pathname ?? "";
      return {
        problems: [],
        warnings: /\.(jpe?g|png)$/i.test(path)
          ? []
          : [
              "TikTok asks for a JPG or PNG image, and this one isn't: check TikTok's diagnostics after its first fetch",
            ],
      };
    },
  },
};
