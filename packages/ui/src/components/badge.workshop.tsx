import { workshop } from "../workshop";
import { Badge } from "./badge";

export default {
  Badge: workshop(Badge, {
    states: {
      default: { children: "12" },
      label: { variant: "label", children: "Beta" },
      tint: { variant: "tint", children: "Pro" },
      neutral: { variant: "neutral", children: "Draft" },
      success: { variant: "success", children: "Published" },
      warning: { variant: "warning", children: "Scheduled" },
      error: { variant: "destructive", children: "Failed" },
      outline: { variant: "outline", children: "Archived" },
      component: { variant: "component", children: "UI kit" },
    },
  }),
};
