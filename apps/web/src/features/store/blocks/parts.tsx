/*
 * What Product details (PRD 93) and the product blocks (PRD 156, part A1)
 * draw the same way: the gallery, the breadcrumbs, the price with its
 * instalments and tax, the option pickers, how many are left and the
 * quantity. Product details puts them all in one section; the Gallery,
 * Price, Stock and Buy box blocks each draw their part.
 */
import {
  formatPrice,
  instalmentTotal,
  type PublicProduct,
  type PublicVariant,
  priceRange,
  variantCompareAt,
  variantPrice,
} from "@repo/contracts";
import { useRouterState } from "@tanstack/react-router";
import { ChevronLeft, ChevronRight, Minus, Plus } from "lucide-react";
import {
  type KeyboardEvent,
  lazy,
  Suspense,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { analytics } from "../../../lib/analytics";
import {
  CourseOwned,
  CourseSignInNote,
  useCourseAccess,
} from "../../courses/buy";
import { metaEventId, trackMeta } from "../../feeds/pixel";
import { SiteLink, useEditing } from "../../site/kit/editable";
import { useMediaImage } from "../../site/kit/media";
import type { Shot } from "../../site/primitives/lightbox-dialog";
import "../../site/primitives/interactive.css";
import { InBundles } from "./bundle";
import { useProductChoice } from "./choice";
import {
  ProductPurchase,
  type PurchaseProps,
  type useCartPut,
} from "./purchase";
import { Price } from "./shared";
import { valueState } from "./summary";

// The full-screen view the Image layer opens (PRD 79), loaded on the first
// press: zoom, arrows, swipes, Escape, and focus back on close.
const loadZoom = () => import("../../site/primitives/lightbox-dialog");
const Zoom = lazy(loadZoom);

function StageImage({
  src,
  alt,
  eager,
}: {
  src: string;
  alt: string;
  eager: boolean;
}) {
  const attributes = useMediaImage(src, alt, {
    eager,
    sizes: "(max-width: 810px) 100vw, 60vw",
  });
  return <img {...attributes} alt={attributes.alt} />;
}

function ThumbImage({ src }: { src: string }) {
  const attributes = useMediaImage(src, "", { sizes: "72px" });
  return <img {...attributes} alt="" />;
}

/**
 * The images: one large, with previous and next, and a row (or column) of
 * thumbnails. Arrow keys move along the thumbnails; the image shown is
 * announced. A swipe on the large image moves along them on a touch
 * screen; pressing it opens them full screen (not in the editor, where a
 * click selects the block).
 */
export function Gallery({
  images,
  shown,
  onShow,
  layout,
  title,
  editing,
}: {
  images: { src: string; alt: string }[];
  shown: number;
  onShow: (index: number) => void;
  layout: "below" | "side";
  title: string;
  editing: boolean;
}) {
  const thumbs = useRef<(HTMLButtonElement | null)[]>([]);
  const swipe = useRef<number | null>(null);
  const swiped = useRef(false);
  const [zoom, setZoom] = useState<{ shots: Shot[]; start: number } | null>(
    null,
  );
  const current = images[shown] ?? images[0];
  const count = images.length;
  const go = (index: number, focus = false) => {
    const next = (index + count) % count;
    onShow(next);
    if (focus) thumbs.current[next]?.focus();
  };
  const onKey = (event: KeyboardEvent<HTMLButtonElement>) => {
    const keys: Record<string, number> = {
      ArrowRight: shown + 1,
      ArrowDown: shown + 1,
      ArrowLeft: shown - 1,
      ArrowUp: shown - 1,
      Home: 0,
      End: count - 1,
    };
    const to = keys[event.key];
    if (to === undefined) return;
    event.preventDefault();
    go(to, true);
  };
  if (!current)
    return (
      <div className="st-gallery">
        <div className="st-stage" aria-hidden="true" />
      </div>
    );
  return (
    <div className="st-gallery" data-layout={layout}>
      <div
        className="st-stage"
        onPointerDown={(event) => {
          swiped.current = false;
          if (event.pointerType !== "mouse") swipe.current = event.clientX;
        }}
        onPointerUp={(event) => {
          const from = swipe.current;
          swipe.current = null;
          if (from === null || count < 2) return;
          const dx = event.clientX - from;
          if (Math.abs(dx) < 50) return;
          swiped.current = true;
          go(dx < 0 ? shown + 1 : shown - 1);
        }}
      >
        {editing ? (
          <StageImage
            key={current.src}
            src={current.src}
            alt={current.alt || title}
            eager={shown === 0}
          />
        ) : (
          <button
            type="button"
            className="st-stage-zoom"
            aria-haspopup="dialog"
            aria-label={`Open image full screen: ${current.alt || title}`}
            onPointerEnter={() => void loadZoom()}
            onFocus={() => void loadZoom()}
            onClick={(event) => {
              // The press that ends a swipe doesn't open it.
              if (swiped.current) {
                swiped.current = false;
                return;
              }
              const trigger = event.currentTarget;
              setZoom({
                shots: images.map((image) => ({
                  src: image.src,
                  alt: image.alt || title,
                  trigger,
                })),
                start: shown,
              });
            }}
          >
            <StageImage
              key={current.src}
              src={current.src}
              alt={current.alt || title}
              eager={shown === 0}
            />
          </button>
        )}
        {count > 1 && (
          <>
            <button
              type="button"
              className="st-stage-nav"
              data-side="prev"
              aria-label="Previous image"
              onClick={() => go(shown - 1)}
            >
              <ChevronLeft size={18} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="st-stage-nav"
              data-side="next"
              aria-label="Next image"
              onClick={() => go(shown + 1)}
            >
              <ChevronRight size={18} aria-hidden="true" />
            </button>
          </>
        )}
      </div>
      {count > 1 && (
        <ul className="st-thumbs" aria-label={`${title}: images`}>
          {images.map((image, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: an image can be listed twice
            <li key={`${image.src}-${index}`}>
              <button
                type="button"
                ref={(element) => {
                  thumbs.current[index] = element;
                }}
                className="st-thumb"
                aria-label={`Show image ${index + 1} of ${count}${image.alt ? `: ${image.alt}` : ""}`}
                aria-current={index === shown ? "true" : undefined}
                tabIndex={index === shown ? 0 : -1}
                onClick={() => go(index)}
                onKeyDown={onKey}
              >
                <ThumbImage src={image.src} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="st-sr" aria-live="polite">
        {count > 1 ? `Image ${shown + 1} of ${count}` : ""}
      </p>
      {zoom &&
        createPortal(
          <Suspense fallback={null}>
            <Zoom
              shots={zoom.shots}
              start={zoom.start}
              onClosed={() => setZoom(null)}
            />
          </Suspense>,
          document.body,
        )}
    </div>
  );
}

export function Crumbs({ trail }: { trail: { name: string; path: string }[] }) {
  return (
    <nav aria-label="Breadcrumb" className="st-crumbs">
      <ol>
        {trail.map((step, index) =>
          index === trail.length - 1 ? (
            <li key={step.path}>
              <span aria-current="page">{step.name}</span>
            </li>
          ) : (
            <li key={step.path}>
              <SiteLink href={step.path}>{step.name}</SiteLink>
            </li>
          ),
        )}
      </ol>
    </nav>
  );
}

/** The price of each value of a product's one option, when they differ. */
function pricedValues(product: PublicProduct) {
  if (product.options.length !== 1) return null;
  const byValue = new Map(
    product.variants.map((variant) => [
      variant.options[0],
      {
        price: variantPrice(product, variant),
        compareAt: variantCompareAt(product, variant),
      },
    ]),
  );
  const prices = new Set([...byValue.values()].map((each) => each.price));
  return prices.size > 1 ? byValue : null;
}

/** How many of the picked combination are left, in words. */
export function StockNote({
  variant,
  digital,
}: {
  variant: PublicVariant | undefined;
  digital: boolean;
}) {
  // A download is never "in stock"; it's only worth saying when it can't
  // be had.
  if (digital && variant?.available && variant.inStock && variant.left === null)
    return null;
  const [state, text] = !variant?.available
    ? (["out", "This combination isn't available"] as const)
    : !variant.inStock
      ? (["out", "Sold out"] as const)
      : variant.left === 0
        ? (["low", "Out of stock, still available to order"] as const)
        : variant.left !== null
          ? (["low", `Only ${variant.left} left`] as const)
          : (["ok", "In stock"] as const);
  return (
    <p className="st-stock" data-state={state} aria-live="polite">
      {text}
    </p>
  );
}

export function Quantity({
  value,
  max,
  disabled,
  onChange,
}: {
  value: number;
  max: number;
  disabled: boolean;
  onChange: (value: number) => void;
}) {
  const id = useId();
  const set = (next: number) =>
    onChange(Math.min(max, Math.max(1, Math.round(next) || 1)));
  return (
    <div>
      <label htmlFor={id} className="st-label block">
        Quantity
      </label>
      <div className="st-qty">
        <button
          type="button"
          aria-label="One fewer"
          disabled={disabled || value <= 1}
          onClick={() => set(value - 1)}
        >
          <Minus size={16} aria-hidden="true" />
        </button>
        <input
          id={id}
          type="number"
          inputMode="numeric"
          min={1}
          max={max}
          value={value}
          disabled={disabled}
          onChange={(event) => set(Number(event.target.value))}
        />
        <button
          type="button"
          aria-label="One more"
          disabled={disabled || value >= max}
          onClick={() => set(value + 1)}
        >
          <Plus size={16} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

/**
 * The price of the combination picked, with its "was" (or the range when
 * none is), the payment plan, and how tax is shown (with the SKU when
 * asked for): Product details' lines under the title, and the Price block.
 */
export function PriceLines({
  product,
  variant,
  currency,
  pricesIncludeTax,
  sku,
  className = "t-lg",
}: {
  product: PublicProduct;
  variant: PublicVariant | undefined;
  currency: string;
  /** Undefined off a store page: no tax line. */
  pricesIncludeTax?: boolean;
  /** The SKU to say, when shown. */
  sku?: string;
  className?: string;
}) {
  const offered = product.variants.filter((each) => each.available);
  const range = priceRange(product, offered);
  const price = variant ? variantPrice(product, variant) : (range?.min ?? null);
  const compareAt = variant ? variantCompareAt(product, variant) : null;
  return (
    <>
      <Price
        price={price}
        maxPrice={variant ? null : (range?.max ?? null)}
        compareAt={compareAt}
        currency={currency}
        className={className}
      />
      {/* Its payment plan (PRD 126), chosen in the cart. */}
      {product.instalments && (
        <p className="t-sm st-plan">
          or {product.instalments.payments} monthly payments of{" "}
          <strong>{formatPrice(product.instalments.price, currency)}</strong> (
          {formatPrice(instalmentTotal(product.instalments), currency)} in all)
        </p>
      )}
      {pricesIncludeTax !== undefined ? (
        <p className="t-sm st-meta">
          {pricesIncludeTax ? "Tax included." : "Tax is added at checkout."}
          {sku ? ` SKU ${sku}` : ""}
        </p>
      ) : (
        sku && <p className="t-sm st-meta">SKU {sku}</p>
      )}
    </>
  );
}

/**
 * The option pickers: a radio group for each option, its values greyed
 * when sold out or not offered with the others picked, and each value's
 * price when they differ.
 */
export function OptionPickers({
  product,
  chosen,
  currency,
  onPick,
}: {
  product: PublicProduct;
  chosen: (string | undefined)[];
  currency: string;
  onPick: (index: number, value: string) => void;
}) {
  const uid = useId();
  const choices = product.options.filter((option) => option.values.length);
  const priced = pricedValues(product);
  return choices.map((option) => {
    const index = product.options.indexOf(option);
    return (
      <fieldset key={option.name} className="st-picker">
        <legend>
          {option.name}
          {chosen[index] ? <span>: {chosen[index]}</span> : null}
        </legend>
        <div className="st-values" data-priced={priced ? "" : undefined}>
          {option.values.map((value) => {
            const state = valueState(product, chosen, index, value);
            const note =
              state === "soldout"
                ? ", sold out"
                : state === "unavailable"
                  ? ", not offered with these choices"
                  : state === "none"
                    ? ", not available"
                    : "";
            // A priced list says each value's price, and its "was".
            const offer = priced?.get(value);
            const cost =
              offer?.price != null
                ? `${formatPrice(offer.price, currency)}${
                    offer.compareAt !== null && offer.compareAt > offer.price
                      ? `, was ${formatPrice(offer.compareAt, currency)}`
                      : ""
                  }`
                : "";
            return (
              <label
                key={value}
                className="st-value"
                data-state={state === "ok" ? undefined : state}
              >
                <input
                  type="radio"
                  name={`${uid}-${index}`}
                  value={value}
                  checked={chosen[index] === value}
                  disabled={state === "none"}
                  aria-label={`${value}${cost ? `, ${cost}` : ""}${note}`}
                  onChange={() => onPick(index, value)}
                />
                <span aria-hidden="true">{value}</span>
                {offer?.price != null && (
                  <span className="st-value-price" aria-hidden="true">
                    {offer.compareAt !== null &&
                      offer.compareAt > offer.price && (
                        <s>{formatPrice(offer.compareAt, currency)}</s>
                      )}
                    {formatPrice(offer.price, currency)}
                  </span>
                )}
              </label>
            );
          })}
        </div>
      </fieldset>
    );
  });
}

/** The images a product shows, the variant's own first when it isn't one of them. */
export function productImages(
  product: PublicProduct,
  variant: PublicVariant | undefined,
) {
  const image = variant?.image;
  return image && !product.media.some((item) => item.src === image)
    ? [{ src: image, alt: product.title }, ...product.media]
    : product.media;
}

/**
 * A product's pictures, the combination picked on the page coming forward
 * (Product details' and the Gallery block's).
 */
export function ChosenGallery({
  product,
  layout,
}: {
  product: PublicProduct;
  layout: "below" | "side";
}) {
  const editing = useEditing();
  const { variant } = useProductChoice(product);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the image is the variant's part that counts
  const images = useMemo(
    () => productImages(product, variant),
    [product, variant?.image],
  );
  const [shown, setShown] = useState(0);
  useEffect(() => {
    const index = images.findIndex((each) => each.src === variant?.image);
    if (index >= 0) setShown(index);
  }, [variant?.image, images]);
  return (
    <Gallery
      images={images}
      shown={Math.min(shown, Math.max(0, images.length - 1))}
      onShow={setShown}
      layout={layout}
      title={product.title}
      editing={editing}
    />
  );
}

/** The most of a combination one order takes: what's left, else 99. */
export const quantityMax = (variant: PublicVariant | undefined) =>
  variant?.left !== null && variant?.left !== undefined && variant.left > 0
    ? variant.left
    : 99;

/** Over a draft's or an archived product's page, which only admins see. */
export function PreviewNote({ product }: { product: PublicProduct }) {
  return (
    <p className="st-preview" role="note">
      {product.status === "archived"
        ? "This product is archived."
        : "This product is a draft."}{" "}
      Only admins see this page; everyone else gets “not found”.
    </p>
  );
}

/**
 * How buying ends, in Product details and the Buy box: Add to cart and Buy
 * now (a course the visitor has links into it instead), the sign-in note
 * a course needs, and the bundles that hold the product.
 */
export function BuyActions(
  props: PurchaseProps & { cart: ReturnType<typeof useCartPut> },
) {
  const { product, currency, editing, mode } = props;
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  // A course's product: whether the visitor has the course already.
  const course = product.kind === "course" ? product.course : undefined;
  const access = useCourseAccess(course?.slug, !editing);
  return (
    <>
      {course && access?.state === "open" ? (
        <CourseOwned slug={course.slug} progress={access} />
      ) : (
        <ProductPurchase {...props} />
      )}
      {course && access?.signedIn === false && mode !== "off" && (
        <CourseSignInNote back={pathname} />
      )}
      {product.kind !== "bundle" && product.inBundles?.length ? (
        <InBundles bundles={product.inBundles} currency={currency} />
      ) : null}
    </>
  );
}

/** When each product was last counted as viewed, so two boxes count once. */
const viewed = new Map<string, number>();

/**
 * Meta's ViewContent (PRD 103), once per product page: the variant in the
 * address when there is one, otherwise the product. The store funnel's
 * first step (PRD 93, part C) is sent with it. Product details and the Buy
 * box (PRD 156) both send it; a page with both sends it once.
 */
export function useProductViewed(
  on: boolean,
  product: PublicProduct,
  asked: string | null,
  currency: string,
) {
  // biome-ignore lint/correctness/useExhaustiveDependencies: once per product
  useEffect(() => {
    if (!on) return;
    const now = Date.now();
    if (now - (viewed.get(product.id) ?? 0) < 2000) return;
    viewed.set(product.id, now);
    const seen = asked
      ? product.variants.find((each) => each.id === asked)
      : undefined;
    const offered = product.variants.filter((each) => each.available);
    const amount = seen
      ? variantPrice(product, seen)
      : (priceRange(product, offered)?.min ?? null);
    analytics.track("store.product_viewed", {
      product: product.id,
      ...(seen ? { variant: seen.id } : {}),
      ...(amount === null ? {} : { amount, currency }),
    });
    void trackMeta({
      name: "ViewContent",
      eventId: metaEventId(),
      productId: product.id,
      ...(seen ? { variantId: seen.id } : {}),
      pageUrl: window.location.href,
    });
  }, [on, product.id]);
}
