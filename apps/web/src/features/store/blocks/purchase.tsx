/*
 * Where buying mounts (PRD 93). Part A shows the catalogue and sells
 * nothing, so this renders nothing: no buttons that don't work. Part B
 * (cart and checkout) replaces the body with Add to cart and Buy now.
 * ProductDetails renders it once, under the quantity, with everything a
 * purchase needs: the product, the combination picked (null until every
 * option has a value) and how many.
 */
import type { PublicProduct, PublicVariant } from "@repo/contracts";
import type { ReactNode } from "react";

export type PurchaseProps = {
  product: PublicProduct;
  /** The combination picked; null while an option has no value. */
  variant: PublicVariant | null;
  quantity: number;
  currency: string;
  /** Whether that combination can be bought now: offered, and in stock or sold when out. */
  available: boolean;
  /** In the editor: show what's there without acting on it. */
  editing: boolean;
};

export function ProductPurchase(_props: PurchaseProps): ReactNode {
  return null;
}
