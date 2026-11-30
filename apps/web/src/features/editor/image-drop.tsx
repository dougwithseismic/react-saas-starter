/*
 * Image files dropped on the canvas (PRD 75): each uploads to the media
 * library and arrives as an Image layer where it was dropped: inside the
 * container under the pointer, after the layer under it, or in a new
 * section after a section. Progress shows in a toast.
 */
import { ROOT_NODE, useEditor } from "@craftjs/core";
import { isItemContainer } from "@repo/contracts";
import { toast } from "@repo/ui";
import { useQueryClient } from "@tanstack/react-query";
import { type RefObject, useContext, useEffect, useState } from "react";
import { mediaListsKey } from "../media/queries";
import { holdsFiles } from "../media/tiles";
import { uploadMedia } from "../media/upload";
import { SiteContext } from "../site/kit/editable";
import { imageElement } from "./blocks";

/** Whether files are held over the canvas, for its "drop here" frame. */
export function useImageDrop(
  scroller: RefObject<HTMLElement | null>,
  enabled: boolean,
) {
  const { actions, query } = useEditor();
  const queryClient = useQueryClient();
  const { screen } = useContext(SiteContext);
  const [over, setOver] = useState(false);
  useEffect(() => {
    const element = scroller.current;
    if (!element || !enabled) return;
    let depth = 0;
    // Comment mode and the soft lock's view mode (PRD 83) don't edit: their
    // guard on the canvas, added after this, cancels the drop. (Listeners
    // on one element run in the order added, so it can't stop these.)
    const blocked = () => !!element.dataset.commenting;
    // The innermost layer whose element holds the drop target.
    const layerAt = (target: EventTarget | null) => {
      const byElement = new Map<Element, string>();
      for (const [id, node] of Object.entries(query.getNodes()))
        if (node.dom) byElement.set(node.dom, id);
      for (
        let at = target instanceof Element ? target : null;
        at;
        at = at.parentElement
      ) {
        const id = byElement.get(at);
        if (id) return id;
      }
      return null;
    };
    const placeFor = (id: string | null) => {
      const node = id ? query.getNodes()[id] : undefined;
      if (!id || !node || id === ROOT_NODE) {
        // A form's screen keeps to its column, and its Form screen to its
        // steps (PRD 87): the image joins the last band.
        const last = query.node(ROOT_NODE).get().data.nodes.at(-1);
        const band = last ? query.node(last).get().data : undefined;
        if ((screen || band?.name === "FormStep") && last && band?.isCanvas)
          return { parent: last, index: undefined, ownSection: false };
        return { parent: ROOT_NODE, index: undefined, ownSection: true };
      }
      // Tabs, an accordion and a slideshow hold only their own items; an
      // image dropped on one lands after it.
      if (node.data.isCanvas && !isItemContainer(node.data.name))
        return { parent: id, index: undefined, ownSection: false };
      const parent = node.data.parent ?? ROOT_NODE;
      return {
        parent,
        index: query.node(parent).get().data.nodes.indexOf(id) + 1,
        ownSection: parent === ROOT_NODE,
      };
    };
    const enter = (event: DragEvent) => {
      if (blocked() || !holdsFiles(event.dataTransfer)) return;
      depth += 1;
      setOver(true);
    };
    const leave = (event: DragEvent) => {
      if (!holdsFiles(event.dataTransfer)) return;
      depth = Math.max(0, depth - 1);
      if (!depth) setOver(false);
    };
    const hover = (event: DragEvent) => {
      if (blocked() || !holdsFiles(event.dataTransfer)) return;
      // Keeps Craft's own drag handling out of a file drag.
      event.preventDefault();
      event.stopPropagation();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
    };
    const drop = (event: DragEvent) => {
      if (blocked() || !holdsFiles(event.dataTransfer)) return;
      event.preventDefault();
      event.stopPropagation();
      depth = 0;
      setOver(false);
      const files = Array.from(event.dataTransfer?.files ?? []).filter((file) =>
        file.type.startsWith("image/"),
      );
      if (!files.length) {
        toast.error(
          "Only images can be dropped on the canvas: JPEG, PNG, WebP, AVIF, GIF or SVG. Add other files in Admin → Media.",
        );
        return;
      }
      const target = layerAt(event.target);
      for (const file of files) {
        const id = toast.loading(`Uploading ${file.name}…`);
        uploadMedia(file, {
          onProgress: (progress) =>
            toast.loading(
              progress >= 1
                ? `Making sizes for ${file.name}…`
                : `Uploading ${file.name}… ${Math.round(progress * 100)}%`,
              { id },
            ),
        })
          .then((asset) => {
            // The layer may have gone while the file uploaded.
            const place = placeFor(target);
            const tree = query
              .parseReactElement(imageElement(asset, place.ownSection))
              .toNodeTree();
            actions.addNodeTree(tree, place.parent, place.index);
            const root = tree.nodes[tree.rootNodeId];
            actions.selectNode(
              place.ownSection
                ? (root?.data.nodes[0] ?? tree.rootNodeId)
                : tree.rootNodeId,
            );
            toast.success(
              `Added ${asset.filename}. Describe it under Alt text.`,
              {
                id,
              },
            );
            void queryClient.invalidateQueries({ queryKey: mediaListsKey });
          })
          .catch((error: Error) => toast.error(error.message, { id }));
      }
    };
    element.addEventListener("dragenter", enter, true);
    element.addEventListener("dragleave", leave, true);
    element.addEventListener("dragover", hover, true);
    element.addEventListener("drop", drop, true);
    return () => {
      element.removeEventListener("dragenter", enter, true);
      element.removeEventListener("dragleave", leave, true);
      element.removeEventListener("dragover", hover, true);
      element.removeEventListener("drop", drop, true);
    };
  }, [scroller, enabled, actions, query, queryClient, screen]);
  return over;
}
