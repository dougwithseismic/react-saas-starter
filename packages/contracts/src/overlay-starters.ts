/*
 * What a new overlay starts with (PRD 79, part C; PRD 88; PRD 95): the
 * gallery's starters, as data, one module per goal in overlay-starters/.
 * Each is ordinary layers with written copy, edited like any page, with
 * the settings that suit it (what shows it, on which pages, to whom, how
 * often, how it looks on phones) and, for those that ask for something,
 * the form it makes: a draft named after the overlay, published with it.
 * Adding one is a new entry in its goal's module and its id in
 * `overlayStarters`; the starters test renders every one.
 */
import type { FormDestinationConfigInput } from "./form-destinations.js";
import type { FormDefinition } from "./forms.js";
import { announceStarters } from "./overlay-starters/announce.js";
import { askStarters } from "./overlay-starters/ask.js";
import { blankStarters } from "./overlay-starters/blanks.js";
import { convertStarters } from "./overlay-starters/convert.js";
import { engageStarters } from "./overlay-starters/engage.js";
import {
  type OverlayFit,
  type Starter,
  withStarterForm,
} from "./overlay-starters/kit.js";
import { listStarters } from "./overlay-starters/list.js";
import { paywallStarters } from "./overlay-starters/paywalls.js";
import { shopStarters } from "./overlay-starters/shop.js";
import {
  defaultOverlaySettings,
  type OverlayGoal,
  type OverlayKind,
  type OverlaySettings,
  type OverlayStarter,
  overlayStarters,
} from "./overlays.js";
import type { PageContent } from "./pages.js";
import { buildContent } from "./site-template/build.js";

export {
  type OverlayFit,
  overlayFitLabels,
  overlayFits,
  overlayStarterOwnForm,
  withStarterForm,
} from "./overlay-starters/kit.js";
export {
  overlayLiveTokens,
  overlayPlaceholdersIn,
  overlaySamples,
  withOverlaySamples,
  withOverlayWords,
} from "./overlay-starters/placeholders.js";

const starters: Record<OverlayStarter, Starter> = {
  ...listStarters,
  ...askStarters,
  ...convertStarters,
  ...paywallStarters,
  ...announceStarters,
  ...engageStarters,
  ...shopStarters,
  ...blankStarters,
};

export type OverlayStarterInfo = {
  id: OverlayStarter;
  name: string;
  label: string;
  description: string;
  goal: OverlayGoal | null;
  kind: OverlayKind;
  /** Where it suits, for the gallery's filter. */
  fit: readonly OverlayFit[];
  /** It makes a draft form, named after the overlay. */
  form: boolean;
};

/** The gallery's cards, in its order. */
export const overlayStarterList: OverlayStarterInfo[] = overlayStarters.map(
  (id) => {
    const starter = starters[id];
    return {
      id,
      name: starter.name,
      label: starter.label ?? starter.name,
      description: starter.description,
      goal: starter.goal,
      kind: starter.kind,
      fit: starter.fit,
      form: Boolean(starter.form),
    };
  },
);

export const overlayStarterInfo = (id: OverlayStarter): OverlayStarterInfo =>
  overlayStarterList.find((item) => item.id === id) ??
  (overlayStarterList[0] as OverlayStarterInfo);

/** The form a starter makes, or null when it has none. */
export function overlayStarterForm(id: OverlayStarter): FormDefinition | null {
  return starters[id].form?.() ?? null;
}

/** Where the answers to the form a starter makes go, made with it. */
export function overlayStarterDestinations(
  id: OverlayStarter,
): FormDestinationConfigInput[] {
  return starters[id].form ? [...(starters[id].destinations ?? [])] : [];
}

/** A starter's settings: its kind's defaults and what suits it. */
export function overlayStarterSettings(id: OverlayStarter): OverlaySettings {
  const starter = starters[id];
  const base = defaultOverlaySettings(starter.kind);
  return { ...base, ...starter.settings?.(base) };
}

/**
 * A starter's layers, its frame's look and its settings, as page content,
 * with "until they answer" in its rule naming `formId` (or gone without
 * one). A Countdown in it is on `zone`'s clock, the site's time zone, with
 * no time yet.
 */
export function overlayStarterContent(
  id: OverlayStarter,
  {
    title,
    formId,
    settings,
    zone = "UTC",
  }: {
    title?: string;
    formId?: string;
    settings?: OverlaySettings;
    zone?: string;
  } = {},
): PageContent {
  const starter = starters[id];
  const content = buildContent(
    starter.content({ title: title ?? starter.name, formId, zone }),
    starter.look ?? {},
  );
  const root = content.ROOT;
  const overlay = settings ?? overlayStarterSettings(id);
  if (root)
    root.props = {
      ...root.props,
      overlay: {
        ...overlay,
        audience: withStarterForm(overlay.audience, formId ?? null),
      },
    };
  return content;
}
