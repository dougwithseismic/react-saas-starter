/*
 * The Category list block (PRD 93, part A): the shop's categories as cards
 * with their image and how many products each holds, or as a row of chips.
 * The top level, the page's own (on a category page, the ones under it or
 * beside it), or the ones under a category picked in the panel.
 */
import { categoryPath, plainText } from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import { cx, PAD_Y, Section, WRAP } from "../../site/blocks/pages/shared";
import { EText, SiteLink, useEditing, useSite } from "../../site/kit/editable";
import { MediaImg } from "../../site/kit/media";
import { defineBlock } from "../../site/kit/ui";
import { categoryCardsOptions, listParent } from "../queries";
import { addProducts, StoreNote, WithMedia } from "./shared";

export type CategoryListProps = {
  heading?: string;
  parent?: "top" | "current" | "category";
  /** For "category": the category whose subcategories show. */
  category?: string;
  layout?: "cards" | "chips";
  columns?: number;
  showCounts?: boolean;
  showImages?: boolean;
};

const products = (count: number) =>
  count === 1 ? "1 product" : `${count} products`;

function CategoryListView(props: CategoryListProps) {
  const {
    layout = "cards",
    columns = 3,
    showCounts = true,
    showImages = true,
    heading,
  } = props;
  const editing = useEditing();
  const { store } = useSite();
  const parent = listParent(props, store);
  const list = useQuery(categoryCardsOptions(parent));
  const cards = list.data?.categories ?? [];
  const current = store?.kind === "category" ? store.category?.id : undefined;
  if (!editing && cards.length === 0) return null;
  const cols = Math.min(6, Math.max(1, Math.round(Number(columns)) || 3));
  return (
    <Section style={{ background: "#fff" }}>
      <div className={cx(WRAP, PAD_Y)}>
        {(heading || editing) && (
          <div className="st-head">
            <EText
              path="heading"
              as="h2"
              className="t-h4"
              placeholder="Add a heading"
            />
          </div>
        )}
        {editing && props.parent === "current" && !store && (
          <div className="mb-6">
            <StoreNote>
              On a category page this shows the categories under it (or beside
              it); elsewhere, the top level.
            </StoreNote>
          </div>
        )}
        {cards.length === 0 ? (
          list.isPending ? (
            <StoreNote>Loading categories…</StoreNote>
          ) : (
            <StoreNote warn action={addProducts}>
              {props.parent === "category" && !props.category
                ? "Choose a category in the panel."
                : "No categories to show here yet, so visitors don't see this section. Add them in Admin → Store → Categories."}
            </StoreNote>
          )
        ) : layout === "chips" ? (
          <nav aria-label={heading || "Categories"}>
            <ul className="st-chips">
              {cards.map((card) => (
                <li key={card.id}>
                  <SiteLink
                    href={categoryPath(card.slug)}
                    className="st-chip-link"
                    aria-current={card.id === current ? "page" : undefined}
                  >
                    {card.title}
                    {showCounts && <span>{card.count}</span>}
                  </SiteLink>
                </li>
              ))}
            </ul>
          </nav>
        ) : (
          <WithMedia media={list.data?.media}>
            <ul
              className="st-cats"
              style={
                {
                  "--st-cols": cols,
                  "--st-cols-tablet": Math.min(cols, 2),
                } as never
              }
            >
              {cards.map((card) => {
                const image = showImages && card.image;
                const about = plainText(card.description);
                return (
                  <li key={card.id} className="flex min-w-0">
                    <SiteLink
                      href={categoryPath(card.slug)}
                      className="st-cat w-full"
                      data-plain={image ? undefined : true}
                      aria-current={card.id === current ? "page" : undefined}
                    >
                      {image && (
                        <span className="st-cat-media block">
                          <MediaImg
                            src={card.image}
                            alt=""
                            sizes="(max-width: 480px) 100vw, (max-width: 810px) 50vw, 33vw"
                          />
                        </span>
                      )}
                      <div className="grid gap-1">
                        <h3 className="t-h6">{card.title}</h3>
                        {showCounts && (
                          <span
                            className="t-sm"
                            style={{ color: "var(--muted)" }}
                          >
                            {products(card.count)}
                          </span>
                        )}
                        {!image && about && (
                          <span
                            className="t-sm line-clamp-2"
                            style={{ color: "var(--muted)" }}
                          >
                            {about}
                          </span>
                        )}
                      </div>
                    </SiteLink>
                  </li>
                );
              })}
            </ul>
          </WithMedia>
        )}
      </div>
    </Section>
  );
}

export const CategoryList = defineBlock(CategoryListView, {
  label: "Category list",
  fields: [
    {
      type: "choice",
      key: "parent",
      label: "Categories",
      options: [
        ["top", "Top level"],
        ["current", "This page's"],
        ["category", "Under one"],
      ],
    },
    {
      type: "store",
      key: "category",
      label: "Category",
      pick: "category",
      when: ["parent", ["category"]],
    },
    {
      type: "choice",
      key: "layout",
      label: "Layout",
      options: [
        ["cards", "Cards"],
        ["chips", "Chips"],
      ],
    },
    {
      type: "number",
      key: "columns",
      label: "Columns",
      min: 1,
      max: 6,
    },
    {
      type: "toggle",
      key: "showCounts",
      label: "Product counts",
      fallback: true,
    },
    { type: "toggle", key: "showImages", label: "Images", fallback: true },
  ],
});
