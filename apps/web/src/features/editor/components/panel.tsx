/*
 * An instance's settings (PRD 78): its component, with Edit, Detach, Swap
 * (another component in its place, part B) and where it's used; the
 * variant it shows; its props as plain fields, each showing the
 * component's value until it's set here; and its overrides of any other
 * setting of the main's layers. A value set here shows a blue dot, which
 * resets it. Each change is one undo step on the page.
 */
import { useNode } from "@craftjs/core";
import {
  activeProps,
  applyOverrides,
  type ComponentData,
  type ComponentOverride,
  type ComponentPropKind,
  type ComponentInstance as InstanceProps,
  isSafeStyleValue,
  isSafeUrl,
  layerSettings,
  mainLayerOf,
  readPath,
  valueOverrides,
  variantFor,
  variantTree,
} from "@repo/contracts";
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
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
  Textarea,
  Tooltip,
} from "@repo/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ChevronDown,
  Component as ComponentIcon,
  Pencil,
  Plus,
  Unlink,
  X,
} from "lucide-react";
import { type ReactNode, useEffect, useId, useMemo, useState } from "react";
import { ComponentInstance } from "../../site/component-instance";
import { Fields } from "../../site/kit/fields";
import { givenName, iconFor, type LayerNamer } from "../icons";
import { depthOf, treeOrder } from "../layer-ops";
import { ColorSwatch, parseValue, useSitePalette } from "../layout-panel";
import { shortcutText } from "../shortcuts";
import { knownComponent } from "./known";
import { componentsKey, componentsOptions } from "./queries";
import { useComponentTools } from "./tools";
import { UsageDialog, usageWords } from "./usage";

type Kind = ComponentPropKind | "style";
type Setting = {
  kind: Kind;
  prop: string;
  label: string;
  options?: string[];
};
type Tree = ComponentData["tree"];
type Layer = Tree[string];

const DEFAULT = "__default";
// An instance that sets no values or overrides, the same each render.
const noValues: Record<string, unknown> = {};
const noOverrides: ComponentOverride[] = [];

/** Styles any layer may override beyond what it offers as props. */
const styles: Setting[] = (
  [
    ["color", "Text colour", "colour"],
    ["background", "Fill", "colour"],
    ["fontSize", "Font size"],
    ["fontWeight", "Font weight"],
    ["lineHeight", "Line height"],
    ["letterSpacing", "Letter spacing"],
    ["textAlign", "Text align"],
    ["padding", "Padding"],
    ["gap", "Gap"],
    ["borderRadius", "Radius"],
    ["border", "Border"],
    ["boxShadow", "Shadow"],
    ["opacity", "Opacity"],
    ["width", "Width"],
    ["maxWidth", "Max width"],
    ["height", "Height"],
  ] as const
).map(([key, label, kind]) => ({
  kind: kind ?? "style",
  prop: `style.desktop.${key}`,
  label,
}));

/** What a layer of the main can have overridden: its own settings, then styles. */
export function overridable(layer: Layer): Setting[] {
  const own: Setting[] = layerSettings(layer);
  const seen = new Set(own.map((setting) => setting.prop));
  return [...own, ...styles.filter((style) => !seen.has(style.prop))];
}

/** A layer's name in the main: the one it was given, else its block's. */
export const mainLayerName = (layer: Layer | undefined) =>
  layer
    ? givenName({
        custom: layer.custom,
        displayName: layer.displayName ?? layer.type.resolvedName,
      })
    : "A removed layer";

/** The value a setting has on a layer: a prop path, or its visibility. */
export const settingValue = (layer: Layer | undefined, prop: string) =>
  prop === "hidden" ? (layer?.hidden ?? false) : readPath(layer?.props, prop);

/** A value as a field shows it while it's the component's. */
function shown(value: unknown): string {
  if (value === undefined || value === null) return "";
  if (typeof value === "string" || typeof value === "number")
    return String(value);
  return "";
}

export function InstancePanel() {
  const {
    id,
    actions: { setProp },
    props,
  } = useNode((node) => ({
    props: node.data.props as Partial<InstanceProps>,
  }));
  const tools = useComponentTools();
  const list = useQuery(componentsOptions);
  const [usage, setUsage] = useState(false);
  const queryClient = useQueryClient();
  const component = list.data?.components.find(
    (each) => each.id === props.component,
  );
  const variant = props.variant ?? null;
  const values = props.values ?? noValues;
  const overrides = props.overrides ?? noOverrides;
  const known = component && variantFor(component, variant, { drafts: true });
  const missingVariant = variant !== null && !known;
  // What each setting shows before this instance's own: the main, its
  // variant, then (for overrides) its props' values.
  const base = useMemo(
    () => (component ? variantTree(component, known ?? null) : null),
    [component, known],
  );
  // A prop whose layer was removed from the main waits for its publish.
  const active = useMemo(
    () => (component ? activeProps(component) : []),
    [component],
  );
  const withValues = useMemo(
    () =>
      base ? applyOverrides(base, valueOverrides(active, values)).tree : null,
    [active, base, values],
  );
  // The instance's own overrides on top, and the ones it can't use.
  const resolved = useMemo(
    () => (withValues ? applyOverrides(withValues, overrides) : null),
    [withValues, overrides],
  );

  if (!component || !base || !withValues || !resolved)
    return (
      <PanelSection title="Component">
        <p className="px-2.5 text-(--fr-text-muted) leading-[1.6]">
          {list.isPending
            ? "Loading the component…"
            : "This component isn't on this site any more. Delete this layer, or paste the layers it showed instead."}
        </p>
      </PanelSection>
    );

  const set = (change: (props: InstanceProps) => void) =>
    setProp((draft: InstanceProps) => {
      draft.values ??= {};
      draft.overrides ??= [];
      change(draft);
    }, 0);
  const setValue = (key: string, value: unknown) =>
    set((draft) => {
      const next = { ...draft.values };
      if (value === undefined) delete next[key];
      else next[key] = value;
      draft.values = next;
    });
  const setOverride = (index: number, value: unknown) =>
    set((draft) => {
      const next = [...draft.overrides];
      const at = next[index];
      if (!at) return;
      if (value === undefined) next.splice(index, 1);
      else next[index] = { ...at, value };
      draft.overrides = next;
    });
  const addOverride = (override: ComponentOverride) =>
    set((draft) => {
      draft.overrides = [
        ...draft.overrides.filter(
          (each) =>
            each.layer !== override.layer || each.prop !== override.prop,
        ),
        override,
      ];
    });
  const gone = [...resolved.dropped, ...resolved.refused];
  const goneKeys = new Set(gone.map((each) => `${each.layer} ${each.prop}`));
  const main = mainLayerOf(component.tree);
  const draftVariant = known?.draft === true;
  const swaps = tools ? tools.swapsFor(component.id) : [];

  return (
    <>
      <PanelSection
        title="Component"
        action={
          tools && (
            <Tooltip content="Edit component (or double-click it)">
              <button
                type="button"
                aria-label={`Edit ${component.name}`}
                onClick={() => tools.edit(component.id, variant, id)}
                className="flex size-7.5 items-center justify-center rounded-md text-(--fr-text-muted) hover:text-foreground"
              >
                <Pencil className="size-3" />
              </button>
            </Tooltip>
          )
        }
      >
        <div className="flex items-center gap-2 px-2.5 pb-1">
          <span className="flex size-6 shrink-0 items-center justify-center rounded-md bg-(--fr-component)/10 text-(--fr-component)">
            <ComponentIcon className="size-3.5" />
          </span>
          {tools && swaps.length > 0 ? (
            <DropdownMenu>
              <Tooltip content="Swap component">
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    aria-label={`Swap ${component.name} for another component`}
                    className="-mx-1 flex min-w-0 flex-1 items-center gap-1 rounded-md px-1 py-0.5 text-left font-[550] text-foreground outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span className="truncate">{component.name}</span>
                    <ChevronDown className="size-3 shrink-0 text-(--fr-text-muted)" />
                  </button>
                </DropdownMenuTrigger>
              </Tooltip>
              <DropdownMenuContent
                align="start"
                aria-label="Swap for"
                className="max-h-72 min-w-48 overflow-y-auto"
              >
                <DropdownMenuLabel>Swap for</DropdownMenuLabel>
                {swaps.map((each) => (
                  <DropdownMenuItem
                    key={each.id}
                    onSelect={() => tools.swap(id, each.id)}
                  >
                    <ComponentIcon className="text-(--fr-component)" />
                    <span className="truncate">{each.name}</span>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <span className="min-w-0 flex-1 truncate font-[550] text-foreground">
              {component.name}
            </span>
          )}
          {component.hasUnpublishedChanges && (
            <Tooltip content="Its main has changes that aren't on live pages yet. Publish it from Edit component, or with this page.">
              <span className="shrink-0 rounded-sm bg-warning/15 px-1.25 text-[10px] text-warning">
                Unpublished
              </span>
            </Tooltip>
          )}
        </div>
        {tools && (
          <div className="px-2.5 pb-1.5 pl-10.5 text-[11px]">
            <button
              type="button"
              onClick={() => {
                setUsage(true);
                // The list's usage is the saved drafts' as of its last read.
                void queryClient.invalidateQueries({ queryKey: componentsKey });
              }}
              className="rounded-sm text-(--fr-text-muted) underline-offset-2 outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring"
            >
              {usageWords(component)}
            </button>
          </div>
        )}
        {usage && tools && (
          <UsageDialog
            component={component}
            pageId={tools.pageId}
            onShow={(pageId, node) => {
              setUsage(false);
              tools.show(pageId, node);
            }}
            onOpen={(id) => {
              setUsage(false);
              tools.edit(id, null);
            }}
            onClose={() => setUsage(false)}
          />
        )}
        <PropertyRow label="Variant">
          <Select
            value={missingVariant || variant === null ? DEFAULT : variant}
            onValueChange={(next) =>
              set((draft) => {
                draft.variant = next === DEFAULT ? null : next;
              })
            }
          >
            <SelectTrigger aria-label="Variant" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={DEFAULT}>Default</SelectItem>
              {component.variants.map((each) => (
                <SelectItem key={each.id} value={each.id}>
                  {each.name}
                  {each.draft ? " · Draft" : ""}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </PropertyRow>
        {missingVariant && (
          <Note>
            Its variant was deleted, so it shows Default.{" "}
            <InlineButton
              onClick={() =>
                set((draft) => {
                  draft.variant = null;
                })
              }
            >
              Use Default
            </InlineButton>
          </Note>
        )}
        {draftVariant && (
          <Note>
            {known?.name} is a draft variant: live pages show Default until it's
            published.
          </Note>
        )}
        {known?.note && !draftVariant && <Note>{known.note}</Note>}
        <div className="flex gap-1.5 px-2.5 pt-1.5">
          {tools && (
            <Button
              variant="secondary"
              size="sm"
              className="flex-1"
              onClick={() => tools.edit(component.id, variant, id)}
            >
              <Pencil />
              Edit component
            </Button>
          )}
          {tools && (
            <Tooltip
              content={`Detach (${shortcutText("detach")}): plain layers, as it looks now`}
            >
              <Button
                variant="secondary"
                size="sm"
                className="flex-1"
                onClick={() => tools.detach(id)}
              >
                <Unlink />
                Detach
              </Button>
            </Tooltip>
          )}
        </div>
      </PanelSection>

      <PanelSection title="Props">
        {active.length === 0 ? (
          <Note>
            No props yet. In Edit component, select a layer and expose its text,
            image, link or colour as a prop to set it here.
          </Note>
        ) : (
          active.map((prop) => {
            const placeholder = settingValue(base[prop.layer], prop.prop);
            const own = Object.hasOwn(values, prop.key)
              ? values[prop.key]
              : undefined;
            if (prop.kind === "image")
              return (
                <ImageValue
                  key={prop.key}
                  label={prop.label}
                  base="values"
                  field={prop.key}
                  set={own !== undefined}
                  reset={() => setValue(prop.key, undefined)}
                />
              );
            return (
              <ValueRow
                key={prop.key}
                setting={prop}
                value={own}
                placeholder={placeholder}
                onChange={(next) => setValue(prop.key, next)}
              />
            );
          })
        )}
      </PanelSection>

      <PanelSection
        title={
          overrides.length > 0 ? `Overrides · ${overrides.length}` : "Overrides"
        }
        action={
          <AddOverride
            tree={withValues}
            main={main}
            taken={overrides}
            onAdd={(setting, layer) => {
              const current = settingValue(withValues[layer], setting.prop);
              addOverride({
                layer,
                prop: setting.prop,
                value:
                  setting.prop === "hidden"
                    ? !current
                    : current === undefined || current === null
                      ? setting.kind === "option"
                        ? (setting.options?.[0] ?? "")
                        : ""
                      : current,
              });
            }}
          />
        }
      >
        {overrides.length === 0 ? (
          <Note>
            Change any other setting of a layer inside, on this instance only,
            with +. In a translation, its words are translated here: its props,
            and the main's other text as overrides.
          </Note>
        ) : (
          overrides.map((override, index) => {
            const layer = component.tree[override.layer];
            const setting = layer
              ? overridable(layer).find((each) => each.prop === override.prop)
              : undefined;
            const label = `${mainLayerName(layer)} · ${setting?.label ?? override.prop}`;
            const kind = setting?.kind ?? "style";
            if (kind === "image")
              return (
                <ImageValue
                  key={`${override.layer}:${override.prop}`}
                  label={label}
                  base={`overrides.${index}`}
                  field="value"
                  set
                  reset={() => setOverride(index, undefined)}
                />
              );
            return (
              <ValueRow
                key={`${override.layer}:${override.prop}`}
                setting={{
                  kind,
                  prop: override.prop,
                  label,
                  options: setting?.options,
                }}
                value={override.value}
                placeholder={settingValue(
                  withValues[override.layer],
                  override.prop,
                )}
                onChange={(next) => setOverride(index, next)}
              />
            );
          })
        )}
        {gone.length > 0 && (
          <Note warn>
            {resolved.dropped.length > 0 &&
              `${resolved.dropped.length === 1 ? "One override is" : `${resolved.dropped.length} overrides are`} for a layer the component no longer has, so ${resolved.dropped.length === 1 ? "it's" : "they're"} not used. `}
            {resolved.refused.length > 0 &&
              `${resolved.refused.length === 1 ? "One override doesn't" : `${resolved.refused.length} overrides don't`} fit its layer (a link or style the page can't use), so ${resolved.refused.length === 1 ? "it's" : "they're"} left out. `}
            <InlineButton
              onClick={() =>
                set((draft) => {
                  draft.overrides = draft.overrides.filter(
                    (each) => !goneKeys.has(`${each.layer} ${each.prop}`),
                  );
                })
              }
            >
              Clear {gone.length === 1 ? "it" : "them"}
            </InlineButton>
          </Note>
        )}
      </PanelSection>
    </>
  );
}

export function Note({
  children,
  warn,
}: {
  children: ReactNode;
  warn?: boolean;
}) {
  return (
    <p
      className={`flex gap-1.5 px-2.5 py-1 text-[11px] leading-[1.5] ${warn ? "text-warning" : "text-(--fr-text-muted)"}`}
    >
      {warn && <AlertTriangle aria-hidden className="mt-0.5 size-3 shrink-0" />}
      <span>{children}</span>
    </p>
  );
}

export function InlineButton({
  onClick,
  children,
}: {
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="text-tint underline-offset-2 hover:underline"
    >
      {children}
    </button>
  );
}

/** The blue dot of a value set here: a click gives the component's back. */
function ResetDot({ label, onReset }: { label: string; onReset: () => void }) {
  return (
    <Tooltip content="Set on this instance. Click to use the component's.">
      <button
        type="button"
        aria-label={`Reset ${label} to the component's`}
        onClick={onReset}
        className="size-1.5 shrink-0 rounded-full bg-tint"
      />
    </Tooltip>
  );
}

/** A label with its reset dot when the value is set here. */
function Labelled({
  label,
  set,
  reset,
}: {
  label: string;
  set: boolean;
  reset: () => void;
}) {
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      <span className="truncate">{label}</span>
      {set && <ResetDot label={label} onReset={reset} />}
    </span>
  );
}

/** An image prop or override, with the media library's picker. */
function ImageValue({
  label,
  base,
  field,
  set,
  reset,
}: {
  label: string;
  base: string;
  field: string;
  set: boolean;
  reset: () => void;
}) {
  return (
    <div>
      <Fields
        base={base}
        fields={[{ type: "image", key: field, label, srcOnly: true }]}
      />
      {set && (
        <p className="px-2.5 pb-1 text-[11px]">
          <InlineButton onClick={reset}>Use the component's image</InlineButton>
        </p>
      )}
    </div>
  );
}

/**
 * One setting's field by its kind. `value` is what's set here (undefined:
 * nothing), `placeholder` the component's; `onChange(undefined)` resets.
 */
export function ValueRow({
  setting,
  value,
  placeholder,
  onChange,
}: {
  setting: Setting;
  value: unknown;
  placeholder: unknown;
  onChange: (value: unknown) => void;
}) {
  const id = useId();
  const set = value !== undefined;
  const label = (
    <Labelled
      label={setting.label}
      set={set}
      reset={() => onChange(undefined)}
    />
  );
  if (setting.kind === "toggle") {
    // Visibility reads Show or Hide; it's stored as `hidden`.
    const hidden = setting.prop === "hidden";
    const on = Boolean(set ? value : placeholder);
    const visible = hidden ? !on : on;
    return (
      <PropertyRow label={label}>
        <Segmented
          type="single"
          aria-label={setting.label}
          value={visible ? "on" : "off"}
          onValueChange={(next) => {
            if (!next) return;
            const shows = next === "on";
            onChange(hidden ? !shows : shows);
          }}
        >
          <SegmentedItem value="on" className="text-[11px]">
            {hidden ? "Show" : "On"}
          </SegmentedItem>
          <SegmentedItem value="off" className="text-[11px]">
            {hidden ? "Hide" : "Off"}
          </SegmentedItem>
        </Segmented>
      </PropertyRow>
    );
  }
  if (setting.kind === "option")
    return (
      <PropertyRow label={label}>
        <Select
          value={shown(set ? value : placeholder) || undefined}
          onValueChange={(next) => onChange(next)}
        >
          <SelectTrigger aria-label={setting.label} className="w-full">
            <SelectValue placeholder="Choose" />
          </SelectTrigger>
          <SelectContent>
            {(setting.options ?? []).map((option) => (
              <SelectItem key={option} value={option}>
                {option.charAt(0).toUpperCase() + option.slice(1)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </PropertyRow>
    );
  const check =
    setting.kind === "link"
      ? (text: string) =>
          isSafeUrl(text) ? null : "Start with https://, /, mailto: or #"
      : setting.kind === "colour" || setting.kind === "style"
        ? (text: string) =>
            isSafeStyleValue(text) ? null : "That isn't a value a style takes"
        : undefined;
  return (
    <PropertyRow label={label} htmlFor={id}>
      <TextValue
        id={id}
        value={set ? shown(value) : ""}
        placeholder={shown(placeholder) || "Empty"}
        // A one-line field would drop a title's line break ("Behind The\n
        // Starter") on blur, so text that has one gets a box.
        multiline={
          setting.kind === "richtext" ||
          (setting.kind === "text" &&
            shown(set ? value : placeholder).includes("\n"))
        }
        colour={setting.kind === "colour"}
        validate={check}
        // Empty gives the component's value back.
        onCommit={(text) =>
          onChange(
            setting.kind === "style" ? parseValue(text) : text || undefined,
          )
        }
      />
    </PropertyRow>
  );
}

function TextValue({
  id,
  value,
  placeholder,
  multiline,
  colour,
  validate,
  onCommit,
}: {
  id: string;
  value: string;
  placeholder: string;
  multiline?: boolean;
  colour?: boolean;
  validate?: (text: string) => string | null;
  onCommit: (text: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  const [error, setError] = useState<string | null>(null);
  const palette = useSitePalette();
  useEffect(() => setDraft(value), [value]);
  const commit = (text: string) => {
    const trimmed = multiline ? text : text.trim();
    const problem = trimmed && validate ? validate(trimmed) : null;
    setError(problem);
    if (!problem && trimmed !== value) onCommit(trimmed);
  };
  const named = palette.find(([option]) => option === (draft || placeholder));
  const Control = multiline ? Textarea : Input;
  return (
    <div className="grid w-full min-w-0 gap-1">
      <div className="relative flex min-w-0 gap-1">
        {colour && <ColorSwatch inside value={draft || placeholder} />}
        <Control
          id={id}
          value={draft}
          placeholder={colour && !draft && named ? named[1] : placeholder}
          aria-invalid={error ? true : undefined}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={(event) => commit(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !multiline)
              commit(event.currentTarget.value);
          }}
          className={colour ? "min-w-0 flex-1 pl-7.5" : "min-w-0 flex-1"}
        />
        {colour && (
          <Select
            value=""
            onValueChange={(next) => {
              setDraft(next);
              commit(next);
            }}
          >
            <SelectTrigger
              aria-label="Site colours"
              className="w-6 shrink-0 justify-center px-0 [&>span]:hidden"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {palette.map(([option, text]) => (
                <SelectItem key={option} value={option}>
                  {text}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </div>
      {error && <p className="text-destructive text-[11px]">{error}</p>}
    </div>
  );
}

/** "+" on Overrides: a layer of the main, then one of its settings. */
function AddOverride({
  tree,
  main,
  taken,
  onAdd,
}: {
  tree: Tree;
  main: string | null;
  taken: readonly ComponentOverride[];
  onAdd: (setting: Setting, layer: string) => void;
}) {
  const layers = main ? treeOrder(tree, main).slice(0, 80) : [];
  // Below the main's own root.
  const depth = (id: string) => depthOf(tree, id) - 1;
  return (
    <DropdownMenu>
      <Tooltip content="Override a setting of a layer inside">
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label="Add an override"
            className="flex size-7.5 items-center justify-center rounded-md text-(--fr-text-muted) hover:text-foreground"
          >
            <Plus className="size-3" />
          </button>
        </DropdownMenuTrigger>
      </Tooltip>
      <DropdownMenuContent align="end" className="max-h-96 min-w-56">
        <DropdownMenuLabel>Layer</DropdownMenuLabel>
        {layers.map((layerId) => {
          const layer = tree[layerId];
          if (!layer) return null;
          const Icon = iconFor(layer.type.resolvedName);
          const settings = overridable(layer).filter(
            (setting) =>
              !taken.some(
                (each) => each.layer === layerId && each.prop === setting.prop,
              ),
          );
          return (
            <DropdownMenuSub key={layerId}>
              <DropdownMenuSubTrigger
                style={{ paddingLeft: 8 + depth(layerId) * 12 }}
              >
                <Icon />
                <span className="truncate">{mainLayerName(layer)}</span>
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent className="max-h-80 min-w-44">
                {settings.map((setting) => (
                  <DropdownMenuItem
                    key={setting.prop}
                    onSelect={() => onAdd(setting, layerId)}
                  >
                    {setting.label}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// Layers names an instance by its component, and marks one whose
// component is gone or whose own changes no longer fit.
Object.assign(ComponentInstance, {
  layer: (data) => {
    const props = data.props as Partial<InstanceProps>;
    const component = knownComponent(props.component);
    const given = data.custom?.displayName;
    const variant = component?.variants.find(
      (each) => each.id === props.variant,
    );
    const name = component?.name ?? "Missing component";
    return {
      name: typeof given === "string" && given ? given : name,
      hint: variant ? variant.name : given ? name : undefined,
      icon: ComponentIcon,
    };
  },
  badges: (props) => {
    const component = knownComponent(props.component);
    if (!component)
      return [
        {
          icon: X,
          label: "Its component isn't on this site",
          tone: "warning" as const,
        },
      ];
    const variant = variantFor(
      component,
      (props.variant as string | null) ?? null,
      { drafts: true },
    );
    return variant?.draft
      ? [
          {
            icon: AlertTriangle,
            label: "A draft variant: live pages show Default",
            tone: "warning" as const,
          },
        ]
      : [];
  },
} satisfies LayerNamer);
