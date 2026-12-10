/*
 * The store blocks' editor note in the workshop (PRD 156, part A1): what a
 * block stands in for, and the warning with its link when its product
 * isn't on sale.
 */
import { workshop } from "@repo/ui/workshop";
import { onSiteInset } from "../../design/feature-frames";
import { addProducts, StoreNote } from "./shared";

export default {
  StoreNote: workshop(StoreNote, {
    frame: onSiteInset,
    states: {
      default: {
        children:
          "This shows a sample product. Pick one in the panel, or put it on the Product page to show each product there.",
      },
      warning: {
        warn: true,
        action: addProducts,
        children:
          "This product isn't on sale, so visitors don't see this. Make it active, or pick another in the panel.",
      },
    },
  }),
};
