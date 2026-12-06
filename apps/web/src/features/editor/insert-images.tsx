/*
 * Images in the Insert tab (PRD 130, part D2): the template's art as tiles
 * you click or drag onto the page, and the media library a click away, so
 * an image is chosen by how it looks. A right-click on a tile adds it,
 * gives it to the selected Image, or copies its address.
 */
import { useEditor } from "@craftjs/core";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
  PanelSection,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { ImagePlus, Images, Link2, Replace } from "lucide-react";
import { cloneElement, type ReactElement, useState } from "react";
import { MediaPicker } from "../media/picker";
import { mediaListOptions } from "../media/queries";
import { siteImages } from "../site/kit/fields";
import { insertables } from "./blocks";
import { useInsertBlock } from "./insert";

const noHover =
  typeof window !== "undefined" &&
  // Not every place a module loads has it (the unit tests' DOM doesn't).
  typeof window.matchMedia === "function" &&
  window.matchMedia("(hover: none)").matches;

/** The tiles shown before "Show all": two rows of the template's art. */
const first = 6;
const nameOf = (src: string) =>
  src
    .slice(src.lastIndexOf("/") + 1)
    .replace(/\.[a-z0-9]+$/i, "")
    .replace(/-/g, " ");

/** An Image layer showing `src`, as Insert's own Image but for its picture. */
const imageOf = (src: string) => {
  const make = insertables.Image;
  return make
    ? cloneElement(make() as ReactElement<{ src: string; alt: string }>, {
        src,
        alt: "",
      })
    : undefined;
};

export function InsertImages() {
  const { connectors, actions, query, image } = useEditor((state) => {
    const [id] = state.events.selected;
    // The one selected Image, which a tile's menu can give its picture to.
    return {
      image:
        state.events.selected.size === 1 &&
        id &&
        state.nodes[id]?.data.name === "Image"
          ? id
          : null,
    };
  });
  const insert = useInsertBlock();
  const [all, setAll] = useState(false);
  const [picking, setPicking] = useState(false);
  const [pressed, setPressed] = useState<string | null>(null);
  const add = (src: string) => insert("Image", imageOf(src));
  const replace = (src: string) => {
    if (!image || !query.node(image).get()) return;
    actions.setProp(image, (props: { src?: string }) => {
      props.src = src;
    });
  };
  // The site's own images first (the newest), then the template's art.
  const library = useQuery({
    ...mediaListOptions({ kind: "image" }, 12),
    // Insert works without the library: it then shows the template's art.
    retry: false,
  });
  const own = (library.data?.assets ?? [])
    // A private file's address isn't one a page can show.
    .filter((asset) => asset.visibility === "public")
    .map((asset) => ({
      src: asset.url,
      thumb: asset.thumb,
      name: asset.filename.replace(/\.[a-z0-9]+$/i, ""),
    }));
  const art = siteImages.map((src) => ({ src, thumb: src, name: nameOf(src) }));
  const every = [...own, ...art];
  // Until the library has answered, the first tiles are held as blanks, so
  // none moves under the pointer when the site's own arrive.
  const waiting = library.isPending;
  const shown = waiting ? [] : all ? every : every.slice(0, first);
  return (
    <PanelSection title="Images">
      <ContextMenu
        onOpenChange={(open) => {
          // The next menu is for the tile it opens on, never the last one.
          if (!open) setPressed(null);
        }}
      >
        {/* A long press on a touch screen would open it between tiles. */}
        <ContextMenuTrigger asChild disabled={noHover}>
          <ul
            className="grid grid-cols-3 gap-1 px-1.25 pb-1.5"
            onContextMenuCapture={(event) => {
              const tile =
                event.target instanceof Element
                  ? event.target.closest("[data-image]")
                  : null;
              const src = tile?.getAttribute("data-image");
              // Between the tiles, the browser's own menu.
              if (!src) event.stopPropagation();
              else setPressed(src);
            }}
          >
            {waiting &&
              Array.from({ length: first }, (_, index) => (
                <li
                  // biome-ignore lint/suspicious/noArrayIndexKey: identical blanks
                  key={index}
                  aria-hidden
                  className="aspect-[4/3] rounded-md bg-input"
                />
              ))}
            {shown.map(({ src, thumb, name }) => (
              <li key={src} className="min-w-0">
                <button
                  type="button"
                  data-image={src}
                  aria-label={`Add ${name} as an image`}
                  title={name}
                  onClick={() => add(src)}
                  ref={(element) => {
                    const made = imageOf(src);
                    if (element && made) connectors.create(element, made);
                  }}
                  className="block aspect-[4/3] w-full overflow-hidden rounded-md bg-input outline-none ring-tint hover:ring-2 focus-visible:ring-2"
                >
                  <img
                    src={thumb}
                    alt=""
                    loading="lazy"
                    draggable={false}
                    className="size-full object-cover"
                  />
                </button>
              </li>
            ))}
          </ul>
        </ContextMenuTrigger>
        <ContextMenuContent aria-label="Image" className="min-w-52">
          <ContextMenuItem onSelect={() => pressed && add(pressed)}>
            <ImagePlus />
            Add to the page
          </ContextMenuItem>
          <ContextMenuItem
            disabled={!image}
            onSelect={() => pressed && replace(pressed)}
          >
            <Replace />
            Replace the selected image
          </ContextMenuItem>
          <ContextMenuSeparator />
          <ContextMenuItem
            onSelect={() => {
              if (pressed)
                void navigator.clipboard
                  ?.writeText(pressed)
                  .catch(() => undefined);
            }}
          >
            <Link2 />
            Copy address
          </ContextMenuItem>
        </ContextMenuContent>
      </ContextMenu>
      <div className="flex gap-1.5 px-1.25">
        {every.length > first && (
          <button
            type="button"
            aria-expanded={all}
            onClick={() => setAll(!all)}
            className="h-7.5 flex-1 rounded-md bg-button px-2 text-muted-foreground hover:text-foreground"
          >
            {all ? "Show fewer" : `Show all ${every.length}`}
          </button>
        )}
        <button
          type="button"
          onClick={() => setPicking(true)}
          className="flex h-7.5 flex-1 items-center justify-center gap-1.5 rounded-md bg-button px-2 text-muted-foreground hover:text-foreground [&_svg]:size-3"
        >
          <Images />
          Library…
        </button>
      </div>
      <MediaPicker
        open={picking}
        onOpenChange={setPicking}
        onPick={(asset) => add(asset.url)}
      />
    </PanelSection>
  );
}
