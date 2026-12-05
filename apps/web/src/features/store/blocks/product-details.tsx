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
  formatPrice,
  instalmentTotal,
  type PublicProduct,
  type PublicVariant,
  priceRange,
  productPath,
  type SiteStore,
  shopPath,
  storeTrail,
  variantCompareAt,
  variantPrice,
} from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import { useRouter, useRouterState } from "@tanstack/react-router";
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
import { AnswerMarkdown } from "../../answers/markdown";
import "../../answers/answers.css";
import { cx, PAD_Y, Section, WRAP } from "../../site/blocks/pages/shared";
import { SiteLink, useEditing, useSite } from "../../site/kit/editable";
import { useMediaImage } from "../../site/kit/media";
import { defineBlock } from "../../site/kit/ui";
import type { Shot } from "../../site/primitives/lightbox-dialog";
import "../../site/primitives/interactive.css";
import { analytics } from "../../../lib/analytics";
import {
  CourseOwned,
  CourseSignInNote,
  useCourseAccess,
} from "../../courses/buy";
import { metaEventId, trackMeta } from "../../feeds/pixel";
import { productListOptions, productOptions } from "../queries";
import {
  BundleIncludes,
  type BundlePicks,
  InBundles,
  unpicked,
} from "./bundle";
import {
  ProductPurchase,
  type PurchaseMode,
  purchaseModeOf,
  usePurchaseMode,
} from "./purchase";
import { sampleProduct } from "./sample";
import { addProducts, Price, StoreNote, WithMedia } from "./shared";
import { choose, firstChoice, valueState, variantFor } from "./summary";

// The full-screen view the Image layer opens (PRD 79), loaded on the first
// press: zoom, arrows, swipes, Escape, and focus back on close.
const loadZoom = () => import("../../site/primitives/lightbox-dialog");
const Zoom = lazy(loadZoom);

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
function Gallery({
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

function Crumbs({ trail }: { trail: { name: string; path: string }[] }) {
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
function StockNote({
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

function Quantity({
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
  const router = useRouter();
  const search = useRouterState({ select: (s) => s.location.searchStr });
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const asked = new URLSearchParams(search).get("variant");
  const uid = useId();
  const [chosen, setChosen] = useState(() => firstChoice(product, asked));
  const [quantity, setQuantity] = useState(1);
  // A bundle's picks: its item's id → the variant chosen.
  const [picks, setPicks] = useState<BundlePicks>({});
  // Another product (a navigation between product pages) starts afresh.
  const [productId, setProductId] = useState(product.id);
  if (productId !== product.id) {
    setProductId(product.id);
    setChosen(firstChoice(product, asked));
    setQuantity(1);
    setPicks({});
  }
  const bundle = product.kind === "bundle" ? product.bundle : undefined;
  // A course's product: whether the visitor has the course already.
  const course = product.kind === "course" ? product.course : undefined;
  const access = useCourseAccess(course?.slug, !editing);
  const variant = variantFor(product, chosen);
  // The variant's own image shows first when it isn't one of the product's.
  const images = useMemo(() => {
    const image = variant?.image;
    return image && !product.media.some((item) => item.src === image)
      ? [{ src: image, alt: product.title }, ...product.media]
      : product.media;
  }, [variant?.image, product.media, product.title]);
  const [shownImage, setShownImage] = useState(0);
  useEffect(() => {
    const image = variant?.image;
    if (!image) return;
    const index = images.findIndex((item) => item.src === image);
    if (index >= 0) setShownImage(index);
  }, [variant?.image, images]);
  const ready = !bundle || bundleReady(bundle.items, picks);
  const available = !!variant?.available && variant.inStock && ready;
  const offered = product.variants.filter((each) => each.available);
  const range = priceRange(product, offered);
  const price = variant ? variantPrice(product, variant) : (range?.min ?? null);
  const compareAt = variant ? variantCompareAt(product, variant) : null;
  // A real product page keeps the combination in its address, for sharing.
  const ownPage = !!store?.product && !editing;
  // Meta's ViewContent (PRD 103), once per product page: the variant in the
  // address when there is one, otherwise the product. The store funnel's
  // first step (PRD 93, part C) is sent with it.
  // biome-ignore lint/correctness/useExhaustiveDependencies: once per product
  useEffect(() => {
    if (!ownPage) return;
    const seen = asked
      ? product.variants.find((each) => each.id === asked)
      : undefined;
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
  }, [ownPage, product.id]);
  const pick = (index: number, value: string) => {
    const next = choose(product, chosen, index, value);
    setChosen(next);
    const found = variantFor(product, next);
    if (!ownPage || !found || product.variants.length < 2) return;
    const params = new URLSearchParams(search);
    params.set("variant", found.id);
    void router.navigate({
      href: `${pathname}?${params}`,
      replace: true,
      resetScroll: false,
      viewTransition: false,
    });
  };
  const max =
    variant?.left !== null && variant?.left !== undefined && variant.left > 0
      ? variant.left
      : 99;
  const trail = store
    ? storeTrail(store)
    : [
        { name: "Home", path: "/" },
        { name: "Shop", path: shopPath },
        { name: product.title, path: productPath(product.slug) },
      ];
  const Title = store?.product ? "h1" : "h2";
  const choices = product.options.filter((option) => option.values.length);
  const priced = pricedValues(product);
  // A bundle with nothing to ship is bought once, like a download; so is a
  // course (PRD 99, part C1).
  const digital = bundle
    ? !bundle.items.some((item) => item.productKind === "physical")
    : product.kind === "digital" || product.kind === "course";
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
        <Gallery
          images={images}
          shown={Math.min(shownImage, Math.max(0, images.length - 1))}
          onShow={setShownImage}
          layout={gallery}
          title={product.title}
          editing={editing}
        />
        <div className="st-info">
          {store?.preview && (
            <p className="st-preview" role="note">
              {product.status === "archived"
                ? "This product is archived."
                : "This product is a draft."}{" "}
              Only admins see this page; everyone else gets “not found”.
            </p>
          )}
          <div className="grid gap-3">
            <Title className="t-h3">{product.title}</Title>
            <Price
              price={price}
              maxPrice={variant ? null : (range?.max ?? null)}
              compareAt={compareAt}
              currency={currency}
              className="t-lg"
            />
            {/* Its payment plan (PRD 126), chosen in the cart. */}
            {product.instalments && (
              <p className="t-sm st-plan">
                or {product.instalments.payments} monthly payments of{" "}
                <strong>
                  {formatPrice(product.instalments.price, currency)}
                </strong>{" "}
                ({formatPrice(instalmentTotal(product.instalments), currency)}{" "}
                in all)
              </p>
            )}
            {store && (
              <p className="t-sm st-meta">
                {store.pricesIncludeTax
                  ? "Tax included."
                  : "Tax is added at checkout."}
                {showSku && variant?.sku ? ` SKU ${variant.sku}` : ""}
              </p>
            )}
            {!store && showSku && variant?.sku && (
              <p className="t-sm st-meta">SKU {variant.sku}</p>
            )}
          </div>
          {choices.map((option) => {
            const index = product.options.indexOf(option);
            return (
              <fieldset key={option.name} className="st-picker">
                <legend>
                  {option.name}
                  {chosen[index] ? <span>: {chosen[index]}</span> : null}
                </legend>
                <div
                  className="st-values"
                  data-priced={priced ? "" : undefined}
                >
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
                            offer.compareAt !== null &&
                            offer.compareAt > offer.price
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
                          onChange={() => pick(index, value)}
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
          })}
          {bundle && (
            <BundleIncludes
              product={product}
              bundle={bundle}
              currency={currency}
              price={price}
              picks={picks}
              onPick={(itemId, variantId) =>
                setPicks((now) => ({ ...now, [itemId]: variantId }))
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
              max={max}
              disabled={!available}
              onChange={setQuantity}
            />
          )}
          {course && access?.state === "open" ? (
            <CourseOwned slug={course.slug} progress={access} />
          ) : (
            <ProductPurchase
              product={product}
              variant={variant ?? null}
              quantity={quantity}
              currency={currency}
              available={available}
              editing={editing}
              mode={mode}
              choices={bundle ? picks : undefined}
            />
          )}
          {course && access?.signedIn === false && mode !== "off" && (
            <CourseSignInNote back={pathname} />
          )}
          {!bundle && product.inBundles?.length ? (
            <InBundles bundles={product.inBundles} currency={currency} />
          ) : null}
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
