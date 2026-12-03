/*
 * The workshop's inspector (PRD 108, part B): the props and tokens panels,
 * and Explore (PRD 109), beside the frames, as the page editor's settings
 * panel sits beside its canvas. On a phone or a narrow window it's a sheet
 * over the bottom of the view instead, opened from the toolbar, and the
 * page never scrolls sideways.
 */
import {
  Button,
  cn,
  SidePanel,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@repo/ui";
import { X } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { type WorkshopPanel, workshopPanels } from "./search";

const wideQuery = "(min-width: 1024px)";

/** Wide enough for the inspector beside the frames, as the editor's panel. */
export function useWide() {
  const [wide, setWide] = useState(
    () => typeof window !== "undefined" && window.matchMedia(wideQuery).matches,
  );
  useEffect(() => {
    const media = window.matchMedia(wideQuery);
    const update = () => setWide(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  return wide;
}

export const panelLabels: Record<WorkshopPanel, string> = {
  props: "Props",
  tokens: "Tokens",
  explore: "Explore",
  notes: "Notes",
};

/** The inspector's tabs: a view shows the ones it has. */
type InspectorTabs = Partial<Record<WorkshopPanel, ReactNode>>;

const tabNames = (tabs: InspectorTabs) =>
  workshopPanels.filter((name) => tabs[name] !== undefined);

function PanelTabs({
  panel,
  onPanel,
  tabs,
  end,
  surface,
}: {
  panel: WorkshopPanel;
  onPanel: (panel: WorkshopPanel) => void;
  tabs: InspectorTabs;
  /** Beside the tabs: the sheet's close button. */
  end?: ReactNode;
  /** The panel's background, behind the tabs as they stay at the top. */
  surface: string;
}) {
  const names = tabNames(tabs);
  return (
    <Tabs
      value={panel}
      onValueChange={(value) => onPanel(value as WorkshopPanel)}
      className="flex min-h-0 flex-1 flex-col"
    >
      <div
        className={cn(
          "sticky top-0 z-2 flex h-12.75 shrink-0 items-center justify-between gap-2",
          surface,
        )}
      >
        <TabsList aria-label="Inspector">
          {names.map((name) => (
            <TabsTrigger key={name} value={name}>
              {panelLabels[name]}
            </TabsTrigger>
          ))}
        </TabsList>
        {end}
      </div>
      {names.map((name) => (
        <TabsContent key={name} value={name} className="min-h-0">
          {tabs[name]}
        </TabsContent>
      ))}
    </Tabs>
  );
}

export function Inspector({
  wide,
  panel,
  onPanel,
  onClose,
  tabs,
  className,
}: {
  /** Where the side panel sits in the view's grid. */
  className?: string;
  wide: boolean;
  /** The tab; on a narrow screen, the sheet that's open, if any. */
  panel: WorkshopPanel | undefined;
  onPanel: (panel: WorkshopPanel) => void;
  onClose: () => void;
  tabs: InspectorTabs;
}) {
  const names = tabNames(tabs);
  const shown = panel && names.includes(panel) ? panel : undefined;
  if (wide)
    return (
      <SidePanel side="right" aria-label="Inspector" className={className}>
        <PanelTabs
          panel={shown ?? names[0] ?? "props"}
          onPanel={onPanel}
          tabs={tabs}
          surface="bg-panel"
        />
      </SidePanel>
    );
  if (!shown) return null;
  return (
    <section
      role="dialog"
      aria-label={panelLabels[shown]}
      className="fixed inset-x-0 bottom-0 z-40 flex max-h-[62dvh] animate-in-rise flex-col overflow-hidden rounded-t-2xl bg-panel shadow-popover"
      onKeyDown={(event) => {
        if (event.key === "Escape") onClose();
      }}
    >
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-2.5 pb-[max(10px,env(safe-area-inset-bottom))]">
        <PanelTabs
          panel={shown}
          onPanel={onPanel}
          tabs={tabs}
          surface="bg-panel"
          end={
            <Button
              variant="ghost"
              size="icon"
              aria-label="Close"
              onClick={onClose}
            >
              <X />
            </Button>
          }
        />
      </div>
    </section>
  );
}
