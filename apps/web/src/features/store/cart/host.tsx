/*
 * Where the cart drawer (PRD 93, part B) is drawn, once for the whole app
 * (the router's root), loaded the first time it opens. No stylesheet here:
 * this is in the app's entry, and a stylesheet imported from it would land
 * before Tailwind's and put its layer first. The drawer brings its own.
 */
import { Suspense } from "react";
import { createPortal } from "react-dom";
import { Optional } from "../../../components/optional";
import { lazyOptional } from "../../../lib/lazy";
import { useCartDrawer } from "./state";

const CartDrawer = lazyOptional(() => import("./drawer"));

/** Draws the drawer while it's open; once for the whole app. */
export function CartHost() {
  const { open } = useCartDrawer();
  return open
    ? createPortal(
        <Optional>
          <Suspense fallback={null}>
            <CartDrawer />
          </Suspense>
        </Optional>,
        document.body,
      )
    : null;
}
