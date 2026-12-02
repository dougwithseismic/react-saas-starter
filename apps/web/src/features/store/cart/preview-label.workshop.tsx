/* The checkout preview's label in the workshop (PRD 108, part C1). */
import { workshop } from "@repo/ui/workshop";
import { onSiteInset } from "../../design/feature-frames";
import { PreviewLabel } from "./preview-label";

export default {
  PreviewLabel: workshop(PreviewLabel, {
    frame: onSiteInset,
    states: { default: {} },
  }),
};
