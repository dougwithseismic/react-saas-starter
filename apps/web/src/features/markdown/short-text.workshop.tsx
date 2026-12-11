import { workshop } from "@repo/ui/workshop";
import { onSite } from "../design/feature-frames";
import { ShortText } from "./short-text";

export default {
  ShortText: workshop(ShortText, {
    frame: onSite,
    states: {
      default: {
        text: "Writes about subscription growth, pricing experiments and reliable software.",
      },
      markdown: {
        text: "Writes about **subscription growth** and [pricing](/pricing).",
        format: "markdown" as const,
      },
    },
  }),
};
