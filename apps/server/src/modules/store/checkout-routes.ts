import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  cartAddSchema,
  cartBumpToggleSchema,
  cartChangeSchema,
  cartCodeSchema,
  cartInstalmentsInputSchema,
  cartLimits,
  cartNoteSchema,
  cartQuantitySchema,
  cartSchema,
  checkoutInfoSchema,
  checkoutSessionSchema,
  checkoutStartSchema,
  consentCookie,
  discountActiveSchema,
  discountInputSchema,
  discountListSchema,
  discountSchema,
  eventProperties,
  opensAdmin,
  publicOrderSchema,
} from "@repo/contracts";
import type { Context } from "hono";
import {
  deleteCookie,
  getCookie,
  getSignedCookie,
  setSignedCookie,
} from "hono/cookie";
import { z } from "zod";
import { CLIENT_IP_HEADER } from "../../lib/client-ip.js";
import type { AppEnv } from "../../lib/context.js";
import {
  errorResponse,
  invalidRequest,
  json,
  signedIn,
} from "../../lib/openapi.js";
import { requestSession } from "../../lib/request-session.js";
import { requireAdmin } from "../../middleware/admin.js";
import { readReferral } from "../affiliates/referrals.js";
import type { EventStore } from "../analytics/store.js";
import type { Auth } from "../auth/auth.js";
import { type CountryHeader, visitorCountry } from "../experiments/country.js";
import { isBot, visitorId } from "../experiments/visitor.js";
import type { CartOwner, CartService } from "./cart.js";
import type { Checkout } from "./checkout.js";

const tags = ["Store"];
/** The signed cookie naming a visitor's cart. */
export const cartCookie = "store_cart";
const variantParams = z.object({ variantId: z.string().min(1).max(100) });
const noStore = "private, no-store";

export type CheckoutRouteOptions = {
  secret: string;
  secure: boolean;
  countryHeader?: CountryHeader;
  events?: Pick<EventStore, "enqueue">;
};

/** The cart's owner: its signed cookie, and who's signed in. */
export async function cartOwnerOf(
  c: Context<AppEnv>,
  auth: Auth,
  secret: string,
): Promise<CartOwner & { email: string | null }> {
  const [signed, session] = await Promise.all([
    getSignedCookie(c, secret, cartCookie),
    requestSession(c, auth),
  ]);
  return {
    cartId: typeof signed === "string" && signed ? signed : null,
    userId: session?.user.id ?? null,
    email: session?.user.email ?? null,
  };
}

/** Keeps the cookie in step with the cart it names. */
export async function rememberCart(
  c: Context<AppEnv>,
  found: { forget: boolean; created?: boolean; cart?: { id: string } | null },
  options: Pick<CheckoutRouteOptions, "secret" | "secure">,
) {
  c.header("Cache-Control", noStore);
  if (found.created && found.cart)
    await setSignedCookie(c, cartCookie, found.cart.id, options.secret, {
      httpOnly: true,
      sameSite: "Lax",
      secure: options.secure,
      path: "/",
      maxAge: cartLimits.days * 24 * 60 * 60,
    });
  else if (found.forget) deleteCookie(c, cartCookie, { path: "/" });
}

/** The store's cart and checkout, public; and Admin → Store → Discounts. */
export function checkoutRoutes(
  auth: Auth,
  cart: CartService,
  checkout: Checkout,
  options: CheckoutRouteOptions,
) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.use("/admin/store/discounts", requireAdmin(auth));
  app.use("/admin/store/discounts/*", requireAdmin(auth));

  const ownerOf = (c: Context<AppEnv>) => cartOwnerOf(c, auth, options.secret);
  const remember = (
    c: Context<AppEnv>,
    found: { forget: boolean; created?: boolean; cart?: { id: string } | null },
  ) => rememberCart(c, found, options);
  /** A store event from this visitor, unless the cookie banner says no. */
  function track(
    c: Context<AppEnv>,
    owner: CartOwner,
    name: string,
    properties: Record<string, unknown>,
  ) {
    if (c.get("untracked")) return;
    void options.events?.enqueue([
      {
        name,
        source: "server",
        visitorId: visitorId(c.req.header("cookie")),
        userId: owner.userId,
        sessionId: null,
        path: null,
        referrer: null,
        properties: eventProperties(name, properties),
        occurredAt: new Date(),
      },
    ]);
  }

  return (
    app
      .openapi(
        createRoute({
          method: "get",
          path: "/store/cart",
          tags,
          responses: {
            200: {
              description:
                "The visitor's cart (by its signed cookie) or the signed-in person's, priced now, with what changed since each item was added. A visitor's cart joins the account's once they sign in. Never cached.",
              content: json(cartSchema),
            },
          },
        }),
        async (c) => {
          const found = await cart.get(await ownerOf(c));
          await remember(c, found);
          return c.json(found.value, 200);
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/store/cart/items",
          tags,
          request: { body: { required: true, content: json(cartAddSchema) } },
          responses: {
            200: {
              description:
                "Added, up to what's left in stock and 99 of one item; `notice` says when fewer went in than asked for. The price is the store's, never the browser's.",
              content: json(cartChangeSchema),
            },
            409: errorResponse("Sold out, not for sale, or the cart is full"),
          },
        }),
        async (c) => {
          const owner = await ownerOf(c);
          const { variantId, quantity, choices } = c.req.valid("json");
          const added = await cart.add(owner, variantId, quantity, choices);
          await remember(c, added);
          if (added.added.quantity > 0)
            track(c, owner, "store.added_to_cart", {
              product: added.added.product.id,
              variant: variantId,
              quantity: added.added.quantity,
              amount: added.added.price * added.added.quantity,
              currency: added.change.cart.currency,
            });
          return c.json(added.change, 200);
        },
      )
      .openapi(
        createRoute({
          method: "patch",
          path: "/store/cart/items/{variantId}",
          tags,
          request: {
            params: variantParams,
            body: { required: true, content: json(cartQuantitySchema) },
          },
          responses: {
            200: {
              description:
                "The line's new quantity, up to what's left (0 takes it out), and a bundle line's picks when sent",
              content: json(cartChangeSchema),
            },
            404: errorResponse("It isn't in the cart"),
          },
        }),
        async (c) => {
          const body = c.req.valid("json");
          const changed = await cart.set(
            await ownerOf(c),
            c.req.valid("param").variantId,
            body.quantity,
            body.choices,
          );
          await remember(c, changed);
          return c.json(changed.change, 200);
        },
      )
      .openapi(
        createRoute({
          method: "delete",
          path: "/store/cart/items/{variantId}",
          tags,
          request: { params: variantParams },
          responses: {
            200: { description: "Taken out", content: json(cartChangeSchema) },
            404: errorResponse("It isn't in the cart"),
          },
        }),
        async (c) => {
          const changed = await cart.set(
            await ownerOf(c),
            c.req.valid("param").variantId,
            0,
          );
          await remember(c, changed);
          return c.json(changed.change, 200);
        },
      )
      .openapi(
        createRoute({
          method: "put",
          path: "/store/cart/note",
          tags,
          request: { body: { required: true, content: json(cartNoteSchema) } },
          responses: {
            200: { description: "The note saved", content: json(cartSchema) },
          },
        }),
        async (c) => {
          const saved = await cart.note(
            await ownerOf(c),
            c.req.valid("json").note,
          );
          await remember(c, saved);
          return c.json(saved.value, 200);
        },
      )
      .openapi(
        createRoute({
          method: "put",
          path: "/store/cart/bump",
          tags,
          request: {
            body: { required: true, content: json(cartBumpToggleSchema) },
          },
          responses: {
            200: {
              description:
                "Checkout's order bump ticked (its line goes in, one at the bump price) or unticked (it comes out)",
              content: json(cartSchema),
            },
            404: errorResponse("There's no cart"),
            409: errorResponse(
              "The cart offers no bump now, or holds as many items as it can",
            ),
          },
        }),
        async (c) => {
          const changed = await cart.bump(
            await ownerOf(c),
            c.req.valid("json").added,
          );
          await remember(c, changed);
          return c.json(changed.value, 200);
        },
      )
      .openapi(
        createRoute({
          method: "put",
          path: "/store/cart/instalments",
          tags,
          request: {
            body: {
              required: true,
              content: json(cartInstalmentsInputSchema),
            },
          },
          responses: {
            200: {
              description:
                "Pays for the cart in instalments, or not (PRD 126): checkout uses its product's payment plan",
              content: json(cartSchema),
            },
            409: errorResponse(
              "The cart isn't one product with a payment plan, once",
            ),
          },
        }),
        async (c) => {
          const saved = await cart.instalments(
            await ownerOf(c),
            c.req.valid("json").chosen,
          );
          await remember(c, saved);
          return c.json(saved.value, 200);
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/store/cart/fix",
          tags,
          responses: {
            200: {
              description:
                "Takes out what can't be bought, cuts lines to what's left and accepts changed prices",
              content: json(cartSchema),
            },
          },
        }),
        async (c) => {
          const fixed = await cart.fix(await ownerOf(c));
          await remember(c, fixed);
          return c.json(fixed.value, 200);
        },
      )
      .openapi(
        createRoute({
          method: "put",
          path: "/store/cart/discount",
          tags,
          request: { body: { required: true, content: json(cartCodeSchema) } },
          responses: {
            200: {
              description:
                "The code applies and is kept in the cart. Checkout hands Stripe this code only.",
              content: json(cartSchema),
            },
            400: errorResponse(
              "Why the code doesn't apply: unknown, ended, used up, under its minimum, or the shop takes no codes",
            ),
          },
        }),
        async (c) => {
          const applied = await cart.applyCode(
            await ownerOf(c),
            c.req.valid("json").code,
          );
          await remember(c, applied);
          return c.json(applied.value, 200);
        },
      )
      .openapi(
        createRoute({
          method: "delete",
          path: "/store/cart/discount",
          tags,
          responses: {
            200: {
              description: "The code taken out of the cart",
              content: json(cartSchema),
            },
          },
        }),
        async (c) => {
          const removed = await cart.removeCode(await ownerOf(c));
          await remember(c, removed);
          return c.json(removed.value, 200);
        },
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/store/checkout",
          tags,
          responses: {
            200: {
              description:
                "Whether checkout is on, Stripe's publishable key, where the store ships and the visitor's country when it ships there. While it's off: whether the store shows its checkout preview, and, for an admin only, the server settings Stripe still needs. Public.",
              content: json(checkoutInfoSchema),
            },
          },
        }),
        async (c) => {
          c.header("Cache-Control", noStore);
          const [country, session] = await Promise.all([
            visitorCountry(c.req.raw.headers, options.countryHeader),
            requestSession(c, auth),
          ]);
          // The settings' names are for whoever can set them, never a
          // visitor or the read-only demo account.
          const admin = session?.user.role === "admin";
          return c.json(await checkout.info(country, { admin }), 200);
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/store/checkout",
          tags,
          request: {
            body: { required: true, content: json(checkoutStartSchema) },
          },
          responses: {
            200: {
              description:
                "A Stripe Checkout Session for the cart, for Stripe's embedded form, with its stock held for 30 minutes in a pending order. Only Stripe's webhook marks the order paid.",
              content: json(checkoutSessionSchema),
            },
            400: errorResponse("No country, or one the store doesn't ship to"),
            401: errorResponse(
              "A bundle in the cart grants a course or a plan: sign in to check out",
            ),
            409: errorResponse(
              "The cart is empty, or it changed (code CART_CHANGED): reload it. Or its plan can't be bought (part D2): no workspace to bill (NO_WORKSPACE), one with a subscription already (ALREADY_SUBSCRIBED), more than one plan, things to post with a subscription, or a plan priced in another currency",
            ),
            502: errorResponse("Stripe didn't answer"),
            503: errorResponse("Checkout is off: Stripe's keys aren't set"),
          },
        }),
        async (c) => {
          c.header("Cache-Control", noStore);
          const owner = await ownerOf(c);
          const input = c.req.valid("json");
          const cookie = c.req.header("cookie");
          // The platforms' cookies and Purchase need a yes the opt-in banner
          // asked for (PRD 103); the banner off or on notice never gives one.
          const tracked = c.get("marketing") === true;
          const session = cookie ? await requestSession(c, auth) : null;
          const staff =
            opensAdmin(session?.user.role) ||
            Boolean(session?.session.impersonatedBy);
          const started = await checkout.start(owner, input, {
            visitorId: visitorId(cookie),
            userId: owner.userId,
            email: owner.email,
            attribution: {
              fbp: (tracked && getCookie(c, "_fbp")) || null,
              fbc: (tracked && getCookie(c, "_fbc")) || null,
              epik: (tracked && getCookie(c, "_epik")?.slice(0, 500)) || null,
              ttclid:
                (tracked && getCookie(c, "_ttclid")?.slice(0, 500)) || null,
              ip: c.req.header(CLIENT_IP_HEADER) ?? null,
              userAgent: c.req.header("user-agent")?.slice(0, 500) ?? null,
              pageUrl: input.pageUrl ?? null,
              consent: getCookie(c, consentCookie) ?? null,
              // Whether the platforms' Purchase may go (PRD 103): the
              // banner's yes, and not a bot or the site's own staff.
              tracked: tracked && !isBot(c.req.header("user-agent")) && !staff,
              // The paywall whose Buy sent them (PRD 94, part C): first-
              // party, like its subscriptions, whatever the banner said.
              ...(input.paywall ? { paywall: input.paywall } : {}),
            },
            // The affiliate link it came through (PRD 99, part C1): a
            // first-party cookie the affiliate program set, kept whatever
            // the banner said, as sign-ups keep it.
            referral: readReferral(cookie),
            // Where a bundle's plan goes first (part D2).
            activeOrganizationId:
              (
                session?.session as
                  | { activeOrganizationId?: string | null }
                  | undefined
              )?.activeOrganizationId ?? null,
          });
          track(c, owner, "store.checkout_started", {
            order: started.orderId,
            amount: started.cart.subtotal,
            currency: started.cart.currency,
            items: started.cart.count,
          });
          return c.json(started, 200);
        },
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/store/orders/session/{sessionId}",
          tags,
          request: {
            params: z.object({ sessionId: z.string().min(1).max(300) }),
          },
          responses: {
            200: {
              description:
                "The order a Stripe checkout session paid for, for the completion page: pending until Stripe's webhook says it's paid. The session id, from Stripe's redirect, is what lets you see it.",
              content: json(publicOrderSchema),
            },
            404: errorResponse("No order has that session"),
          },
        }),
        async (c) => {
          c.header("Cache-Control", noStore);
          c.header("Referrer-Policy", "no-referrer");
          return c.json(
            await checkout.bySession(c.req.valid("param").sessionId),
            200,
          );
        },
      )
      // --- Admin → Store → Discounts -----------------------------------
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/store/discounts",
          tags,
          security: signedIn,
          responses: {
            200: {
              description:
                "Discount codes, newest first, with how many paid orders used each",
              content: json(discountListSchema),
            },
            401: errorResponse("Sign in to continue"),
            403: errorResponse("Only admins can open the admin panel"),
          },
        }),
        async (c) => c.json(await checkout.discounts(), 200),
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/store/discounts",
          tags,
          security: signedIn,
          request: {
            body: { required: true, content: json(discountInputSchema) },
          },
          responses: {
            201: {
              description:
                "A code made in Stripe as a bare coupon (no promotion code, so only the store's cart takes it), off the items, once per order",
              content: json(discountSchema),
            },
            400: errorResponse("Something isn't valid, or Stripe refused it"),
            401: errorResponse("Sign in to continue"),
            403: errorResponse("Only admins can open the admin panel"),
            409: errorResponse("Another discount uses that code"),
            503: errorResponse("Stripe's keys aren't set"),
          },
        }),
        async (c) =>
          c.json(
            await checkout.createDiscount(
              c.get("session").user.id,
              c.req.valid("json"),
            ),
            201,
          ),
      )
      .openapi(
        createRoute({
          method: "patch",
          path: "/admin/store/discounts/{discountId}",
          tags,
          security: signedIn,
          request: {
            params: z.object({ discountId: z.string().min(1).max(100) }),
            body: { required: true, content: json(discountActiveSchema) },
          },
          responses: {
            200: {
              description: "Switched on or off, in Stripe too",
              content: json(discountSchema),
            },
            401: errorResponse("Sign in to continue"),
            403: errorResponse("Only admins can open the admin panel"),
            404: errorResponse("No such discount"),
            503: errorResponse("Stripe's keys aren't set"),
          },
        }),
        async (c) =>
          c.json(
            await checkout.setDiscountActive(
              c.req.valid("param").discountId,
              c.req.valid("json").active,
            ),
            200,
          ),
      )
  );
}
