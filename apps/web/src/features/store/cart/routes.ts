/*
 * The cart and checkout routes (PRD 93, part B): /cart, /checkout and
 * /checkout/complete. The server sends them the plain shell (they're a
 * visitor's own, never indexed), so each loader fetches the site's header
 * and footer for the frame around the page, and the cart (with checkout's
 * settings, on /checkout) so the page draws once, with no skeleton that
 * the form or the preview then pushes about.
 */
import { headFor } from "@repo/contracts";
import { z } from "zod";
import { routeHead } from "../../../lib/head";
import { queryClient } from "../../../lib/query-client";
import { siteOrigin } from "../../../lib/ssr";
import { chromePath } from "../../answers/queries";
import { preloadParts, siteOptions } from "../../site/queries";

// The cart's and checkout's queries load with these routes, not with every
// page: the router imports this file for all of them.
const cartQueries = () => import("./queries");

export const checkoutCompleteSearch = z.object({
  session: z.string().max(255).optional().catch(undefined),
});

/** The site's header and footer; the page draws without them if they fail. */
export async function loadCartChrome() {
  await queryClient
    .ensureQueryData(siteOptions(chromePath()))
    .then(preloadParts)
    .catch(() => null);
}

/** The frame and the cart; the page says so itself if the cart fails. */
export async function loadCart() {
  await Promise.all([
    loadCartChrome(),
    cartQueries().then(({ cartOptions }) =>
      queryClient.ensureQueryData(cartOptions).catch(() => null),
    ),
  ]);
}

/** The frame, the cart and checkout's settings (on, a preview, or off). */
export async function loadCheckout() {
  await Promise.all([
    loadCart(),
    cartQueries().then(({ checkoutInfoOptions }) =>
      queryClient.ensureQueryData(checkoutInfoOptions).catch(() => null),
    ),
  ]);
}

export const cartHead = (title: string, description: string, path: string) =>
  routeHead(
    headFor({
      origin: siteOrigin(),
      path,
      title,
      description,
      noindex: true,
    }),
  );
