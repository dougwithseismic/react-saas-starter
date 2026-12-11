import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  adminCategoryListSchema,
  adminCategorySchema,
  adminCourseSaleSchema,
  adminProductListQuerySchema,
  adminProductListSchema,
  adminProductSchema,
  bumpCandidatesQuerySchema,
  bumpCandidatesSchema,
  bundleCandidatesQuerySchema,
  bundleCandidatesSchema,
  bundleOwnedSchema,
  categoryDesignDeletedSchema,
  categoryDesignListSchema,
  categoryInputSchema,
  categoryListQuerySchema,
  categoryListSchema,
  categoryOrderSchema,
  courseSaleInputSchema,
  lockOffersQuerySchema,
  lockOffersSchema,
  productCreateSchema,
  productDesignDeletedSchema,
  productDesignListSchema,
  productInputSchema,
  productListQuerySchema,
  productListSchema,
  productResponseSchema,
  productReviewTarget,
  publicCourseSaleResponseSchema,
  type SiteStore,
  stockAlertCountSchema,
  storeAddress,
  storeOverviewSchema,
  storePagePath,
  storePagePreviewSchema,
  storePageSlugs,
  storeSamplesRemovedSchema,
  storeSettingsSchema,
  storeSettingsUpdateSchema,
} from "@repo/contracts";
import type { Context } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import type { AppEnv } from "../../lib/context.js";
import { privacyOf } from "../../lib/demo-privacy.js";
import {
  errorResponse,
  invalidRequest,
  json,
  signedIn,
} from "../../lib/openapi.js";
import { requestSession } from "../../lib/request-session.js";
import { requireAdmin } from "../../middleware/admin.js";
import type { Auth } from "../auth/auth.js";
import { designRoutes } from "../pages/design-routes.js";
import type { DesignPages } from "../pages/designs.js";
import type { Pages } from "../pages/service.js";
import { reviewsView } from "../reviews/privacy.js";
import type { Reviews } from "../reviews/service.js";
import type { StockAlerts } from "./promos.js";
import type { Store } from "./service.js";

const tags = ["Store"];
const adminErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse("Only admins can open the admin panel"),
};
const productParams = z.object({ productId: z.string().min(1).max(200) });
const categoryParams = z.object({ categoryId: z.string().min(1).max(200) });
const courseParams = z.object({ courseId: z.string().min(1).max(200) });

/**
 * Whether the request comes from someone who may see drafts on the site:
 * an admin. The demo viewer gets the visitors' 404, so no draft's words
 * reach a shared account.
 */
async function seesDrafts(c: Context<AppEnv>, auth: Auth) {
  const session = await requestSession(c, auth);
  return session?.user.role === "admin";
}

/**
 * The pages API's hook (PRD 93): what a store address shows, or null when
 * the address isn't the store's. Throws 404 for a product or category
 * visitors can't see; an admin sees a draft, marked as a preview and kept
 * by no one.
 */
export function storePages(store: Pick<Store, "page" | "designs">, auth: Auth) {
  return async (
    path: string,
    c: Context<AppEnv>,
  ): Promise<{
    slug: string;
    store: SiteStore;
    path: string;
    private: boolean;
  } | null> => {
    const at = storeAddress(path);
    if (!at) return null;
    // A visitor without a cookie can't be an admin: no lookup.
    const admin = c.req.header("cookie") ? await seesDrafts(c, auth) : false;
    const shown = await store.page(at, { admin });
    // Drawn with its own design, its kind's default, or the store's page
    // (PRD 156, part A2): /shop with the category default. Asked once the
    // product or category is known to be there to show.
    const slug = await store.designs[at.kind].pageFor(at.slug);
    return {
      ...shown,
      slug,
      path: storePagePath(shown.store),
      private: !!shown.store.preview,
    };
  };
}

/**
 * The server renderer's hook: an admin opening a product or category that
 * isn't on sale gets the shell, which loads the draft with their cookies.
 */
export function storeOpens(store: Pick<Store, "hidden">, auth: Auth) {
  return async (path: string, c: Context<AppEnv>) => {
    const at = storeAddress(path);
    if (!at || !c.req.header("cookie")) return false;
    if (!(await store.hidden(at))) return false;
    return seesDrafts(c, auth);
  };
}

/** Admin → Store, and the public lists the store's blocks read. */
export function storeRoutes(
  auth: Auth,
  store: Store,
  pages: Pick<Pages, "installTemplate"> & DesignPages,
  {
    stockAlerts,
    reviews,
  }: {
    /**
     * Back in stock (PRD 95, part C): a product's waiting count, and its
     * emails once a save brings it back.
     */
    stockAlerts?: Pick<StockAlerts, "sendFor" | "waiting">;
    /** A previewed product's reviews (PRD 156), for its rating fields. */
    reviews?: Pick<Reviews, "pageReviews">;
  } = {},
) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.use("/admin/store", requireAdmin(auth));
  app.use("/admin/store/*", requireAdmin(auth));
  const actor = (c: { get(key: "session"): AppEnv["Variables"]["session"] }) =>
    c.get("session").user.id;
  const categoryById = async (id: string) => {
    const found = (await store.categories()).find((row) => row.id === id);
    if (!found)
      throw new HTTPException(404, { message: "That category doesn't exist" });
    return found;
  };
  return (
    app
      // --- Public ------------------------------------------------------
      .openapi(
        createRoute({
          method: "get",
          path: "/store/products",
          tags,
          request: { query: productListQuerySchema },
          responses: {
            200: {
              description:
                "A page of active products for a grid: from a category (with the ones under it), tags, a hand-picked list or the whole shop; filtered by option values, price and stock; sorted. Prices are in the store currency's smallest unit. Public.",
              content: json(productListSchema),
            },
            400: errorResponse("The query isn't valid"),
          },
        }),
        async (c) => {
          c.header("Cache-Control", "public, max-age=60");
          return c.json(await store.list(c.req.valid("query")), 200);
        },
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/store/products/{ref}",
          tags,
          request: { params: z.object({ ref: z.string().min(1).max(200) }) },
          responses: {
            200: {
              description:
                "One active product, by id or address, with its variants. Public.",
              content: json(productResponseSchema),
            },
            404: errorResponse("No active product has that id or address"),
          },
        }),
        async (c) => {
          c.header("Cache-Control", "public, max-age=60");
          return c.json(
            await store.publicProduct(c.req.valid("param").ref),
            200,
          );
        },
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/store/products/{ref}/owned",
          tags,
          security: signedIn,
          request: { params: z.object({ ref: z.string().min(1).max(200) }) },
          responses: {
            200: {
              description:
                "What the signed-in buyer already has of an active bundle's items (PRD 93, part D1): courses they can open and downloads they bought. A note for the bundle's page; it changes nothing.",
              content: json(bundleOwnedSchema),
            },
            401: errorResponse("Sign in to continue"),
            404: errorResponse("No active product has that id or address"),
          },
        }),
        async (c) => {
          const session = await requestSession(c, auth);
          if (!session)
            throw new HTTPException(401, { message: "Sign in to continue" });
          c.header("Cache-Control", "private, no-store");
          return c.json(
            await store.owned(c.req.valid("param").ref, session.user.id),
            200,
          );
        },
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/store/offers",
          tags,
          request: { query: lockOffersQuerySchema },
          responses: {
            200: {
              description:
                'What a "Bought a product" paywall offers (PRD 94, part C): each of these products that\'s on sale, in the order asked, with its price, the variant Buy adds (null when the buyer picks options on its page) and how buying works. Public.',
              content: json(lockOffersSchema),
            },
          },
        }),
        async (c) => {
          c.header("Cache-Control", "public, max-age=60");
          return c.json(
            await store.lockOffers(c.req.valid("query").products),
            200,
          );
        },
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/store/courses/{courseId}/sale",
          tags,
          request: { params: courseParams },
          responses: {
            200: {
              description:
                "What a course's page needs to sell it (PRD 99, part C1): its store product's one variant, price and how buying works, or null when the course isn't sold alone (no product, a product that isn't active or priced, or a course that isn't published). Public.",
              content: json(publicCourseSaleResponseSchema),
            },
          },
        }),
        async (c) => {
          c.header("Cache-Control", "public, max-age=60");
          return c.json(
            {
              sale: await store.publicCourseSale(c.req.valid("param").courseId),
            },
            200,
          );
        },
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/store/categories",
          tags,
          request: { query: categoryListQuerySchema },
          responses: {
            200: {
              description:
                "Active categories, top-level or under one, in the admins' order, with how many active products each holds. Public.",
              content: json(categoryListSchema),
            },
          },
        }),
        async (c) => {
          c.header("Cache-Control", "public, max-age=60");
          return c.json(
            await store.categoryCards(c.req.valid("query").parent),
            200,
          );
        },
      )
      // --- Admin: overview and settings ---------------------------------
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/store",
          tags,
          security: signedIn,
          responses: {
            200: {
              description:
                "The store's settings, counts, and whether its Product and Category pages are on the site",
              content: json(storeOverviewSchema),
            },
            ...adminErrors,
          },
        }),
        async (c) => c.json(await store.overview(), 200),
      )
      .openapi(
        createRoute({
          method: "put",
          path: "/admin/store/settings",
          tags,
          security: signedIn,
          request: {
            body: { required: true, content: json(storeSettingsUpdateSchema) },
          },
          responses: {
            200: {
              description:
                "Saved: the store currency every price is in, and whether prices include tax",
              content: json(storeSettingsSchema),
            },
            400: errorResponse("The currency isn't one the store sells in"),
            ...adminErrors,
          },
        }),
        async (c) => c.json(await store.saveSettings(c.req.valid("json")), 200),
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/store/pages",
          tags,
          security: signedIn,
          responses: {
            200: {
              description:
                "Adds the Product and Category pages the site doesn't have, published, from the site template. Ones already there are left alone.",
              content: json(storeOverviewSchema),
            },
            ...adminErrors,
          },
        }),
        async (c) => {
          // Installing the template, limited to the store's two pages.
          const { created: added } = await pages.installTemplate(actor(c), {
            only: Object.values(storePageSlugs),
          });
          c.set("auditDetails", { added });
          return c.json(await store.overview(), 200);
        },
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/store/page-preview",
          tags,
          security: signedIn,
          request: {
            query: z.object({
              kind: z.enum(["product", "category"]),
              slug: z.string().max(200).optional().openapi({
                description:
                  "The product's or category's address (its slug); left out, the newest product on sale, or /shop.",
              }),
            }),
          },
          responses: {
            200: {
              description:
                "What the page editor previews the Product or Category page with (PRD 156): the products with a page (drafts included) or the categories, and the one shown as its page shows it, with its reviews.",
              content: json(storePagePreviewSchema),
            },
            ...adminErrors,
          },
        }),
        async (c) => {
          const { kind, slug } = c.req.valid("query");
          const pageAt = (at: Parameters<typeof store.page>[0]) =>
            store.page(at, { admin: true }).catch(() => null);
          const listed = store.pageItems(kind);
          // The page asked for (no slug: /shop, or the newest product on
          // sale), read alongside the list when it doesn't need it.
          const asked =
            kind === "category"
              ? { kind, slug: slug ?? null }
              : slug
                ? { kind, slug }
                : null;
          const [items, page] = await Promise.all([
            listed,
            asked
              ? pageAt(asked)
              : listed.then((items) => {
                  const first =
                    items.find((item) => item.status === "active") ?? items[0];
                  return first ? pageAt({ kind, slug: first.slug }) : null;
                }),
          ]);
          const privacy = privacyOf(c);
          const product = page?.store.product;
          const target = product && productReviewTarget(product);
          const found =
            target && reviews
              ? await reviews
                  .pageReviews(target.kind, target.id)
                  .catch(() => undefined)
              : undefined;
          const shown = page
            ? {
                ...page.store,
                ...(found ? { reviews: reviewsView(privacy).page(found) } : {}),
              }
            : null;
          if (!privacy.masks) return c.json({ items, shown }, 200);
          // A read-only account designs with the sample product: a real
          // one's words, address and pictures stay hidden, as Admin → Store
          // hides them. Its picks go by id, which finds nothing to show.
          const hidden = shown?.product ?? shown?.category;
          return c.json(
            {
              items: items.map((item) =>
                privacy.shows(item.id)
                  ? item
                  : {
                      ...item,
                      slug: item.id,
                      title: privacy.text(item.title, item.id),
                      image: null,
                    },
              ),
              shown: hidden && !privacy.shows(hidden.id) ? null : shown,
            },
            200,
          );
        },
      )
      .openapi(
        createRoute({
          method: "delete",
          path: "/admin/store/samples",
          tags,
          security: signedIn,
          responses: {
            200: {
              description:
                "Deletes the site template's sample products and categories nobody has edited (PRD 98). Edited ones stay, as the admin's own. Admins only.",
              content: json(storeSamplesRemovedSchema),
            },
            ...adminErrors,
          },
        }),
        async (c) => {
          const result = await store.removeSamples();
          c.set("auditDetails", result);
          return c.json(result, 200);
        },
      )
      // --- Admin: products ----------------------------------------------
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/store/products",
          tags,
          security: signedIn,
          request: { query: adminProductListQuerySchema },
          responses: {
            200: {
              description:
                "Products, last edited first, by status, title, address or SKU, with each status's count. With a category: every product in it, in its order",
              content: json(adminProductListSchema),
            },
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(await store.listProducts(c.req.valid("query")), 200),
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/store/products",
          tags,
          security: signedIn,
          request: {
            body: { required: true, content: json(productCreateSchema) },
          },
          responses: {
            201: {
              description:
                "A new draft product with its title and address, selling as one variant until it has options",
              content: json(adminProductSchema),
            },
            400: errorResponse("The title or address isn't valid"),
            409: errorResponse("Another product uses that address"),
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(await store.createProduct(actor(c), c.req.valid("json")), 201),
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/store/products/{productId}",
          tags,
          security: signedIn,
          request: { params: productParams },
          responses: {
            200: {
              description: "A product, its variants and its categories",
              content: json(adminProductSchema),
            },
            404: errorResponse("No such product"),
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(await store.product(c.req.valid("param").productId), 200),
      )
      // --- Admin: a course sold alone (PRD 99, part C1) -----------------
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/store/courses/{courseId}/sale",
          tags,
          security: signedIn,
          request: { params: courseParams },
          responses: {
            200: {
              description:
                "Whether the course is sold alone in the store: its product's price and status (null before it's first put on sale), the store currency, and whether the course is published",
              content: json(adminCourseSaleSchema),
            },
            404: errorResponse("No such course"),
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(await store.courseSale(c.req.valid("param").courseId), 200),
      )
      .openapi(
        createRoute({
          method: "put",
          path: "/admin/store/courses/{courseId}/sale",
          tags,
          security: signedIn,
          request: {
            params: courseParams,
            body: { required: true, content: json(courseSaleInputSchema) },
          },
          responses: {
            200: {
              description:
                "Puts the course on sale at the price (its store product, of kind course, is made the first time and made active), or takes it off (the product goes back to a draft). The price is the product's alone: Admin → Store edits the same one. On sale needs the course published and a cover image. Admins only.",
              content: json(adminCourseSaleSchema),
            },
            400: errorResponse(
              "The course isn't published, or neither it nor its product has a cover image",
            ),
            404: errorResponse("No such course"),
            ...adminErrors,
          },
        }),
        async (c) => {
          const { courseId } = c.req.valid("param");
          const input = c.req.valid("json");
          const result = await store.sellCourse(actor(c), courseId, input);
          c.set("auditDetails", {
            onSale: input.onSale,
            price: input.price,
            productId: result.sale?.productId ?? null,
          });
          return c.json(result, 200);
        },
      )
      .openapi(
        createRoute({
          method: "put",
          path: "/admin/store/products/{productId}",
          tags,
          security: signedIn,
          request: {
            params: productParams,
            body: { required: true, content: json(productInputSchema) },
          },
          responses: {
            200: {
              description:
                "Saved. Its variants are one per combination of its options' values. A combination sent keeps what was sent (with its stored variant's id when sent without one); one not sent carries over from the stored variants, keeping its id, SKU, prices and stock, so changing the options without sending every variant loses nothing. To rename a value, send the variants with the new value and their ids. Active needs a price for every combination on sale and a cover image. Send baseUpdatedAt (the updatedAt you loaded) to be refused when someone saved since; a category save that adds or takes out this product counts. Joining or leaving a category counts as saving that category.",
              content: json(adminProductSchema),
            },
            400: errorResponse(
              "Something isn't valid, or it can't be active yet: the message says what's missing",
            ),
            404: errorResponse("No such product"),
            409: errorResponse(
              "Another product uses that address, or it changed since baseUpdatedAt (code CONFLICT)",
            ),
            ...adminErrors,
          },
        }),
        async (c) => {
          const { productId } = c.req.valid("param");
          const saved = await store.saveProduct(
            actor(c),
            productId,
            c.req.valid("json"),
          );
          // Back in stock: those waiting hear now, not at the next sweep.
          stockAlerts?.sendFor(productId).catch(() => undefined);
          return c.json(saved, 200);
        },
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/store/products/{productId}/stock-alerts",
          tags,
          security: signedIn,
          request: { params: productParams },
          responses: {
            200: {
              description:
                "How many addresses are waiting for the product to come back in stock (PRD 95, part C): a count, never who. Each gets one email when it can be bought again. Admins only.",
              content: json(stockAlertCountSchema),
            },
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(
            {
              waiting:
                (await stockAlerts?.waiting(c.req.valid("param").productId)) ??
                0,
            },
            200,
          ),
      )
      .openapi(
        createRoute({
          method: "delete",
          path: "/admin/store/products/{productId}",
          tags,
          security: signedIn,
          request: { params: productParams },
          responses: {
            204: { description: "Deleted, with its variants" },
            400: errorResponse(
              "A page's own product (PRD 94, part C), which its buyers own the page through",
            ),
            404: errorResponse("No such product"),
            409: errorResponse(
              "A lock names it, so its buyers get in through it (code PRODUCT_IN_LOCK: the message names the locks), or it's an item in a bundle (CONFLICT)",
            ),
            ...adminErrors,
          },
        }),
        async (c) => {
          await store.deleteProduct(c.req.valid("param").productId);
          return c.body(null, 204);
        },
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/store/bundle-items",
          tags,
          security: signedIn,
          request: { query: bundleCandidatesQuerySchema },
          responses: {
            200: {
              description:
                "What the bundle editor can add (PRD 93, part D1): products that aren't bundles, with their variants, and courses, by title, address or SKU",
              content: json(bundleCandidatesSchema),
            },
            ...adminErrors,
          },
        }),
        async (c) => {
          const { q, exclude } = c.req.valid("query");
          return c.json(await store.bundleCandidates(q, exclude), 200);
        },
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/store/bump-items",
          tags,
          security: signedIn,
          request: { query: bumpCandidatesQuerySchema },
          responses: {
            200: {
              description:
                "What a product can offer as its order bump (PRD 126, part A1): downloads and courses with one variant, by title or address",
              content: json(bumpCandidatesSchema),
            },
            ...adminErrors,
          },
        }),
        async (c) => {
          const { q, exclude } = c.req.valid("query");
          return c.json(await store.bumpCandidates(q, exclude), 200);
        },
      )
      .openapi(
        createRoute({
          method: "delete",
          path: "/admin/store/products/{productId}/suggestion",
          tags,
          security: signedIn,
          request: { params: productParams },
          responses: {
            200: {
              description:
                "Drops the description an agent suggested (PRD 93, part C), leaving the product's own as it is",
              content: json(adminProductSchema),
            },
            404: errorResponse("No such product"),
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(
            await store.dismissSuggestion(c.req.valid("param").productId),
            200,
          ),
      )
      // --- Admin: categories --------------------------------------------
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/store/categories",
          tags,
          security: signedIn,
          responses: {
            200: {
              description:
                "Every category in order, with its products in their hand-made order",
              content: json(adminCategoryListSchema),
            },
            ...adminErrors,
          },
        }),
        async (c) => c.json({ categories: await store.categories() }, 200),
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/store/categories",
          tags,
          security: signedIn,
          request: {
            body: { required: true, content: json(categoryInputSchema) },
          },
          responses: {
            201: {
              description: "A new category, last in the order",
              content: json(adminCategorySchema),
            },
            400: errorResponse(
              "Something isn't valid, or the parent is itself under another category",
            ),
            409: errorResponse("Another category uses that address"),
            ...adminErrors,
          },
        }),
        async (c) => {
          const { id } = await store.saveCategory(null, c.req.valid("json"));
          return c.json(await categoryById(id), 201);
        },
      )
      .openapi(
        createRoute({
          method: "put",
          path: "/admin/store/categories/{categoryId}",
          tags,
          security: signedIn,
          request: {
            params: categoryParams,
            body: { required: true, content: json(categoryInputSchema) },
          },
          responses: {
            200: {
              description:
                "Saved, with its products in the order given. Send baseUpdatedAt (the updatedAt you loaded) to be refused when someone saved since; a product save that adds it to or takes it out of this category counts. Adding or taking out a product counts as saving that product.",
              content: json(adminCategorySchema),
            },
            400: errorResponse(
              "Something isn't valid, or it would nest more than one level",
            ),
            404: errorResponse("No such category"),
            409: errorResponse(
              "Another category uses that address, or it changed since baseUpdatedAt (code CONFLICT)",
            ),
            ...adminErrors,
          },
        }),
        async (c) => {
          const { id } = await store.saveCategory(
            c.req.valid("param").categoryId,
            c.req.valid("json"),
          );
          return c.json(await categoryById(id), 200);
        },
      )
      .openapi(
        createRoute({
          method: "delete",
          path: "/admin/store/categories/{categoryId}",
          tags,
          security: signedIn,
          request: { params: categoryParams },
          responses: {
            204: {
              description:
                "Deleted. Its products stay; the categories under it move to the top level.",
            },
            404: errorResponse("No such category"),
            ...adminErrors,
          },
        }),
        async (c) => {
          await store.deleteCategory(c.req.valid("param").categoryId);
          return c.body(null, 204);
        },
      )
      .openapi(
        createRoute({
          method: "put",
          path: "/admin/store/category-order",
          tags,
          security: signedIn,
          request: {
            body: { required: true, content: json(categoryOrderSchema) },
          },
          responses: {
            200: {
              description:
                "One level in its new order: every top-level category, or every category under one parent, each once",
              content: json(adminCategoryListSchema),
            },
            400: errorResponse(
              "The list leaves one out, mixes levels or names one twice",
            ),
            ...adminErrors,
          },
        }),
        async (c) => {
          await store.reorderCategories(c.req.valid("json").ids);
          return c.json({ categories: await store.categories() }, 200);
        },
      )
      // Product and category designs (PRD 156, part A2): Admin → Store →
      // Designs, and each product's and category's. The demo viewer reads
      // them, with real titles hidden; only an admin changes them.
      .route(
        "/",
        designRoutes({
          source: "product",
          path: "/admin/store/product-designs",
          tags,
          designs: store.designs.product,
          pages,
          listSchema: productDesignListSchema,
          deletedSchema: productDesignDeletedSchema,
          titleOf: storeTitles,
          choice: {
            path: "/admin/store/products/{productId}/design",
            param: "productId",
            choose: store.designs.product.choose,
          },
        }),
      )
      .route(
        "/",
        designRoutes({
          source: "category",
          path: "/admin/store/category-designs",
          tags,
          designs: store.designs.category,
          pages,
          listSchema: categoryDesignListSchema,
          deletedSchema: categoryDesignDeletedSchema,
          titleOf: storeTitles,
          choice: {
            path: "/admin/store/categories/{categoryId}/design",
            param: "categoryId",
            choose: store.designs.category.choose,
          },
        }),
      )
  );
}

/** A product's or category's title as a read-only account reads it. */
function storeTitles(c: Context<AppEnv>) {
  const privacy = privacyOf(c);
  return (row: { id: string; title: string }) =>
    privacy.text(row.title, row.id);
}
