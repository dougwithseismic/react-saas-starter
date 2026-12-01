/*
 * What the store's blocks share (PRD 93, part A): prices in the store's
 * currency, the product tile a card and a grid draw, the images a list
 * brings with it, and the notes the editor shows where a visitor would see
 * nothing.
 */
import {
  formatPrice,
  type MediaManifest,
  type ProductSummary,
  productPath,
} from "@repo/contracts";
import { ImageOff, TriangleAlert } from "lucide-react";
import { type ReactNode, useContext, useMemo } from "react";
import { SiteLink } from "../../site/kit/editable";
import { MediaContext, MediaImg } from "../../site/kit/media";
import "../store.css";

/** The block's images' sizes, on top of the page's. */
export function WithMedia({
  media,
  children,
}: {
  media: MediaManifest | undefined;
  children: ReactNode;
}) {
  const outer = useContext(MediaContext);
  const value = useMemo(
    () =>
      media ? { ...outer, entries: { ...outer.entries, ...media } } : outer,
    [outer, media],
  );
  return (
    <MediaContext.Provider value={value}>{children}</MediaContext.Provider>
  );
}

/**
 * A price, the "was" price struck through when it's higher, and "From"
 * when combinations cost different amounts.
 */
export function Price({
  price,
  maxPrice = null,
  compareAt = null,
  currency,
  className,
}: {
  price: number | null;
  maxPrice?: number | null;
  compareAt?: number | null;
  currency: string;
  className?: string;
}) {
  if (price === null) return null;
  const sale = compareAt !== null && compareAt > price;
  const from = maxPrice !== null && maxPrice > price;
  return (
    <span className={["st-price", className].filter(Boolean).join(" ")}>
      <span data-sale={sale || undefined}>
        {from ? "From " : ""}
        {sale && <span className="st-sr">Sale price </span>}
        {formatPrice(price, currency)}
      </span>
      {sale && (
        <s>
          <span className="st-sr">Was </span>
          {formatPrice(compareAt, currency)}
        </s>
      )}
    </span>
  );
}

export type TileOptions = {
  ratio?: "portrait" | "square" | "landscape";
  hoverImage?: boolean;
  showBadges?: boolean;
};

export const ratios = {
  portrait: "4 / 5",
  square: "1 / 1",
  landscape: "4 / 3",
} as const;

/** A product as a card: its cover (the second image on hover), title and price. */
export function ProductTile({
  product,
  currency,
  ratio = "portrait",
  hoverImage = true,
  showBadges = true,
  heading: Heading = "h3",
  sizes = "(max-width: 480px) 50vw, (max-width: 810px) 33vw, 25vw",
}: TileOptions & {
  product: ProductSummary;
  currency: string;
  heading?: "h2" | "h3" | "p";
  sizes?: string;
}) {
  const [cover, second] = product.images;
  const sale =
    product.compareAtPrice !== null &&
    product.price !== null &&
    product.compareAtPrice > product.price;
  return (
    <SiteLink
      href={productPath(product.slug)}
      className="st-card"
      data-soldout={product.soldOut || undefined}
    >
      <span
        className="st-card-media"
        style={{ "--st-ratio": ratios[ratio] } as never}
      >
        {cover ? (
          <>
            <MediaImg src={cover.src} alt={cover.alt} sizes={sizes} />
            {hoverImage && second && (
              <MediaImg
                src={second.src}
                alt=""
                sizes={sizes}
                className="st-card-second"
              />
            )}
          </>
        ) : (
          <span className="st-card-empty" aria-hidden="true">
            <ImageOff size={24} />
          </span>
        )}
        {showBadges && (product.soldOut || sale) && (
          <span className="st-badges">
            {product.soldOut ? (
              <span className="st-badge" data-kind="soldout">
                Sold out
              </span>
            ) : (
              <span className="st-badge" data-kind="sale">
                Sale
              </span>
            )}
          </span>
        )}
      </span>
      <div className="st-card-body">
        <Heading className="st-card-title t-h6">{product.title}</Heading>
        <Price
          price={product.price}
          maxPrice={product.maxPrice}
          compareAt={product.compareAtPrice}
          currency={currency}
          className="t-sm"
        />
      </div>
    </SiteLink>
  );
}

/** In the editor only: why a block is empty, or what it stands in for. */
export function StoreNote({
  children,
  warn,
  action,
}: {
  children: ReactNode;
  warn?: boolean;
  action?: { label: string; href: string };
}) {
  return (
    <p
      className="t-sm flex flex-wrap items-start gap-x-2 gap-y-1 rounded-[2px] px-3 py-2"
      style={{
        background: warn ? "#fffaeb" : "var(--paper)",
        color: warn ? "#93370d" : "var(--muted)",
      }}
    >
      {warn && (
        <TriangleAlert
          size={15}
          className="mt-0.5 flex-none"
          aria-hidden="true"
        />
      )}
      <span className="min-w-0 flex-1">{children}</span>
      {action && (
        <a
          href={action.href}
          target="_blank"
          rel="noreferrer"
          className="underline underline-offset-4"
          style={{ color: "var(--ink-2)" }}
        >
          {action.label}
        </a>
      )}
    </p>
  );
}

/** Where admins add products, for the editor's notes. */
export const addProducts = {
  label: "Open Admin → Store",
  href: "/admin/store",
};
