/*
 * The store for agents (PRD 93, part C): list and read products, draft one
 * (or a new description for one, kept beside its own for a person to use),
 * and summarise the orders. Nothing here publishes a product, changes what
 * a visitor reads, or touches an order: no agent can refund, cancel, fulfil
 * or publish. The draft tool is off until an admin turns it on in Admin →
 * Agent tools, and each call is audited as the admin's change would be.
 * Bundles (part D1): create_bundle drafts one (unpublished), and
 * bundle_results reads how they sell; none can publish, refund or grant.
 */
import {
  adminProductListQuerySchema,
  bundleItemInputSchema,
  isListedKind,
  productKinds,
  productPath,
  selfGrantKinds,
  storeLimits,
  storeSlugSchema,
} from "@repo/contracts";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import type { OrderAdmin } from "../store/order-admin.js";
import type { Store } from "../store/service.js";
import { type AgentTool, AgentToolFailure, defineTool } from "./registry.js";

const readOnly = { readOnlyHint: true, destructiveHint: false } as const;
// Drafts only: nothing a visitor sees changes.
const drafts = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
} as const;

const listInputSchema = adminProductListQuerySchema
  .omit({ category: true })
  .extend({
    q: adminProductListQuerySchema.shape.q.describe(
      "Words in the title, address or a SKU",
    ),
  })
  .strict();

const getInputSchema = z
  .object({
    product: z
      .string()
      .min(1)
      .max(200)
      .describe("A product's id or address (its slug)"),
  })
  .strict();

const draftInputSchema = z
  .object({
    productId: z
      .string()
      .min(1)
      .max(200)
      .optional()
      .describe(
        "An existing product's id: the description becomes a suggestion beside its own, for a person to use or dismiss in the product's editor. Leave out to start a new draft product.",
      ),
    title: z
      .string()
      .trim()
      .min(1)
      .max(storeLimits.title)
      .optional()
      .describe("A new product's title (needed without productId)"),
    slug: storeSlugSchema
      .optional()
      .describe(
        "A new product's address, /products/<slug>; made from the title when left out",
      ),
    description: z
      .string()
      .trim()
      .min(1, "Write the description")
      .max(storeLimits.description)
      .describe("The description, in Markdown"),
    kind: z
      .enum(productKinds)
      .exclude(["bundle", ...selfGrantKinds])
      .default("physical")
      .describe("Physical or digital; draft a bundle with create_bundle"),
    price: z
      .number()
      .int()
      .min(0)
      .max(storeLimits.price)
      .nullable()
      .default(null)
      .describe(
        "A new product's price in the smallest unit (pence, cents), or null to leave it for a person",
      ),
    tags: z
      .array(z.string().trim().min(1).max(storeLimits.tag))
      .max(storeLimits.tags)
      .default([]),
  })
  .strict();

const bundleInputSchema = z
  .object({
    title: z.string().trim().min(1).max(storeLimits.title),
    slug: storeSlugSchema
      .optional()
      .describe(
        "The bundle's address, /products/<slug>; made from the title when left out",
      ),
    description: z
      .string()
      .trim()
      .max(storeLimits.description)
      .default("")
      .describe("What the bundle is, in Markdown"),
    price: z
      .number()
      .int()
      .min(0)
      .max(storeLimits.price)
      .nullable()
      .default(null)
      .describe(
        "The bundle's own price in the smallest unit (pence, cents), or null to leave it for a person. What its items cost separately is worked out, never set.",
      ),
    items: z
      .array(bundleItemInputSchema)
      .min(1, "Give the bundle at least one item")
      .max(storeLimits.bundleItems)
      .describe(
        "Its items: a product (productId, and variantId to fix one of its variants, else the buyer picks) or a course (courseId), each with a quantity; or one plan (plan: pro or team) with months for a prepaid term of that many months, or without months to start the plan's subscription at checkout (then nothing to post). Find ids with list_products and get_product. A bundle can't hold another bundle.",
      ),
    upgradeFloor: z
      .number()
      .int()
      .min(0)
      .max(storeLimits.price)
      .nullable()
      .default(null)
      .describe(
        "Turns on its fair upgrade price: a signed-in buyer who owns some of its courses or downloads pays less what they paid for them, never below this floor (smallest unit). Null leaves it off.",
      ),
  })
  .strict();

const bundleResultsInputSchema = z
  .object({
    days: z
      .number()
      .int()
      .min(1)
      .max(365)
      .default(30)
      .describe("How far back to count paid orders"),
    bundle: z
      .string()
      .min(1)
      .max(200)
      .optional()
      .describe("One bundle's id or address; every bundle when left out"),
  })
  .strict();

const summaryInputSchema = z
  .object({
    days: z
      .number()
      .int()
      .min(1)
      .max(365)
      .default(30)
      .describe("How far back to count paid orders and takings"),
  })
  .strict();

/** Turns the service's refusals into the tool's. */
async function asTool<T>(run: () => Promise<T>) {
  try {
    return await run();
  } catch (error) {
    if (error instanceof HTTPException)
      throw new AgentToolFailure(
        error.status === 404 ? "NOT_FOUND" : "INVALID_INPUT",
        error.message,
        error.status === 404 ? 404 : 400,
      );
    throw error;
  }
}

const slugOf = (title: string) =>
  title
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, storeLimits.slug)
    .replace(/-+$/, "");

const editor = (id: string) =>
  `/admin/store/products/${encodeURIComponent(id)}`;

export function storeTools({
  store,
  orders,
}: {
  store?: Pick<
    Store,
    | "listProducts"
    | "product"
    | "draftProduct"
    | "suggestDescription"
    | "bundleResults"
  >;
  orders?: Pick<OrderAdmin, "summary">;
}): AgentTool[] {
  const catalogue = () => {
    if (!store)
      throw new AgentToolFailure(
        "TOOL_ERROR",
        "The store isn't available here",
        503,
      );
    return store;
  };
  /** A product by id or slug, as the admin's editor holds it. */
  async function find(ref: string) {
    const service = catalogue();
    const byId = await service.product(ref).catch(() => null);
    if (byId) return byId;
    const { items } = await service.listProducts({ q: ref, page: 1 });
    const match = items.find((row) => row.slug === ref);
    if (!match)
      throw new AgentToolFailure(
        "NOT_FOUND",
        "No product has that id or address",
        404,
      );
    return service.product(match.id);
  }
  return [
    defineTool({
      name: "list_products",
      title: "List products",
      description:
        "The store's products, most recently changed first, 25 a page: id, title, address, status (draft, active or archived), kind, price range in the smallest unit, stock and what stops a draft going on sale. Filter by words or status.",
      audience: "admin",
      input: listInputSchema,
      annotations: readOnly,
      demo: "content",
      async handler(input) {
        const list = await catalogue().listProducts(input);
        return {
          ...list,
          items: list.items.map((row) => ({
            ...row,
            // A page's own product (PRD 94, part C) has no shop page.
            path: isListedKind(row.kind) ? productPath(row.slug) : null,
            admin: editor(row.id),
          })),
        };
      },
    }),
    defineTool({
      name: "get_product",
      title: "Get a product",
      description:
        "One product by id or slug: its words, price, options and variants (SKU, price, stock), tags, categories, status, whether it has a file to download, and any description waiting as a suggestion.",
      audience: "admin",
      input: getInputSchema,
      annotations: readOnly,
      demo: "content",
      async handler(input) {
        const product = await find(input.product);
        return {
          ...product,
          download: product.download ? "set" : "none",
          path: isListedKind(product.kind) ? productPath(product.slug) : null,
          admin: editor(product.id),
        };
      },
    }),
    defineTool({
      name: "draft_product",
      title: "Draft a product",
      description:
        "Without productId: starts a new draft product with a title, description, kind, price and tags. It stays a draft, off the shop, until a person adds images and publishes it in Admin → Store. With productId: keeps the description as a suggestion beside the product's own, which a person uses or dismisses in its editor; what visitors read doesn't change. Can't publish, price an existing product, or touch orders.",
      audience: "admin",
      input: draftInputSchema,
      annotations: drafts,
      async handler(input, { session, auditAlso }) {
        return asTool(async () => {
          if (input.productId) {
            const product = await catalogue().suggestDescription(
              input.productId,
              input.description,
            );
            auditAlso({
              action: "store.product_suggested",
              targetType: "product",
              targetId: product.id,
              targetLabel: product.title,
              details: { characters: input.description.length },
            });
            return {
              id: product.id,
              title: product.title,
              suggested: true,
              note: "Kept as a suggestion: a person uses or dismisses it in the product's editor.",
              admin: editor(product.id),
            };
          }
          if (!input.title)
            throw new AgentToolFailure(
              "INVALID_INPUT",
              "Give a new product a title, or a productId to suggest a description for",
              400,
            );
          const slug = input.slug ?? slugOf(input.title);
          if (!slug)
            throw new AgentToolFailure(
              "INVALID_INPUT",
              "Give the product an address (slug) in letters and numbers",
              400,
            );
          const product = await catalogue().draftProduct(session.user.id, {
            title: input.title,
            slug,
            description: input.description,
            kind: input.kind,
            price: input.price,
            tags: input.tags,
          });
          auditAlso({
            action: "store.product_created",
            targetType: "product",
            targetId: product.id,
            targetLabel: product.title,
            details: { slug: product.slug, draft: true },
          });
          return {
            id: product.id,
            title: product.title,
            path: productPath(product.slug),
            status: product.status,
            note: "A draft: a person adds images and publishes it in Admin → Store.",
            admin: editor(product.id),
          };
        });
      },
    }),
    defineTool({
      name: "create_bundle",
      title: "Draft a bundle",
      description:
        "Starts a new draft bundle: a product sold at its own price that gives several products (or a fixed variant of one), downloads, courses and a plan together: months of the plan, or its subscription started at checkout. It stays a draft, off the shop, until a person adds images and publishes it in Admin → Store. Returns what its items cost bought separately now. Can't publish, refund or grant anything.",
      audience: "admin",
      input: bundleInputSchema,
      annotations: drafts,
      async handler(input, { session, auditAlso }) {
        return asTool(async () => {
          const slug = input.slug ?? slugOf(input.title);
          if (!slug)
            throw new AgentToolFailure(
              "INVALID_INPUT",
              "Give the bundle an address (slug) in letters and numbers",
              400,
            );
          const product = await catalogue().draftProduct(session.user.id, {
            title: input.title,
            slug,
            description: input.description,
            kind: "bundle",
            price: input.price,
            tags: [],
            bundleItems: input.items,
            upgradeFloor: input.upgradeFloor,
          });
          auditAlso({
            action: "store.product_created",
            targetType: "product",
            targetId: product.id,
            targetLabel: product.title,
            details: {
              slug: product.slug,
              draft: true,
              bundle: product.bundle?.items.length ?? 0,
            },
          });
          return {
            id: product.id,
            title: product.title,
            path: productPath(product.slug),
            status: product.status,
            price: product.price,
            items: product.bundle?.items.map((item) => ({
              kind: item.kind,
              title: item.title,
              variantTitle: item.variantTitle,
              quantity: item.quantity,
              buyerPicks: item.choice,
              ...(item.plan
                ? { plan: item.plan, months: item.months ?? null }
                : {}),
            })),
            upgradeFloor: product.upgradeFloor ?? null,
            separately: product.bundle?.separately ?? 0,
            note: "A draft: a person adds images and publishes it in Admin → Store.",
            admin: editor(product.id),
          };
        });
      },
    }),
    defineTool({
      name: "bundle_results",
      title: "Bundle results",
      description:
        "How the store's bundles sell over the last N days: each bundle's status, price, fair upgrade floor, plan (months of it, or the subscription it starts), what its items cost separately, paid orders, units, what its lines took (by currency, in the smallest unit, less orders refunded in full or cancelled; a bundle that starts a subscription counts its own price, not the plan's first period) and orders taken back; and the share of paid orders with a bundle. Reads only.",
      audience: "admin",
      input: bundleResultsInputSchema,
      annotations: readOnly,
      async handler(input) {
        const bundleId = input.bundle
          ? (await find(input.bundle)).id
          : undefined;
        return catalogue().bundleResults({ days: input.days, bundleId });
      },
    }),
    defineTool({
      name: "orders_summary",
      title: "Summarise the orders",
      description:
        "How the store's orders stand: orders paid and takings less refunds over the last N days (by currency, in the smallest unit), how many are waiting to be fulfilled (and how many of those oversold), bank payments still processing, and the ten latest orders by number, without who bought them. Reads only: no agent can refund, cancel or fulfil.",
      audience: "admin",
      input: summaryInputSchema,
      annotations: readOnly,
      async handler(input) {
        if (!orders)
          throw new AgentToolFailure(
            "TOOL_ERROR",
            "The store's orders aren't available here",
            503,
          );
        return orders.summary(input.days);
      },
    }),
  ];
}
