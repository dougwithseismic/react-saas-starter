/**
 * The admin's places for the command bar (PRD 139), built from the registry
 * and the sidebar, and narrowed to what the signed-in person can open.
 * Loaded when the bar is first needed, so the app's first load stays small.
 */
import { isContentEditor, isReadOnly, opensAdmin } from "@repo/contracts";
import type { LucideIcon } from "lucide-react";
import {
  type AdminSection,
  adminGroups,
  adminSections,
  contentEditorSections,
  currentSection,
} from "../admin/nav";
import { type Searchable, searchable } from "./fuzzy";
import {
  actions,
  emailStyles,
  emails,
  type Place,
  screens,
  settings,
  tabs,
} from "./registry";

const groupOf = (section: AdminSection) =>
  adminGroups.find((group) =>
    (group.sections as readonly AdminSection[]).includes(section),
  )?.label ?? null;

/** Where a screen sits: its group for a section, else its section. */
function trailOf(path: string): string[] {
  const section = currentSection(path);
  if (section.to === path) {
    const group = groupOf(section);
    return group ? [group] : [];
  }
  return [section.label];
}

/** A setting's address: its page, with `find` naming the field. */
function settingHref(page: string, key: string, search?: string) {
  const params = new URLSearchParams(search);
  params.set("find", key);
  return `${page}?${params.toString()}`;
}

/** Every place in the admin, before anyone's role narrows it. */
function allPlaces(): Place[] {
  const places: Place[] = [];
  for (const [path, info] of Object.entries(screens))
    places.push({
      id: `screen:${path}`,
      kind: "screen",
      label: info.label,
      trail: trailOf(path),
      words: info.words ?? [],
      href: path,
      section: currentSection(path).to,
    });
  for (const tab of tabs) {
    const section = currentSection(tab.screen);
    const screen = screens[tab.screen]?.label;
    places.push({
      id: `tab:${tab.screen}?${tab.search}`,
      kind: "tab",
      label: tab.label,
      trail:
        screen && screen !== section.label
          ? [section.label, screen]
          : [section.label],
      words: tab.words ?? [],
      href: `${tab.screen}?${tab.search}`,
      section: section.to,
    });
  }
  for (const setting of settings) {
    const section = currentSection(setting.page);
    places.push({
      id: `setting:${setting.key}`,
      kind: "setting",
      label: setting.label,
      trail: [section.label, ...setting.trail],
      words: setting.words ?? [],
      href: settingHref(setting.page, setting.key, setting.search),
      section: section.to,
    });
  }
  for (const email of emails)
    places.push({
      id: `screen:/admin/email/templates/${email.kind}`,
      kind: "screen",
      label: email.label,
      trail: ["Emails"],
      words: email.words,
      href: `/admin/email/templates/${email.kind}`,
      section: "/admin/email",
    });
  places.push({
    id: `tab:${emailStyles.href}`,
    kind: "tab",
    label: emailStyles.label,
    trail: ["Emails"],
    words: emailStyles.words,
    href: emailStyles.href,
    section: "/admin/email",
  });
  for (const action of actions)
    places.push({
      id: `action:${action.id}`,
      kind: "action",
      label: action.label,
      trail: [currentSection(action.section).label],
      words: action.words ?? [],
      href: action.href,
      section: action.section,
      writes: true,
    });
  return places;
}

/**
 * The sidebar sections this role opens, as the admin's sidebar shows them:
 * all of them for admins and viewers, Pages and Media for a content editor
 * (PRD 83), none for anyone else.
 */
function sectionsFor(role: string | null | undefined): Set<string> {
  const open = isContentEditor(role)
    ? contentEditorSections
    : opensAdmin(role)
      ? adminSections
      : [];
  return new Set(open.map((section) => section.to));
}

/**
 * Whether the role starts things from the bar (New page and the rest): not
 * a read-only account, nor a content editor, who changes the words and
 * pictures of pages that exist.
 */
function startsThings(role: string | null | undefined): boolean {
  return opensAdmin(role) && !isReadOnly(role);
}

/** A sidebar section's icon, for the rows under it. */
export function sectionIcon(section: string): LucideIcon {
  return currentSection(section).icon;
}

/** The sidebar section an admin address is under. */
export function sectionOf(href: string): string {
  return currentSection(new URL(href, "http://admin").pathname).to;
}

export type AdminIndex = {
  places: readonly Place[];
  /** The sidebar's sections this role opens, in its order. */
  sections: readonly Place[];
  /** Each place's words, split once. */
  searchable: (place: Place) => Searchable;
  /** Whether the role opens a sidebar section. */
  opens: (section: string) => boolean;
  /** Whether the role starts things (`startsThings`). */
  starts: boolean;
};

let all: { places: Place[]; words: Map<string, Searchable> } | null = null;

/**
 * The places this role can open; a read-only account and a content editor
 * start nothing.
 */
export function adminIndex(role: string | null | undefined): AdminIndex {
  if (!all) {
    const places = allPlaces();
    all = {
      places,
      words: new Map(places.map((place) => [place.id, searchable(place)])),
    };
  }
  const words = all.words;
  const sections = sectionsFor(role);
  const starts = startsThings(role);
  const places = all.places.filter(
    (place) => sections.has(place.section) && (starts || !place.writes),
  );
  const byId = new Map(places.map((place) => [place.id, place]));
  return {
    places,
    sections: adminSections.flatMap(
      (section) => byId.get(`screen:${section.to}`) ?? [],
    ),
    searchable: (place) => words.get(place.id) ?? searchable(place),
    opens: (section) => sections.has(section),
    starts,
  };
}
