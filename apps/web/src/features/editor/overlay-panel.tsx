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
  type CountryCode,
  countryFlag,
  countryName,
  defaultOverlaySettings,
  foldersOver,
  type OverlayAfterSubmit,
  type OverlayCap,
  type OverlayEntrance,
  type OverlayKind,
  type OverlayPhoneMode,
  type OverlayPosition,
  type OverlaySection,
  type OverlaySettings,
  overlayAfterSummary,
  overlayCapLabels,
  overlayCaps,
  overlayCloseCanSitOutside,
  overlayDesignSummary,
  overlayEntranceLabels,
  overlayEntrances,
  overlayHasBackdrop,
  overlayHref,
  overlayKindLabels,
  overlayKinds,
  overlayLimits,
  overlayName,
  overlayOftenSummary,
  overlayOpensSummary,
  overlayPhoneLabels,
  overlayPhoneOptions,
  overlayPositionLabels,
  overlayPositions,
  overlaySectionLabels,
  overlaySettingsForKind,
  overlaySettingsSchema,
  overlayShowsOn,
  overlayTargetCovers,
  overlayWhoSummary,
  type Page,
  pageHasAddress,
  pagePath,
  type TransitionEasing,
  transitionEasings,
} from "@repo/contracts";
import {
  Button,
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
  CopyField,
  cn,
  Input,
  Popover,
  PopoverContent,
  PopoverTrigger,
  PropertyRow,
  Segmented,
  SegmentedItem,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import {
  ChevronDown,
  ChevronRight,
  Plus,
  TriangleAlert,
  X,
} from "lucide-react";
import {
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { CountryPicker } from "../../components/country-picker";
import { pagesOptions } from "../admin/queries";
import { easingNames, Note, NumberInput } from "./effects-panel";
import { useEditorSearch } from "./overlay-stage";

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

function Problem({ children }: { children?: string }) {
  if (!children) return null;
  return (
    <p role="alert" className="px-2.5 pb-1.25 text-[11px] text-destructive">
      {children}
    </p>
  );
}

/**
 * A whole number, saved on Enter or leaving the field; the arrow keys
 * nudge it (by ten with Shift). One out of range is kept, with its reason.
 */
function NumberField({
  label,
  value,
  unit,
  onCommit,
}: {
  label: string;
  value: number;
  unit: string;
  onCommit: (value: number) => void;
}) {
  const id = useId();
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const commit = (raw = text) => {
    const next = Number(raw.trim());
    if (!raw.trim() || !Number.isInteger(next)) return setText(String(value));
    setText(String(next));
    if (next !== value) onCommit(next);
  };
  return (
    <PropertyRow label={label} htmlFor={id}>
      <Input
        id={id}
        inputMode="numeric"
        value={text}
        className="tabular-nums"
        onChange={(event) => setText(event.target.value)}
        onBlur={() => commit()}
        onKeyDown={(event) => {
          if (event.key === "Enter") commit();
          if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
          event.preventDefault();
          const base = Number(text.trim());
          if (!Number.isInteger(base)) return;
          const step =
            (event.shiftKey ? 10 : 1) * (event.key === "ArrowUp" ? 1 : -1);
          commit(String(base + step));
        }}
      />
      <span className="shrink-0 text-(--fr-text-muted)">{unit}</span>
    </PropertyRow>
  );
}

function Toggle({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <PropertyRow label={label}>
      <Switch aria-label={label} checked={checked} onCheckedChange={onChange} />
    </PropertyRow>
  );
}

function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly (readonly [T, string])[];
  onChange: (value: T) => void;
}) {
  return (
    <PropertyRow label={label}>
      <Segmented
        type="single"
        aria-label={label}
        value={value}
        onValueChange={(next) => next && onChange(next as T)}
      >
        {options.map(([option, text]) => (
          <SegmentedItem key={option} value={option} className="text-[11px]">
            {text}
          </SegmentedItem>
        ))}
      </Segmented>
    </PropertyRow>
  );
}

function Pick<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly (readonly [T, string])[];
  onChange: (value: T) => void;
}) {
  return (
    <PropertyRow label={label}>
      <Select value={value} onValueChange={(next) => onChange(next as T)}>
        <SelectTrigger aria-label={label} className="min-w-0 flex-1">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map(([option, text]) => (
            <SelectItem key={option} value={option}>
              {text}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </PropertyRow>
  );
}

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

/** A removable line in a list: a page, a folder or a country. */
function Chip({
  children,
  warning,
  removeLabel,
  onRemove,
}: {
  children: ReactNode;
  warning?: string;
  removeLabel: string;
  onRemove: () => void;
}) {
  return (
    <li className="flex min-h-7.5 items-center gap-1.5 rounded-md bg-(--fr-input) py-1 pr-1 pl-2.5">
      <span className="grid min-w-0 flex-1">
        <span className="truncate text-foreground">{children}</span>
        {warning && (
          <span className="flex items-center gap-1 text-[11px] text-warning">
            <TriangleAlert aria-hidden className="size-3 shrink-0" />
            {warning}
          </span>
        )}
      </span>
      <button
        type="button"
        aria-label={removeLabel}
        onClick={onRemove}
        className="flex size-6 shrink-0 items-center justify-center rounded-sm text-(--fr-text-muted) outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
      >
        <X className="size-3" />
      </button>
    </li>
  );
}

/** Pages and folders to choose from: every page with an address, and every folder over one. */
function useTargets() {
  const pages = useQuery(pagesOptions);
  return useMemo(() => {
    const slugs = (pages.data?.pages ?? [])
      .map((page) => page.slug)
      .filter(pageHasAddress);
    const folders = new Set(
      slugs.flatMap((slug) => foldersOver(slug).slice(0, -1)),
    );
    const options = [
      ...slugs.map(pagePath),
      ...[...folders].map((folder) => `/${folder}/*`),
    ].sort((a, b) => a.localeCompare(b));
    return { slugs, options, loaded: pages.isSuccess };
  }, [pages.data, pages.isSuccess]);
}

/** A target as the panel names it: "/pricing", or "Everything in /blog". */
const targetLabel = (target: string) =>
  target.endsWith("/*") ? `Everything in ${target.slice(0, -2)}` : target;

/** A search over the site's pages (and folders), in a popover. */
function PagePicker({
  trigger,
  options,
  label = targetLabel,
  onPick,
}: {
  trigger: ReactNode;
  options: string[];
  label?: (option: string) => string;
  onPick: (option: string) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent align="start" className="w-64 overflow-hidden p-0">
        <Command>
          <CommandInput
            placeholder="Search pages"
            aria-label="Search pages"
            className="text-[13px]!"
          />
          <CommandList className="max-h-[min(300px,50vh)]">
            <CommandEmpty>No page matches.</CommandEmpty>
            {options.map((option) => (
              <CommandItem
                key={option}
                value={option}
                onSelect={() => {
                  onPick(option);
                  setOpen(false);
                }}
              >
                <span className="min-w-0 flex-1 truncate">{label(option)}</span>
              </CommandItem>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

function TargetList({
  label,
  addLabel,
  targets,
  onChange,
}: {
  label: string;
  addLabel: string;
  targets: string[];
  onChange: (targets: string[]) => void;
}) {
  const { slugs, options, loaded } = useTargets();
  const left = options.filter((option) => !targets.includes(option));
  const full = targets.length >= overlayLimits.targets;
  return (
    <div className="grid gap-1.5 px-2.5 pb-1.25">
      <span className="text-label">{label}</span>
      {targets.length > 0 && (
        <ul className="grid gap-1" aria-label={label}>
          {targets.map((target) => (
            <Chip
              key={target}
              removeLabel={`Remove ${target}`}
              warning={
                loaded &&
                !slugs.some((slug) => overlayTargetCovers(target, slug))
                  ? "No page here now"
                  : undefined
              }
              onRemove={() => onChange(targets.filter((t) => t !== target))}
            >
              {targetLabel(target)}
            </Chip>
          ))}
        </ul>
      )}
      <PagePicker
        options={left}
        onPick={(option) => onChange([...targets, option])}
        trigger={
          <Button
            variant="secondary"
            size="sm"
            className="justify-start"
            disabled={full}
          >
            <Plus />
            {addLabel}
          </Button>
        }
      />
    </div>
  );
}

function CountryList({
  countries,
  onChange,
}: {
  countries: CountryCode[];
  onChange: (countries: CountryCode[]) => void;
}) {
  const id = useId();
  return (
    <div className="grid gap-1.5 px-2.5 pb-1.25">
      <label htmlFor={id} className="text-label">
        Only in countries
      </label>
      {countries.length > 0 && (
        <ul className="grid gap-1" aria-label="Countries">
          {countries.map((code) => (
            <Chip
              key={code}
              removeLabel={`Remove ${countryName(code)}`}
              onRemove={() => onChange(countries.filter((c) => c !== code))}
            >
              <span aria-hidden>{countryFlag(code)} </span>
              {countryName(code)}
            </Chip>
          ))}
        </ul>
      )}
      {countries.length < overlayLimits.countries && (
        <CountryPicker
          id={id}
          value=""
          onChange={(code) =>
            !countries.includes(code) && onChange([...countries, code])
          }
        />
      )}
    </div>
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
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step =
      event.key === "ArrowRight" || event.key === "ArrowDown"
        ? 1
        : event.key === "ArrowLeft" || event.key === "ArrowUp"
          ? -1
          : 0;
    if (!step) return;
    event.preventDefault();
    const at = overlayKinds.indexOf(value);
    const next =
      overlayKinds[(at + step + overlayKinds.length) % overlayKinds.length];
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
      {overlayKinds.map((kind) => {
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
  if (first === "pages") return "who";
  if (first === "frequency") return "often";
  if (
    first === "afterSubmit" ||
    first === "closeAfter" ||
    first === "redirectTo"
  )
    return "after";
  return "design";
}

const summaries: Record<OverlaySection, (settings: OverlaySettings) => string> =
  {
    design: overlayDesignSummary,
    opens: overlayOpensSummary,
    who: overlayWhoSummary,
    often: overlayOftenSummary,
    after: overlayAfterSummary,
  };

/** A part of the tab: its name and what it's set to, then its rows when open. */
function Part({
  section,
  settings,
  open,
  problem,
  onToggle,
  children,
}: {
  section: OverlaySection;
  settings: OverlaySettings;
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
                {summaries[section](settings)}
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

/** The Overlay tab: every setting, in its part. */
export function OverlayTab({ page }: { page: Page }) {
  const { actions } = useEditor();
  const saved = useOverlaySettings();
  const [search, setSearch] = useEditorSearch();
  const current = search.section ?? "design";
  // The open part can be folded too, without losing which one it was.
  const [folded, setFolded] = useState(false);
  const [draft, setDraft] = useState<OverlaySettings>(
    () => saved ?? defaultOverlaySettings("modal"),
  );
  // Undo, redo or another tab's save puts the panel back in step.
  useEffect(() => {
    if (saved) setDraft(saved);
  }, [saved]);
  const { triggers, pages, frequency, closeLook, backdrop, entrance } = draft;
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
  const setPages = (value: Partial<OverlaySettings["pages"]>) =>
    set("pages", { ...pages, ...value });
  const name = overlayName(page.slug);
  const { kind } = draft;
  const spans =
    kind === "banner" ||
    kind === "fullscreen" ||
    (kind === "drawer" && draft.position === "bottom");
  const pageOptions = useTargets().options.filter(
    (option) => !option.endsWith("/*"),
  );
  const part = (section: OverlaySection) => ({
    section,
    settings: draft,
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
  return (
    <div>
      {issues.length > 0 && (
        <p
          role="status"
          className="mx-2.5 mb-2 rounded-md bg-destructive/10 px-2.5 py-1.5 text-[11px] text-destructive leading-[1.5]"
        >
          Not saved yet: {issues[0]?.message}
        </p>
      )}
      <Part {...part("design")}>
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
                It opens with the page, not after a delay or scroll, so the page
                never jumps to make room.
              </Note>
            )}
          </>
        )}
        {overlayHasBackdrop(kind) && (
          <>
            <h4 className="px-2.5 pt-2.5 pb-1 font-[550] text-[11px] text-(--fr-text-muted)">
              Backdrop
            </h4>
            <ColourField
              label="Colour"
              value={backdrop.color}
              onChange={(color) =>
                color && set("backdrop", { ...backdrop, color })
              }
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
        )}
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
      </Part>
      <Part {...part("opens")}>
        <Toggle
          label="Heading to leave"
          checked={triggers.exitIntent}
          onChange={(on) => setTriggers({ exitIntent: on })}
        />
        {triggers.exitIntent && (
          <Note>
            When the pointer heads for the tabs, on computers. Phones and
            tablets have no such moment: add a delay or scrolling for them.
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
        <div className="grid gap-1.5 px-2.5 pt-2.5 pb-1.25">
          <label htmlFor={`overlay-link-${name}`} className="text-label">
            Link to open it
          </label>
          <CopyField id={`overlay-link-${name}`} value={overlayHref(name)} />
          <p className="text-(--fr-text-muted) text-[11px] leading-[1.5]">
            Pick it as any button's or layer's link, on any page. The ones above
            run only where Who sees it says.
          </p>
        </div>
      </Part>
      <Part {...part("who")}>
        <Choice
          label="Show on"
          value={pages.show}
          options={[
            ["all", "All"],
            ["only", "Chosen"],
          ]}
          onChange={(show) => setPages({ show })}
        />
        {pages.show === "only" && (
          <TargetList
            label="Pages and folders"
            addLabel="Add a page or folder"
            targets={pages.include}
            onChange={(include) => setPages({ include })}
          />
        )}
        <Problem>{at("pages.include")}</Problem>
        <TargetList
          label="Except"
          addLabel="Leave out a page or folder"
          targets={pages.exclude}
          onChange={(exclude) => setPages({ exclude })}
        />
        <CountryList
          countries={triggers.countries}
          onChange={(countries) => setTriggers({ countries })}
        />
        <Note>
          {triggers.countries.length
            ? "Only visitors there see it open by itself, as the page loads unless Opens when says otherwise. When a visitor's country isn't known, it doesn't open."
            : "Leave empty for every country."}
        </Note>
      </Part>
      <Part {...part("often")}>
        <Pick<OverlayCap>
          label="Opens itself"
          value={frequency.cap}
          options={capOptions}
          onChange={(cap) => set("frequency", { ...frequency, cap })}
        />
        {frequency.cap === "days" && (
          <>
            <NumberField
              label="Every"
              unit="days"
              value={frequency.days}
              onCommit={(days) => set("frequency", { ...frequency, days })}
            />
            <Problem>{at("frequency.days")}</Problem>
          </>
        )}
        <Note>
          Counted in each visitor's browser, without cookies. Its link always
          opens it, and someone who sends its form isn't asked again.
        </Note>
      </Part>
      <Part {...part("after")}>
        <Pick<OverlayAfterSubmit>
          label="Once sent"
          value={draft.afterSubmit}
          options={[
            ["success", "Thank you inside"],
            ["close", "Thank you, then close"],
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
      </Part>
    </div>
  );
}
