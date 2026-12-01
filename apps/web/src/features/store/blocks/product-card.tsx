/*
 * The Product card block (PRD 93, part A): one product picked in the panel,
 * as the shop's cards show it: its cover (the second image on hover), title,
 * price with the "was" price, and Sale or Sold out. For featuring a product
 * on any page.
 */
import { productStatusLabels, productSummary } from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import { cx, PAD_Y, Section, WRAP } from "../../site/blocks/pages/shared";
import { useEditing } from "../../site/kit/editable";
import { defineBlock } from "../../site/kit/ui";
import { adminProductOptions, productOptions } from "../queries";
import {
  addProducts,
  ProductTile,
  StoreNote,
  type TileOptions,
  WithMedia,
} from "./shared";

export type ProductCardProps = TileOptions & {
  /** A product's id, from the panel. */
  product?: string;
  /** How wide it shows: one card, or a wide card with room around it. */
  width?: "narrow" | "wide";
};

/** Why the editor shows nothing where the product would be. */
function Missing({ id }: { id: string }) {
  const admin = useQuery({ ...adminProductOptions(id), retry: false });
  if (admin.isPending) return <StoreNote>Loading the product…</StoreNote>;
  if (!admin.data)
    return (
      <StoreNote warn>
        This product was deleted. Choose another in the panel.
      </StoreNote>
    );
  return (
    <StoreNote
      warn
      action={{
        label: "Edit it",
        href: `/admin/store/products/${encodeURIComponent(id)}`,
      }}
    >
      {`“${admin.data.title}” is ${productStatusLabels[admin.data.status].toLowerCase()}, so visitors don't see this card. Make it active to show it.`}
    </StoreNote>
  );
}

function ProductCardView({
  product: id = "",
  ratio = "portrait",
  hoverImage = true,
  showBadges = true,
  width = "narrow",
}: ProductCardProps) {
  const editing = useEditing();
  const found = useQuery({ ...productOptions(id), enabled: Boolean(id) });
  const data = found.data;
  if (!data && !editing) return null;
  const body = !id ? (
    <StoreNote warn action={addProducts}>
      Choose a product in the panel. It shows as the shop's cards do.
    </StoreNote>
  ) : data ? (
    <WithMedia media={data.media}>
      <ProductTile
        product={productSummary(data.product, data.product.variants)}
        currency={data.currency}
        ratio={ratio}
        hoverImage={hoverImage}
        showBadges={showBadges}
        sizes={
          width === "wide"
            ? "(max-width: 810px) 100vw, 50vw"
            : "(max-width: 480px) 100vw, 360px"
        }
      />
    </WithMedia>
  ) : found.isPending ? (
    <StoreNote>Loading the product…</StoreNote>
  ) : (
    <Missing id={id} />
  );
  return (
    <Section style={{ background: "#fff" }}>
      <div className={cx(WRAP, PAD_Y)}>
        <div
          className={cx(
            "mx-auto w-full",
            width === "wide" ? "max-w-[720px]" : "max-w-[360px]",
          )}
        >
          {body}
        </div>
      </div>
    </Section>
  );
}

export const ProductCard = defineBlock(ProductCardView, {
  label: "Product card",
  fields: [
    { type: "store", key: "product", label: "Product", pick: "product" },
    {
      type: "choice",
      key: "ratio",
      label: "Image",
      options: [
        ["portrait", "Portrait"],
        ["square", "Square"],
        ["landscape", "Wide"],
      ],
    },
    {
      type: "choice",
      key: "width",
      label: "Width",
      options: [
        ["narrow", "Narrow"],
        ["wide", "Wide"],
      ],
    },
    {
      type: "toggle",
      key: "hoverImage",
      label: "Second image on hover",
      fallback: true,
    },
    { type: "toggle", key: "showBadges", label: "Badges", fallback: true },
  ],
});
