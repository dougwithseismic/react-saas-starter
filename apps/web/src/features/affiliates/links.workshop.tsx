/* The affiliate program's copy button in the workshop (PRD 108, part C1). */
import { workshop } from "@repo/ui/workshop";
import { CopyButton } from "./links";

const link = "https://example.com/r/spring";

export default {
  CopyButton: workshop(CopyButton, {
    states: {
      default: { text: link },
      primary: { text: link, label: "Copy your link", variant: "primary" },
      ghost: { text: link, variant: "ghost" },
      hover: { text: link },
      disabled: { text: link, disabled: true },
    },
  }),
};
