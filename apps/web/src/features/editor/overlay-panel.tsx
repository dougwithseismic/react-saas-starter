/*
 * An overlay's Overlay tab in the editor (PRD 79, part C; PRD 88): how it
 * looks and moves, what opens it, who sees it, how often, and what its form
 * does once sent. Each part folds away under a line that says what it's set
 * to, and the part that's open is kept in the address. The settings live on
 * the overlay's root layer, so they save with the draft, undo like any edit
 * and publish with it. A change the server would refuse stays in the panel
 * with its reason, unsaved.
 */
import { ROOT_NODE, useEditor } from "@craftjs/core";
import {
  defaultOverlaySettings,
  isPopupKind,
  isReadOnly,
  type OverlayAfterSubmit,
  type OverlayCap,
  type OverlayEntrance,
  type OverlayInPlaceSpot,
  type OverlayKind,
  type OverlayPhoneMode,
  type OverlayPosition,
  type OverlaySection,
  type OverlaySettings,
  type OverlayStop,
  type OverlayTeaserPosition,
  overlayAfterSummary,
  overlayCapLabels,
  overlayCaps,
  overlayCloseCanSitOutside,
  overlayDesignSummary,
  overlayEntranceLabels,
  overlayEntrances,
  overlayHasBackdrop,
  overlayHref,
  overlayInPlaceSpotLabels,
  overlayInPlaceSpots,
  overlayKindLabels,
  overlayLimits,
  overlayName,
  overlayOftenSummary,
  overlayOpensOnlyOnLoad,
  overlayOpensSummary,
  overlayPhoneLabels,
  overlayPhoneOptions,
  overlayPositionLabels,
  overlayPositions,
  overlaySectionLabels,
  overlaySettingsForKind,
  overlaySettingsSchema,
  overlayShowsOn,
  overlayStopLabels,
  overlayStops,
  overlayTeaserPositionLabels,
  overlayTeaserPositions,
  overlayTeaserSummary,
  overlayUpgradeSettings,
  overlayWhoSummary,
  type Page,
  pagePath,
  popupKinds,
  type TransitionEasing,
  transitionEasings,
} from "@repo/contracts";
import { Button, CopyField, cn, PropertyRow } from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, ChevronRight, TriangleAlert } from "lucide-react";
import {
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { siteSettingsOptions } from "../admin/queries";
import { sessionOptions } from "../auth/queries";
import { easingNames, Note, NumberInput } from "./effects-panel";
import {
  Choice,
  NumberField,
  PagePicker,
  Pick,
  Problem,
  TextField,
  Toggle,
  useTargets,
} from "./overlay-fields";
import { RuleBuilder, RuleChecker, useRuleLists } from "./overlay-rules";
import { useEditorSearch } from "./overlay-stage";
import { PaywallDesign } from "./paywall-panel";

/** The overlay settings on the canvas's root layer, as saved; null on a page. */
export function useOverlaySettings(): OverlaySettings | null {
  // The prop's reference only changes when the settings do.
  const { stored } = useEditor((state) => ({
    stored: state.nodes[ROOT_NODE]?.data.props.overlay as unknown,
  }));
  return useMemo(
    () =>
      stored == null
        ? null
        : (overlaySettingsSchema.safeParse(stored).data ?? null),
    [stored],
  );
}

/** The page an overlay previews on: the first its triggers run on, else home. */
export function overlayPreviewPath(
  settings: OverlaySettings | null,
  slugs: string[],
) {
  const first = settings
    ? [...slugs]
        .sort((a, b) => (a === "home" ? -1 : b === "home" ? 1 : 0))
        .find((slug) => overlayShowsOn(settings, slug))
    : undefined;
  return first ? pagePath(first) : "/";
}

/* Fields ---------------------------------------------------------------- */

const hexColour = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
const chequer =
  "repeating-conic-gradient(#999 0 25%, transparent 0 50%) 0 0 / 8px 8px";

/** A colour as a swatch to pick it and its hex value; empty when `optional`. */
function ColourField({
  label,
  value,
  onChange,
  placeholder,
}: {
  label: string;
  value: string | null;
  onChange: (value: string | null) => void;
  /** Shown when there's none: what it follows instead. */
  placeholder?: string;
}) {
  const id = useId();
  const shown = value ?? "";
  const [draft, setDraft] = useState(shown);
  useEffect(() => setDraft(shown), [shown]);
  const commit = (text: string) => {
    const next = text.trim().toLowerCase();
    if (!next && placeholder) return onChange(null);
    if (hexColour.test(next)) return next !== value && onChange(next);
    setDraft(shown);
  };
  const swatch = hexColour.test(shown) ? shown : null;
  return (
    <PropertyRow label={label} htmlFor={id}>
      <div className="flex h-7.5 w-full items-center gap-1.5 rounded-md bg-input pl-1.25">
        <label
          className="relative size-5 shrink-0 overflow-hidden rounded-sm"
          style={{
            background: swatch ?? chequer,
            boxShadow: "inset 0 0 0 1px #8888884d",
          }}
        >
          <span className="sr-only">Pick {label.toLowerCase()}</span>
          <input
            type="color"
            value={
              swatch && swatch.length === 7 ? swatch : (swatch ?? "#000000")
            }
            onChange={(event) => onChange(event.target.value)}
            className="absolute inset-0 cursor-pointer opacity-0"
          />
        </label>
        <input
          id={id}
          value={draft}
          placeholder={placeholder}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={(event) => commit(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") commit(event.currentTarget.value);
          }}
          className="h-full w-full min-w-0 border-0 bg-transparent pr-1.5 text-(--fr-input-text) outline-none placeholder:text-(--fr-text-muted)"
        />
      </div>
    </PropertyRow>
  );
}

/* The kind ------------------------------------------------------------- */

/** A screen with the overlay on it, for its kind's tile. */
function KindPicture({ kind }: { kind: OverlayKind }) {
  const box = {
    modal: { x: 12, y: 7, width: 16, height: 14 },
    drawer: { x: 27, y: 2, width: 11, height: 24 },
    banner: { x: 2, y: 21, width: 36, height: 5 },
    fullscreen: { x: 2, y: 2, width: 36, height: 24 },
    corner: { x: 25, y: 16, width: 13, height: 10 },
    inline: { x: 6, y: 10, width: 28, height: 8 },
    paywall: { x: 6, y: 12, width: 28, height: 14 },
  }[kind];
  return (
    <svg
      viewBox="0 0 40 28"
      aria-hidden="true"
      className="h-7 w-10 shrink-0"
      fill="currentColor"
    >
      <rect
        x="0.5"
        y="0.5"
        width="39"
        height="27"
        rx="3"
        fill="none"
        stroke="currentColor"
        strokeOpacity="0.35"
      />
      {overlayHasBackdrop(kind) && kind !== "fullscreen" && (
        <rect x="1" y="1" width="38" height="26" rx="2.5" opacity="0.14" />
      )}
      <rect {...box} rx="1.5" />
    </svg>
  );
}

/** The kinds as tiles: a radio group, with arrow keys between them. */
function KindTiles({
  value,
  onChange,
}: {
  value: OverlayKind;
  onChange: (kind: OverlayKind) => void;
}) {
  const group = useRef<HTMLDivElement>(null);
  // A paywall is started from the gallery and stays one (PRD 94).
  const kinds: readonly OverlayKind[] = popupKinds;
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step =
      event.key === "ArrowRight" || event.key === "ArrowDown"
        ? 1
        : event.key === "ArrowLeft" || event.key === "ArrowUp"
          ? -1
          : 0;
    if (!step) return;
    event.preventDefault();
    const at = kinds.indexOf(value);
    const next = kinds[(at + step + kinds.length) % kinds.length];
    if (!next) return;
    onChange(next);
    group.current?.querySelector<HTMLElement>(`[data-kind="${next}"]`)?.focus();
  };
  return (
    <div
      ref={group}
      role="radiogroup"
      aria-label="Kind"
      onKeyDown={onKeyDown}
      className="grid grid-cols-3 gap-1.25 px-2.5 pb-2"
    >
      {kinds.map((kind) => {
        const on = kind === value;
        return (
          // biome-ignore lint/a11y/useSemanticElements: a styled radio group, with a picture of each kind
          <button
            key={kind}
            type="button"
            role="radio"
            aria-checked={on}
            data-kind={kind}
            tabIndex={on ? 0 : -1}
            onClick={() => onChange(kind)}
            className={cn(
              "flex flex-col items-center gap-1.25 rounded-md px-1 pt-2 pb-1.5 text-[11px] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
              on
                ? "bg-tint/15 text-tint"
                : "bg-input text-(--fr-text-muted) hover:text-foreground",
            )}
          >
            <KindPicture kind={kind} />
            <span className={on ? "text-foreground" : undefined}>
              {overlayKindLabels[kind]}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/* The tab ---------------------------------------------------------------- */

/** Which part of the tab a setting is in, for a problem's warning. */
function sectionOf(path: PropertyKey[]): OverlaySection {
  const [first, second] = path.map(String);
  if (first === "triggers") return second === "countries" ? "who" : "opens";
  if (first === "pages" || first === "audience") return "who";
  if (first === "frequency") return "often";
  if (
    first === "afterSubmit" ||
    first === "closeAfter" ||
    first === "redirectTo"
  )
    return "after";
  if (first === "teaser") return "teaser";
  return "design";
}

const summaries: Record<OverlaySection, (settings: OverlaySettings) => string> =
  {
    design: overlayDesignSummary,
    opens: overlayOpensSummary,
    who: overlayWhoSummary,
    often: overlayOftenSummary,
    after: overlayAfterSummary,
    teaser: overlayTeaserSummary,
  };

/** A part of the tab: its name and what it's set to, then its rows when open. */
function Part({
  section,
  settings,
  summary,
  open,
  problem,
  onToggle,
  children,
}: {
  section: OverlaySection;
  settings: OverlaySettings;
  /** What it's set to, when the part's own words need names. */
  summary?: string;
  open: boolean;
  problem: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  const id = useId();
  const Chevron = open ? ChevronDown : ChevronRight;
  return (
    <section
      data-section={section}
      className="border-border border-t"
      aria-labelledby={`${id}-title`}
    >
      <h3>
        <button
          type="button"
          id={`${id}-title`}
          aria-expanded={open}
          aria-controls={`${id}-body`}
          onClick={onToggle}
          className="flex w-full items-start gap-1.5 px-2.5 py-3 text-left outline-none focus-visible:bg-input"
        >
          <Chevron
            aria-hidden
            className="mt-0.5 size-3 shrink-0 text-(--fr-text-muted)"
          />
          <span className="grid min-w-0 flex-1 gap-0.5">
            <span className="flex items-center gap-1.5 font-[550] text-foreground">
              {overlaySectionLabels[section]}
              {problem && (
                <TriangleAlert
                  aria-label="Not saved yet"
                  className="size-3 text-destructive"
                />
              )}
            </span>
            {!open && (
              <span className="text-(--fr-text-muted) text-[11px] leading-snug">
                {summary ?? summaries[section](settings)}
              </span>
            )}
          </span>
        </button>
      </h3>
      {open && (
        <div id={`${id}-body`} className="grid gap-0.5 pb-3">
          {children}
        </div>
      )}
    </section>
  );
}

const capOptions = overlayCaps.map(
  (cap) => [cap, overlayCapLabels[cap]] as const,
);
const stopOptions = overlayStops.map(
  (stop) => [stop, overlayStopLabels[stop]] as const,
);

/**
 * A part's rows: disabled for a viewer, who reads every setting and
 * changes none.
 */
function Rows({
  readOnly,
  children,
}: {
  readOnly: boolean;
  children: ReactNode;
}) {
  return (
    <fieldset
      disabled={readOnly}
      className="m-0 grid min-w-0 gap-0.5 border-0 p-0"
    >
      {children}
    </fieldset>
  );
}

/** The Overlay tab: every setting, in its part. */
export function OverlayTab({ page }: { page: Page }) {
  const { actions } = useEditor();
  const saved = useOverlaySettings();
  const session = useQuery(sessionOptions);
  const readOnly = isReadOnly(session.data?.user.role);
  const lists = useRuleLists(page.id);
  const timeZone = useQuery(siteSettingsOptions).data?.timeZone ?? "UTC";
  const [search, setSearch] = useEditorSearch();
  const current = search.section ?? "design";
  // The open part can be folded too, without losing which one it was.
  const [folded, setFolded] = useState(false);
  // Settings from before PRD 88 part B show their page lists and
  // countries as the rule's conditions; the next change saves them so.
  const [draft, setDraft] = useState<OverlaySettings>(() =>
    overlayUpgradeSettings(saved ?? defaultOverlaySettings("modal")),
  );
  // Undo, redo or another tab's save puts the panel back in step.
  useEffect(() => {
    if (saved) setDraft(overlayUpgradeSettings(saved));
  }, [saved]);
  const { triggers, frequency, closeLook, backdrop, entrance } = draft;
  const check = overlaySettingsSchema.safeParse(draft);
  const issues = check.success ? [] : check.error.issues;
  const at = (path: string) =>
    issues.find((issue) => issue.path.join(".") === path)?.message;
  const change = (next: OverlaySettings) => {
    setDraft(next);
    const parsed = overlaySettingsSchema.safeParse(next);
    if (parsed.success)
      actions.setProp(ROOT_NODE, (props: Record<string, unknown>) => {
        props.overlay = parsed.data;
      });
  };
  const set = <K extends keyof OverlaySettings>(
    key: K,
    value: OverlaySettings[K],
  ) => change({ ...draft, [key]: value });
  const setTriggers = (value: Partial<OverlaySettings["triggers"]>) =>
    set("triggers", { ...triggers, ...value });
  const setOften = (value: Partial<OverlaySettings["frequency"]>) =>
    set("frequency", { ...frequency, ...value });
  const name = overlayName(page.slug);
  const { kind } = draft;
  const spans =
    kind === "banner" ||
    kind === "fullscreen" ||
    (kind === "drawer" && draft.position === "bottom");
  const targets = useTargets();
  const pageOptions = targets.options.filter(
    (option) => !option.endsWith("/*"),
  );
  const previewPath = overlayPreviewPath(draft, targets.slugs);
  const part = (section: OverlaySection) => ({
    section,
    settings: draft,
    summary:
      section === "who" ? overlayWhoSummary(draft, lists.names) : undefined,
    open: current === section && !folded,
    problem: issues.some((issue) => sectionOf(issue.path) === section),
    onToggle: () => {
      if (current === section) setFolded(!folded);
      else {
        setFolded(false);
        setSearch({ section });
      }
    },
  });
  const backdropRows = (
    <>
      <h4 className="px-2.5 pt-2.5 pb-1 font-[550] text-[11px] text-(--fr-text-muted)">
        Backdrop
      </h4>
      <ColourField
        label="Colour"
        value={backdrop.color}
        onChange={(color) => color && set("backdrop", { ...backdrop, color })}
      />
      <NumberField
        label="Opacity"
        unit="%"
        value={backdrop.opacity}
        onCommit={(opacity) => set("backdrop", { ...backdrop, opacity })}
      />
      <Problem>{at("backdrop.opacity")}</Problem>
      <NumberField
        label="Blur"
        unit="px"
        value={backdrop.blur}
        onCommit={(blur) => set("backdrop", { ...backdrop, blur })}
      />
      <Problem>{at("backdrop.blur")}</Problem>
    </>
  );
  const notSaved = issues.length > 0 && (
    <p
      role="status"
      className="mx-2.5 mb-2 rounded-md bg-destructive/10 px-2.5 py-1.5 text-[11px] text-destructive leading-[1.5]"
    >
      Not saved yet: {issues[0]?.message}
    </p>
  );
  const afterPart = (
    <Part {...part("after")}>
      <Rows readOnly={readOnly}>
        <Pick<OverlayAfterSubmit>
          label="Once sent"
          value={draft.afterSubmit}
          options={[
            ["success", "Thank you inside"],
            // In place, there's nothing to close.
            ...(kind === "inline"
              ? []
              : [["close", "Thank you, then close"] as const]),
            ["redirect", "Go to a page"],
          ]}
          onChange={(afterSubmit) => set("afterSubmit", afterSubmit)}
        />
        {draft.afterSubmit === "close" && (
          <>
            <NumberField
              label="Close after"
              unit="sec"
              value={draft.closeAfter}
              onCommit={(closeAfter) => set("closeAfter", closeAfter)}
            />
            <Problem>{at("closeAfter")}</Problem>
          </>
        )}
        {draft.afterSubmit === "redirect" && (
          <>
            <PropertyRow label="Page">
              <PagePicker
                options={pageOptions}
                label={(option) => option}
                onPick={(redirectTo) => set("redirectTo", redirectTo)}
                trigger={
                  <Button
                    variant="secondary"
                    className="w-full min-w-0 justify-between px-2"
                    aria-label="Page to go to"
                  >
                    <span className="truncate">
                      {draft.redirectTo ?? "Choose a page"}
                    </span>
                    <ChevronDown className="size-2!" />
                  </Button>
                }
              />
            </PropertyRow>
            <Problem>{at("redirectTo")}</Problem>
          </>
        )}
        <Note>
          For a Form block inside it. Its answers are marked with this overlay.
        </Note>
      </Rows>
    </Part>
  );
  // In place (PRD 95): part of its pages, so where it sits, which pages,
  // and what its form does once sent.
  if (kind === "inline")
    return (
      <div>
        {notSaved}
        <Part {...part("design")}>
          <Rows readOnly={readOnly}>
            <Pick<OverlayInPlaceSpot>
              label="Sits"
              value={draft.inPlace.at}
              options={overlayInPlaceSpots.map((spot) => [
                spot,
                overlayInPlaceSpotLabels[spot],
              ])}
              onChange={(spot) => set("inPlace", { at: spot })}
            />
            <NumberField
              label="Width"
              unit="px"
              value={draft.width}
              onCommit={(width) => set("width", width)}
            />
            <Problem>{at("width")}</Problem>
          </Rows>
          <Note>
            Part of the page, in the server's HTML, so nothing jumps: it doesn't
            open, close or play in. After the article means after the page's
            Article or post; a page without one shows it at the end.
          </Note>
        </Part>
        <Part {...part("who")}>
          <Rows readOnly={readOnly}>
            <RuleBuilder
              audience={draft.audience}
              onChange={(audience) => set("audience", audience)}
              issues={issues}
              lists={lists}
              timeZone={timeZone}
              pagesOnly
            />
          </Rows>
        </Part>
        {afterPart}
      </div>
    );
  // A paywall (PRD 94) shows where a lock asks for it: its design is all.
  if (!isPopupKind(kind))
    return (
      <div>
        {notSaved}
        <Part {...part("design")}>
          <Rows readOnly={readOnly}>
            <PaywallDesign
              id={page.id}
              settings={draft}
              readOnly={readOnly}
              set={(paywall) => set("paywall", paywall)}
              setWidth={(width) => set("width", width)}
              problem={at}
              backdrop={backdropRows}
            />
          </Rows>
        </Part>
      </div>
    );
  return (
    <div>
      {notSaved}
      <Part {...part("design")}>
        <Rows readOnly={readOnly}>
          <KindTiles
            value={kind}
            onChange={(next) => change(overlaySettingsForKind(draft, next))}
          />
          {overlayPositions[kind].length > 1 && (
            <Pick<OverlayPosition>
              label="Position"
              value={draft.position}
              options={overlayPositions[kind].map((position) => [
                position,
                overlayPositionLabels[position],
              ])}
              onChange={(position) => set("position", position)}
            />
          )}
          {!spans && (
            <>
              <NumberField
                label="Width"
                unit="px"
                value={draft.width}
                onCommit={(width) => set("width", width)}
              />
              <Problem>{at("width")}</Problem>
            </>
          )}
          <Pick<OverlayPhoneMode>
            label="On phones"
            value={draft.phone}
            options={overlayPhoneOptions[kind].map((mode) => [
              mode,
              overlayPhoneLabels[mode],
            ])}
            onChange={(phone) => set("phone", phone)}
          />
          {draft.phone === "hidden" && (
            <Note>
              It never opens by itself on phones; its link still opens it.
            </Note>
          )}
          {kind === "banner" && (
            <>
              {draft.position === "top" && (
                <Choice
                  label="On scroll"
                  value={draft.banner.scroll}
                  options={[
                    ["stays", "Stays"],
                    ["away", "Scrolls away"],
                  ]}
                  onChange={(scroll) =>
                    set("banner", { ...draft.banner, scroll })
                  }
                />
              )}
              <Choice
                label="The page"
                value={draft.banner.push ? "push" : "over"}
                options={[
                  ["over", "Under it"],
                  ["push", "Makes room"],
                ]}
                onChange={(value) =>
                  set("banner", { ...draft.banner, push: value === "push" })
                }
              />
              {draft.position === "top" && draft.banner.push && (
                <Note>
                  {overlayOpensOnlyOnLoad(draft)
                    ? "It opens as the page opens, so its room is kept from the first paint and the page never jumps."
                    : "Set to open only as the page opens, its room is kept from the first paint. Opened any other way, the page moves down as it arrives."}
                </Note>
              )}
            </>
          )}
          {overlayHasBackdrop(kind) && backdropRows}
          <h4 className="px-2.5 pt-2.5 pb-1 font-[550] text-[11px] text-(--fr-text-muted)">
            Entrance
          </h4>
          <Pick<OverlayEntrance>
            label="Animation"
            value={entrance.type}
            options={overlayEntrances.map((type) => [
              type,
              overlayEntranceLabels[type],
            ])}
            onChange={(type) => set("entrance", { ...entrance, type })}
          />
          {entrance.type !== "none" && (
            <>
              <PropertyRow label="Duration (s)">
                <NumberInput
                  label="Duration in seconds"
                  value={entrance.duration}
                  onChange={(duration) =>
                    duration !== undefined &&
                    set("entrance", { ...entrance, duration })
                  }
                  range={overlayLimits.duration}
                  step={0.05}
                  placeholder="0.3"
                />
              </PropertyRow>
              <Pick<TransitionEasing>
                label="Easing"
                value={entrance.easing}
                options={transitionEasings.map((easing) => [
                  easing,
                  easingNames[easing],
                ])}
                onChange={(easing) => set("entrance", { ...entrance, easing })}
              />
              <Note>Visitors who reduce motion see it appear at once.</Note>
            </>
          )}
          <h4 className="px-2.5 pt-2.5 pb-1 font-[550] text-[11px] text-(--fr-text-muted)">
            Closing
          </h4>
          <Toggle
            label="Close button"
            checked={draft.closeButton}
            onChange={(on) => set("closeButton", on)}
          />
          {draft.closeButton && (
            <>
              <Choice
                label="Button"
                value={closeLook.style}
                options={[
                  ["icon", "Icon"],
                  ["label", "Labelled"],
                ]}
                onChange={(style) => set("closeLook", { ...closeLook, style })}
              />
              {overlayCloseCanSitOutside(kind) && (
                <Choice
                  label="Sits"
                  value={closeLook.placement}
                  options={[
                    ["inside", "Inside"],
                    ["outside", "Outside"],
                  ]}
                  onChange={(placement) =>
                    set("closeLook", { ...closeLook, placement })
                  }
                />
              )}
              {overlayCloseCanSitOutside(kind) &&
                closeLook.placement === "outside" && (
                  <Note>
                    Above it, or below it at the top. Inside on phones, where
                    there's no room around it.
                  </Note>
                )}
              <ColourField
                label="Its colour"
                value={closeLook.color}
                placeholder="The text's"
                onChange={(color) => set("closeLook", { ...closeLook, color })}
              />
            </>
          )}
          <Toggle
            label="Escape key"
            checked={draft.closeOnEscape}
            onChange={(on) => set("closeOnEscape", on)}
          />
          {overlayHasBackdrop(kind) && kind !== "fullscreen" && (
            <Toggle
              label="Click outside"
              checked={draft.closeOnBackdrop}
              onChange={(on) => set("closeOnBackdrop", on)}
            />
          )}
          <Problem>{at("closeButton")}</Problem>
          <Note>Inside it, a link to #close closes it too.</Note>
        </Rows>
      </Part>
      <Part {...part("opens")}>
        <Rows readOnly={readOnly}>
          <Toggle
            label="As the page opens"
            checked={triggers.load}
            onChange={(on) => setTriggers({ load: on })}
          />
          <Toggle
            label="Heading to leave"
            checked={triggers.exitIntent}
            onChange={(on) => setTriggers({ exitIntent: on })}
          />
          {triggers.exitIntent && (
            <Note>
              On a computer, when the pointer heads for the tabs. On a phone, a
              quick scroll back up after reading a third of the page, or coming
              back to the tab.
            </Note>
          )}
          <Toggle
            label="After a delay"
            checked={triggers.delay !== null}
            onChange={(on) => setTriggers({ delay: on ? 5 : null })}
          />
          {triggers.delay !== null && (
            <>
              <NumberField
                label="Wait"
                unit="sec"
                value={triggers.delay}
                onCommit={(delay) => setTriggers({ delay })}
              />
              <Problem>{at("triggers.delay")}</Problem>
            </>
          )}
          <Toggle
            label="After scrolling"
            checked={triggers.scroll !== null}
            onChange={(on) => setTriggers({ scroll: on ? 50 : null })}
          />
          {triggers.scroll !== null && (
            <>
              <NumberField
                label="Down the page"
                unit="%"
                value={triggers.scroll}
                onCommit={(scroll) => setTriggers({ scroll })}
              />
              <Problem>{at("triggers.scroll")}</Problem>
            </>
          )}
          <Toggle
            label="A section comes into view"
            checked={triggers.view !== null}
            onChange={(on) => setTriggers({ view: on ? "" : null })}
          />
          {triggers.view !== null && (
            <>
              <TextField
                label="Its anchor id"
                prefix="#"
                value={triggers.view}
                placeholder="pricing"
                onCommit={(view) => setTriggers({ view })}
              />
              <Problem>{at("triggers.view")}</Problem>
            </>
          )}
          <Toggle
            label="When they stop"
            checked={triggers.idle !== null}
            onChange={(on) => setTriggers({ idle: on ? 20 : null })}
          />
          {triggers.idle !== null && (
            <>
              <NumberField
                label="Idle for"
                unit="sec"
                value={triggers.idle}
                onCommit={(idle) => setTriggers({ idle })}
              />
              <Problem>{at("triggers.idle")}</Problem>
            </>
          )}
          <Toggle
            label="After a few pages"
            checked={triggers.visitPages !== null}
            onChange={(on) => setTriggers({ visitPages: on ? 3 : null })}
          />
          {triggers.visitPages !== null && (
            <>
              <NumberField
                label="On page"
                unit="of a visit"
                value={triggers.visitPages}
                onCommit={(visitPages) => setTriggers({ visitPages })}
              />
              <Problem>{at("triggers.visitPages")}</Problem>
            </>
          )}
          <Toggle
            label="After time on the site"
            checked={triggers.siteTime !== null}
            onChange={(on) => setTriggers({ siteTime: on ? 60 : null })}
          />
          {triggers.siteTime !== null && (
            <>
              <NumberField
                label="On the site"
                unit="sec"
                value={triggers.siteTime}
                onCommit={(siteTime) => setTriggers({ siteTime })}
              />
              <Problem>{at("triggers.siteTime")}</Problem>
            </>
          )}
          <Toggle
            label="After a form is sent"
            checked={triggers.afterForm !== null}
            onChange={(on) =>
              setTriggers({
                afterForm: on ? (lists.forms[0]?.[0] ?? "") : null,
              })
            }
          />
          {triggers.afterForm !== null && (
            <>
              <Pick
                label="Form"
                value={triggers.afterForm}
                placeholder="Choose a form"
                options={lists.forms}
                onChange={(afterForm) => setTriggers({ afterForm })}
              />
              <Problem>
                {at("triggers.afterForm") && "Choose the form to wait for"}
              </Problem>
            </>
          )}
          <Toggle
            label="A click on a layer"
            checked={triggers.click !== null}
            onChange={(on) => setTriggers({ click: on ? "" : null })}
          />
          {triggers.click !== null && (
            <>
              <TextField
                label="Its anchor id"
                prefix="#"
                value={triggers.click}
                placeholder="get-the-guide"
                onCommit={(click) => setTriggers({ click })}
              />
              <Problem>{at("triggers.click")}</Problem>
            </>
          )}
          {(triggers.view !== null || triggers.click !== null) && (
            <Note>
              Give a section, stack or button that anchor id in its Style panel.
            </Note>
          )}
        </Rows>
        <div className="grid gap-1.5 px-2.5 pt-2.5 pb-1.25">
          <label htmlFor={`overlay-link-${name}`} className="text-label">
            Link to open it
          </label>
          <CopyField id={`overlay-link-${name}`} value={overlayHref(name)} />
          <p className="text-(--fr-text-muted) text-[11px] leading-[1.5]">
            Pick it as any button's or layer's link, on any page, or add
            ?overlay={name} to any address. Links always open it; the ones above
            follow Who sees it, How often and quiet time.
          </p>
        </div>
      </Part>
      <Part {...part("who")}>
        <Rows readOnly={readOnly}>
          <RuleBuilder
            audience={draft.audience}
            onChange={(audience) => set("audience", audience)}
            issues={issues}
            lists={lists}
            timeZone={timeZone}
          />
        </Rows>
        <RuleChecker
          settings={draft}
          overlayId={page.id}
          path={previewPath}
          lists={lists}
          timeZone={timeZone}
        />
      </Part>
      <Part {...part("often")}>
        <Rows readOnly={readOnly}>
          <Pick<OverlayCap>
            label="Opens itself"
            value={frequency.cap}
            options={capOptions}
            onChange={(cap) => setOften({ cap })}
          />
          {frequency.cap === "days" && (
            <>
              <NumberField
                label="Every"
                unit="days"
                value={frequency.days}
                onCommit={(days) => setOften({ days })}
              />
              <Problem>{at("frequency.days")}</Problem>
            </>
          )}
          <Toggle
            label="Wait after a close"
            checked={frequency.closeWait !== null}
            onChange={(on) => setOften({ closeWait: on ? 7 : null })}
          />
          {frequency.closeWait !== null && (
            <>
              <NumberField
                label="Wait"
                unit="days"
                value={frequency.closeWait}
                onCommit={(closeWait) => setOften({ closeWait })}
              />
              <Problem>{at("frequency.closeWait")}</Problem>
            </>
          )}
          <Toggle
            label="Stop after closes"
            checked={frequency.closes !== null}
            onChange={(on) => setOften({ closes: on ? 2 : null })}
          />
          {frequency.closes !== null && (
            <>
              <NumberField
                label="After"
                unit={frequency.closes === 1 ? "close" : "closes"}
                value={frequency.closes}
                onCommit={(closes) => setOften({ closes })}
              />
              <Problem>{at("frequency.closes")}</Problem>
            </>
          )}
          <Pick<OverlayStop>
            label="Stops for good"
            value={frequency.stopWhen}
            options={stopOptions}
            onChange={(stopWhen) => setOften({ stopWhen })}
          />
        </Rows>
        <Note>
          Counted in each visitor's browser, without cookies. Acting on it means
          sending its form or following a link in it. Its link always opens it.
          Priority and quiet time across overlays are set in Admin → Overlays.
        </Note>
      </Part>
      {afterPart}
      <Part {...part("teaser")}>
        <Rows readOnly={readOnly}>
          <Toggle
            label="Show a teaser"
            checked={draft.teaser.on}
            onChange={(on) => {
              set("teaser", { ...draft.teaser, on });
              // Its screen opens with it, to design the tab.
              setSearch({ screen: on ? "teaser" : undefined });
            }}
          />
          {draft.teaser.on && (
            <Pick<OverlayTeaserPosition>
              label="Corner"
              value={draft.teaser.position}
              options={overlayTeaserPositions.map((position) => [
                position,
                overlayTeaserPositionLabels[position],
              ])}
              onChange={(position) =>
                set("teaser", { ...draft.teaser, position })
              }
            />
          )}
        </Rows>
        <Note>
          A small tab that stays in a corner once a visitor closes it without
          acting, for the rest of their visit, and opens it again. Design it on
          the Teaser screen, below the canvas. A visitor can hide it; it goes
          once they act on the overlay, and while it's paused.
        </Note>
      </Part>
    </div>
  );
}
