import { workshop } from "@repo/ui/workshop";
import { onSite } from "../design/feature-frames";
import { OnThisPage } from "./outline";

const items = [
  { id: "sample-size", text: "Pick the sample size", depth: 2 as const },
  { id: "full-week", text: "Cover one full week", depth: 2 as const },
  { id: "peeking", text: "Avoid peeking early", depth: 3 as const },
];

export default {
  OnThisPage: workshop(OnThisPage, {
    frame: onSite,
    states: {
      default: { items },
      bare: { items, bare: true },
    },
  }),
};
