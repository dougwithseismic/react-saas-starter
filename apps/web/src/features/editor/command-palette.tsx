/*
 * ⌘K in the page editor (PRD 77, part A): add a block or a component, open
 * another page, publish or preview, change the viewport or zoom, find a
 * layer, or run any shortcut, by typing a few letters of it. Each shows its
 * shortcut.
 */
import { ROOT_NODE, useEditor } from "@craftjs/core";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  Kbd,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowDown,
  ArrowUp,
  ClipboardPaste,
  Component as ComponentIcon,
  Copy,
  CopyPlus,
  CornerDownRight,
  CornerLeftUp,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  Group,
  Keyboard,
  Lock,
  Maximize,
  Paintbrush,
  PaintRoller,
  Pencil,
  Redo2,
  Save,
  Scissors,
  Search,
  Send,
  Settings2,
  Trash2,
  Undo2,
  Ungroup,
  Unlink,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";
import { useUiStore } from "../../stores/ui-store";
import { pagesOptions } from "../admin/queries";
import { insertGroups } from "./blocks";
import { writeLayersAsync } from "./clipboard";
import { componentsOptions } from "./components/queries";
import { useComponentTools } from "./components/tools";
import { iconFor, layerIcon, layerLabel } from "./icons";
import { blockLabel, useInsertBlock } from "./insert";
import { revealLayer, useLayerTools } from "./layer-actions";
import { treeOf, treeOrder } from "./layer-ops";
import { keyLabels, type ShortcutId, shortcut } from "./shortcuts";
import { type ViewportId, viewports } from "./viewports";

export type PaletteActions = {
  pageId: string;
  /** Editing is allowed now (not view mode, not comment mode). */
  editable: boolean;
  /** Other pages to open (not in a variant). */
  openPage?: (id: string) => void;
  publish?: () => void;
  preview: () => void;
  previewOnPage?: () => void;
  pageSettings: () => void;
  viewportId: ViewportId;
  setViewport: (id: ViewportId) => void;
  zoom: (id: "zoomIn" | "zoomOut" | "zoomFit" | "zoom100") => void;
  undo: () => void;
  redo: () => void;
  save: () => void;
  sheet: () => void;
};

/** A shortcut's keys, as the sheet shows them. */
export function Keys({ id }: { id: ShortcutId }) {
  const keys = shortcut(id).keys[0] ?? [];
  return (
    <span className="ml-auto flex shrink-0 items-center gap-0.5">
      {keyLabels(keys).map((key) => (
        <Kbd key={key}>{key}</Kbd>
      ))}
    </span>
  );
}

// Enough to find one by name on a long page, without slowing the search.
const layerLimit = 300;

export function CommandPalette({
  onClose,
  actions: act,
  hide,
}: {
  onClose: () => void;
  actions: PaletteActions;
  /** Blocks this editor doesn't offer, as its Insert tab leaves them out. */
  hide?: ReadonlySet<string>;
}) {
  const tools = useLayerTools();
  const components = useComponentTools();
  const componentList = useQuery({
    ...componentsOptions,
    enabled: !!components,
  });
  // What the selection allows, read as it opens.
  const [can] = useState(() => components?.can());
  const insert = useInsertBlock();
  const { actions, query } = useEditor();
  const [search, setSearch] = useState("");
  const pages = useQuery({ ...pagesOptions, enabled: !!act.openPage });
  // Runs once the palette has closed and focus is back where it was, so a
  // rename's field or a toast isn't undone by that.
  const run = (action: () => unknown) => () => {
    onClose();
    setTimeout(() => void action(), 0);
  };
  // Layers by name, read as it opens: nothing changes underneath a dialog.
  const layers = useMemo(() => {
    const nodes = query.getNodes();
    return treeOrder(treeOf(query))
      .filter((id) => id !== ROOT_NODE)
      .slice(0, layerLimit)
      .flatMap((id) => {
        const data = nodes[id]?.data;
        if (!data) return [];
        const { name, hint } = layerLabel(data, nodes);
        return [{ id, name, hint, Icon: layerIcon(data) }];
      });
  }, [query]);
  const shortcutItem = (
    id: ShortcutId,
    label: string,
    icon: ReactNode,
    action: () => unknown,
    keywords: string[] = [],
  ) => (
    <CommandItem
      key={id}
      value={`do ${label}`}
      keywords={keywords}
      onSelect={run(action)}
    >
      {icon}
      {label}
      <Keys id={id} />
    </CommandItem>
  );
  const edits = act.editable && tools;
  return (
    <CommandDialog
      open
      onOpenChange={(open) => !open && onClose()}
      label="Quick actions"
    >
      <CommandInput
        placeholder="Add a block, find a layer or run an action…"
        value={search}
        onValueChange={setSearch}
      />
      <CommandList>
        <CommandEmpty>Nothing matches that.</CommandEmpty>
        {edits && (
          <CommandGroup heading="Add a block">
            {insertGroups.flatMap(([group, names]) =>
              names
                .filter((name) => !hide?.has(name))
                .map((name) => {
                  const Icon = iconFor(name);
                  return (
                    <CommandItem
                      key={name}
                      value={`add ${blockLabel(name)} ${name}`}
                      keywords={["insert", "block", group]}
                      onSelect={run(() => insert(name))}
                    >
                      <Icon />
                      Add {blockLabel(name)}
                      <span className="ml-auto text-(--fr-text-muted) text-[11px]">
                        {group}
                      </span>
                    </CommandItem>
                  );
                }),
            )}
          </CommandGroup>
        )}
        <CommandGroup heading="Page">
          {act.publish && (
            <CommandItem
              value="publish page"
              keywords={["live", "go live"]}
              onSelect={run(act.publish)}
            >
              <Send />
              Publish
            </CommandItem>
          )}
          <CommandItem value="preview page" onSelect={run(act.preview)}>
            <Eye />
            Preview
          </CommandItem>
          {act.previewOnPage && (
            <CommandItem
              value="preview on page"
              onSelect={run(act.previewOnPage)}
            >
              <ExternalLink />
              Preview on page
            </CommandItem>
          )}
          <CommandItem
            value="page settings"
            keywords={["details", "title", "address", "seo"]}
            onSelect={run(act.pageSettings)}
          >
            <Settings2 />
            Page settings
          </CommandItem>
          {edits && shortcutItem("save", "Save now", <Save />, act.save)}
        </CommandGroup>
        <CommandGroup heading="View">
          {viewports.map((item) => (
            <CommandItem
              key={item.id}
              value={`viewport ${item.label} ${item.width}`}
              keywords={["breakpoint", "width", "device"]}
              onSelect={run(() => act.setViewport(item.id))}
            >
              <item.icon />
              {item.label} width
              {item.id === act.viewportId && (
                <span className="ml-auto text-(--fr-text-muted) text-[11px]">
                  Showing
                </span>
              )}
            </CommandItem>
          ))}
          {shortcutItem("zoomIn", "Zoom in", <ZoomIn />, () =>
            act.zoom("zoomIn"),
          )}
          {shortcutItem("zoomOut", "Zoom out", <ZoomOut />, () =>
            act.zoom("zoomOut"),
          )}
          {shortcutItem("zoomFit", "Zoom to fit", <Maximize />, () =>
            act.zoom("zoomFit"),
          )}
          {shortcutItem("zoom100", "Zoom to 100%", <ZoomIn />, () =>
            act.zoom("zoom100"),
          )}
          {shortcutItem(
            "sheet",
            "Keyboard shortcuts",
            <Keyboard />,
            act.sheet,
            ["help", "keys"],
          )}
          {/* ⌘K is this box here, so the admin's search is one step on. */}
          <CommandItem
            value="search the admin"
            keywords={["settings", "go to", "find", "people", "records"]}
            onSelect={run(() => useUiStore.getState().setCommandOpen(true))}
          >
            <Search />
            Search the admin
          </CommandItem>
        </CommandGroup>
        {edits && (
          <CommandGroup heading="Edit">
            {shortcutItem("undo", "Undo", <Undo2 />, act.undo)}
            {shortcutItem("redo", "Redo", <Redo2 />, act.redo)}
            {shortcutItem("copy", "Copy", <Copy />, () => {
              const copied = tools.copy();
              if (copied) void writeLayersAsync(copied);
            })}
            {shortcutItem("cut", "Cut", <Scissors />, () => {
              const cut = tools.cut();
              if (cut) void writeLayersAsync(cut);
            })}
            {shortcutItem("paste", "Paste", <ClipboardPaste />, () =>
              tools.pasteFromClipboard(),
            )}
            {shortcutItem("duplicate", "Duplicate", <CopyPlus />, () =>
              tools.duplicate(),
            )}
            {shortcutItem("delete", "Delete", <Trash2 />, () => tools.remove())}
            {shortcutItem("group", "Group in a stack", <Group />, () =>
              tools.group(),
            )}
            {shortcutItem("ungroup", "Ungroup", <Ungroup />, () =>
              tools.ungroup(),
            )}
            {shortcutItem("rename", "Rename", <Pencil />, () => tools.rename())}
            {shortcutItem("lock", "Lock or unlock", <Lock />, () =>
              tools.toggleLock(),
            )}
            {shortcutItem("hide", "Hide or show", <EyeOff />, () =>
              tools.toggleHidden(),
            )}
            {shortcutItem("copyStyle", "Copy style", <Paintbrush />, () =>
              tools.copyStyle(),
            )}
            {shortcutItem("pasteStyle", "Paste style", <PaintRoller />, () =>
              tools.pasteStyle(),
            )}
            {shortcutItem("moveUp", "Move up", <ArrowUp />, () =>
              tools.move(-1),
            )}
            {shortcutItem("moveDown", "Move down", <ArrowDown />, () =>
              tools.move(1),
            )}
            {shortcutItem(
              "selectParent",
              "Select the parent",
              <CornerLeftUp />,
              () => tools.select("parent"),
            )}
            {shortcutItem(
              "selectChild",
              "Select the first layer inside",
              <CornerDownRight />,
              () => tools.select("child"),
            )}
          </CommandGroup>
        )}
        {edits && components && can && (
          <CommandGroup heading="Components">
            {can.create &&
              shortcutItem(
                "createComponent",
                "Create component",
                <ComponentIcon />,
                () => components.create(),
                ["reusable", "symbol"],
              )}
            {can.detach &&
              shortcutItem("detach", "Detach instance", <Unlink />, () =>
                components.detach(),
              )}
            {can.instance && (
              <CommandItem
                value="edit component"
                keywords={["main", "variants"]}
                onSelect={run(() => {
                  const one = can.instance;
                  if (one) components.edit(one.component, one.variant, one.id);
                })}
              >
                <Pencil />
                Edit component
              </CommandItem>
            )}
            {componentList.data?.components.map((component) => (
              <CommandItem
                key={component.id}
                value={`add component ${component.name} ${component.id}`}
                keywords={["insert", "instance"]}
                onSelect={run(() => components.place(component.id))}
              >
                <ComponentIcon className="text-(--fr-component)" />
                Add {component.name}
                <span className="ml-auto text-(--fr-text-muted) text-[11px]">
                  Component
                </span>
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        {act.openPage && (pages.data?.pages.length ?? 0) > 1 && (
          <>
            <CommandSeparator />
            <CommandGroup heading="Pages">
              {pages.data?.pages
                .filter((page) => page.id !== act.pageId)
                .map((page) => (
                  <CommandItem
                    key={page.id}
                    value={`page ${page.title} ${page.slug} ${page.id}`}
                    keywords={["open", "go to", "edit"]}
                    onSelect={run(() => act.openPage?.(page.id))}
                  >
                    <FileText />
                    Open {page.title}
                    <span className="ml-auto truncate text-(--fr-text-muted) text-[11px]">
                      /{page.slug}
                    </span>
                  </CommandItem>
                ))}
            </CommandGroup>
          </>
        )}
        {search.trim() && layers.length > 0 && (
          <>
            <CommandSeparator />
            <CommandGroup heading="Layers">
              {layers.map(({ id, name, hint, Icon }) => (
                <CommandItem
                  key={id}
                  value={`layer ${name} ${hint ?? ""} ${id}`}
                  keywords={["select"]}
                  onSelect={run(() => {
                    actions.selectNode(id);
                    revealLayer(() => query.node(id).get()?.dom);
                  })}
                >
                  <Icon />
                  <span className="truncate">Select {name}</span>
                  {hint && (
                    <span className="ml-auto min-w-0 truncate text-(--fr-text-muted) text-[11px]">
                      {hint}
                    </span>
                  )}
                </CommandItem>
              ))}
            </CommandGroup>
          </>
        )}
      </CommandList>
      <div className="flex items-center gap-3 border-(--fr-menu-separator) border-t px-4 py-2 text-(--fr-text-muted) text-[11px]">
        <span className="flex items-center gap-1">
          <Kbd>↑</Kbd>
          <Kbd>↓</Kbd> to move
        </span>
        <span className="flex items-center gap-1">
          <Kbd>↵</Kbd> to run
        </span>
        <span className="ml-auto flex items-center gap-1">
          <Kbd>esc</Kbd> to close
        </span>
      </div>
    </CommandDialog>
  );
}
