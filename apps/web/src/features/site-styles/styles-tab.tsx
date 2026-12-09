/*
 * The page editor's Styles tab (PRD 77, part B): the site's colour, text and
 * link styles, its fonts and dark mode. Every change shows on the canvas at
 * once and saves to the draft; Publish puts it on the live site. The
 * template's own styles can be changed and renamed, not removed. Removing
 * one of the site's own colours that a layer still uses says where first;
 * a save refused because someone else changed the styles offers Reload.
 */
import {
  builtInColors,
  colorStyleOf,
  type FontCategory,
  type GoogleFontInput,
  googleFontFamilies,
  hexColorPattern,
  isBuiltInStyle,
  linkUnderlines,
  newStyleId,
  type SiteColorStyle,
  type SiteFont,
  type SiteLinkStyle,
  type SiteStyles,
  type SiteStylesState,
  type SiteStyleUsage,
  type SiteTextStyle,
  siteStyleLimits,
  type TemplateType,
  type TextCase,
  type TypePreset,
  templateType,
} from "@repo/contracts";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  Button,
  Checkbox,
  cn,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  Feedback,
  Input,
  PanelSection,
  PropertyRow,
  Segmented,
  SegmentedItem,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Spinner,
  Switch,
  toast,
} from "@repo/ui";
import { useQueryClient } from "@tanstack/react-query";
import { ChevronRight, CloudOff, Moon, Sun, Trash2 } from "lucide-react";
import { type ReactNode, useEffect, useId, useState } from "react";
import { problemOf } from "../../lib/api";
import { useUiStore } from "../../stores/ui-store";
import { NumberInput } from "../editor/effects-panel";
import { Pick, Toggle } from "../editor/overlay-fields";
import { MediaPicker } from "../media/picker";
import {
  addGoogleFont,
  siteStylesKey,
  siteStylesUsageOptions,
  useSiteStylesDraft,
} from "./queries";

const builtInColor = new Map<string, string>(
  builtInColors.map(([id, , value]) => [id, value]),
);
/** The template's pastel tints: every built-in colour after Page. */
const tintIds = new Set<string>(
  builtInColors
    .slice(builtInColors.findIndex(([id]) => id === "page") + 1)
    .map(([id]) => id),
);
const template = (id: string): TemplateType | undefined =>
  templateType[id as TypePreset];
const caseLabels: Record<TextCase, string> = {
  none: "As typed",
  uppercase: "UPPERCASE",
  lowercase: "lowercase",
  capitalize: "Capitalised",
};
const underlineLabels: Record<(typeof linkUnderlines)[number], string> = {
  none: "Never",
  always: "Always",
  hover: "On hover",
};
const weights = [100, 200, 300, 400, 500, 600, 700, 800, 900];
const unset = "__default";

export function StylesTab() {
  const {
    state,
    loadError,
    update,
    saving,
    saveError,
    conflict,
    reload,
    publish,
    discard,
  } = useSiteStylesDraft();
  const client = useQueryClient();
  const [open, setOpen] = useState<string | null>(null);
  if (loadError)
    return (
      <div className="p-2.5">
        <Feedback error={loadError.message} />
      </div>
    );
  if (!state)
    return (
      <div className="flex justify-center p-5">
        <Spinner label="Loading the site's styles" />
      </div>
    );
  const styles = state.draft;
  // On the draft as it is now, so a change made after a wait (a colour's
  // removal, once its uses are checked) keeps the ones made meanwhile.
  const set = (change: (draft: SiteStyles) => SiteStyles) =>
    update(
      change(
        client.getQueryData<SiteStylesState>(siteStylesKey)?.draft ?? styles,
      ),
    );
  const toggle = (key: string) => setOpen(open === key ? null : key);
  return (
    <div className="pb-5">
      <div className="flex flex-col gap-2 px-2.5 pt-1 pb-3">
        {conflict ? (
          <div
            role="alert"
            className="flex flex-col items-start gap-2 text-[11px] text-destructive leading-snug"
          >
            <p className="flex gap-1.5">
              <CloudOff className="mt-px size-3.5 shrink-0" aria-hidden />
              Someone else changed the site's styles, so your latest changes
              weren't saved. Reload to carry on from their version.
            </p>
            <Button
              size="sm"
              variant="secondary"
              disabled={reload.isPending}
              onClick={() =>
                reload.mutate(undefined, {
                  onError: (error) => toast.error(problemOf(error)),
                })
              }
            >
              {reload.isPending ? "Reloading…" : "Reload styles"}
            </Button>
          </div>
        ) : (
          <>
            <p className="text-(--fr-text-muted) text-[11px] leading-snug">
              {saving
                ? "Saving…"
                : state.changed
                  ? "Changes show on every page here. Publish to put them on the live site."
                  : "The live site uses these styles. Changing one changes every layer that uses it."}
            </p>
            {saveError && <Feedback error={saveError} />}
          </>
        )}
        {state.changed && !conflict && (
          <div className="flex gap-2">
            <Button
              size="sm"
              className="flex-1"
              disabled={publish.isPending}
              onClick={() =>
                publish.mutate(undefined, {
                  onSuccess: () => toast.success("Styles published"),
                  onError: (error) => toast.error(error.message),
                })
              }
            >
              {publish.isPending ? "Publishing…" : "Publish styles"}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={discard.isPending}
              onClick={() =>
                discard.mutate(undefined, {
                  onError: (error) => toast.error(error.message),
                })
              }
            >
              Discard
            </Button>
          </div>
        )}
      </div>
      <ColorsSection styles={styles} set={set} open={open} toggle={toggle} />
      <TextSection styles={styles} set={set} open={open} toggle={toggle} />
      <LinksSection styles={styles} set={set} open={open} toggle={toggle} />
      <FontsSection styles={styles} set={set} />
      <DarkSection styles={styles} set={set} />
    </div>
  );
}

type SectionProps = {
  styles: SiteStyles;
  set: (change: (draft: SiteStyles) => SiteStyles) => void;
};
type ListProps = SectionProps & {
  open: string | null;
  toggle: (key: string) => void;
};

const replace = <T extends { id: string }>(list: T[], next: T) =>
  list.map((each) => (each.id === next.id ? next : each));
const without = <T extends { id: string }>(list: T[], id: string) =>
  list.filter((each) => each.id !== id);

/* Rows ---------------------------------------------------------------- */

export function StyleListRow({
  label,
  leading,
  trailing,
  open,
  onToggle,
  children,
}: {
  label: string;
  leading?: ReactNode;
  trailing?: ReactNode;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <div className={cn(open && "bg-muted/40 pb-2")}>
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className="flex h-7.5 w-full items-center gap-2.5 rounded-md pr-2.5 pl-2.5 text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <ChevronRight
          aria-hidden
          strokeWidth={3}
          className={cn(
            "size-1.5 shrink-0 transition-transform",
            open && "rotate-90",
          )}
        />
        {leading}
        <span className="min-w-0 flex-1 truncate text-left">{label}</span>
        {trailing && (
          <span className="shrink-0 text-(--fr-text-muted) text-[10px] tabular-nums">
            {trailing}
          </span>
        )}
      </button>
      {open && children}
    </div>
  );
}

/** A name field that saves when it loses focus. */
function NameRow({
  value,
  onChange,
}: {
  value: string;
  onChange: (name: string) => void;
}) {
  const id = useId();
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const commit = () => {
    const name = draft.trim().slice(0, siteStyleLimits.name);
    if (name && name !== value) onChange(name);
    else setDraft(value);
  };
  return (
    <PropertyRow label="Name" htmlFor={id}>
      <Input
        id={id}
        value={draft}
        maxLength={siteStyleLimits.name}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") commit();
        }}
      />
    </PropertyRow>
  );
}

export function Swatch({ color, dark }: { color: string; dark?: string }) {
  return (
    <span
      aria-hidden
      className="relative size-3.5 shrink-0 overflow-hidden rounded-sm"
      style={{ background: color, boxShadow: "inset 0 0 0 1px #8888884d" }}
    >
      {dark && (
        <span
          className="absolute inset-y-0 right-0 w-1/2"
          style={{ background: dark }}
        />
      )}
    </span>
  );
}

/** A hex colour: typed, or picked from the browser's colour picker. */
export function HexRow({
  label,
  value,
  placeholder,
  onChange,
  allowEmpty = false,
}: {
  label: string;
  value: string;
  placeholder?: string;
  onChange: (value: string) => void;
  allowEmpty?: boolean;
}) {
  const id = useId();
  const [draft, setDraft] = useState(value);
  const [error, setError] = useState(false);
  useEffect(() => setDraft(value), [value]);
  const commit = (text: string) => {
    const next = text.trim().toLowerCase();
    const hex = next && !next.startsWith("#") ? `#${next}` : next;
    if ((allowEmpty && hex === "") || hexColorPattern.test(hex)) {
      setError(false);
      if (hex !== value) onChange(hex);
    } else setError(true);
  };
  // The picker takes #rrggbb only.
  const picked = /^#[0-9a-f]{6}/i.exec(value || placeholder || "")?.[0];
  return (
    <PropertyRow label={label} htmlFor={id}>
      <div className="relative flex w-full min-w-0 items-center">
        <input
          type="color"
          aria-label={`Pick ${label.toLowerCase()}`}
          value={picked ?? "#000000"}
          onChange={(event) => onChange(event.target.value)}
          className="absolute left-1.25 size-5 cursor-pointer appearance-none rounded-sm border-0 bg-transparent p-0 [&::-moz-color-swatch]:rounded-sm [&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:rounded-sm [&::-webkit-color-swatch]:border-0"
        />
        <Input
          id={id}
          value={draft}
          placeholder={placeholder}
          aria-invalid={error || undefined}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={(event) => commit(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") commit(event.currentTarget.value);
          }}
          className="min-w-0 flex-1 pl-7.5 font-mono text-[11px]"
        />
      </div>
    </PropertyRow>
  );
}

function RemoveRow({
  label,
  onRemove,
  disabled,
}: {
  label: string;
  onRemove: () => void;
  disabled?: string;
}) {
  return (
    <div className="flex items-center justify-between gap-2 px-2.5 pt-1">
      {disabled ? (
        <p className="text-(--fr-text-muted) text-[11px] leading-snug">
          {disabled}
        </p>
      ) : (
        <span />
      )}
      <Button
        size="sm"
        variant="ghost"
        onClick={onRemove}
        disabled={!!disabled}
        aria-label={label}
      >
        <Trash2 />
        Remove
      </Button>
    </div>
  );
}

/* Colours --------------------------------------------------------------- */

function ColorsSection({ styles, set, open, toggle }: ListProps) {
  const client = useQueryClient();
  // The colour whose uses are being checked, and one used somewhere,
  // waiting for the admin's answer.
  const [checking, setChecking] = useState<string | null>(null);
  const [asking, setAsking] = useState<{
    color: SiteColorStyle;
    places: SiteStyleUsage[];
  } | null>(null);
  const removeNow = (id: string) =>
    set((draft) => ({ ...draft, colors: without(draft.colors, id) }));
  // Layers that name a colour that's gone lose it, so one in use asks first.
  const remove = async (color: SiteColorStyle) => {
    setChecking(color.id);
    try {
      const usage = await client.fetchQuery(siteStylesUsageOptions);
      const places = usage.colors[color.id] ?? [];
      if (places.length) setAsking({ color, places });
      else removeNow(color.id);
    } catch (error) {
      toast.error(`${color.name} wasn't removed: ${problemOf(error)}`);
    } finally {
      setChecking(null);
    }
  };
  const add = () => {
    const color: SiteColorStyle = {
      id: newStyleId("c"),
      name: `Colour ${styles.colors.length - builtInColors.length + 1}`,
      light: "#3366ff",
      dark: "",
    };
    set((draft) => ({ ...draft, colors: [...draft.colors, color] }));
    toggle(`color:${color.id}`);
  };
  const full = styles.colors.length >= siteStyleLimits.colors;
  // The template's pastel tints fold away under the colours a site sets.
  const tints = styles.colors.filter((color) => tintIds.has(color.id));
  const main = styles.colors.filter((color) => !tintIds.has(color.id));
  const [tintsOpen, setTints] = useState(false);
  const showTints =
    tintsOpen || tints.some((color) => open === `color:${color.id}`);
  const row = (color: SiteColorStyle) => (
    <StyleListRow
      key={color.id}
      label={color.name}
      leading={
        <Swatch
          color={color.light}
          dark={styles.dark && color.dark ? color.dark : undefined}
        />
      }
      trailing={
        color.light.toLowerCase() !== builtInColor.get(color.id)
          ? color.light.toUpperCase()
          : undefined
      }
      open={open === `color:${color.id}`}
      onToggle={() => toggle(`color:${color.id}`)}
    >
      <ColorEditor
        color={color}
        dark={styles.dark}
        onChange={(next) =>
          set((draft) => ({
            ...draft,
            colors: replace(draft.colors, next),
          }))
        }
        onRemove={
          isBuiltInStyle(color.id) ? undefined : () => void remove(color)
        }
        checking={checking === color.id}
        usedBy={styles.links
          .filter(
            (link) =>
              colorStyleOf(link.color) === color.id ||
              colorStyleOf(link.hover) === color.id,
          )
          .map((link) => link.name)}
      />
    </StyleListRow>
  );
  return (
    <PanelSection
      title="Colours"
      onAction={full ? undefined : add}
      actionLabel="Add a colour style"
    >
      {main.map(row)}
      {tints.length > 0 && (
        <StyleListRow
          label="Tints"
          trailing={tints.length}
          open={showTints}
          onToggle={() => setTints(!showTints)}
        >
          <div className="pl-2.5">{tints.map(row)}</div>
        </StyleListRow>
      )}
      <RemoveUsedColor
        asking={asking}
        onClose={() => setAsking(null)}
        onRemove={(id) => {
          setAsking(null);
          removeNow(id);
        }}
      />
    </PanelSection>
  );
}

/** Where a colour about to be removed is used, and whether to go on. */
function RemoveUsedColor({
  asking,
  onClose,
  onRemove,
}: {
  asking: { color: SiteColorStyle; places: SiteStyleUsage[] } | null;
  onClose: () => void;
  onRemove: (id: string) => void;
}) {
  const places = asking?.places ?? [];
  const name = asking?.color.name ?? "";
  return (
    <AlertDialog open={!!asking} onOpenChange={(next) => !next && onClose()}>
      <AlertDialogContent>
        <AlertDialogTitle>Remove {name}?</AlertDialogTitle>
        <AlertDialogDescription>
          {places.length === 1 ? "1 place uses" : `${places.length} places use`}{" "}
          it, in a draft or on the live site. Layers that use it lose the
          colour.
        </AlertDialogDescription>
        <ul
          aria-label={`Where ${name} is used`}
          className="-mx-1 flex max-h-56 flex-col gap-0.5 overflow-y-auto text-[12px]"
        >
          {places.map((place) => (
            <li
              key={`${place.kind}:${place.id}`}
              className="flex min-w-0 items-baseline justify-between gap-3 rounded px-1 py-0.5"
            >
              <span className="truncate text-foreground">{place.title}</span>
              {place.path && (
                <span className="shrink-0 font-mono text-(--fr-text-muted) text-[11px]">
                  {place.path}
                </span>
              )}
            </li>
          ))}
        </ul>
        <div className="flex justify-end gap-2.5">
          <AlertDialogCancel>Keep it</AlertDialogCancel>
          <AlertDialogAction
            onClick={() => asking && onRemove(asking.color.id)}
          >
            Remove anyway
          </AlertDialogAction>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function ColorEditor({
  color,
  dark,
  onChange,
  onRemove,
  checking = false,
  usedBy,
}: {
  color: SiteColorStyle;
  dark: boolean;
  onChange: (next: SiteColorStyle) => void;
  onRemove?: () => void;
  /** Its uses are being looked up, before it's removed. */
  checking?: boolean;
  usedBy: string[];
}) {
  const original = builtInColor.get(color.id);
  return (
    <>
      <NameRow
        value={color.name}
        onChange={(name) => onChange({ ...color, name })}
      />
      <HexRow
        label={dark ? "Light" : "Colour"}
        value={color.light}
        onChange={(light) => onChange({ ...color, light })}
      />
      {dark && (
        <HexRow
          label="Dark"
          value={color.dark}
          placeholder={color.light}
          allowEmpty
          onChange={(value) => onChange({ ...color, dark: value })}
        />
      )}
      {original && original !== color.light.toLowerCase() && (
        <div className="flex justify-end px-2.5">
          <Button
            size="sm"
            variant="ghost"
            onClick={() => onChange({ ...color, light: original })}
          >
            Back to the template's {original.toUpperCase()}
          </Button>
        </div>
      )}
      {onRemove && (
        <RemoveRow
          label={`Remove ${color.name}`}
          onRemove={onRemove}
          disabled={
            usedBy.length
              ? `${usedBy.join(", ")} ${usedBy.length === 1 ? "uses" : "use"} it.`
              : checking
                ? "Checking where it's used…"
                : undefined
          }
        />
      )}
    </>
  );
}

/* Text ------------------------------------------------------------------ */

const sizeText = (style: SiteTextStyle) => {
  const base = template(style.id)?.size;
  const desktop = style.size.desktop ?? base?.desktop ?? 16;
  const tablet = style.size.tablet ?? base?.tablet ?? desktop;
  const phone = style.size.phone ?? base?.phone ?? tablet;
  return desktop === tablet && tablet === phone
    ? `${desktop}`
    : `${desktop} / ${tablet} / ${phone}`;
};

function TextSection({ styles, set, open, toggle }: ListProps) {
  const add = () => {
    const style: SiteTextStyle = {
      id: newStyleId("x"),
      name: `Text style ${styles.text.filter((each) => !isBuiltInStyle(each.id)).length + 1}`,
      font: "body",
      size: { desktop: 20 },
    };
    set((draft) => ({ ...draft, text: [...draft.text, style] }));
    toggle(`text:${style.id}`);
  };
  const full = styles.text.length >= siteStyleLimits.text;
  return (
    <PanelSection
      title="Text"
      onAction={full ? undefined : add}
      actionLabel="Add a text style"
    >
      {styles.text.map((style) => (
        <StyleListRow
          key={style.id}
          label={style.name}
          trailing={sizeText(style)}
          open={open === `text:${style.id}`}
          onToggle={() => toggle(`text:${style.id}`)}
        >
          <TextEditor
            style={style}
            fonts={styles.fonts}
            onChange={(next) =>
              set((draft) => ({ ...draft, text: replace(draft.text, next) }))
            }
            onRemove={() =>
              set((draft) => ({
                ...draft,
                text: without(draft.text, style.id),
              }))
            }
          />
        </StyleListRow>
      ))}
    </PanelSection>
  );
}

function TextEditor({
  style,
  fonts,
  onChange,
  onRemove,
}: {
  style: SiteTextStyle;
  fonts: SiteFont[];
  onChange: (next: SiteTextStyle) => void;
  onRemove: () => void;
}) {
  const base = template(style.id);
  const builtIn = Boolean(base);
  const roleName = (role: "display" | "body") =>
    role === "display" ? "Headings font" : "Body font";
  const fontOptions: [string, string][] = [
    ...(builtIn
      ? [
          [unset, `Template's (${roleName(base?.font ?? "body")})`] as [
            string,
            string,
          ],
        ]
      : []),
    ["display", "Headings font"],
    ["body", "Body font"],
    ...fonts.map((font) => [font.id, font.family] as [string, string]),
  ];
  const desktop = style.size.desktop ?? base?.size.desktop;
  const tablet = style.size.tablet ?? base?.size.tablet ?? desktop;
  const size = (key: "desktop" | "tablet" | "phone", value?: number) => {
    const next = { ...style.size };
    if (value === undefined) delete next[key];
    else next[key] = value;
    onChange({ ...style, size: next });
  };
  const edited =
    builtIn &&
    (style.font !== undefined ||
      Object.keys(style.size).length > 0 ||
      style.weight !== undefined ||
      style.lineHeight !== undefined ||
      style.tracking !== undefined ||
      style.case !== undefined);
  return (
    <>
      <NameRow
        value={style.name}
        onChange={(name) => onChange({ ...style, name })}
      />
      <Pick
        label="Font"
        value={style.font ?? (builtIn ? unset : "body")}
        options={fontOptions}
        onChange={(font) =>
          onChange({ ...style, font: font === unset ? undefined : font })
        }
      />
      <PropertyRow label="Size">
        <div className="grid w-full grid-cols-3 gap-1">
          <NumberInput
            label="Size on desktop"
            value={style.size.desktop}
            range={siteStyleLimits.size}
            placeholder={String(base?.size.desktop ?? 16)}
            onChange={(value) => size("desktop", value)}
          />
          <NumberInput
            label="Size on tablet"
            value={style.size.tablet}
            range={siteStyleLimits.size}
            placeholder={String(base?.size.tablet ?? desktop ?? 16)}
            onChange={(value) => size("tablet", value)}
          />
          <NumberInput
            label="Size on phone"
            value={style.size.phone}
            range={siteStyleLimits.size}
            placeholder={String(base?.size.phone ?? tablet ?? 16)}
            onChange={(value) => size("phone", value)}
          />
        </div>
      </PropertyRow>
      <p className="-mt-1 grid grid-cols-[1fr_135px] gap-2.5 pl-2.5 text-(--fr-text-muted) text-[10px]">
        <span />
        <span className="grid grid-cols-3 gap-1 pr-2.5">
          <span>Desktop</span>
          <span>Tablet</span>
          <span>Phone</span>
        </span>
      </p>
      <Pick
        label="Weight"
        value={style.weight ? String(style.weight) : unset}
        options={[
          [unset, base ? `Template's (${base.weight})` : "Regular (400)"],
          ...weights.map((weight) => [String(weight), String(weight)] as const),
        ]}
        onChange={(value) =>
          onChange({
            ...style,
            weight: value === unset ? undefined : Number(value),
          })
        }
      />
      <PropertyRow label="Line height">
        <NumberInput
          label="Line height"
          value={style.lineHeight}
          range={siteStyleLimits.lineHeight}
          step={0.05}
          placeholder={String(base?.lineHeight ?? 1.5)}
          onChange={(lineHeight) => onChange({ ...style, lineHeight })}
        />
      </PropertyRow>
      <PropertyRow label="Letter spacing (em)">
        <NumberInput
          label="Letter spacing in em"
          value={style.tracking}
          range={siteStyleLimits.tracking}
          step={0.01}
          placeholder={String(base?.tracking ?? 0)}
          onChange={(tracking) => onChange({ ...style, tracking })}
        />
      </PropertyRow>
      <Pick
        label="Case"
        value={style.case ?? unset}
        options={[
          [unset, `Template's (${caseLabels[base?.case ?? "none"]})`],
          ...(Object.entries(caseLabels) as [TextCase, string][]),
        ]}
        onChange={(value) =>
          onChange({
            ...style,
            case: value === unset ? undefined : (value as TextCase),
          })
        }
      />
      {builtIn ? (
        edited && (
          <div className="flex justify-end px-2.5 pt-1">
            <Button
              size="sm"
              variant="ghost"
              onClick={() =>
                onChange({ id: style.id, name: style.name, size: {} })
              }
            >
              Back to the template's
            </Button>
          </div>
        )
      ) : (
        <RemoveRow label={`Remove ${style.name}`} onRemove={onRemove} />
      )}
    </>
  );
}

/* Links ----------------------------------------------------------------- */

function LinksSection({ styles, set, open, toggle }: ListProps) {
  const add = () => {
    const link: SiteLinkStyle = {
      id: newStyleId("l"),
      name: `Links ${styles.links.length}`,
      color: "var(--primary)",
      hover: "",
      underline: "hover",
    };
    set((draft) => ({ ...draft, links: [...draft.links, link] }));
    toggle(`link:${link.id}`);
  };
  const full = styles.links.length >= siteStyleLimits.links;
  return (
    <PanelSection
      title="Links"
      onAction={full ? undefined : add}
      actionLabel="Add a link style"
    >
      {styles.links.map((link) => (
        <StyleListRow
          key={link.id}
          label={link.name}
          open={open === `link:${link.id}`}
          onToggle={() => toggle(`link:${link.id}`)}
        >
          <LinkEditor
            link={link}
            colors={styles.colors}
            onChange={(next) =>
              set((draft) => ({ ...draft, links: replace(draft.links, next) }))
            }
            onRemove={
              isBuiltInStyle(link.id)
                ? undefined
                : () =>
                    set((draft) => ({
                      ...draft,
                      links: without(draft.links, link.id),
                    }))
            }
          />
        </StyleListRow>
      ))}
      <p className="px-2.5 pt-1 text-(--fr-text-muted) text-[11px] leading-snug">
        Text links are the links in written text across the site. A section can
        take another link style in its Layout settings.
      </p>
    </PanelSection>
  );
}

function LinkEditor({
  link,
  colors,
  onChange,
  onRemove,
}: {
  link: SiteLinkStyle;
  colors: SiteColorStyle[];
  onChange: (next: SiteLinkStyle) => void;
  onRemove?: () => void;
}) {
  const colorOptions: [string, string][] = [
    [unset, "As the text around it"],
    ...colors.map(
      (color) => [`var(--${color.id})`, color.name] as [string, string],
    ),
  ];
  const pick = (value: string) => (value === unset ? "" : value);
  const shown = (value: string) =>
    colorStyleOf(value) ? value : value ? value : unset;
  return (
    <>
      <NameRow
        value={link.name}
        onChange={(name) => onChange({ ...link, name })}
      />
      <Pick
        label="Colour"
        value={shown(link.color)}
        options={withValue(colorOptions, link.color)}
        onChange={(value) => onChange({ ...link, color: pick(value) })}
      />
      <Pick
        label="On hover"
        value={shown(link.hover)}
        options={withValue(colorOptions, link.hover)}
        onChange={(value) => onChange({ ...link, hover: pick(value) })}
      />
      <Pick
        label="Underline"
        value={link.underline ?? unset}
        options={[
          [unset, "As the template"],
          ...linkUnderlines.map(
            (value) => [value, underlineLabels[value]] as const,
          ),
        ]}
        onChange={(value) =>
          onChange({
            ...link,
            underline:
              value === unset
                ? undefined
                : (value as SiteLinkStyle["underline"]),
          })
        }
      />
      <Pick
        label="Weight"
        value={link.weight ? String(link.weight) : unset}
        options={[
          [unset, "As the text around it"],
          ...weights.map((weight) => [String(weight), String(weight)] as const),
        ]}
        onChange={(value) =>
          onChange({
            ...link,
            weight: value === unset ? undefined : Number(value),
          })
        }
      />
      {onRemove && (
        <RemoveRow label={`Remove ${link.name}`} onRemove={onRemove} />
      )}
    </>
  );
}

/** A hex value set elsewhere stays choosable. */
const withValue = (options: [string, string][], value: string) =>
  value && !colorStyleOf(value) && !options.some(([option]) => option === value)
    ? [...options, [value, value.toUpperCase()] as [string, string]]
    : options;

/* Fonts ------------------------------------------------------------------ */

function FontsSection({ styles, set }: SectionProps) {
  const [adding, setAdding] = useState(false);
  const [uploading, setUploading] = useState(false);
  const roleOptions = (fallback: string): [string, string][] => [
    [unset, fallback],
    ...styles.fonts.map((font) => [font.id, font.family] as [string, string]),
  ];
  const setRole = (role: "display" | "body", value: string) =>
    set((draft) => ({
      ...draft,
      roles: { ...draft.roles, [role]: value === unset ? "" : value },
    }));
  const used = (font: SiteFont) =>
    styles.roles.display === font.id ||
    styles.roles.body === font.id ||
    styles.text.some((style) => style.font === font.id);
  const addFont = (font: SiteFont, role?: "display" | "body") =>
    set((draft) => ({
      ...draft,
      fonts: [...draft.fonts, font],
      roles: role ? { ...draft.roles, [role]: font.id } : draft.roles,
    }));
  const full = styles.fonts.length >= siteStyleLimits.fonts;
  return (
    <PanelSection title="Fonts">
      <Pick
        label="Headings"
        value={styles.roles.display || unset}
        options={roleOptions("Tanker (template)")}
        onChange={(value) => setRole("display", value)}
      />
      <Pick
        label="Body"
        value={styles.roles.body || unset}
        options={roleOptions("Geist (template)")}
        onChange={(value) => setRole("body", value)}
      />
      {styles.fonts.map((font) => (
        <div
          key={font.id}
          className="flex h-7.5 items-center gap-2.5 pr-1 pl-5 text-muted-foreground"
        >
          <span className="min-w-0 flex-1 truncate">{font.family}</span>
          <span className="text-(--fr-text-muted) text-[10px]">
            {font.source === "google" ? "Google, self-hosted" : "Uploaded"}
          </span>
          <Button
            size="icon"
            variant="ghost"
            aria-label={`Remove ${font.family}`}
            disabled={used(font)}
            title={used(font) ? "A font role or text style uses it" : undefined}
            onClick={() =>
              set((draft) => ({
                ...draft,
                fonts: without(draft.fonts, font.id),
              }))
            }
          >
            <Trash2 />
          </Button>
        </div>
      ))}
      <div className="flex gap-2 px-2.5 pt-1">
        <Button
          size="sm"
          variant="secondary"
          className="flex-1"
          disabled={full}
          onClick={() => setAdding(true)}
        >
          Add Google font
        </Button>
        <Button
          size="sm"
          variant="secondary"
          className="flex-1"
          disabled={full}
          onClick={() => setUploading(true)}
        >
          Use uploaded
        </Button>
      </div>
      <p className="px-2.5 pt-2 text-(--fr-text-muted) text-[11px] leading-snug">
        Google fonts are copied to the media library, so the live site loads
        every font from this site.
      </p>
      <GoogleFontDialog
        open={adding}
        onOpenChange={setAdding}
        existing={styles.fonts}
        onAdd={addFont}
      />
      <MediaPicker
        kind="font"
        open={uploading}
        onOpenChange={setUploading}
        onPick={(asset) =>
          addFont({
            id: newStyleId("f"),
            family: familyFrom(asset.filename),
            source: "upload",
            category: "sans-serif",
            faces: [{ weight: "100 900", style: "normal", src: asset.src }],
          })
        }
      />
    </PanelSection>
  );
}

/** "Brand-Sans_Bold.woff2" → "Brand Sans Bold". */
function familyFrom(filename: string) {
  const name = filename
    .replace(/\.[a-z0-9]+$/i, "")
    .replace(/[^A-Za-z0-9]+/g, " ")
    .trim()
    .slice(0, siteStyleLimits.family);
  return /^[A-Za-z0-9]/.test(name) ? name : `Font ${name}`.trim();
}

function GoogleFontDialog({
  open,
  onOpenChange,
  existing,
  onAdd,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  existing: SiteFont[];
  onAdd: (font: SiteFont, role?: "display" | "body") => void;
}) {
  const id = useId();
  const [family, setFamily] = useState("");
  const [chosen, setChosen] = useState<number[]>([400, 700]);
  const [italic, setItalic] = useState(false);
  const [role, setRole] = useState<"none" | "display" | "body">("display");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const known = googleFontFamilies.find(
    ([name]) => name.toLowerCase() === family.trim().toLowerCase(),
  );
  const offered = known ? [...known[2]] : weights;
  const matches = family.trim()
    ? googleFontFamilies.filter(([name]) =>
        name.toLowerCase().includes(family.trim().toLowerCase()),
      )
    : googleFontFamilies;
  const already = existing.some(
    (font) => font.family.toLowerCase() === family.trim().toLowerCase(),
  );
  const pickFamily = (name: string) => {
    setFamily(name);
    const found = googleFontFamilies.find(([each]) => each === name);
    if (found) {
      const has = found[2];
      const keep = chosen.filter((weight) => has.includes(weight));
      setChosen(
        keep.length ? keep : [has.includes(400) ? 400 : (has[0] ?? 400)],
      );
    }
  };
  async function submit() {
    setError(null);
    setBusy(true);
    try {
      const input: GoogleFontInput = {
        family: known?.[0] ?? family.trim(),
        weights: chosen.filter((weight) => offered.includes(weight)),
        italic,
        ...(known ? {} : { category: "sans-serif" as FontCategory }),
      };
      const font = await addGoogleFont(input);
      onAdd(font, role === "none" ? undefined : role);
      toast.success(`${font.family} added`);
      onOpenChange(false);
      setFamily("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "It wasn't added");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[min(440px,calc(100%-32px))]">
        <div className="grid gap-1 pr-8">
          <DialogTitle>Add a Google font</DialogTitle>
          <DialogDescription>
            Its files are copied to the media library's Fonts folder, so
            visitors never load anything from Google.
          </DialogDescription>
        </div>
        <form
          className="grid gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (!busy && family.trim() && chosen.length && !already)
              void submit();
          }}
        >
          <div className="grid gap-1.5">
            <label htmlFor={id} className="text-label">
              Family
            </label>
            <Input
              id={id}
              value={family}
              placeholder="Search, or type any Google family"
              autoComplete="off"
              onChange={(event) => pickFamily(event.target.value)}
            />
            <div
              role="listbox"
              aria-label="Families"
              className="max-h-40 overflow-auto rounded-md border border-border"
            >
              {matches.slice(0, 60).map(([name, category]) => (
                <button
                  key={name}
                  type="button"
                  role="option"
                  aria-selected={known?.[0] === name}
                  onClick={() => pickFamily(name)}
                  className={cn(
                    "flex h-7 w-full items-center justify-between px-2.5 text-left text-muted-foreground hover:bg-muted hover:text-foreground",
                    known?.[0] === name && "bg-muted text-foreground",
                  )}
                >
                  <span>{name}</span>
                  <span className="text-(--fr-text-muted) text-[10px]">
                    {category}
                  </span>
                </button>
              ))}
              {!matches.length && family.trim() && (
                <p className="px-2.5 py-2 text-(--fr-text-muted) text-[11px]">
                  Not in the list: it's added if Google Fonts has a family
                  called "{family.trim()}".
                </p>
              )}
            </div>
          </div>
          <fieldset className="grid gap-1.5">
            <legend className="pb-1.5 text-label">Weights</legend>
            <div className="flex flex-wrap gap-x-3 gap-y-1.5">
              {offered.map((weight) => (
                <div
                  key={weight}
                  className="flex items-center gap-1.5 text-muted-foreground"
                >
                  <Checkbox
                    id={`${id}-w${weight}`}
                    checked={chosen.includes(weight)}
                    onCheckedChange={(on) =>
                      setChosen((current) =>
                        on
                          ? [...current, weight].sort((a, b) => a - b)
                          : current.filter((each) => each !== weight),
                      )
                    }
                  />
                  <label htmlFor={`${id}-w${weight}`}>{weight}</label>
                </div>
              ))}
            </div>
          </fieldset>
          <div className="flex items-center justify-between gap-2 text-muted-foreground">
            <label htmlFor={`${id}-italic`}>Italics too</label>
            <Switch
              id={`${id}-italic`}
              checked={italic}
              onCheckedChange={setItalic}
            />
          </div>
          <div className="grid gap-1.5">
            <span className="text-label">Use it for</span>
            <Select
              value={role}
              onValueChange={(value) => setRole(value as typeof role)}
            >
              <SelectTrigger aria-label="Use it for" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="display">Headings</SelectItem>
                <SelectItem value="body">Body text</SelectItem>
                <SelectItem value="none">Nothing yet</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {already && (
            <p className="text-(--fr-text-muted) text-[11px]">
              The site already has {family.trim()}.
            </p>
          )}
          <Feedback error={error} />
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={busy || !family.trim() || !chosen.length || already}
            >
              {busy ? "Copying files…" : "Add font"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* Dark mode --------------------------------------------------------------- */

function DarkSection({ styles, set }: SectionProps) {
  const scheme = useUiStore((state) => state.editorScheme);
  const setScheme = useUiStore((state) => state.setEditorScheme);
  // Off: the canvas shows the light colours again.
  useEffect(() => {
    if (!styles.dark && scheme === "dark") setScheme("light");
  }, [styles.dark, scheme, setScheme]);
  return (
    <PanelSection title="Dark mode">
      <Toggle
        label="Follow the visitor's setting"
        checked={styles.dark}
        onChange={(dark) => set((draft) => ({ ...draft, dark }))}
      />
      {styles.dark && (
        <>
          <PropertyRow label="Canvas">
            <Segmented
              type="single"
              aria-label="Canvas colours"
              value={scheme}
              onValueChange={(next) =>
                next && setScheme(next as "light" | "dark")
              }
            >
              <SegmentedItem value="light" className="gap-1 text-[11px]">
                <Sun className="size-3" />
                Light
              </SegmentedItem>
              <SegmentedItem value="dark" className="gap-1 text-[11px]">
                <Moon className="size-3" />
                Dark
              </SegmentedItem>
            </Segmented>
          </PropertyRow>
          <p className="px-2.5 text-(--fr-text-muted) text-[11px] leading-snug">
            Give each colour a dark value; one without keeps its light value.
            Set Page and Text first.
          </p>
        </>
      )}
    </PanelSection>
  );
}
