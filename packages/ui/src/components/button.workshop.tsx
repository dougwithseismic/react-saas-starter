import { Plus, Trash2 } from "lucide-react";
import { workshop } from "../workshop";
import { Button } from "./button";

const label = "Save changes";

export default {
  Button: workshop(Button, {
    states: {
      default: { children: label },
      hover: { children: label },
      focus: { children: label },
      active: { children: label },
      disabled: { children: label, disabled: true },
      loading: { children: label, loading: true },
      secondary: { variant: "secondary", children: "Cancel" },
      outline: { variant: "outline", children: "Export" },
      ghost: { variant: "ghost", children: "More" },
      tinted: { variant: "tinted", children: "Upgrade" },
      danger: {
        variant: "danger",
        children: (
          <>
            <Trash2 /> Delete
          </>
        ),
      },
      "danger-solid": { variant: "danger-solid", children: "Delete forever" },
      link: { variant: "link", children: "Learn more" },
      small: { size: "sm", children: "Small" },
      large: { size: "lg", children: "Continue" },
      icon: { size: "icon", "aria-label": "Add", children: <Plus /> },
      block: { block: true, children: "Sign in" },
    },
  }),
};
