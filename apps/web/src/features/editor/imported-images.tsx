/*
 * Images an imported page still loads from the old site (PRD 66). An agent
 * keeps image addresses as they were, so the page works straight away; this
 * flag over the canvas lists every image loading from another site (the old
 * host or its CDN: Webflow's, Framer's, i0.wp.com), from the editor's live
 * tree, so each disappears as it's replaced. Choosing one
 * selects its layer, whose Style panel holds the image address.
 */
import { useEditor } from "@craftjs/core";
import { oldSiteImages } from "@repo/contracts";
import { Button } from "@repo/ui";
import { ChevronDown, ImageOff } from "lucide-react";
import { useMemo, useState } from "react";

function hostOf(url: string) {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

/** The file's name, for a short label: "team-photo.jpg". */
function fileName(src: string) {
  try {
    const name = new URL(src).pathname.split("/").filter(Boolean).pop();
    return name ? decodeURIComponent(name) : src;
  } catch {
    return src;
  }
}

export function ImportedImages({ importedFrom }: { importedFrom: string }) {
  const { actions, query, nodes } = useEditor((state) => ({
    nodes: state.nodes,
  }));
  const images = useMemo(() => {
    const content = Object.fromEntries(
      Object.entries(nodes).map(([id, node]) => [
        id,
        {
          type: { resolvedName: node.data.name },
          props: node.data.props as Record<string, unknown>,
        },
      ]),
    );
    return oldSiteImages(content, [window.location.origin]);
  }, [nodes]);
  const [open, setOpen] = useState(false);
  if (images.length === 0) return null;
  const hosts = new Set(images.map((image) => image.host));
  const [onlyHost] = hosts;
  const label = `${images.length} image${images.length === 1 ? "" : "s"} on ${hosts.size === 1 ? onlyHost : "other sites"}`;
  const show = (nodeId: string) => {
    const node = query.node(nodeId).get();
    node?.dom?.scrollIntoView({ block: "center", behavior: "smooth" });
    actions.selectNode(nodeId);
  };
  return (
    <section
      aria-label="Images on the old site"
      className="absolute top-2.5 left-2.5 z-10 flex max-h-[calc(100%-5.5rem)] w-72 flex-col overflow-hidden rounded-2xl bg-panel shadow-toolbar max-sm:w-[calc(100%-1.25rem)]"
    >
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex h-8.5 items-center gap-1.5 px-3 text-left font-[550] text-foreground hover:bg-button"
      >
        <ImageOff className="size-3.5 shrink-0 text-warning" aria-hidden />
        <span className="min-w-0 flex-1 truncate">{label}</span>
        <ChevronDown
          className={`size-3.5 shrink-0 text-muted-foreground transition-transform ${open ? "rotate-180" : ""}`}
          aria-hidden
        />
      </button>
      {open && (
        <div className="grid min-h-0 gap-2 overflow-y-auto overscroll-contain border-border border-t px-3 py-2.5">
          <p className="text-(--fr-text-muted) leading-[1.6]">
            Imported from {hostOf(importedFrom)}. These still load from the old
            site or its image host; replace each with an image you host before
            the old site goes.
          </p>
          <ul className="grid gap-0.5">
            {images.map((image) => {
              const node = nodes[image.nodeId];
              const layer =
                (node?.data.custom?.displayName as string | undefined) ??
                node?.data.displayName ??
                image.block;
              return (
                <li key={`${image.nodeId} ${image.src}`}>
                  <Button
                    variant="ghost"
                    className="h-auto w-full justify-start gap-2 py-1.5 text-left"
                    title={image.src}
                    onClick={() => show(image.nodeId)}
                  >
                    <span className="grid min-w-0 flex-1">
                      <span className="truncate">{fileName(image.src)}</span>
                      {hosts.size > 1 && (
                        <span className="truncate text-muted-foreground">
                          {image.host}
                        </span>
                      )}
                    </span>
                    <span className="shrink-0 text-muted-foreground">
                      {layer}
                    </span>
                  </Button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}
