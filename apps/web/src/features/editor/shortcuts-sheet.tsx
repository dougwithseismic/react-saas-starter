/*
 * The editor's keyboard shortcuts (PRD 77, part A), grouped as they work:
 * `?`, the toolbar's Keyboard button or the quick actions open it. Keys show
 * as ⌘ on a Mac and Ctrl elsewhere.
 */
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  Kbd,
} from "@repo/ui";
import { Fragment, memo, useEffect } from "react";
import { useUiStore } from "../../stores/ui-store";
import { isMac, keyLabels, shortcutGroups } from "./shortcuts";

/** Memoised: the editor around it re-renders with every edit. */
export const ShortcutsSheet = memo(function ShortcutsSheet({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const seeShortcuts = useUiStore((state) => state.seeShortcuts);
  useEffect(() => {
    if (open) seeShortcuts();
  }, [open, seeShortcuts]);
  const mac = isMac();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[min(680px,calc(100%-32px))] gap-5">
        <div className="grid gap-1">
          <DialogTitle>Keyboard shortcuts</DialogTitle>
          <DialogDescription>
            They work on the canvas and in Layers, not while you type.
          </DialogDescription>
        </div>
        <div className="columns-1 gap-8 sm:columns-2">
          {shortcutGroups.map((group) => (
            <section key={group.title} className="mb-5 break-inside-avoid">
              <h3 className="mb-1.5 font-[550] text-[11px] text-(--fr-text-muted)">
                {group.title}
              </h3>
              <dl className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1.5">
                {group.items.map((item) => (
                  <Fragment key={item.label}>
                    <dt className="text-foreground">{item.label}</dt>
                    <dd className="flex items-center justify-end gap-1">
                      {item.keys.map((keys, way) => (
                        <Fragment key={keys.join()}>
                          {way > 0 && (
                            <span className="text-(--fr-text-muted) text-[11px]">
                              or
                            </span>
                          )}
                          {keyLabels(keys, mac).map((key) => (
                            <Kbd
                              key={key}
                              className={key.length > 3 ? "px-1.5" : undefined}
                            >
                              {key}
                            </Kbd>
                          ))}
                        </Fragment>
                      ))}
                    </dd>
                  </Fragment>
                ))}
              </dl>
            </section>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
});
