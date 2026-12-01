/*
 * Images in the text: from the media library or pasted and dropped files,
 * which upload in place with their progress. An image's small menu edits its
 * alt text, replaces it or removes it; one without alt text says so, and a
 * fresh upload asks for it. Markdown has no sizes, so there are none.
 */
import { Button, Input, ProgressRing } from "@repo/ui";
import type { Editor, Node as TiptapNode } from "@tiptap/core";
import { NodeSelection } from "@tiptap/pm/state";
import {
  NodeViewWrapper,
  type ReactNodeViewProps,
  ReactNodeViewRenderer,
} from "@tiptap/react";
import { BubbleMenu } from "@tiptap/react/menus";
import { AlertTriangle, ImageIcon, Trash2, X } from "lucide-react";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { menuHost } from "./commands";
import type { RichTextImage, RichTextProviders } from "./index";

/* Uploads in progress, outside the document so progress isn't an edit. */

type Upload = { progress: number; cancel: () => void };
const uploads = new Map<string, Upload>();
const listeners = new Set<() => void>();
const emit = () => {
  for (const listener of listeners) listener();
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
function useUpload(id: string | null) {
  return useSyncExternalStore(subscribe, () =>
    id ? (uploads.get(id)?.progress ?? null) : null,
  );
}

const imageStorage = (editor: Editor) =>
  ((editor.storage as unknown as Record<string, { askAlt?: boolean }>).image ??
    {}) as { askAlt?: boolean };

function findUpload(editor: Editor, id: string) {
  let found: { pos: number; attrs: Record<string, unknown> } | null = null;
  editor.state.doc.descendants((node, pos) => {
    if (found) return false;
    if (node.type.name === "image" && node.attrs.upload === id)
      found = { pos, attrs: node.attrs };
    return undefined;
  });
  return found as { pos: number; attrs: Record<string, unknown> } | null;
}

/**
 * Uploads image files into the text at `pos` (the selection when left out),
 * each shown at once from the file and swapped for its library address when
 * done. `onError` hears why one failed.
 */
export function uploadImages(
  editor: Editor,
  files: File[],
  upload: NonNullable<RichTextProviders["uploadImage"]>,
  onError: (message: string) => void,
  pos?: number,
) {
  const images = files.filter((file) => file.type.startsWith("image/"));
  if (!images.length) return false;
  let at = pos ?? editor.state.selection.from;
  for (const file of images) {
    const id = crypto.randomUUID();
    const preview = URL.createObjectURL(file);
    const controller = new AbortController();
    uploads.set(id, { progress: 0, cancel: () => controller.abort() });
    editor
      .chain()
      .insertContentAt(at, {
        type: "image",
        attrs: { src: preview, alt: "", upload: id },
      })
      .run();
    at = editor.state.selection.to;
    upload(file, {
      signal: controller.signal,
      onProgress: (fraction) => {
        const entry = uploads.get(id);
        if (entry) {
          uploads.set(id, { ...entry, progress: fraction });
          emit();
        }
      },
    })
      .then((image) => {
        const found = findUpload(editor, id);
        if (!found || editor.isDestroyed) return;
        const { tr } = editor.state;
        tr.setNodeMarkup(found.pos, undefined, {
          ...found.attrs,
          src: image.src,
          alt: image.alt,
          upload: null,
        });
        // Ask for alt text: select the image so its menu opens on the field.
        if (!image.alt)
          tr.setSelection(NodeSelection.create(tr.doc, found.pos));
        editor.view.dispatch(tr);
        if (!image.alt) imageStorage(editor).askAlt = true;
      })
      .catch((error: unknown) => {
        const found = findUpload(editor, id);
        if (found && !editor.isDestroyed)
          editor.view.dispatch(
            editor.state.tr.delete(found.pos, found.pos + 1),
          );
        if (!controller.signal.aborted)
          onError(
            error instanceof Error
              ? `${file.name} didn't upload: ${error.message}`
              : `${file.name} didn't upload.`,
          );
      })
      .finally(() => {
        uploads.delete(id);
        emit();
        URL.revokeObjectURL(preview);
      });
  }
  return true;
}

function ImageView({ node, selected, editor }: ReactNodeViewProps) {
  const upload = (node.attrs.upload as string | null) ?? null;
  const progress = useUpload(upload);
  const alt = String(node.attrs.alt ?? "");
  return (
    <NodeViewWrapper
      as="span"
      className="rich-text-image"
      data-selected={selected || undefined}
      data-uploading={upload ? "" : undefined}
    >
      <img
        src={String(node.attrs.src ?? "")}
        alt={alt}
        title={node.attrs.title ?? undefined}
        draggable={editor.isEditable}
        data-drag-handle
      />
      {upload && (
        <span className="rich-text-image-overlay" contentEditable={false}>
          <ProgressRing
            value={(progress ?? 0) * 100}
            label="Uploading the image"
          />
          <button
            type="button"
            className="rich-text-image-cancel"
            aria-label="Cancel the upload"
            onClick={() => uploads.get(upload)?.cancel()}
          >
            <X className="size-3" />
          </button>
        </span>
      )}
      {!upload && !alt && editor.isEditable && (
        <span className="rich-text-image-flag" contentEditable={false}>
          <AlertTriangle className="size-3" aria-hidden />
          No alt text
        </span>
      )}
    </NodeViewWrapper>
  );
}

/** The editor's image: the dialect's, with its view and an upload marker. */
export function withImageView<T extends TiptapNode>(image: T) {
  return image.extend({
    addAttributes() {
      return {
        ...this.parent?.(),
        upload: { default: null, rendered: false, keepOnSplit: false },
      };
    },
    addStorage() {
      return { askAlt: false };
    },
    addNodeView() {
      return ReactNodeViewRenderer(ImageView, { as: "span" });
    },
  });
}

/** The selected image's menu: alt text, replace, remove. */
export function ImageMenu({
  editor,
  onReplace,
}: {
  editor: Editor;
  onReplace: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const selection = editor.state.selection;
  const node =
    selection instanceof NodeSelection && selection.node.type.name === "image"
      ? selection.node
      : null;
  const alt = String(node?.attrs.alt ?? "");
  const uploading = Boolean(node?.attrs.upload);
  useEffect(() => {
    if (node && imageStorage(editor).askAlt) {
      imageStorage(editor).askAlt = false;
      requestAnimationFrame(() => input.current?.focus());
    }
  });
  const setAlt = (value: string) => {
    const { selection: current } = editor.state;
    if (!(current instanceof NodeSelection)) return;
    editor.view.dispatch(
      editor.state.tr.setNodeMarkup(current.from, undefined, {
        ...current.node.attrs,
        alt: value,
      }),
    );
  };
  return (
    <BubbleMenu
      editor={editor}
      appendTo={() => menuHost(editor)}
      pluginKey="richTextImageMenu"
      shouldShow={({ state }) =>
        editor.isEditable &&
        state.selection instanceof NodeSelection &&
        state.selection.node.type.name === "image"
      }
      options={{
        placement: "bottom",
        offset: 8,
        flip: true,
        shift: { padding: 8 },
      }}
      className="rich-text-floating z-40 flex w-[min(340px,calc(100vw-16px))] items-center gap-1 rounded-xl bg-(--fr-menu) p-1.5 shadow-(--fr-modal-shadow)"
      role="toolbar"
      aria-label="Image"
    >
      <Input
        ref={input}
        aria-label="Alt text"
        placeholder="Describe the image (alt text)"
        value={alt}
        disabled={uploading}
        onChange={(event) => setAlt(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === "Escape") {
            event.preventDefault();
            editor.commands.focus();
          }
        }}
        className="h-7.5 flex-1 pointer-coarse:h-10 pointer-coarse:text-[16px]"
      />
      <Button
        variant="ghost"
        size="icon"
        className="pointer-coarse:size-10"
        aria-label="Replace image"
        disabled={uploading}
        onClick={onReplace}
      >
        <ImageIcon />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        className="pointer-coarse:size-10"
        aria-label="Remove image"
        onClick={() => editor.chain().focus().deleteSelection().run()}
      >
        <Trash2 />
      </Button>
    </BubbleMenu>
  );
}

/** Puts a picked image in at the selection, or in place of the selected one. */
export function placeImage(
  editor: Editor,
  image: RichTextImage,
  replace: boolean,
) {
  const { selection } = editor.state;
  if (
    replace &&
    selection instanceof NodeSelection &&
    selection.node.type.name === "image"
  ) {
    editor
      .chain()
      .focus()
      .command(({ tr }) => {
        tr.setNodeMarkup(selection.from, undefined, {
          ...selection.node.attrs,
          src: image.src,
          alt: image.alt || selection.node.attrs.alt,
        });
        return true;
      })
      .run();
    return;
  }
  editor
    .chain()
    .focus()
    .insertContent({ type: "image", attrs: { src: image.src, alt: image.alt } })
    .run();
}
