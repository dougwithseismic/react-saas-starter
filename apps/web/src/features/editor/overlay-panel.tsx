/*
 * An overlay's settings in the editor (PRD 79, part C): how it shows, how
 * visitors close it, where and when it shows itself, how often, and what
 * its form does once sent. They live on the overlay's root layer, so they
 * save with the draft, undo like any edit and publish with it. A change
 * the server would refuse stays in the panel with its reason, unsaved.
 */
import { ROOT_NODE, useEditor } from "@craftjs/core";
import {
  type CountryCode,
  countryFlag,
  countryName,
  defaultOverlaySettings,
  foldersOver,
  type OverlayCap,
  type OverlayKind,
  type OverlaySettings,
  overlayCapLabels,
  overlayCaps,
  overlayHref,
  overlayKindLabels,
  overlayKinds,
  overlayLimits,
  overlayName,
  overlayPositionLabels,
  overlayPositions,
  overlaySettingsSchema,
  overlayShowsOn,
  overlayTargetCovers,
  type Page,
  pageHasAddress,
  pagePath,
} from "@repo/contracts";
import {
  Button,
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
  CopyField,
  Input,
  PanelSection,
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
import { Plus, TriangleAlert, X } from "lucide-react";
import { type ReactNode, useEffect, useId, useMemo, useState } from "react";
import { CountryPicker } from "../../components/country-picker";
import { pagesOptions } from "../admin/queries";
import { Note } from "./effects-panel";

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

/** Whether an overlay spans the screen's width: a banner or a bottom drawer. */
const spansWidth = ({ kind, position }: OverlaySettings) =>
  kind === "banner" || (kind === "drawer" && position === "bottom");

/** How wide the canvas draws an overlay at a breakpoint, and its corners. */
export function overlayFrame(settings: OverlaySettings, viewport: number) {
  return {
    width: spansWidth(settings) ? viewport : Math.min(settings.width, viewport),
    radius: settings.kind === "modal" ? 16 : 0,
  };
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

function Problem({ children }: { children?: string }) {
  if (!children) return null;
  return (
    <p role="alert" className="px-2.5 pb-1.25 text-[11px] text-destructive">
      {children}
    </p>
  );
}

/** A whole number, saved on Enter or leaving the field. */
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
  const commit = () => {
    const next = Number(text.trim());
    if (!text.trim() || !Number.isInteger(next)) return setText(String(value));
    if (next !== value) onCommit(next);
  };
  return (
    <PropertyRow label={label} htmlFor={id}>
      <Input
        id={id}
        inputMode="numeric"
        value={text}
        onChange={(event) => setText(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") commit();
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
  const [open, setOpen] = useState(false);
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
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            variant="secondary"
            size="sm"
            className="justify-start"
            disabled={full}
          >
            <Plus />
            {addLabel}
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-64 overflow-hidden p-0">
          <Command>
            <CommandInput
              placeholder="Search pages"
              aria-label="Search pages"
              className="text-[13px]!"
            />
            <CommandList className="max-h-[min(300px,50vh)]">
              <CommandEmpty>No page matches.</CommandEmpty>
              {left.map((option) => (
                <CommandItem
                  key={option}
                  value={option}
                  onSelect={() => {
                    onChange([...targets, option]);
                    setOpen(false);
                  }}
                >
                  <span className="min-w-0 flex-1 truncate">
                    {targetLabel(option)}
                  </span>
                </CommandItem>
              ))}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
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

const capOptions = overlayCaps.map(
  (cap) => [cap, overlayCapLabels[cap]] as const,
);

export function OverlaySettingsPanel({ page }: { page: Page }) {
  const { actions } = useEditor();
  const saved = useOverlaySettings();
  const [draft, setDraft] = useState<OverlaySettings>(
    () => saved ?? defaultOverlaySettings("modal"),
  );
  // Undo, redo or another tab's save puts the panel back in step.
  useEffect(() => {
    if (saved) setDraft(saved);
  }, [saved]);
  const { triggers, pages, frequency } = draft;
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
  const modal = draft.kind !== "banner";
  const sized = !spansWidth(draft);
  return (
    <>
      <PanelSection title="Overlay">
        {issues.length > 0 && (
          <p
            role="status"
            className="mx-2.5 mb-1.25 rounded-md bg-destructive/10 px-2.5 py-1.5 text-[11px] text-destructive leading-[1.5]"
          >
            Not saved yet: {issues[0]?.message}
          </p>
        )}
        <Choice
          label="Kind"
          value={draft.kind}
          options={overlayKinds.map((kind) => [kind, overlayKindLabels[kind]])}
          onChange={(kind: OverlayKind) =>
            change({
              ...draft,
              kind,
              position: overlayPositions[kind][0],
              // A banner leaves the page usable: nothing outside it to click.
              closeOnBackdrop:
                kind === "banner" ? false : draft.closeOnBackdrop,
            })
          }
        />
        <Choice
          label="Position"
          value={draft.position}
          options={overlayPositions[draft.kind].map((position) => [
            position,
            overlayPositionLabels[position],
          ])}
          onChange={(position) => set("position", position)}
        />
        {sized && (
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
        <div className="grid gap-1.5 px-2.5 py-1.25">
          <label htmlFor={`overlay-link-${name}`} className="text-label">
            Link to open it
          </label>
          <CopyField id={`overlay-link-${name}`} value={overlayHref(name)} />
          <p className="text-(--fr-text-muted) text-[11px] leading-[1.5]">
            Pick it as any button's or layer's link, on any page. Inside the
            overlay, a link to #close closes it.
          </p>
        </div>
      </PanelSection>
      <PanelSection title="Closing">
        <Toggle
          label="Close button"
          checked={draft.closeButton}
          onChange={(on) => set("closeButton", on)}
        />
        <Toggle
          label="Escape key"
          checked={draft.closeOnEscape}
          onChange={(on) => set("closeOnEscape", on)}
        />
        {modal && (
          <Toggle
            label="Click outside"
            checked={draft.closeOnBackdrop}
            onChange={(on) => set("closeOnBackdrop", on)}
          />
        )}
        <Problem>{at("closeButton")}</Problem>
      </PanelSection>
      <PanelSection title="Shows itself">
        <Note>
          These run only on the pages below. A link opens it on any page.
        </Note>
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
        <CountryList
          countries={triggers.countries}
          onChange={(countries) => setTriggers({ countries })}
        />
        <Note>
          {triggers.countries.length
            ? "Only visitors there see it shown by itself, as the page opens unless something above is on. When a visitor's country isn't known, it doesn't show."
            : "Leave empty for every country."}
        </Note>
      </PanelSection>
      <PanelSection title="On pages">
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
      </PanelSection>
      <PanelSection title="How often">
        <PropertyRow label="Shows itself">
          <Select
            value={frequency.cap}
            onValueChange={(cap) =>
              set("frequency", { ...frequency, cap: cap as OverlayCap })
            }
          >
            <SelectTrigger aria-label="How often it shows itself">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {capOptions.map(([cap, label]) => (
                <SelectItem key={cap} value={cap}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </PropertyRow>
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
          Counted in each visitor's browser, without cookies. A link always
          opens it, and someone who sends its form isn't asked again.
        </Note>
      </PanelSection>
      <PanelSection title="Its form">
        <Choice
          label="Once sent"
          value={draft.afterSubmit}
          options={[
            ["success", "Thank-you"],
            ["close", "Close"],
          ]}
          onChange={(afterSubmit) => set("afterSubmit", afterSubmit)}
        />
        <Note>
          With a Form block inside, its answers are marked with this overlay.
          Close shows the thank-you for a moment first.
        </Note>
      </PanelSection>
    </>
  );
}
