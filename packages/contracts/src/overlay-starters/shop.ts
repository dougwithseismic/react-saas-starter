/*
 * The store (PRD 95, part C): starters that read the store as it is. Free
 * delivery says the amount the visitor's zone ships free over, back in
 * stock asks for an email on a sold-out product, the cart reminder greets a
 * returning visitor with something in their cart, and the first-order
 * discount shows a real code from Store → Discounts to visitors who haven't
 * ordered.
 */
import type { FormDestinationConfigInput } from "../form-destinations.js";
import type { OverlayCondition } from "../overlay-rules.js";
import type { OverlaySettings } from "../overlays.js";
import type { BlockSpec } from "../site-template/build.js";
import { button } from "../site-template/presets/kit.js";
import { shopPath } from "../store.js";
import { cartPath, checkoutPath } from "../store-checkout.js";
import {
  type DiscountCodeProps,
  discountCodeBlockName,
  discountCodeDefaults,
  type FreeDeliveryProps,
  freeDeliveryBlockName,
  freeDeliveryDefaults,
} from "../store-promos.js";
import {
  actions,
  bar,
  body,
  card,
  dark,
  email,
  form,
  formBlock,
  heading,
  returning,
  type Starters,
  tag,
} from "./kit.js";

/* Rules ------------------------------------------------------------- */

const inCart: OverlayCondition = { type: "cart", min: 1, not: false };
const neverOrdered: OverlayCondition = { type: "ordered", not: true };
const soldOut: OverlayCondition = { type: "soldOut", not: false };
const shipsFree: OverlayCondition = { type: "freeDelivery", not: false };

/** Not on the cart or at checkout, where they're already buying. */
const notWhileBuying = {
  pages: {
    show: "all" as const,
    include: [],
    exclude: [cartPath, `${checkoutPath}/*`],
  },
} satisfies Partial<OverlaySettings>;

/* Layers ------------------------------------------------------------ */

export const freeDelivery = (
  props: Partial<FreeDeliveryProps> = {},
): BlockSpec => ({
  block: freeDeliveryBlockName,
  name: "Free delivery",
  props: { ...freeDeliveryDefaults, ...props },
});
export const discountCode = (
  props: Partial<DiscountCodeProps> = {},
): BlockSpec => ({
  block: discountCodeBlockName,
  name: "Discount code",
  props: { ...discountCodeDefaults, ...props },
});

/** Saves the address against the product the form was sent from. */
const toStockAlert: FormDestinationConfigInput = { kind: "stock" };

export const shopStarters = {
  "free-delivery": {
    name: "Free delivery bar",
    description:
      "The amount that ships free where the visitor is, from your shipping zones, and how far their cart has to go. Only where a rate ships free, until they close it.",
    goal: "shop",
    kind: "banner",
    fit: ["any", "store"],
    look: dark,
    settings: (base) => ({
      position: "top",
      banner: { scroll: "stays", push: false },
      ...notWhileBuying,
      audience: { match: "all", conditions: [shipsFree] },
      triggers: { ...base.triggers, delay: 1 },
      // A bar to keep: back on each visit until they close it.
      frequency: { ...base.frequency, cap: "session", closes: 1 },
    }),
    content: () => [bar("Free delivery", [freeDelivery()])],
  },
  "cart-reminder": {
    name: "Cart reminder",
    description:
      "A small card for returning visitors with something in their cart, with a link back to it. Not on the cart or at checkout. Once a visit.",
    goal: "shop",
    kind: "corner",
    fit: ["any", "store"],
    settings: (base) => ({
      width: 360,
      ...notWhileBuying,
      audience: { match: "all", conditions: [returning, inCart] },
      triggers: { ...base.triggers, delay: 4 },
      frequency: { ...base.frequency, cap: "session" },
    }),
    content: () => [
      card(
        "Cart reminder",
        [
          tag("Still thinking it over?"),
          heading("Your cart is saved", "h5"),
          body("Pick up where you left off: everything's still in it."),
          freeDelivery({ bar: false, offer: "" }),
          actions([
            button(
              { label: "View cart", href: cartPath },
              { variant: "accent", arrow: true },
            ),
          ]),
        ],
        24,
      ),
    ],
  },
  "back-in-stock": {
    name: "Back in stock",
    description:
      "On a sold-out product, asks for an email and sends one message the moment it's back. Once a visit.",
    goal: "shop",
    kind: "corner",
    fit: ["store"],
    settings: (base) => ({
      width: 380,
      ...notWhileBuying,
      audience: { match: "all", conditions: [soldOut] },
      triggers: { ...base.triggers, delay: 2 },
      // Each product asks again: sending it for one doesn't stop it.
      frequency: { ...base.frequency, cap: "session", stopWhen: "never" },
    }),
    form: () =>
      form([email()], {
        submitLabel: "Email me when it's back",
        successTitle: "We'll let you know",
        successMessage:
          "One email the moment it's back in stock, and nothing else.",
      }),
    destinations: [toStockAlert],
    content: ({ formId }) => [
      formBlock(formId, {
        kicker: "Sold out for now",
        title: "Want it when it's back?",
        text: "Leave your email and we'll tell you the moment it's in stock again.",
      }),
    ],
  },
  "first-order": {
    name: "First-order discount",
    description:
      "A code from Store → Discounts for visitors who haven't ordered, with a button to copy it. Hidden once the code stops working. Once a month at most.",
    goal: "shop",
    kind: "modal",
    fit: ["any", "store"],
    settings: (base) => ({
      width: 440,
      phone: "sheet",
      entrance: { ...base.entrance, type: "pop", easing: "spring" },
      ...notWhileBuying,
      audience: { match: "all", conditions: [neverOrdered] },
      triggers: { ...base.triggers, delay: 8 },
      frequency: { ...base.frequency, cap: "days", days: 30 },
    }),
    content: () => [
      card("First order", [
        tag("Welcome"),
        heading("{discount} off your first order", "h3"),
        body("Use this code at checkout. It's yours whenever you're ready."),
        discountCode(),
        actions([
          button(
            { label: "Start shopping", href: shopPath },
            { variant: "accent", arrow: true },
          ),
        ]),
      ]),
    ],
  },
} satisfies Starters<string>;
