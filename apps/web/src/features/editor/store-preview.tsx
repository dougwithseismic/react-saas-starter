/*
 * Previewing a store page (PRD 156, part A1): which product the page
 * editor draws the Product page with, or which category the Category page,
 * in a bar over the canvas, as an event design's (PRD 155). Every product
 * with a page is listed, drafts too, with a made-up one to design with; the
 * categories with /shop. Nothing is saved: the choice is the address's
 * `?product=` or `?category=`, so a link opens the page with the same one.
 */
import {
  categoryFieldValue,
  categoryPath,
  type Page,
  type PageProduct,
  productFieldValue,
  productPath,
  productStatusLabels,
  type SiteStore,
  type StorePageKind,
  type StorePagePreview,
  shopPath,
  storePageKindOf,
} from "@repo/contracts";
import { Tooltip } from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { FolderOpen, Pencil, ShoppingBag } from "lucide-react";
import { useMemo } from "react";
import {
  sampleProduct,
  sampleStoreIn,
  useStoreCurrency,
} from "../store/blocks/sample";
import { storePagePreviewOptions } from "../store/queries";
import { linkClass, PreviewingBar } from "./previewing-bar";
import { patchEditorSearch } from "./search";

/** `?product=` for the made-up product: no address starts with `_`. */
const sampleChoice = "_sample";
/** `?category=` for /shop, every product. */
const shopChoice = "_shop";

function usePreview(kind: StorePageKind | undefined) {
  const chosen = useSearch({
    strict: false,
    select: (search: { product?: string; category?: string }) =>
      kind === "category" ? search.category : search.product,
  });
  const made = chosen === sampleChoice || chosen === shopChoice;
  const preview = useQuery({
    ...storePagePreviewOptions(kind ?? "product", made ? undefined : chosen),
    enabled: !!kind && !made,
  });
  // The sample's prices are in the store's currency.
  const currency = useStoreCurrency(!!kind);
  return { chosen, made, preview, currency };
}

/** What the canvas shows: the one chosen, else the made-up one or /shop. */
function shownStore(
  kind: StorePageKind,
  made: boolean,
  data: StorePagePreview | undefined,
  currency: string | undefined,
): SiteStore {
  if (made || !data?.shown) return sampleStoreIn(kind, currency);
  return data.shown;
}

/**
 * What the editor's canvas gets as a store page's product or category:
 * the chosen one, the made-up product (when chosen, or with none to show:
 * an empty shop, the demo viewer) or /shop; nothing on any other page.
 */
export function useStorePreview(page: Page): SiteStore | undefined {
  const kind = storePageKindOf(page.slug);
  const { made, preview, currency } = usePreview(kind);
  const data = preview.data;
  return useMemo(
    () => (kind ? shownStore(kind, made, data, currency) : undefined),
    [kind, made, data, currency],
  );
}

type Item = StorePagePreview["items"][number];

/** "On sale", "Draft" or "Archived". */
const statusWords = (item: Item) =>
  item.status === "active" ? "On sale" : productStatusLabels[item.status];

/**
 * The bar over the Product or Category page's canvas: which one fills its
 * fields in, to change it, and links to its page and to edit it.
 */
export function StorePreviewBar({ page }: { page: Page }) {
  const kind = storePageKindOf(page.slug);
  const navigate = useNavigate();
  const { made, preview, currency } = usePreview(kind);
  if (!kind) return null;
  const items = preview.data?.items ?? [];
  const store = shownStore(kind, made, preview.data, currency);
  const choose = (next: string) =>
    patchEditorSearch(navigate, { [kind]: next });
  const choice = (item: Item) => ({
    value: item.slug,
    title: item.title,
    detail:
      kind === "category"
        ? item.status === "draft"
          ? "Draft"
          : ""
        : statusWords(item),
  });
  if (kind === "category") {
    const category = store.category ?? null;
    return (
      <PreviewingBar
        source="category"
        value={category?.slug ?? shopChoice}
        label={category?.title ?? "Shop"}
        detail={
          category
            ? `${categoryFieldValue({ category }, "count")}${store.preview ? " · Draft" : ""}`
            : "Every product, at /shop"
        }
        image={category?.image}
        icon={<FolderOpen aria-hidden className="size-4" />}
        tooltip="The category this page is filled in with: blue words on the canvas come from it. Nothing is saved."
        noun="categories"
        groups={[
          {
            choices: [
              { value: shopChoice, title: "Shop", detail: "Every product" },
            ],
          },
          { heading: "Categories", choices: items.map(choice) },
        ]}
        footer={
          preview.isSuccess && items.length === 0
            ? "No categories yet: add one in Admin → Store → Categories."
            : undefined
        }
        onChoose={choose}
        open={{
          href: category ? categoryPath(category.slug) : shopPath,
          label: "Open this page",
        }}
        edit={
          category ? (
            <Tooltip content="Edit the categories" side="bottom">
              <Link
                to="/admin/store/categories"
                target="_blank"
                aria-label="Edit the categories"
                className={linkClass}
              >
                <Pencil aria-hidden className="size-3.5" />
              </Link>
            </Tooltip>
          ) : undefined
        }
      />
    );
  }
  const product = store.product ?? sampleProduct;
  const real = !made && !!preview.data?.shown;
  const price = productFieldValue(store as PageProduct, "price");
  const listed = real && items.find((item) => item.slug === product.slug);
  const detail = real
    ? [price, listed ? statusWords(listed) : store.preview ? "Draft" : ""]
        .filter(Boolean)
        .join(" · ")
    : `${price} · made up, to design with`;
  const onSale = items.filter((item) => item.status === "active");
  const others = items.filter((item) => item.status !== "active");
  return (
    <PreviewingBar
      source="product"
      value={real ? product.slug : sampleChoice}
      label={real ? product.title : "Sample product"}
      detail={detail}
      image={product.media[0]?.src}
      icon={<ShoppingBag aria-hidden className="size-4" />}
      tooltip="The product this page is filled in with: blue words on the canvas come from it. Nothing is saved."
      noun="products"
      groups={[
        {
          choices: [
            {
              value: sampleChoice,
              title: "Sample product",
              detail: "Made up, to design with",
            },
          ],
        },
        { heading: "On sale", choices: onSale.map(choice) },
        { heading: "Drafts and archived", choices: others.map(choice) },
      ]}
      footer={
        preview.isSuccess && items.length === 0
          ? "No products yet: add one in Admin → Store."
          : undefined
      }
      onChoose={choose}
      open={
        real
          ? {
              href: productPath(product.slug),
              label: "Open this product's page",
            }
          : undefined
      }
      edit={
        real ? (
          <Tooltip content="Edit this product" side="bottom">
            <Link
              to="/admin/store/products/$productId"
              params={{ productId: product.id }}
              target="_blank"
              aria-label="Edit this product"
              className={linkClass}
            >
              <Pencil aria-hidden className="size-3.5" />
            </Link>
          </Tooltip>
        ) : undefined
      }
    />
  );
}
