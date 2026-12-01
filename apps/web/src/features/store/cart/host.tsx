/*
 * Where the cart drawer (PRD 93, part B) is drawn, once for the whole app
 * (the router's root), loaded the first time it opens. No stylesheet here:
 * this is in the app's entry, and a stylesheet imported from it would land
 * before Tailwind's and put its layer first. The drawer brings its own.
 */
import { lazy, Suspense } from "react";
import { createPortal } from "react-dom";
import { useCartDrawer } from "./state";

const CartDrawer = lazy(() => import("./drawer"));

/** Draws the drawer while it's open; once for the whole app. */
export function CartHost() {
  const { open } = useCartDrawer();
  return open
    ? createPortal(
        <Suspense fallback={null}>
          <CartDrawer />
        </Suspense>,
        document.body,
      )
    : null;
}
