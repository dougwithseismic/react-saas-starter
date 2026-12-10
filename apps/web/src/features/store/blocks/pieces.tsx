/*
 * The product blocks (PRD 156, part A1): Product details in pieces, so a
 * product's page can be designed like any page. Each shows the page's
 * product (the Product page's, or the one the editor previews), or one
 * picked in its panel on any other page, and draws the same thing Product
 * details does:
 *
 * - Gallery: the pictures, the picked combination's first.
 * - Buy box: the options, the quantity, Add to cart and Buy now (through
 *   the same purchase code), a course's "you have it", "Get it in a
 *   bundle". It answers the page's `{product.addToCart}` and
 *   `{product.buyNow}` links, and `{product.buy}` jumps to it.
 * - Price: the picked combination's, its "was", instalments and tax.
 * - Stock: "In stock", "Only 3 left", "Sold out".
 * - Reviews: the rating and the newest reviews.
 * - Bundle contents: a bundle's items, with the variant pickers buying it
 *   needs.
 *
 * The blocks showing one product share what's picked (choice.ts): picking
 * a colour in the Buy box changes the Gallery's picture and the Price.
 */
import {
  bundleReady,
  type PageProduct,
  productFieldValue,
  productReviewTarget,
  productSummary,
  type ReviewsBlockProps,
  reviewsBlockDefaults,
  reviewsBlockLimit,
  reviewsLayouts,
  shipsNothing,
  variantPrice,
} from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import { useRef } from "react";
import { ReviewsList, useStanding, Writing } from "../../reviews/block";
import { reviewListOptions } from "../../reviews/queries";
import { sampleReviews, sampleSummary } from "../../reviews/sample";
import "../../reviews/reviews.css";
import { useEditing, useSite } from "../../site/kit/editable";
import { defineBlock } from "../../site/kit/ui";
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
  OptionPickers,
  PreviewNote,
  PriceLines,
  Quantity,
  quantityMax,
  StockNote,
  useProductViewed,
} from "./parts";
import {
  headingField,
  ProductPiece,
  productField,
  usePieceHeading,
  usePieceProduct,
} from "./piece";
import { purchaseModeOf, useCartPut, usePurchaseMode } from "./purchase";
import { sampleProduct } from "./sample";

type Picked = {
  /** Off the product page: the product to show, by id. */
  product?: string;
};

/* Gallery ----------------------------------------------------------------- */

export type ProductGalleryProps = Picked & { layout?: "below" | "side" };

function ProductGalleryView({
  product,
  layout = "below",
}: ProductGalleryProps) {
  const found = usePieceProduct(product);
  return (
    <ProductPiece
      found={found}
      hides={({ product }) =>
        product.media.length || product.variants.some((each) => each.image)
          ? null
          : "has no pictures"
      }
    >
      {(item) => <ChosenGallery product={item.product} layout={layout} />}
    </ProductPiece>
  );
}

export const ProductGallery = defineBlock(ProductGalleryView, {
  label: "Gallery",
  fields: [
    productField,
    {
      type: "choice",
      key: "layout",
      label: "Thumbnails",
      options: [
        ["below", "Below"],
        ["side", "Beside"],
      ],
    },
  ],
});

/* Buy box ----------------------------------------------------------------- */

export type ProductBuyBoxProps = Picked & {
  showQuantity?: boolean;
  showSku?: boolean;
};

function BuyBox({
  item,
  own,
  showQuantity,
  showSku,
}: {
  item: PageProduct;
  own: boolean;
  showQuantity: boolean;
  showSku: boolean;
}) {
  const editing = useEditing();
  const { product, currency } = item;
  const { store } = useSite();
  const asked = useAskedVariant();
  const box = useRef<HTMLDivElement>(null);
  // Worked out once, for the quantity and the buttons. Nothing to buy with
  // (no Stripe, no preview): no quantity either.
  const mode = usePurchaseMode(editing, purchaseModeOf(item));
  const choice = useProductChoice(product);
  const { chosen, variant, quantity, picks, set } = choice;
  const bundle = product.kind === "bundle" ? product.bundle : undefined;
  const ready = !bundle || bundleReady(bundle.items, picks);
  const available = !!variant?.available && variant.inStock && ready;
  // The product's own page keeps the combination in its address.
  const ownPage = own && !editing && store?.product?.id === product.id;
  useProductViewed(ownPage, product, asked, currency);
  const cart = useCartPut({
    variant: variant ?? null,
    quantity,
    editing,
    choices: bundle ? picks : undefined,
  });
  // The page's Add to cart and Buy now links, for its own product.
  useBuyLinks(ownPage && mode !== "off" && mode !== "unknown", {
    available,
    put: cart.put,
    box,
  });
  const pick = usePickOption(product, choice, ownPage);
  const toPick = bundle ? unpicked(bundle, picks) : [];
  return (
    <div className="st-buybox" ref={box}>
      {ownPage && store?.preview && <PreviewNote product={product} />}
      <OptionPickers
        product={product}
        chosen={chosen}
        currency={currency}
        onPick={pick}
      />
      {showSku && variant?.sku && (
        <p className="t-sm st-meta">SKU {variant.sku}</p>
      )}
      {toPick.length > 0 && mode !== "off" && (
        <p className="t-sm st-meta">
          Choose for {toPick.join(" and ")} to buy the bundle.
        </p>
      )}
      {showQuantity && !shipsNothing(product) && mode !== "off" && (
        <Quantity
          value={quantity}
          max={quantityMax(variant)}
          disabled={!available}
          onChange={(next) => set({ quantity: next })}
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
    </div>
  );
}

function ProductBuyBoxView({
  product,
  showQuantity = true,
  showSku = false,
}: ProductBuyBoxProps) {
  const found = usePieceProduct(product);
  return (
    <ProductPiece found={found} id="buy" narrow>
      {(item) => (
        <BuyBox
          item={item}
          own={found.own}
          showQuantity={showQuantity}
          showSku={showSku}
        />
      )}
    </ProductPiece>
  );
}

export const ProductBuyBox = defineBlock(ProductBuyBoxView, {
  label: "Buy box",
  fields: [
    productField,
    { type: "toggle", key: "showQuantity", label: "Quantity", fallback: true },
    { type: "toggle", key: "showSku", label: "SKU", fallback: false },
  ],
});

/* Price ------------------------------------------------------------------- */

export type ProductPriceProps = Picked & {
  size?: "large" | "medium";
  showTax?: boolean;
};

function PriceOf({
  item,
  size,
  showTax,
}: {
  item: PageProduct;
  size: "large" | "medium";
  showTax: boolean;
}) {
  const { variant } = useProductChoice(item.product);
  return (
    <div className="st-piece-price grid gap-2">
      <PriceLines
        product={item.product}
        variant={variant}
        currency={item.currency}
        pricesIncludeTax={showTax ? item.pricesIncludeTax : undefined}
        className={size === "large" ? "t-h3" : "t-lg"}
      />
    </div>
  );
}

function ProductPriceView({
  product,
  size = "large",
  showTax = true,
}: ProductPriceProps) {
  const found = usePieceProduct(product);
  return (
    <ProductPiece
      found={found}
      hides={(item) =>
        productSummary(item.product, item.product.variants).price === null
          ? "has no price"
          : null
      }
    >
      {(item) => <PriceOf item={item} size={size} showTax={showTax} />}
    </ProductPiece>
  );
}

export const ProductPrice = defineBlock(ProductPriceView, {
  label: "Price",
  fields: [
    productField,
    {
      type: "choice",
      key: "size",
      label: "Size",
      options: [
        ["large", "Large"],
        ["medium", "Medium"],
      ],
    },
    { type: "toggle", key: "showTax", label: "Tax line", fallback: true },
  ],
});

/* Stock ------------------------------------------------------------------- */

function StockOf({ item }: { item: PageProduct }) {
  const { variant } = useProductChoice(item.product);
  return <StockNote variant={variant} digital={shipsNothing(item.product)} />;
}

function ProductStockView({ product }: Picked) {
  const found = usePieceProduct(product);
  return (
    <ProductPiece
      found={found}
      hides={(item) =>
        productFieldValue(item, "stock") === ""
          ? "is a download, with no stock to show"
          : null
      }
    >
      {(item) => <StockOf item={item} />}
    </ProductPiece>
  );
}

export const ProductStock = defineBlock(ProductStockView, {
  label: "Stock",
  fields: [productField],
});

/* Reviews ----------------------------------------------------------------- */

export type ProductReviewsProps = Picked &
  Partial<Omit<ReviewsBlockProps, "of">>;

const sample = { summary: sampleSummary, reviews: sampleReviews };

function ProductReviewsView(given: ProductReviewsProps) {
  const props = { ...reviewsBlockDefaults, ...given };
  const editing = useEditing();
  const found = usePieceProduct(given.product);
  const product = found.item?.product;
  const limit = reviewsBlockLimit(props.limit);
  const layout = reviewsLayouts.includes(props.layout) ? props.layout : "list";
  const isSample = product?.id === sampleProduct.id;
  // A draft has none to read (only an admin sees its page).
  const target =
    product && !isSample && product.status === "active"
      ? productReviewTarget(product)
      : null;
  const list = useQuery({
    ...reviewListOptions(target?.kind ?? "product", target?.id ?? "", limit),
    enabled: !!target,
  });
  const standing = useStanding(target, !editing && props.allowWriting);
  const title = usePieceHeading(props.heading, "Reviews");
  const read = isSample
    ? sample
    : (list.data ?? (found.own ? found.item?.reviews : undefined));
  const count = read?.summary.count ?? 0;
  // With none, someone who can write one (or whose own was hidden) still
  // sees the block; the editor shows the sample, faded, to design with.
  const invited =
    count === 0 && !editing && !!(standing?.can || standing?.review);
  const shown = count > 0 ? read : editing ? sample : null;
  return (
    <ProductPiece
      found={found}
      id="reviews"
      hides={() => (count > 0 || invited ? null : "has no reviews")}
      drawsHidden
    >
      {() => (
        <>
          {title}
          {shown ? (
            <ReviewsList
              summary={shown.summary}
              reviews={shown.reviews.slice(0, limit)}
              layout={layout}
              showSummary={props.showSummary}
            />
          ) : (
            standing?.can && (
              <p className="t-body rv-muted">
                No reviews yet. Yours would be the first.
              </p>
            )
          )}
          {props.allowWriting && target && list.data && !editing && (
            <div className="rv-foot">
              <Writing target={target} title={list.data.target.title} />
            </div>
          )}
        </>
      )}
    </ProductPiece>
  );
}

export const ProductReviews = defineBlock(ProductReviewsView, {
  label: "Product reviews",
  fields: [
    productField,
    headingField,
    {
      type: "number",
      key: "limit",
      label: "How many",
      min: 1,
      max: 50,
      integer: true,
    },
    {
      type: "choice",
      key: "layout",
      label: "Layout",
      options: [
        ["list", "List"],
        ["grid", "Cards"],
      ],
    },
    {
      type: "toggle",
      key: "showSummary",
      label: "Average and count",
      fallback: true,
    },
    {
      type: "toggle",
      key: "allowWriting",
      label: "Write a review",
      fallback: true,
    },
  ],
});

/* Bundle contents --------------------------------------------------------- */

function BundleOf({ item, own }: { item: PageProduct; own: boolean }) {
  const editing = useEditing();
  const { product, currency } = item;
  const { variant, picks, set } = useProductChoice(product);
  const { store } = useSite();
  const bundle = product.bundle;
  if (!bundle) return null;
  const price = variant
    ? variantPrice(product, variant)
    : productSummary(product, product.variants).price;
  return (
    <BundleIncludes
      product={product}
      bundle={bundle}
      currency={currency}
      price={price}
      picks={picks}
      onPick={(itemId, variantId) =>
        set({ picks: { ...picks, [itemId]: variantId } })
      }
      ownPage={own && !editing && store?.product?.id === product.id}
    />
  );
}

function ProductBundleView({ product }: Picked) {
  const found = usePieceProduct(product);
  return (
    <ProductPiece
      found={found}
      id="included"
      hides={(item) =>
        item.product.kind === "bundle" && item.product.bundle
          ? null
          : "isn't a bundle"
      }
    >
      {(item) => <BundleOf item={item} own={found.own} />}
    </ProductPiece>
  );
}

export const ProductBundle = defineBlock(ProductBundleView, {
  label: "Bundle contents",
  fields: [productField],
});
