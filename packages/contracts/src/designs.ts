/*
 * Designs (PRD 155, part C; PRD 156, parts A2 and C2): the pages a site
 * draws the pages its own data makes with. Each source (an event, a
 * product, a category, a course) has several designs and each of its
 * items picks one. A design is a system page like the source's first page
 * (the Event page, the Product page, the Category page, the Course page),
 * edited in the page editor, with no address of its own: the first is at
 * the source's base slug and the others under it (`events/event/<name>`,
 * `store/product/<name>`, `courses/course/<name>`). An item
 * with no design of its own follows the source's default, whichever that
 * is later; one whose design is gone or a draft does too.
 */
import { z } from "zod";
import { slugFrom } from "./answers.js";
import { coursePageSlugs, courseStatusSchema } from "./courses.js";
import type { DataSourceId } from "./data-fields.js";
import { eventPageSlugs } from "./events.js";
import { inFolder, type PageContent, pageLimits } from "./pages.js";
import { productStatuses, storePageSlugs } from "./store.js";

/**
 * The sources with designs: each is a source of fields (PRD 156, part A1),
 * but not every source has designs (a post has one page, an author none).
 */
export const designSourceIds = [
  "event",
  "product",
  "category",
  "course",
] as const satisfies readonly DataSourceId[];
export type DesignSourceId = (typeof designSourceIds)[number];

/**
 * Each source's designs: its first design's slug (the others are at
 * `<base>/<name>`), that page's name, what its items are called, and the
 * part of the admin its Designs tab is in.
 */
export const designSources = {
  event: {
    base: eventPageSlugs.event,
    page: "Event page",
    one: "event",
    a: "an event",
    many: "events",
    area: "Events",
    addresses: "/events/…",
  },
  product: {
    base: storePageSlugs.product,
    page: "Product page",
    one: "product",
    a: "a product",
    many: "products",
    area: "Store",
    addresses: "/products/…",
  },
  category: {
    base: storePageSlugs.category,
    page: "Category page",
    one: "category",
    a: "a category",
    many: "categories",
    area: "Store",
    addresses: "/shop/…",
  },
  course: {
    base: coursePageSlugs.course,
    page: "Course page",
    one: "course",
    a: "a course",
    many: "courses",
    area: "Courses",
    addresses: "/courses/…",
  },
} as const satisfies Record<
  DesignSourceId,
  {
    base: string;
    page: string;
    one: string;
    /** "an event", "a product". */
    a: string;
    many: string;
    area: string;
    addresses: string;
  }
>;

/** Which source's design a page is, if it's one: its base or under it. */
export const designSourceOf = (slug: string): DesignSourceId | undefined =>
  designSourceIds.find((source) => inFolder(slug, designSources[source].base));

/** A new design's slug: its source's base and its name, one not taken. */
export function designSlugFor(
  source: DesignSourceId,
  title: string,
  taken: ReadonlySet<string>,
) {
  const { base } = designSources[source];
  const name = slugFrom(title, 60) || "design";
  let slug = `${base}/${name}`;
  for (let n = 2; taken.has(slug); n++) slug = `${base}/${name}-${n}`;
  return slug;
}

/**
 * A starting design: what a new design can start as instead of a copy of
 * the default (an event's workshop or conference, PRD 155 part B). The
 * Designs tab offers each one in New design.
 */
export type DesignStarter = {
  /** Kept in the address of nothing: only the API's `starter`. */
  id: string;
  name: string;
  description: string;
  content: PageContent;
};

/* Admin ------------------------------------------------------------------ */

const designTitle = z
  .string()
  .trim()
  .min(1, "Enter a name")
  .max(pageLimits.title);

export const designStarterSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
});

/**
 * A source's Designs tab: every design, the default first, each with the
 * items that chose it under the source's own key (`events`, `products`);
 * how many items follow the default; what New design can start as.
 */
/** How many of the items that chose a design its list names. */
export const designSample = 20;

export function designListSchemaFor<
  Key extends string,
  User extends z.ZodTypeAny,
>(key: Key, user: User) {
  const design = z.object({
    /** The design's page. */
    id: z.string(),
    slug: z.string(),
    title: z.string(),
    /** Live: a draft design's items show the default instead. */
    published: z.boolean(),
    updatedAt: z.string(),
    /** The one every item without a design of its own follows. */
    isDefault: z.boolean(),
    /** How many items chose it. */
    uses: z.number().int(),
    /** The first of them (`designSample`), in the source's order. */
    ...({ [key]: z.array(user) } as { [K in Key]: z.ZodArray<User> }),
  });
  return {
    design,
    list: z.object({
      /** The default first, then by name. */
      designs: z.array(design),
      /** Items with no design of their own, which follow the default. */
      following: z.number().int(),
      /** What New design can start as besides the default. */
      starters: z.array(designStarterSchema),
    }),
    /** What deleting a design did: the items it moved to the default. */
    deleted: z.object({ moved: z.array(user) }),
  };
}

/** A new design: a copy of the default, or a starting design. */
export const designCreateSchema = z.object({
  title: designTitle,
  starter: z.string().max(100).optional(),
});
export type DesignCreate = z.infer<typeof designCreateSchema>;

export const designRenameSchema = z.object({ title: designTitle });

/** An item's design, or null for the default. */
export const designChoiceSchema = z.object({
  designId: z.string().min(1).max(100).nullable(),
});

/** An item's design as chosen (an event's says how many dates took it). */
export const designChosenSchema = z.object({
  designId: z.string().nullable(),
});
export type DesignChosen = z.infer<typeof designChosenSchema>;

/** A design made (New design or Duplicate), for opening it in the editor. */
export const designMadeSchema = z.object({
  id: z.string(),
  slug: z.string(),
  title: z.string(),
});
export type DesignMade = z.infer<typeof designMadeSchema>;

/* The store's (PRD 156, part A2) ---------------------------------------- */

/** A product or category an admin chose a design for, as Designs names it. */
export const storeDesignUserSchema = z.object({
  id: z.string(),
  title: z.string(),
  /** A product's draft, active or archived; a category's draft or active. */
  status: z.enum(productStatuses),
});
export type StoreDesignUser = z.infer<typeof storeDesignUserSchema>;

const productDesigns = designListSchemaFor("products", storeDesignUserSchema);
export const productDesignSchema = productDesigns.design;
export type ProductDesign = z.infer<typeof productDesignSchema>;
export const productDesignListSchema = productDesigns.list;
export type ProductDesignList = z.infer<typeof productDesignListSchema>;
export const productDesignDeletedSchema = productDesigns.deleted;

const categoryDesigns = designListSchemaFor(
  "categories",
  storeDesignUserSchema,
);
export const categoryDesignSchema = categoryDesigns.design;
export type CategoryDesign = z.infer<typeof categoryDesignSchema>;
export const categoryDesignListSchema = categoryDesigns.list;
export type CategoryDesignList = z.infer<typeof categoryDesignListSchema>;
export const categoryDesignDeletedSchema = categoryDesigns.deleted;

/* Courses' (PRD 156, part C2) ------------------------------------------- */

/** A course an admin chose a design for, as Designs names it. */
export const courseDesignUserSchema = z.object({
  id: z.string(),
  title: z.string(),
  status: courseStatusSchema,
});
export type CourseDesignUser = z.infer<typeof courseDesignUserSchema>;

const courseDesigns = designListSchemaFor("courses", courseDesignUserSchema);
export const courseDesignSchema = courseDesigns.design;
export type CourseDesign = z.infer<typeof courseDesignSchema>;
export const courseDesignListSchema = courseDesigns.list;
export type CourseDesignList = z.infer<typeof courseDesignListSchema>;
export const courseDesignDeletedSchema = courseDesigns.deleted;
