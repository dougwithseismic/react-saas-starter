/*
 * The Insert panel's Components (PRD 78): the site's components, each a
 * live thumbnail of its main drawn by the canvas's own blocks. Drag one
 * onto the canvas, or click it to add an instance to the selection, as a
 * block is added.
 */
import { useEditor } from "@craftjs/core";
import { componentWidth, newInstanceProps } from "@repo/contracts";
import { SearchField, Tooltip } from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { Component as ComponentIcon, Plus } from "lucide-react";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { useNearScreen } from "../../../lib/near-screen";
import {
  ComponentInstance,
  DrawnTree,
  instanceTree,
} from "../../site/component-instance";
import { StillMotion } from "../../site/kit/motion";
import { mainBox } from "../../site/primitives";
import { pageLevel } from "../insert";
import { shortcutText } from "../shortcuts";
import { type KnownComponent, mainBlockOf } from "./known";
import { componentsOptions } from "./queries";
import { useComponentTools } from "./tools";

/** Past this many, the group offers a search. */
const searchFrom = 7;

/**
 * Whether what Insert lists under its Components can show yet. The group
 * leads the tab and grows when the site's components arrive (or fail to),
 * which would push every block below it down under the pointer: a press on
 * Text would then click, or drag, whatever slid under it, since the browser
 * picks what a drag carries from what's under the press when the pointer
 * starts to move. So the blocks wait for the list; a canvas without the
 * group (a form's) doesn't.
 */
export function useComponentsListed() {
  const tools = useComponentTools();
  const list = useQuery(componentsOptions);
  return !tools || !list.isPending;
}

export function ComponentsGroup() {
  const tools = useComponentTools();
  const list = useQuery(componentsOptions);
  const [search, setSearch] = useState("");
  if (!tools) return null;
  // On a component's own canvas, not itself or the ones that hold it
  // (part B2).
  const within = tools.within();
  const listed = (list.data?.components ?? []).filter(
    (each) => each.id !== within,
  );
  // On a component's variant, none (it changes settings only).
  const refused = tools.refusedHere();
  const all = refused
    ? []
    : listed.filter((each) => !tools.placeIssue(each.id));
  const held = listed.length - all.length;
  const words = search.trim().toLowerCase();
  const shown = words
    ? all.filter((each) => each.name.toLowerCase().includes(words))
    : all;
  const ability = tools.can();
  return (
    <section data-slot="panel-section" className="pb-2.5">
      <div className="flex h-12 items-center justify-between bg-panel">
        <h3 className="pl-1.25 font-[550] text-foreground">Components</h3>
        <Tooltip
          content={
            ability.create
              ? `Make the selection a component (${shortcutText("createComponent")})`
              : "Select a layer on the canvas to make it a component"
          }
        >
          <button
            type="button"
            aria-label="Create component"
            aria-disabled={!ability.create || undefined}
            onClick={() => tools.create()}
            className="flex size-7.5 items-center justify-center rounded-md text-(--fr-text-muted) hover:text-foreground aria-disabled:opacity-50"
          >
            <Plus className="size-3" />
          </button>
        </Tooltip>
      </div>
      {list.isPending ? (
        <p className="px-2.5 text-(--fr-text-muted)">Loading components…</p>
      ) : refused ? (
        <p className="px-2.5 text-(--fr-text-muted) leading-[1.5]">{refused}</p>
      ) : listed.length === 0 ? (
        <div className="mx-2.5 grid justify-items-center gap-1.5 rounded-lg border border-border border-dashed px-3 py-4 text-center">
          <span className="flex size-7 items-center justify-center rounded-md bg-(--fr-component)/10 text-(--fr-component)">
            <ComponentIcon className="size-4" />
          </span>
          <p className="font-[550] text-foreground">No components yet</p>
          <p className="text-(--fr-text-muted) leading-[1.5]">
            Select a layer and press {shortcutText("createComponent")}, or
            right-click it → Create component. Use it on any page, edit it once,
            and every copy follows.
          </p>
        </div>
      ) : (
        <>
          {all.length >= searchFrom && (
            <div className="px-2.5 pb-2">
              <SearchField
                aria-label="Search components"
                placeholder="Search components"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </div>
          )}
          {shown.length === 0 ? (
            <p className="px-2.5 text-(--fr-text-muted)">
              {words
                ? `No component's name has “${search.trim()}”.`
                : "No other component can go inside this one."}
            </p>
          ) : (
            <ul className="grid grid-cols-2 gap-2 px-2.5">
              {shown.map((component) => (
                <li key={component.id}>
                  <ComponentTile
                    component={component}
                    onPlace={() => tools.place(component.id)}
                  />
                </li>
              ))}
            </ul>
          )}
          {held > 0 && (
            <p className="px-2.5 pt-2 text-(--fr-text-muted) text-[11px] leading-[1.5]">
              {held === 1
                ? "1 component isn't listed: it holds this one, or would nest too deep."
                : `${held} components aren't listed: they hold this one, or would nest too deep.`}
            </p>
          )}
        </>
      )}
    </section>
  );
}

function ComponentTile({
  component,
  onPlace,
}: {
  component: KnownComponent;
  onPlace: () => void;
}) {
  const { connectors } = useEditor();
  const pages = component.usage.length;
  const variants = component.variants.length;
  const detail = [
    variants > 0 ? `${variants + 1} variants` : null,
    pages === 0
      ? "Not used yet"
      : `On ${pages} ${pages === 1 ? "page" : "pages"}`,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <Tooltip
      content={`${component.name}: drag onto the canvas, or click to add it`}
    >
      <button
        type="button"
        ref={(element) => {
          if (element)
            connectors.create(
              element,
              <ComponentInstance {...newInstanceProps(component.id)} />,
            );
        }}
        onClick={onPlace}
        aria-label={`Add ${component.name}`}
        className="group grid w-full gap-1 rounded-lg text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Thumbnail component={component} />
        <span className="flex min-w-0 items-center gap-1 px-0.5">
          <ComponentIcon
            aria-hidden
            className="size-3 shrink-0 text-(--fr-component)"
          />
          <span className="truncate text-foreground">{component.name}</span>
          {component.hasUnpublishedChanges && (
            <span
              role="img"
              aria-label="Has unpublished changes"
              title="Has changes that aren't on live pages yet"
              className="size-1.5 shrink-0 rounded-full bg-warning"
            />
          )}
        </span>
        <span className="truncate px-0.5 text-(--fr-text-muted) text-[10px]">
          {detail}
        </span>
      </button>
    </Tooltip>
  );
}

/**
 * The main drawn at the width it's made for (a section at a page's, the
 * rest as wide as where they were made), scaled down to fit the tile.
 */
export function Thumbnail({
  component,
  className = "aspect-[4/3]",
}: {
  component: Pick<KnownComponent, "tree" | "props" | "variants">;
  className?: string;
}) {
  const { query } = useEditor();
  const tree = useMemo(
    () => instanceTree(component, { variant: null, values: {}, overrides: [] }),
    [component],
  );
  const wide = pageLevel.has(mainBlockOf(component) ?? "");
  // Drawn once it's near the panel's view: a long list draws a few.
  const { ref: frame, near } = useNearScreen<HTMLDivElement>();
  const content = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0);
  useLayoutEffect(() => {
    const outer = frame.current;
    const inner = content.current;
    if (!outer || !inner) return;
    const measure = () => {
      const width = inner.offsetWidth;
      const height = inner.offsetHeight;
      if (!width || !height) return;
      setScale(
        Math.min(
          (outer.clientWidth - 12) / width,
          (outer.clientHeight - 12) / height,
          1,
        ),
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(inner);
    observer.observe(outer);
    return () => observer.disconnect();
  }, [frame]);
  return (
    <div
      ref={frame}
      className={`relative overflow-hidden rounded-md border border-border bg-white ${className}`}
    >
      {/* A page's width, so its container queries pick desktop styles. */}
      <div
        aria-hidden
        inert
        className="site @container/page pointer-events-none absolute top-1/2 left-1/2 w-[1200px] select-none"
        style={{
          transform: `translate(-50%, -50%) scale(${scale})`,
          transformOrigin: "center",
          opacity: scale ? 1 : 0,
        }}
      >
        <div
          ref={content}
          className={wide ? undefined : "mx-auto"}
          style={wide ? undefined : mainBox(componentWidth(component.tree))}
        >
          {/* At rest: a figure shows its value, not a count from zero. */}
          {tree && near && (
            <StillMotion>
              <DrawnTree tree={tree} resolver={query.getOptions().resolver} />
            </StillMotion>
          )}
        </div>
      </div>
    </div>
  );
}
