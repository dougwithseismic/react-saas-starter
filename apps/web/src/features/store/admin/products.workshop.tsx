/*
 * The small cover beside a row in Admin's lists (products, events): the
 * image when there is one, a placeholder when there isn't.
 */
import { storeArt } from "@repo/contracts";
import { workshop } from "@repo/ui/workshop";
import { Cover } from "./products";

export default {
  Cover: workshop(Cover, {
    states: {
      default: { src: storeArt[0]?.src ?? null },
      none: { src: null },
      large: { src: storeArt[0]?.src ?? null, className: "size-12" },
    },
  }),
};
