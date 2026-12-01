/*
 * The cart and checkout routes (PRD 93, part B): /cart, /checkout and
 * /checkout/complete. The server sends them the plain shell (they're a
 * visitor's own, never indexed), so each loader only fetches the site's
 * header and footer for the frame around the page.
 */
import { headFor } from "@repo/contracts";
import { z } from "zod";
import { routeHead } from "../../../lib/head";
import { queryClient } from "../../../lib/query-client";
import { siteOrigin } from "../../../lib/ssr";
import { chromePath } from "../../answers/queries";
import { siteOptions } from "../../site/queries";

export const checkoutCompleteSearch = z.object({
  session: z.string().max(255).optional().catch(undefined),
});

/** The site's header and footer; the page draws without them if they fail. */
export async function loadCartChrome() {
  await queryClient
    .ensureQueryData(siteOptions(chromePath()))
    .catch(() => null);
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
