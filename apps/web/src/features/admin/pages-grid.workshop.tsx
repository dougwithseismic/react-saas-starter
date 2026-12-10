/*
 * The pages grid's card in the workshop: a page, a design or a link over
 * its live preview (here a plain box: a preview reads the server), with
 * its state and the menu over its corner.
 */
import { Badge, Button } from "@repo/ui";
import { workshop } from "@repo/ui/workshop";
import { MoreHorizontal } from "lucide-react";
import { GridCard } from "./pages-grid";

const keep = () => {};

const preview = (
  <div className="grid aspect-[16/10] place-items-center bg-canvas text-(--fr-text-muted) text-xs">
    Preview
  </div>
);

const page = {
  title: "Pricing",
  detail: "/pricing",
  status: <Badge variant="tint">Published</Badge>,
  preview,
  onOpen: keep,
  label: "Select Pricing",
};

export default {
  GridCard: workshop(GridCard, {
    states: {
      default: page,
      selected: { ...page, selected: true },
      draft: {
        ...page,
        title: "Spring sale",
        detail: "/spring-sale",
        status: <Badge variant="neutral">Draft</Badge>,
        label: "Select Spring sale",
      },
      menu: {
        ...page,
        title: "Workshop",
        detail: "3 events",
        status: undefined,
        label: "Edit Workshop",
        menu: (
          <Button variant="ghost" size="icon-sm" aria-label="Workshop actions">
            <MoreHorizontal />
          </Button>
        ),
      },
      dimmed: { ...page, dimmed: true },
    },
    frame: (children) => <ul className="grid w-60">{children}</ul>,
  }),
};
