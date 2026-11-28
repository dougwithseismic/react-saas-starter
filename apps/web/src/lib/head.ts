import type { Head } from "@repo/contracts";
import type { JSX } from "react";

/**
 * A head from `@repo/contracts` (headFor) in the shape a route's `head`
 * option takes. TanStack's types leave out the `title` and `script:ld+json`
 * entries its HeadContent supports, so this is the one cast for them.
 */
export function routeHead(head: Head) {
  return head as unknown as {
    meta: JSX.IntrinsicElements["meta"][];
    links: JSX.IntrinsicElements["link"][];
  };
}
