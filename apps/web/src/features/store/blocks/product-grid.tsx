/*
 * The Product grid block (PRD 93, part A): products from the page's
 * category (on a category page; more from the category on a product
 * page), a category picked in the panel, tags, a hand-picked list or the
 * whole shop. Columns per breakpoint, an order, and optionally filters by
 * option, price and stock, kept in the address so a filtered list can be
 * shared, and Load more. On a category page it can open with the
 * category's breadcrumbs, title, description and the categories beside it.
 */
import {
  categoryPath,
  formatPrice,
  moneyInput,
  moneyProblem,
  optionFilterText,
  type ProductList,
  parseMoney,
  parseOptionFilter,
  type SiteStore,
  type StoreSort,
  shopPath,
  storeSortLabels,
  storeSorts,
  storeTrail,
} from "@repo/contracts";
import {
  keepPreviousData,
  useInfiniteQuery,
  useQuery,
} from "@tanstack/react-query";
import { useRouter, useRouterState } from "@tanstack/react-router";
import { ChevronDown } from "lucide-react";
import {
  type FormEvent,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { AnswerMarkdown } from "../../answers/markdown";
import "../../answers/answers.css";
import { NothingShown } from "../../site/blocks/built-with";
import { cx, PAD_Y, Section, WRAP } from "../../site/blocks/pages/shared";
import { EText, SiteLink, useEditing, useSite } from "../../site/kit/editable";
import { defineBlock } from "../../site/kit/ui";
import {
  categoryCardsOptions,
  categoryParent,
  type GridFilters,
  type GridProps,
  gridFilters,
  gridQuery,
  productListOptions,
  productPagesOptions,
  queryString,
} from "../queries";
import {
  addProducts,
  ProductTile,
  StoreNote,
  type TileOptions,
  WithMedia,
} from "./shared";

export type ProductGridProps = GridProps &
  TileOptions & {
    heading?: string;
    /** On a category page: its trail, title, description and neighbours. */
    intro?: boolean;
    columns?: number;
    columnsTablet?: number;
    columnsMobile?: number;
  };

const filterKeys = ["sort", "options", "min", "max", "stock"] as const;
const noFilters: GridFilters = {
  sort: undefined,
  options: undefined,
  min: undefined,
  max: undefined,
  stock: undefined,
};

/**
 * The grid's filters: in the address on the site, so they can be shared
 * and survive a reload; in the editor, kept on the canvas.
 */
function useFilters(on: boolean) {
  const editing = useEditing();
  const router = useRouter();
  const search = useRouterState({ select: (s) => s.location.searchStr });
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const [local, setLocal] = useState<GridFilters>(noFilters);
  const fromUrl = useMemo(() => gridFilters(search), [search]);
  const filters = !on ? null : editing ? local : fromUrl;
  const set = (next: GridFilters) => {
    if (editing) return setLocal(next);
    const params = new URLSearchParams(search);
    for (const key of filterKeys) params.delete(key);
    const extra = Object.fromEntries(params);
    void router.navigate({
      href: `${pathname}${queryString({ ...extra, ...next })}`,
      replace: true,
      resetScroll: false,
      viewTransition: false,
    });
  };
  return [filters, set] as const;
}

const activeCount = (filters: GridFilters | null) =>
  filters
    ? [
        filters.options,
        filters.min !== undefined || filters.max !== undefined,
        filters.stock,
      ].filter(Boolean).length
    : 0;

/** The neighbouring categories, as chips: "All", then each one. */
function CategoryChips({ store }: { store: SiteStore | undefined }) {
  const parent = categoryParent("current", store);
  const list = useQuery(categoryCardsOptions(parent));
  const category = store?.kind === "category" ? store.category : null;
  const cards = list.data?.categories ?? [];
  if (!cards.length) return null;
  // "All" is the category they're under: this one, its parent, or the shop.
  const all =
    parent === "top"
      ? { href: shopPath, current: !category, name: "All products" }
      : parent === category?.id
        ? {
            href: categoryPath(category.slug),
            current: true,
            name: `All ${category.title.toLowerCase()}`,
          }
        : {
            href: category?.parent
              ? categoryPath(category.parent.slug)
              : shopPath,
            current: false,
            name: category?.parent
              ? `All ${category.parent.title.toLowerCase()}`
              : "All products",
          };
  return (
    <nav aria-label="Categories">
      <ul className="st-chips">
        <li>
          <SiteLink
            href={all.href}
            className="st-chip-link"
            aria-current={all.current ? "page" : undefined}
          >
            {all.name}
          </SiteLink>
        </li>
        {cards.map((card) => (
          <li key={card.id}>
            <SiteLink
              href={categoryPath(card.slug)}
              className="st-chip-link"
              aria-current={card.id === category?.id ? "page" : undefined}
            >
              {card.title}
            </SiteLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}

function Intro({ store }: { store: SiteStore | undefined }) {
  const editing = useEditing();
  const category = store?.kind === "category" ? store.category : null;
  const title = category?.title ?? "Shop";
  const trail = store ? storeTrail(store) : [];
  return (
    <div className="st-head">
      {editing && !store && (
        <StoreNote>
          Each category's page shows its own title, description and products
          here; /shop shows every product.
        </StoreNote>
      )}
      {trail.length > 1 && (
        <nav aria-label="Breadcrumb" className="st-crumbs">
          <ol style={{ marginBottom: 0 }}>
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
      )}
      <h1 className="t-h2">{title}</h1>
      {category?.description.trim() && (
        <div className="st-intro t-lg">
          <AnswerMarkdown body={category.description} />
        </div>
      )}
      <CategoryChips store={store} />
    </div>
  );
}

/** Option, price and stock filters, and the order. */
function Toolbar({
  data,
  filters,
  onChange,
  total,
}: {
  data: ProductList | undefined;
  filters: GridFilters;
  onChange: (next: GridFilters) => void;
  total: number;
}) {
  const id = useId();
  const currency = data?.currency ?? "GBP";
  const chosen = parseOptionFilter(filters.options);
  const facets = data?.facets.options ?? [];
  const setOption = (name: string, value: string, on: boolean) => {
    const key = name.toLowerCase();
    const others = chosen.filter((each) => each.name.toLowerCase() !== key);
    const mine =
      chosen.find((each) => each.name.toLowerCase() === key)?.values ?? [];
    const values = on
      ? [...mine, value]
      : mine.filter((each) => each !== value);
    onChange({
      ...filters,
      options: optionFilterText([...others, { name, values }]) || undefined,
    });
  };
  const [min, setMin] = useState(
    filters.min !== undefined ? moneyInput(filters.min, currency) : "",
  );
  const [max, setMax] = useState(
    filters.max !== undefined ? moneyInput(filters.max, currency) : "",
  );
  useEffect(() => {
    setMin(filters.min !== undefined ? moneyInput(filters.min, currency) : "");
    setMax(filters.max !== undefined ? moneyInput(filters.max, currency) : "");
  }, [filters.min, filters.max, currency]);
  const minValue = parseMoney(min, currency);
  const maxValue = parseMoney(max, currency);
  // An amount that isn't one, or could be read two ways ("1,250"), says
  // why and filters nothing.
  const priceError =
    minValue === undefined
      ? moneyProblem(min, currency)
      : maxValue === undefined
        ? moneyProblem(max, currency)
        : minValue !== null && maxValue !== null && minValue > maxValue
          ? "The lowest price is above the highest"
          : null;
  const applyPrice = (event: FormEvent) => {
    event.preventDefault();
    if (priceError) return;
    onChange({
      ...filters,
      min: minValue ?? undefined,
      max: maxValue ?? undefined,
    });
  };
  const priced = filters.min !== undefined || filters.max !== undefined;
  const any = activeCount(filters) > 0;
  const range = data?.facets.price;
  return (
    <div className="st-tools">
      <p className="st-tools-count t-sm" aria-live="polite">
        {total === 1 ? "1 product" : `${total} products`}
      </p>
      {facets.map((facet) => {
        const picked =
          chosen.find(
            (each) => each.name.toLowerCase() === facet.name.toLowerCase(),
          )?.values ?? [];
        return (
          <details
            key={facet.name}
            className="st-filter"
            data-active={picked.length > 0 || undefined}
          >
            <summary>
              {facet.name}
              {picked.length > 0 && ` (${picked.length})`}
              <ChevronDown size={14} aria-hidden="true" />
            </summary>
            <fieldset className="st-filter-panel">
              <legend className="st-sr">{facet.name}</legend>
              {facet.values.map((value) => (
                <label key={value}>
                  <input
                    type="checkbox"
                    checked={picked.includes(value)}
                    onChange={(event) =>
                      setOption(facet.name, value, event.target.checked)
                    }
                  />
                  {value}
                </label>
              ))}
            </fieldset>
          </details>
        );
      })}
      {range && (
        <details className="st-filter" data-active={priced || undefined}>
          <summary>
            Price
            {priced && " (1)"}
            <ChevronDown size={14} aria-hidden="true" />
          </summary>
          <form className="st-filter-panel" onSubmit={applyPrice}>
            <label htmlFor={`${id}-min`} className="grid! gap-1!">
              From
              <input
                id={`${id}-min`}
                type="text"
                inputMode="decimal"
                placeholder={moneyInput(range.min, currency)}
                value={min}
                onChange={(event) => setMin(event.target.value)}
              />
            </label>
            <label htmlFor={`${id}-max`} className="grid! gap-1!">
              To
              <input
                id={`${id}-max`}
                type="text"
                inputMode="decimal"
                placeholder={moneyInput(range.max, currency)}
                value={max}
                onChange={(event) => setMax(event.target.value)}
              />
            </label>
            {priceError && (min || max) ? (
              <p role="alert" className="t-sm" style={{ color: "#b42318" }}>
                {priceError}
              </p>
            ) : (
              <p className="t-sm st-meta">
                {formatPrice(range.min, currency)} to{" "}
                {formatPrice(range.max, currency)}
              </p>
            )}
            <button
              type="submit"
              className="site-btn"
              data-variant="dark"
              style={{ padding: "4px 16px" }}
            >
              Apply
            </button>
          </form>
        </details>
      )}
      <label className="st-toggle">
        <input
          type="checkbox"
          checked={filters.stock === "in"}
          onChange={(event) =>
            onChange({
              ...filters,
              stock: event.target.checked ? "in" : undefined,
            })
          }
        />
        In stock
      </label>
      <label htmlFor={`${id}-sort`} className="st-sr">
        Sort by
      </label>
      <select
        id={`${id}-sort`}
        className="st-select"
        value={filters.sort ?? data?.sort ?? "manual"}
        onChange={(event) =>
          onChange({ ...filters, sort: event.target.value as StoreSort })
        }
      >
        {storeSorts.map((sort) => (
          <option key={sort} value={sort}>
            {storeSortLabels[sort]}
          </option>
        ))}
      </select>
      {any && (
        <button
          type="button"
          className="st-clear"
          onClick={() => onChange({ ...noFilters, sort: filters.sort })}
        >
          Clear filters
        </button>
      )}
    </div>
  );
}

/** What the editor says when the grid has nothing to show, and why. */
function emptyNote(props: ProductGridProps, store: SiteStore | undefined) {
  const source = props.source ?? "current";
  if (source === "category" && !props.category)
    return "Choose a category in the panel.";
  if (source === "tags" && !props.tags?.trim())
    return "Enter the tags to show, separated by commas, in the panel.";
  if (source === "picked" && !props.products?.length)
    return "Add the products to show in the panel.";
  if (source === "current" && store?.kind === "product")
    return "Nothing else in this product's category is on sale, so visitors don't see this section.";
  return "No products on sale here yet, so visitors don't see this section. Add products and make them active in Admin → Store.";
}

function ProductGridView(props: ProductGridProps) {
  const {
    columns = 3,
    columnsTablet = 2,
    columnsMobile = 2,
    ratio = "portrait",
    hoverImage = true,
    showBadges = true,
    intro = false,
    filters: showFilters = false,
    loadMore = false,
    heading,
  } = props;
  const editing = useEditing();
  const { store } = useSite();
  const [filters, setFilters] = useFilters(showFilters);
  const clamp = (value: number, max: number) =>
    Math.min(max, Math.max(1, Math.round(Number(value)) || 1));
  const query = gridQuery(props, store, filters);
  const single = useQuery({
    ...productListOptions(query),
    enabled: !loadMore,
    placeholderData: keepPreviousData,
  });
  const paged = useInfiniteQuery({
    ...productPagesOptions(query),
    enabled: loadMore,
    placeholderData: keepPreviousData,
  });
  const pages: ProductList[] = loadMore
    ? (paged.data?.pages ?? [])
    : single.data
      ? [single.data]
      : [];
  const first = pages[0];
  const items = pages.flatMap((page) => page.items);
  const total = first?.total ?? 0;
  const source = loadMore ? paged.data : single.data;
  // biome-ignore lint/correctness/useExhaustiveDependencies: pages comes from source
  const media = useMemo(
    () => Object.assign({}, ...pages.map((page) => page.media ?? {})),
    [source],
  );
  const pending = loadMore ? paged.isPending : single.isPending;
  // Focus moves to the first new card after Load more, for keyboards.
  const list = useRef<HTMLUListElement>(null);
  const before = useRef<number | null>(null);
  useEffect(() => {
    if (before.current === null || items.length <= before.current) return;
    const cards = list.current?.querySelectorAll<HTMLElement>(".st-card");
    cards?.[before.current]?.focus();
    before.current = null;
  }, [items.length]);
  const onStorePage = !!store;
  const filtered = activeCount(filters) > 0;
  const showIntro = intro && (store?.kind === "category" || editing);
  // Visitors see an empty grid only where it's the page's point; anywhere
  // else nothing, and the "Built with" band under it goes too.
  if (!editing && !pending && items.length === 0 && !filtered) {
    if (!(onStorePage && store?.kind === "category")) return <NothingShown />;
  }
  const cardHeading = showIntro || heading ? "h3" : "h2";
  return (
    <Section style={{ background: "#fff" }}>
      <div className={cx(WRAP, PAD_Y)}>
        {showIntro ? (
          <Intro store={store} />
        ) : (
          (heading || editing) && (
            <div className="st-head">
              <EText
                path="heading"
                as="h2"
                className="t-h4"
                placeholder="Add a heading"
              />
            </div>
          )
        )}
        {editing && (props.source ?? "current") === "current" && !store && (
          <div className="mb-6">
            <StoreNote>
              On a category page this shows the category's products; on a
              product page, more from its category. Here it shows every product.
            </StoreNote>
          </div>
        )}
        {filters && (
          <Toolbar
            data={first}
            filters={filters}
            onChange={setFilters}
            total={total}
          />
        )}
        {items.length > 0 ? (
          <WithMedia media={media}>
            <ul
              ref={list}
              className="st-grid"
              style={
                {
                  "--st-cols": clamp(columns, 6),
                  "--st-cols-tablet": clamp(columnsTablet, 4),
                  "--st-cols-mobile": clamp(columnsMobile, 2),
                } as never
              }
            >
              {items.map((product) => (
                <li key={product.id} className="flex min-w-0">
                  <ProductTile
                    product={product}
                    currency={first?.currency ?? "GBP"}
                    ratio={ratio}
                    hoverImage={hoverImage}
                    showBadges={showBadges}
                    heading={cardHeading}
                  />
                </li>
              ))}
            </ul>
          </WithMedia>
        ) : pending ? (
          editing ? (
            <StoreNote>Loading products…</StoreNote>
          ) : null
        ) : filtered ? (
          <div className="st-empty">
            <p className="t-body">No products match these filters.</p>
            <button
              type="button"
              className="st-clear"
              onClick={() => setFilters({ ...noFilters, sort: filters?.sort })}
            >
              Clear filters
            </button>
          </div>
        ) : editing ? (
          <StoreNote warn action={addProducts}>
            {emptyNote(props, store)}
          </StoreNote>
        ) : (
          <div className="st-empty">
            <p className="t-body">
              {store?.kind === "category" && store.category
                ? "There's nothing in this category yet. Come back soon."
                : "There's nothing in the shop yet. Come back soon."}
            </p>
          </div>
        )}
        {loadMore && items.length > 0 && (
          <div className="st-more">
            <p className="t-sm" aria-live="polite">
              Showing {items.length} of {total}
            </p>
            {paged.hasNextPage && (
              <button
                type="button"
                className="site-btn"
                data-variant="outline-dark"
                disabled={paged.isFetchingNextPage}
                onClick={() => {
                  before.current = items.length;
                  void paged.fetchNextPage();
                }}
              >
                {paged.isFetchingNextPage ? "Loading…" : "Load more"}
              </button>
            )}
          </div>
        )}
      </div>
    </Section>
  );
}

export const ProductGrid = defineBlock(ProductGridView, {
  label: "Product grid",
  fields: [
    { type: "toggle", key: "intro", label: "Category title", fallback: false },
    {
      type: "choice",
      key: "source",
      label: "Products",
      options: [
        ["current", "This page's"],
        ["all", "Every product"],
        ["category", "A category"],
        ["tags", "Tagged"],
        ["picked", "Hand-picked"],
      ],
    },
    {
      type: "store",
      key: "category",
      label: "Category",
      pick: "category",
      when: ["source", ["category"]],
    },
    {
      type: "text",
      key: "tags",
      label: "Tags",
      placeholder: "new, summer",
      when: ["source", ["tags"]],
    },
    {
      type: "store",
      key: "products",
      label: "Products, in order",
      pick: "products",
      when: ["source", ["picked"]],
    },
    {
      type: "choice",
      key: "sort",
      label: "Order",
      options: [
        ["__none", "The source's"],
        ...storeSorts.map((sort): [string, string] => [
          sort,
          storeSortLabels[sort],
        ]),
      ],
    },
    { type: "number", key: "limit", label: "Products shown", min: 1, max: 48 },
    { type: "number", key: "columns", label: "Columns", min: 1, max: 6 },
    {
      type: "number",
      key: "columnsTablet",
      label: "Columns, tablet",
      min: 1,
      max: 4,
    },
    {
      type: "number",
      key: "columnsMobile",
      label: "Columns, phone",
      min: 1,
      max: 2,
    },
    {
      type: "choice",
      key: "ratio",
      label: "Images",
      options: [
        ["portrait", "Portrait"],
        ["square", "Square"],
        ["landscape", "Wide"],
      ],
    },
    { type: "toggle", key: "filters", label: "Filters", fallback: false },
    { type: "toggle", key: "loadMore", label: "Load more", fallback: false },
    {
      type: "toggle",
      key: "hoverImage",
      label: "Second image on hover",
      fallback: true,
    },
    { type: "toggle", key: "showBadges", label: "Badges", fallback: true },
  ],
});
