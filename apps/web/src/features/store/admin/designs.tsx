/*
 * Admin → Store → Designs (PRD 156, part A2): the pages a site draws its
 * products' and categories' pages with, as every source's Designs tab
 * (../../designs): product designs, or `?kind=category`'s, each drawn
 * with the latest changed product or the first category, with how many
 * use it. A product or category picks one in its Page design; the rest
 * follow the default.
 */
import { Segmented, SegmentedItem } from "@repo/ui";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { ListToolbar } from "../../admin/list";
import { DesignsTab } from "../../designs/designs-tab";
import { categoryDesignKind, productDesignKind } from "./design-kinds";
import { StorePagesAlert, StoreTabs } from "./shared";

export default function AdminStoreDesignsPage() {
  const navigate = useNavigate();
  const kind = useSearch({ from: "/admin/store/designs" }).kind ?? "product";
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <ListToolbar title="Store" titleOnPhones={false}>
        <StoreTabs current="/admin/store/designs" />
      </ListToolbar>
      <div className="grid gap-3 px-5 pt-4 max-sm:px-3">
        <StorePagesAlert />
        {/* Under the tabs, not beside them: a phone has no room left. */}
        <Segmented
          type="single"
          aria-label="Designs for"
          value={kind}
          className="w-auto justify-self-start"
          onValueChange={(value) =>
            value &&
            void navigate({
              to: "/admin/store/designs",
              search: value === "category" ? { kind: "category" } : {},
              replace: true,
            })
          }
        >
          <SegmentedItem value="product" className="whitespace-nowrap px-2.5">
            Product pages
          </SegmentedItem>
          <SegmentedItem value="category" className="whitespace-nowrap px-2.5">
            Category pages
          </SegmentedItem>
        </Segmented>
      </div>
      {kind === "category" ? (
        <DesignsTab key="category" kind={categoryDesignKind} />
      ) : (
        <DesignsTab key="product" kind={productDesignKind} />
      )}
    </div>
  );
}
