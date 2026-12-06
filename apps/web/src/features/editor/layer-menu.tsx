/*
 * The layer menu on the canvas and in Layers (and, on a phone, behind the
 * toolbar's Layer button), and the settings panel for several layers (PRD
 * 77, part A). They act through the editor's layer tools, so each choice is
 * one undo step with the same checks as its key. A page's menu also makes,
 * edits and detaches reusable components (PRD 78).
 */
import { ROOT_NODE, useEditor } from "@craftjs/core";
import {
  Button,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
  PanelRow,
  PanelSection,
  SidePanel,
  Tooltip,
} from "@repo/ui";
import {
  ArrowDown,
  ArrowUp,
  ClipboardPaste,
  Component as ComponentIcon,
  Copy,
  CopyPlus,
  CornerLeftUp,
  CornerRightDown,
  Ellipsis,
  Eye,
  EyeOff,
  Group,
  Lock,
  LockOpen,
  Paintbrush,
  PaintRoller,
  Pencil,
  Scissors,
  Trash2,
  Ungroup,
  Unlink,
} from "lucide-react";
import type { ComponentType, ReactNode } from "react";
import { writeLayersAsync } from "./clipboard";
import { useComponentTools } from "./components/tools";
import { layerIcon, layerLabel } from "./icons";
import { type From, useLayerTools } from "./layer-actions";
import { isMac, type ShortcutId, shortcutText } from "./shortcuts";

/**
 * The menu's items, for a right-click on the canvas or in Layers. Closed,
 * focus goes back where it was (a row, say), so the keys carry on there.
 */
export function LayerMenuContent({ from }: { from: From }) {
  return (
    <ContextMenuContent aria-label="Layer" className="min-w-52">
      <LayerMenuItems from={from} kind="context" />
    </ContextMenuContent>
  );
}

/**
 * The layer menu behind a button, for a phone: Layers and a right-click
 * aren't there. It acts as the canvas's menu does.
 */
export function LayerMenuButton({
  className,
  disabled,
}: {
  className?: string;
  disabled?: boolean;
}) {
  const tools = useLayerTools();
  const { chosen } = useEditor((state) => ({
    chosen: [...state.events.selected].some((id) => id !== ROOT_NODE),
  }));
  if (!tools) return null;
  return (
    <DropdownMenu>
      <Tooltip content="Layer" side="top">
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Layer actions"
            disabled={disabled || !chosen}
            className={className}
          >
            <Ellipsis />
          </Button>
        </DropdownMenuTrigger>
      </Tooltip>
      <DropdownMenuContent aria-label="Layer" side="top" className="min-w-52">
        <LayerMenuItems from={{}} kind="dropdown" />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

type ItemProps = {
  disabled?: boolean;
  variant?: "destructive";
  onSelect?: (event: Event) => void;
  children: ReactNode;
};
const menuParts: Record<
  "context" | "dropdown",
  { Item: ComponentType<ItemProps>; Separator: ComponentType }
> = {
  context: { Item: ContextMenuItem, Separator: ContextMenuSeparator },
  dropdown: { Item: DropdownMenuItem, Separator: DropdownMenuSeparator },
};

function LayerMenuItems({
  from,
  kind,
}: {
  from: From;
  kind: "context" | "dropdown";
}) {
  const tools = useLayerTools();
  const components = useComponentTools();
  // Read as the menu opens: what the selection allows now.
  useEditor((state) => ({ selected: [...state.events.selected].join() }));
  if (!tools) return null;
  const { Item, Separator } = menuParts[kind];
  const can = tools.can(from);
  const reusable = components?.can();
  const item = (
    id: ShortcutId,
    label: string,
    icon: ReactNode,
    enabled: boolean,
    run: () => void,
    destructive = false,
  ) => (
    <Item
      disabled={!enabled}
      variant={destructive ? "destructive" : undefined}
      onSelect={run}
    >
      {icon}
      {label}
      {/* A phone's menu has no keys to show. */}
      {kind === "context" && (
        <DropdownMenuShortcut>{shortcutText(id)}</DropdownMenuShortcut>
      )}
    </Item>
  );
  return (
    <>
      {item("copy", "Copy", <Copy />, can.copy, () => {
        const layers = tools.copy();
        if (layers) void writeLayersAsync(layers);
      })}
      {item("cut", "Cut", <Scissors />, can.cut, () => {
        const layers = tools.cut(from);
        if (layers) void writeLayersAsync(layers);
      })}
      {item(
        "paste",
        "Paste",
        <ClipboardPaste />,
        true,
        () => void tools.pasteFromClipboard(),
      )}
      {item("duplicate", "Duplicate", <CopyPlus />, can.duplicate, () =>
        tools.duplicate(),
      )}
      <Separator />
      {/* How a layer looks, apart from what it is. */}
      {item("copyStyle", "Copy style", <Paintbrush />, can.copyStyle, () =>
        tools.copyStyle(),
      )}
      {item("pasteStyle", "Paste style", <PaintRoller />, can.pasteStyle, () =>
        tools.pasteStyle(from),
      )}
      <Separator />
      {item(
        "selectParent",
        "Select parent",
        <CornerLeftUp />,
        can.selectParent,
        () => tools.select("parent"),
      )}
      {item(
        "selectChild",
        "Select first layer inside",
        <CornerRightDown />,
        can.selectChild,
        () => tools.select("child"),
      )}
      {item("moveUp", "Move up", <ArrowUp />, can.moveUp, () =>
        tools.move(-1, from),
      )}
      {item("moveDown", "Move down", <ArrowDown />, can.moveDown, () =>
        tools.move(1, from),
      )}
      <Separator />
      {item("group", "Group in a stack", <Group />, can.group, () =>
        tools.group(from),
      )}
      {item("ungroup", "Ungroup", <Ungroup />, can.ungroup, () =>
        tools.ungroup(from),
      )}
      {components && reusable && (
        <>
          <Separator />
          {reusable.instance ? (
            <>
              <Item
                onSelect={() => {
                  const one = reusable.instance;
                  if (one) components.edit(one.component, one.variant, one.id);
                }}
              >
                <ComponentIcon />
                Edit component
              </Item>
              {item("detach", "Detach", <Unlink />, reusable.detach, () =>
                components.detach(),
              )}
            </>
          ) : (
            item(
              "createComponent",
              "Create component",
              <ComponentIcon />,
              reusable.create,
              () => components.create(),
            )
          )}
        </>
      )}
      <Separator />
      {item("rename", "Rename", <Pencil />, can.rename, () => tools.rename())}
      {item(
        "lock",
        can.locked ? "Unlock" : "Lock",
        can.locked ? <LockOpen /> : <Lock />,
        can.lock,
        () => tools.toggleLock(),
      )}
      {item(
        "hide",
        can.hidden ? "Show" : "Hide",
        can.hidden ? <Eye /> : <EyeOff />,
        can.hide,
        () => tools.toggleHidden(from),
      )}
      <Separator />
      {item(
        "delete",
        "Delete",
        <Trash2 />,
        can.remove,
        () => tools.remove(from),
        true,
      )}
    </>
  );
}

/** The settings panel with several layers selected: what they share. */
export function SelectionPanel() {
  const tools = useLayerTools();
  const components = useComponentTools();
  const { actions, layers } = useEditor((state) => ({
    layers: [...state.events.selected]
      .filter((id) => state.nodes[id])
      .map((id) => {
        const data = state.nodes[id]?.data;
        const label = data ? layerLabel(data, state.nodes) : { name: id };
        return {
          id,
          name: label.name,
          hint: "hint" in label ? label.hint : undefined,
          Icon: data ? layerIcon(data) : Copy,
          locked: data?.custom?.locked === true,
        };
      }),
  }));
  if (!tools) return null;
  const can = tools.can();
  const action = (
    id: ShortcutId,
    label: string,
    icon: ReactNode,
    enabled: boolean,
    run: () => void,
  ) => (
    <Tooltip content={`${label} (${shortcutText(id)})`}>
      <Button
        variant="secondary"
        className="justify-start"
        disabled={!enabled}
        onClick={run}
      >
        {icon}
        {label}
      </Button>
    </Tooltip>
  );
  return (
    <SidePanel side="right" aria-label="Style" className="max-[1023px]:hidden">
      <div className="flex h-12.75 shrink-0 items-center justify-between pl-1.25">
        <span className="font-[550] text-foreground" aria-live="polite">
          {layers.length} layers selected
        </span>
        {can.remove && (
          <Tooltip content={`Delete (${shortcutText("delete")})`}>
            <Button
              variant="ghost"
              size="icon"
              aria-label={`Delete ${layers.length} layers`}
              onClick={() => tools.remove()}
            >
              <Trash2 />
            </Button>
          </Tooltip>
        )}
      </div>
      <PanelSection title="Actions">
        <div className="grid grid-cols-2 gap-1.25 pl-1.25">
          {action("group", "Group", <Group />, can.group, () => tools.group())}
          {action("duplicate", "Duplicate", <CopyPlus />, can.duplicate, () =>
            tools.duplicate(),
          )}
          {action("copy", "Copy", <Copy />, can.copy, () => {
            const copied = tools.copy();
            if (copied) void writeLayersAsync(copied);
          })}
          {action(
            "lock",
            can.locked ? "Unlock" : "Lock",
            can.locked ? <LockOpen /> : <Lock />,
            can.lock,
            () => tools.toggleLock(),
          )}
          {components &&
            action(
              "createComponent",
              "Component",
              <ComponentIcon />,
              components.can().create,
              () => components.create(),
            )}
        </div>
      </PanelSection>
      <PanelSection title="Selected">
        {layers.map(({ id, name, hint, Icon, locked }) => (
          <PanelRow
            key={id}
            icon={<Icon />}
            iconClassName="text-tint"
            label={
              <span className="flex min-w-0">
                <span className="shrink-0">{name}</span>
                {hint && (
                  <span className="ml-1.5 truncate opacity-60">{hint}</span>
                )}
              </span>
            }
            trailing={
              locked && (
                <Lock role="img" aria-label="Locked" className="size-3" />
              )
            }
            aria-label={`Select only ${name}`}
            onClick={() => actions.selectNode(id)}
          />
        ))}
      </PanelSection>
      <p className="px-2.5 text-(--fr-text-muted) leading-[1.6]">
        Shift-click on the canvas, or {isMac() ? "⌘" : "Ctrl"}-click in Layers,
        to add or remove a layer.
      </p>
    </SidePanel>
  );
}
