/*
 * What every product block (PRD 156, part A1) shares: which product it
 * shows, and how it sits on the page, as the event blocks do (PRD 155,
 * part B).
 *
 * Its product is the one picked in its panel, else the page's (the Product
 * page's, or the one the editor previews there), else, in the editor, the
 * sample with a note to pick one. On the site a block with no product, or
 * whose product lacks what it shows, isn't drawn; in the editor it shows
 * faded with the reason, as a layer bound to an empty field does.
 */
import {
  hiddenNote,
  type MediaManifest,
  type PageProduct,
} from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useMemo } from "react";
import { EText, useEditing } from "../../site/kit/editable";
import type { Field } from "../../site/kit/fields";
import { PageDataProvider, usePageData } from "../../site/kit/page-data";
import { PiecePlaced } from "../../site/kit/piece-placed";
import { productOptions } from "../queries";
import { sampleStoreIn, useStoreCurrency } from "./sample";
import { addProducts, StoreNote, WithMedia } from "./shared";

/** The product a block shows, and what the editor says about it. */
export type PieceProduct = {
  item: PageProduct | null;
  /** The page's own product (or the one previewed), not one picked. */
  own: boolean;
  /** A picked product's pictures' sizes. */
  media?: MediaManifest;
  /** For whoever designs the page: a sample, a choice not on sale. */
  note: ReactNode;
};

/**
 * The product a product block shows: `pick` (a product's id) if set, else
 * the page's, else in the editor the sample.
 */
export function usePieceProduct(pick: string | undefined): PieceProduct {
  const editing = useEditing();
  const own = usePageData()?.product ?? null;
  // Picking the page's own product draws it as not picking does.
  const id = pick && pick !== own?.product.id ? pick : "";
  const picked = useQuery({ ...productOptions(id), enabled: !!id });
  // The sample's prices, in the store's currency.
  const currency = useStoreCurrency(editing && !id && !own);
  const sample = useMemo(
    () => sampleStoreIn("product", currency) as PageProduct,
    [currency],
  );
  const answer = picked.data;
  const item = useMemo<PageProduct | null>(
    () =>
      answer
        ? {
            product: answer.product,
            currency: answer.currency,
            checkout: answer.checkout,
            checkoutPreview: answer.checkoutPreview,
          }
        : null,
    [answer],
  );
  if (id) {
    if (item) return { item, own: false, media: answer?.media, note: null };
    return {
      item: null,
      own: false,
      note: picked.isPending ? (
        <StoreNote>Loading the product…</StoreNote>
      ) : (
        <StoreNote warn action={addProducts}>
          This product isn't on sale, so visitors don't see this. Make it
          active, or pick another in the panel.
        </StoreNote>
      ),
    };
  }
  if (own)
    return {
      item: own,
      own: true,
      // Picked, and the very product being previewed: it looks like the
      // page's own, but it's that one on every product's page.
      note:
        pick && editing ? (
          <StoreNote>
            Always shows {own.product.title}, on every product's page.
          </StoreNote>
        ) : null,
    };
  if (!editing) return { item: null, own: false, note: null };
  return {
    item: sample,
    own: false,
    note: (
      <StoreNote>
        This shows a sample product. Pick one in the panel, or put it on the
        Product page to show each product there.
      </StoreNote>
    ),
  };
}

/**
 * A block's own heading (its `heading` prop), typed on the canvas: none on
 * the site when it's cleared.
 */
export function usePieceHeading(
  text: string | undefined,
  placeholder: string,
): ReactNode | null {
  const editing = useEditing();
  if (!editing && !text?.trim()) return null;
  return (
    <EText
      path="heading"
      as="h2"
      className="t-h3 st-piece-heading"
      placeholder={placeholder}
    />
  );
}

/**
 * A product block: its product's piece, drawn by `children`, or nothing on
 * the site when there's no product or `hides` gives a reason ("has no
 * reviews"). The editor shows it faded, with the reason in place of the
 * piece, or over it when it `drawsHidden` (Reviews' sample).
 */
export function ProductPiece({
  found,
  hides,
  drawsHidden,
  narrow,
  id,
  children,
}: {
  found: PieceProduct;
  hides?: (item: PageProduct) => string | null;
  drawsHidden?: boolean;
  narrow?: boolean;
  /** An anchor for the page's links (`buy`), when it shows the page's product. */
  id?: string;
  children: (item: PageProduct) => ReactNode;
}) {
  const editing = useEditing();
  const { item, note, own } = found;
  const placed = {
    narrow,
    // Only the page's own product's block is the page's `#buy` or
    // `#reviews`: one showing another product mustn't take it.
    id: own ? id : undefined,
    className: "st-piece",
  };
  if (!item)
    return editing && note ? <PiecePlaced {...placed} note={note} /> : null;
  const reason = hides?.(item) ?? null;
  if (reason && !editing) return null;
  const hidden = reason ? hiddenNote([reason], "product") : undefined;
  return (
    <PiecePlaced {...placed} note={note} hidden={hidden}>
      <WithMedia media={found.media}>
        {/* The block's own words ("Only {product.stock}") fill in from its
            product, which may be one picked, not the page's. */}
        <PageDataProvider product={own ? undefined : item}>
          {hidden && !drawsHidden ? (
            <p className="t-sm st-meta">{hidden}</p>
          ) : (
            children(item)
          )}
        </PageDataProvider>
      </WithMedia>
    </PiecePlaced>
  );
}

/** A product block's product, in its panel: this page's, or one picked. */
export const productField: Field = {
  type: "store",
  key: "product",
  label: "Product",
  pick: "product",
  empty: "This page's product",
};

/** A product block's own heading, in its panel. */
export const headingField: Field = {
  type: "text",
  key: "heading",
  label: "Heading",
};
