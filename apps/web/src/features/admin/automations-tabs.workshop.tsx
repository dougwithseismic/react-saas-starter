/*
 * Admin → Automations' tabs in the workshop (PRD 123): one state per page
 * they sit above, each marking its own tab as current.
 */
import { workshop } from "@repo/ui/workshop";
import { AutomationsTabs } from "./automations-tabs";

export default {
  AutomationsTabs: workshop(AutomationsTabs, {
    states: {
      default: { current: "people" },
      segments: { current: "segments" },
      recipes: { current: "recipes" },
    },
  }),
};
