import { type ReactNode, useEffect } from "react";
import { workshop } from "../workshop";
import { Toaster, toast } from "./toast";

const keep = () => {};

/** Shows a few toasts that stay, with fixed ids so drawing twice adds none. */
function Toasts({ state, children }: { state: string; children: ReactNode }) {
  useEffect(() => {
    if (state === "empty") return;
    const stay = { duration: Number.POSITIVE_INFINITY };
    toast.success("Page published", {
      ...stay,
      id: "workshop-success",
      description: "It's live at /pricing.",
    });
    if (state === "default")
      toast.error("Couldn't save", {
        ...stay,
        id: "workshop-error",
        description: "Check your connection, then try again.",
        action: { label: "Retry", onClick: keep },
      });
  }, [state]);
  return children;
}

export default {
  Toaster: workshop(Toaster, {
    minHeight: 240,
    frame: (children, state) => <Toasts state={state}>{children}</Toasts>,
    states: {
      default: {},
      success: {},
      empty: {},
    },
  }),
};
