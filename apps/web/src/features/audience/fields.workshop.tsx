/* The audience forms' spinner in the workshop (PRD 108, part C1). */
import { workshop } from "@repo/ui/workshop";
import { Spinner } from "./fields";

export default {
  Spinner: workshop(Spinner, {
    states: { default: {}, large: { size: 24 } },
  }),
};
