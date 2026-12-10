/*
 * The Product details block (PRD 93, part A): on the product page, the
 * product at the address; anywhere else, one picked in the panel. A gallery
 * that works from the keyboard, the title, the price of the combination
 * picked (with its "was" price), option pickers built as radio groups that
 * grey out combinations that aren't offered or are sold out, how many are
 * left, a quantity, and the description. Buying mounts in ProductPurchase
 * (part B): Add to cart and Buy now, while checkout is on. A product with
 * one option whose values cost different amounts (a guide's editions) lists
 * each with its price; a digital product has no quantity and no "In stock"
 * (PRD 98). A bundle (part D1) lists what's included, with a picker for
 * each item whose variant the buyer chooses; any other product links to
 * the bundles that hold it.
 */
import {
  bundleReady,
  type PublicProduct,
  priceRange,
  productPath,
  type SiteStore,
  shipsNothing,
  shopPath,
  storeTrail,
  variantPrice,
} from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import { useRef } from "react";

import { AnswerMarkdown } from "../../answers/markdown";
import "../../answers/answers.css";
import { cx, PAD_Y, Section, WRAP } from "../../site/blocks/pages/shared";
import { useEditing, useSite } from "../../site/kit/editable";
import { defineBlock } from "../../site/kit/ui";
import "../../site/primitives/interactive.css";
import { productListOptions, productOptions } from "../queries";
import { BundleIncludes, unpicked } from "./bundle";
import {
  useAskedVariant,
  useBuyLinks,
  usePickOption,
  useProductChoice,
} from "./choice";
import {
  BuyActions,
  ChosenGallery,
  Crumbs,
  OptionPickers,
  PreviewNote,
  PriceLines,
  Quantity,
  quantityMax,
  StockNote,
  useProductViewed,
} from "./parts";
import {
  type PurchaseMode,
  purchaseModeOf,
  useCartPut,
  usePurchaseMode,
} from "./purchase";
import { sampleProduct } from "./sample";
import { addProducts, StoreNote, WithMedia } from "./shared";

export type ProductDetailsProps = {
  /** Off the product page: the product to show, by id. */
  product?: string;
  gallery?: "below" | "side";
  showBreadcrumbs?: boolean;
  showSku?: boolean;
  showQuantity?: boolean;
  showDescription?: boolean;
  /** The details stay in view while the gallery scrolls (wide screens). */
  sticky?: boolean;
};

type Shown = {
  product: PublicProduct;
  currency: string;
  store?: SiteStore;
  media?: Parameters<typeof WithMedia>[0]["media"];
  /** In the editor: what the block stands in for. */
  note?: string;
  /** How buying works, when the server said so with the product. */
  buying: PurchaseMode | null;
};

/** The product the block shows, or why there's none. */
function useShown(id: string): Shown | "loading" | "missing" | null {
  const { store } = useSite();
  const editing = useEditing();
  const own = store?.kind === "product" ? store.product : undefined;
  const picked = useQuery({
    ...productOptions(id),
    enabled: !own && Boolean(id),
  });
  // The editor shows the newest product, else a sample.
  const newest = useQuery({
    ...productListOptions({ limit: 1 }),
    enabled: editing && !own && !id,
  });
  const first = newest.data?.items[0]?.id ?? "";
  const sample = useQuery({
    ...productOptions(first),
    enabled: editing && !own && !id && Boolean(first),
  });
  if (own && store)
    return {
      product: own,
      currency: store.currency,
      store,
      buying: purchaseModeOf(store),
    };
  if (id) {
    if (picked.data)
      return {
        product: picked.data.product,
        currency: picked.data.currency,
        media: picked.data.media,
        buying: purchaseModeOf(picked.data),
      };
    return picked.isPending ? "loading" : "missing";
  }
  if (!editing) return null;
  if (newest.isPending || (first && sample.isPending)) return "loading";
  if (sample.data)
    return {
      product: sample.data.product,
      currency: sample.data.currency,
      media: sample.data.media,
      note: `Each product's page shows its own product here. This is “${sample.data.product.title}”, the newest one on sale.`,
      buying: null,
    };
  return {
    product: sampleProduct,
    currency: newest.data?.currency ?? "GBP",
    note: "Each product's page shows its own product here. This is a sample until a product is on sale.",
    buying: null,
  };
}

function Details({
  shown,
  gallery,
  showBreadcrumbs,
  showSku,
  showQuantity,
  showDescription,
  sticky,
}: Required<Omit<ProductDetailsProps, "product">> & { shown: Shown }) {
  const { product, currency, store } = shown;
  const editing = useEditing();
  // Worked out once, for the quantity and the buttons. Nothing to buy with
  // (no Stripe, no preview): no quantity either.
  const mode = usePurchaseMode(editing, shown.buying);
  const asked = useAskedVariant();
  // What's picked, shared with the product's other blocks on the page (PRD
  // 156): another product (a navigation between product pages) starts
  // afresh.
  const choice = useProductChoice(product);
  const { chosen, quantity, picks, variant, set } = choice;
  const bundle = product.kind === "bundle" ? product.bundle : undefined;
  const ready = !bundle || bundleReady(bundle.items, picks);
  const available = !!variant?.available && variant.inStock && ready;
  const offered = product.variants.filter((each) => each.available);
  const range = priceRange(product, offered);
  const price = variant ? variantPrice(product, variant) : (range?.min ?? null);
  // A real product page keeps the combination in its address, for sharing.
  const ownPage = !!store?.product && !editing;
  useProductViewed(ownPage, product, asked, currency);
  const pick = usePickOption(product, choice, ownPage);
  const cart = useCartPut({
    variant: variant ?? null,
    quantity,
    editing,
    choices: bundle ? picks : undefined,
  });
  // The page's Add to cart and Buy now links, as the Buy box answers them.
  const box = useRef<HTMLDivElement>(null);
  useBuyLinks(ownPage && mode !== "off" && mode !== "unknown", {
    available,
    put: cart.put,
    box,
  });
  const trail = store
    ? storeTrail(store)
    : [
        { name: "Home", path: "/" },
        { name: "Shop", path: shopPath },
        { name: product.title, path: productPath(product.slug) },
      ];
  const Title = store?.product ? "h1" : "h2";
  // A bundle with nothing to ship is bought once, like a download; so is a
  // course (PRD 99, part C1).
  const digital = shipsNothing(product);
  const toPick = bundle ? unpicked(bundle, picks) : [];
  return (
    <>
      {shown.note && editing && (
        <div className="mb-6">
          <StoreNote action={addProducts}>{shown.note}</StoreNote>
        </div>
      )}
      {showBreadcrumbs && <Crumbs trail={trail} />}
      <div className="st-details" data-sticky={sticky || undefined}>
        <ChosenGallery product={product} layout={gallery} />
        <div className="st-info" id={ownPage ? "buy" : undefined} ref={box}>
          {store?.preview && <PreviewNote product={product} />}
          <div className="grid gap-3">
            <Title className="t-h3">{product.title}</Title>
            <PriceLines
              product={product}
              variant={variant}
              currency={currency}
              pricesIncludeTax={store?.pricesIncludeTax}
              sku={showSku ? variant?.sku : undefined}
            />
          </div>
          <OptionPickers
            product={product}
            chosen={chosen}
            currency={currency}
            onPick={pick}
          />
          {bundle && (
            <BundleIncludes
              product={product}
              bundle={bundle}
              currency={currency}
              price={price}
              picks={picks}
              onPick={(itemId, variantId) =>
                set({ picks: { ...picks, [itemId]: variantId } })
              }
              ownPage={ownPage}
            />
          )}
          <StockNote variant={variant} digital={digital} />
          {toPick.length > 0 && mode !== "off" && (
            <p className="t-sm st-meta">
              Choose for {toPick.join(" and ")} to buy the bundle.
            </p>
          )}
          {showQuantity && !digital && mode !== "off" && (
            <Quantity
              value={quantity}
              max={quantityMax(variant)}
              disabled={!available}
              onChange={(value) => set({ quantity: value })}
            />
          )}
          <BuyActions
            product={product}
            variant={variant ?? null}
            quantity={quantity}
            currency={currency}
            available={available}
            editing={editing}
            mode={mode}
            choices={bundle ? picks : undefined}
            cart={cart}
          />
          {showDescription && product.description.trim() && (
            <div className="t-body st-meta">
              <AnswerMarkdown body={product.description} />
            </div>
          )}
        </div>
      </div>
    </>
  );
}

function ProductDetailsView({
  product: id = "",
  gallery = "below",
  showBreadcrumbs = true,
  showSku = false,
  showQuantity = true,
  showDescription = true,
  sticky = true,
}: ProductDetailsProps) {
  const shown = useShown(id);
  const editing = useEditing();
  if (shown === null || (!editing && typeof shown === "string")) return null;
  return (
    <Section style={{ background: "#fff" }}>
      <div className={cx(WRAP, PAD_Y)}>
        {shown === "loading" ? (
          <StoreNote>Loading the product…</StoreNote>
        ) : shown === "missing" ? (
          <StoreNote warn action={addProducts}>
            This product isn't on sale, so visitors don't see this section. Make
            it active, or choose another in the panel.
          </StoreNote>
        ) : (
          <WithMedia media={shown.media}>
            <Details
              shown={shown}
              gallery={gallery}
              showBreadcrumbs={showBreadcrumbs}
              showSku={showSku}
              showQuantity={showQuantity}
              showDescription={showDescription}
              sticky={sticky}
            />
          </WithMedia>
        )}
      </div>
    </Section>
  );
}

export const ProductDetails = defineBlock(ProductDetailsView, {
  label: "Product details",
  fields: [
    {
      type: "store",
      key: "product",
      label: "Product (other pages)",
      pick: "product",
    },
    {
      type: "choice",
      key: "gallery",
      label: "Thumbnails",
      options: [
        ["below", "Below"],
        ["side", "Beside"],
      ],
    },
    {
      type: "toggle",
      key: "showBreadcrumbs",
      label: "Breadcrumbs",
      fallback: true,
    },
    { type: "toggle", key: "showSku", label: "SKU", fallback: false },
    { type: "toggle", key: "showQuantity", label: "Quantity", fallback: true },
    {
      type: "toggle",
      key: "showDescription",
      label: "Description",
      fallback: true,
    },
    {
      type: "toggle",
      key: "sticky",
      label: "Details stay in view",
      fallback: true,
      labels: ["On", "Off"],
    },
  ],
});
