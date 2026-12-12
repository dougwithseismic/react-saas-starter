/*
 * The UI kit's workshops (PRD 108), one file per component file, keyed by
 * the export each draws. A coverage test (apps/web/tests/workshop.test.tsx)
 * fails when a component file has no workshop file, or an export is in
 * none, so add a new file's workshop here too.
 */
import alert from "./components/alert.workshop";
import avatar from "./components/avatar.workshop";
import badge from "./components/badge.workshop";
import brand from "./components/brand.workshop";
import button from "./components/button.workshop";
import card from "./components/card.workshop";
import chart from "./components/chart.workshop";
import chrome from "./components/chrome.workshop";
import coachmark from "./components/coachmark.workshop";
import combobox from "./components/combobox.workshop";
import dataTable from "./components/data-table.workshop";
import dialog from "./components/dialog.workshop";
import feedback from "./components/feedback.workshop";
import form from "./components/form.workshop";
import kpi from "./components/kpi.workshop";
import menu from "./components/menu.workshop";
import overlay from "./components/overlay.workshop";
import separator from "./components/separator.workshop";
import steps from "./components/steps.workshop";
import table from "./components/table.workshop";
import tabs from "./components/tabs.workshop";
import toast from "./components/toast.workshop";
import kit from "./index.workshop";
import type { Workshop } from "./workshop";

/** Each workshop file's entries, by the component file's name. */
export const uiWorkshopFiles: Record<string, Record<string, Workshop>> = {
  alert,
  avatar,
  badge,
  brand,
  button,
  card,
  chart,
  chrome,
  coachmark,
  combobox,
  "data-table": dataTable,
  dialog,
  feedback,
  form,
  kpi,
  menu,
  overlay,
  separator,
  steps,
  table,
  tabs,
  toast,
  index: kit,
};

/** Every UI kit workshop, by the export it draws. */
export const uiWorkshops: Record<string, Workshop> = Object.assign(
  {},
  ...Object.values(uiWorkshopFiles),
);

/**
 * The workshop that draws `name`: its own, or the one it's a part of (a
 * menu item shows in its menu's). `name` is what the entry is under.
 */
export function uiWorkshopFor(
  name: string,
): { name: string; workshop: Workshop } | null {
  // Own keys only: a name from an address can be "constructor".
  const own = Object.hasOwn(uiWorkshops, name) ? uiWorkshops[name] : undefined;
  if (own) return { name, workshop: own };
  for (const [owner, workshop] of Object.entries(uiWorkshops))
    if (workshop.parts.includes(name)) return { name: owner, workshop };
  return null;
}
