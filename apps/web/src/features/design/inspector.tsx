/*
 * The workshop's inspector (PRD 108, part B): the props and tokens panels
 * beside the frames, as the page editor's settings panel sits beside its
 * canvas. On a phone or a narrow window it's a sheet over the bottom of
 * the view instead, opened from the toolbar, and the page never scrolls
 * sideways.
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
import type { WorkshopPanel } from "./search";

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
};

function PanelTabs({
  panel,
  onPanel,
  props,
  tokens,
  end,
  surface,
}: {
  panel: WorkshopPanel;
  onPanel: (panel: WorkshopPanel) => void;
  props: ReactNode;
  tokens: ReactNode;
  /** Beside the tabs: the sheet's close button. */
  end?: ReactNode;
  /** The panel's background, behind the tabs as they stay at the top. */
  surface: string;
}) {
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
          <TabsTrigger value="props">{panelLabels.props}</TabsTrigger>
          <TabsTrigger value="tokens">{panelLabels.tokens}</TabsTrigger>
        </TabsList>
        {end}
      </div>
      <TabsContent value="props" className="min-h-0">
        {props}
      </TabsContent>
      <TabsContent value="tokens" className="min-h-0">
        {tokens}
      </TabsContent>
    </Tabs>
  );
}

export function Inspector({
  wide,
  panel,
  onPanel,
  onClose,
  props,
  tokens,
  className,
}: {
  /** Where the side panel sits in the view's grid. */
  className?: string;
  wide: boolean;
  /** The tab; on a narrow screen, the sheet that's open, if any. */
  panel: WorkshopPanel | undefined;
  onPanel: (panel: WorkshopPanel) => void;
  onClose: () => void;
  props: ReactNode;
  tokens: ReactNode;
}) {
  if (wide)
    return (
      <SidePanel side="right" aria-label="Inspector" className={className}>
        <PanelTabs
          panel={panel ?? "props"}
          onPanel={onPanel}
          props={props}
          tokens={tokens}
          surface="bg-panel"
        />
      </SidePanel>
    );
  if (!panel) return null;
  return (
    <section
      role="dialog"
      aria-label={panelLabels[panel]}
      className="fixed inset-x-0 bottom-0 z-40 flex max-h-[62dvh] animate-in-rise flex-col overflow-hidden rounded-t-2xl bg-panel shadow-popover"
      onKeyDown={(event) => {
        if (event.key === "Escape") onClose();
      }}
    >
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-2.5 pb-[max(10px,env(safe-area-inset-bottom))]">
        <PanelTabs
          panel={panel}
          onPanel={onPanel}
          props={props}
          tokens={tokens}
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
