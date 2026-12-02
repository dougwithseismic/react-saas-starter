/*
 * A bundle on its product page (PRD 93, part D1): What's included, with a
 * picker for each item the buyer chooses the variant of, what the items
 * cost bought separately (only when that's more than the bundle), and for
 * a signed-in buyer, which items they already have (a note; it changes
 * nothing). Any other product links to the bundles on sale that hold it.
 * Part D2: a plan item (months of it, or the subscription buying starts),
 * and the buyer's fair upgrade price when the owner turned it on.
 */
import {
  bundleSaving,
  bundleSeparately,
  formatPrice,
  type PublicBundle,
  type PublicBundleItem,
  type PublicProduct,
  plans,
  productPath,
} from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import { useId } from "react";
import { sessionOptions } from "../../auth/queries";
import { SiteLink } from "../../site/kit/editable";
import { bundleOwnedOptions } from "../queries";

export type BundlePicks = Record<string, string>;

/**
 * The item's own words: what it is, and the variant it comes as. One that
 * isn't live (no page) has only its placeholder title.
 */
function itemNote(item: PublicBundleItem) {
  if (item.kind === "plan" && item.plan)
    return (item.months ?? null) === null
      ? `Starts your ${plans[item.plan].name} subscription (${plans[item.plan].price}), on your workspace until you cancel`
      : "On your workspace, prepaid: nothing renews, it just ends";
  if (!item.path) return null;
  if (item.kind === "course") return "Course, on your account for good";
  const fixed =
    item.options.length === 0 || item.variants.length === 1
      ? item.variants[0]
      : undefined;
  const what =
    item.productKind === "digital" ? "Download" : "Ships with your order";
  return fixed?.options.length ? `${fixed.options.join(" / ")}. ${what}` : what;
}

/** The buyer picks this item's variant: a whole product with several. */
export const choosable = (item: PublicBundleItem) =>
  item.kind === "product" &&
  item.options.length > 0 &&
  item.variants.length > 1;

/** The items still to pick, by title. */
export const unpicked = (bundle: PublicBundle, picks: BundlePicks) =>
  bundle.items
    .filter((item) => choosable(item) && !picks[item.id])
    .map((item) => item.title);

/** What a signed-in buyer already has of the bundle (their own page only). */
function useOwned(product: PublicProduct, on: boolean) {
  const session = useQuery({ ...sessionOptions, enabled: on });
  const signedIn = !!session.data?.user;
  const owned = useQuery({
    ...bundleOwnedOptions(product.slug),
    enabled: on && signedIn,
  });
  return owned.data ?? { owned: [] };
}

export function BundleIncludes({
  product,
  bundle,
  currency,
  price,
  picks,
  onPick,
  ownPage,
}: {
  product: PublicProduct;
  bundle: PublicBundle;
  currency: string;
  /** The bundle's own price. */
  price: number | null;
  picks: BundlePicks;
  onPick: (itemId: string, variantId: string) => void;
  /** Its own page, live: the buyer's own notes load. */
  ownPage: boolean;
}) {
  const uid = useId();
  const { owned, upgrade } = useOwned(product, ownPage);
  const saving = bundleSaving(price, bundleSeparately(bundle.items, picks));
  const plan = bundle.items.find((item) => item.kind === "plan");
  const course = bundle.items.some((item) => item.kind === "course");
  return (
    <section className="st-bundle" aria-labelledby={`${uid}-title`}>
      <h2 id={`${uid}-title`} className="st-label">
        What's included
      </h2>
      <ul className="st-bundle-items">
        {bundle.items.map((item) => {
          const picker = choosable(item);
          const note = itemNote(item);
          const optionNames = item.options.map((option) => option.name);
          const label = `${item.title}: ${optionNames.join(" and ").toLowerCase()}`;
          return (
            <li key={item.id} className="st-bundle-item">
              <div className="st-bundle-thumb">
                {item.image ? (
                  <img
                    src={item.image}
                    alt=""
                    loading="lazy"
                    width={56}
                    height={56}
                  />
                ) : null}
              </div>
              <div className="st-bundle-body">
                <p className="st-bundle-title">
                  {item.quantity > 1 && (
                    <span className="st-bundle-qty">{item.quantity} × </span>
                  )}
                  {item.path ? (
                    <SiteLink href={item.path}>{item.title}</SiteLink>
                  ) : (
                    item.title
                  )}
                </p>
                {note && <p className="t-sm st-meta">{note}</p>}
                {picker && (
                  <select
                    className="st-select st-bundle-pick"
                    aria-label={label}
                    value={picks[item.id] ?? ""}
                    onChange={(event) => onPick(item.id, event.target.value)}
                  >
                    <option value="" disabled>
                      Choose {optionNames.join(" and ").toLowerCase()}
                    </option>
                    {item.variants.map((variant) => {
                      const out = !variant.available || !variant.inStock;
                      return (
                        <option
                          key={variant.id}
                          value={variant.id}
                          disabled={out}
                        >
                          {variant.options.join(" / ")}
                          {out ? " (sold out)" : ""}
                        </option>
                      );
                    })}
                  </select>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {saving !== null && (
        <p className="st-bundle-separately">
          If bought separately{" "}
          <s className="st-bundle-was">{formatPrice(saving, currency)}</s>
        </p>
      )}
      {owned.length > 0 && (
        <p className="st-bundle-owned" role="note">
          You already have: {owned.map((item) => item.title).join(", ")}. The
          bundle still includes {owned.length === 1 ? "it" : "them"}.
          {upgrade &&
            ` Your price is ${formatPrice(upgrade.price, currency)}: its ${formatPrice(upgrade.was, currency)} less what you paid for them.`}
        </p>
      )}
      {bundle.startsSubscription && plan?.plan && (
        <p className="t-sm st-meta">
          Paying starts your {plans[plan.plan].name} subscription: the first
          payment is the bundle with the plan's first month, then the plan
          renews until you cancel.
        </p>
      )}
      {bundle.needsAccount && (
        <p className="t-sm st-meta">
          {plan && course
            ? "The course goes on your account and the plan on your workspace, so sign in before you check out."
            : plan
              ? "The plan goes on your workspace, so sign in before you check out."
              : "The course goes on your account, so sign in before you check out."}
        </p>
      )}
    </section>
  );
}

/** "Get it in a bundle": the bundles on sale that hold this product. */
export function InBundles({
  bundles,
  currency,
}: {
  bundles: NonNullable<PublicProduct["inBundles"]>;
  currency: string;
}) {
  if (!bundles.length) return null;
  return (
    <div className="st-in-bundles">
      <p className="st-label">Get it in a bundle</p>
      <ul>
        {bundles.map((bundle) => (
          <li key={bundle.slug}>
            <SiteLink href={productPath(bundle.slug)}>{bundle.title}</SiteLink>
            {bundle.price !== null && (
              <span className="st-meta">
                {" "}
                {formatPrice(bundle.price, currency)}
              </span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
