/*
 * Any design record's workshop entry (PRD 108): a UI kit component's or a
 * site block's from `workshopEntry`, a feature component's from its own
 * workshop file (part C1). Kept apart from workshop.ts so a frame or a page
 * preview that draws no feature component never loads the app's feature
 * code: the frame imports this only for a feature's id.
 */
import { featureWorkshopFor } from "./feature-workshops";
import { type WorkshopEntry, workshopEntry } from "./workshop";

/** What the workshop draws for a design record's id, or null when it has none. */
export function entryFor(id: string): WorkshopEntry | null {
  const [kind, name = ""] = id.split(/:(.*)/);
  if (kind !== "feature") return workshopEntry(id);
  const found = featureWorkshopFor(name);
  if (!found) return null;
  return {
    id,
    kind,
    // Without the folders that tell it apart from another file's.
    name: name.slice(name.lastIndexOf(".") + 1),
    workshop: found,
    states: found.stateNames,
    widths: found.widths,
    minHeight: found.minHeight,
  };
}
