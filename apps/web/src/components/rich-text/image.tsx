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
  useEditorState,
} from "@tiptap/react";
import { BubbleMenu } from "@tiptap/react/menus";
import { AlertTriangle, ImageIcon, Trash2, X } from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
} from "react";
import {
  canvasMenuOptions,
  keepCanvasKey,
  keepMenuKey,
  menuHost,
  useMenuOnPage,
} from "./commands";
import type { RichTextImage, RichTextProviders } from "./index";

/* Uploads in progress, outside the document so progress isn't an edit. */

type Upload = { progress: number; cancel: () => void; editor: Editor };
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

/** Whether an image is still uploading into this editor's text. */
export function useUploading(editor: Editor | null) {
  return useSyncExternalStore(subscribe, () => {
    for (const upload of uploads.values())
      if (upload.editor === editor) return true;
    return false;
  });
}

/**
 * Marks the swap from an upload's placeholder to its image: the limit lets
 * it through (the image was counted when it went in), so it's never lost.
 */
export const uploadMeta = "richTextUpload";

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
 * done. `onError` hears why one failed. Only the finished image is an undo
 * step: undo takes it out, and never leaves a placeholder that can't save.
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
    editor
      .chain()
      .command(({ tr }) => {
        tr.setMeta("addToHistory", false);
        return true;
      })
      .insertContentAt(at, {
        type: "image",
        attrs: { src: preview, alt: "", upload: id },
      })
      .run();
    // At the limit nothing went in, and the field has said so.
    if (!findUpload(editor, id)) {
      URL.revokeObjectURL(preview);
      break;
    }
    at = editor.state.selection.to;
    const controller = new AbortController();
    uploads.set(id, { progress: 0, cancel: () => controller.abort(), editor });
    emit();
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
        if (editor.isDestroyed) return;
        const found = findUpload(editor, id);
        const type = editor.schema.nodes.image;
        if (!found || !type) return;
        // The placeholder goes without an undo step, and the image comes in
        // with one, so undo and redo only ever see the finished image.
        editor.view.dispatch(
          editor.state.tr
            .delete(found.pos, found.pos + 1)
            .setMeta("addToHistory", false)
            .setMeta(uploadMeta, true),
        );
        const tr = editor.state.tr
          .insert(
            found.pos,
            type.create({
              ...found.attrs,
              src: image.src,
              alt: image.alt,
              upload: null,
            }),
          )
          .setMeta(uploadMeta, true);
        // Ask for alt text: select the image so its menu opens on the field.
        if (!image.alt)
          tr.setSelection(NodeSelection.create(tr.doc, found.pos));
        editor.view.dispatch(tr);
        if (!image.alt) imageStorage(editor).askAlt = true;
      })
      .catch((error: unknown) => {
        const found = editor.isDestroyed ? null : findUpload(editor, id);
        if (found)
          editor.view.dispatch(
            editor.state.tr
              .delete(found.pos, found.pos + 1)
              .setMeta("addToHistory", false),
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

// Kept the same between renders: the menu re-applies its options whenever
// one of these changes, and the menu re-renders on every keystroke.
const imageMenuOptions = {
  placement: "bottom",
  offset: 8,
  flip: true,
  shift: { padding: 8 },
} as const;
const showImageMenu = ({
  editor,
  state,
}: {
  editor: Editor;
  state: Editor["state"];
}) =>
  editor.isEditable &&
  state.selection instanceof NodeSelection &&
  state.selection.node.type.name === "image";

/** The selected image's menu: alt text, replace, remove. */
export function ImageMenu({
  editor,
  onReplace,
  onCanvas = false,
}: {
  editor: Editor;
  onReplace: () => void;
  /**
   * Over an Article on the canvas: it follows the canvas as it scrolls,
   * sits above the editor's panels, and its keys stay its own.
   */
  onCanvas?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  // Read on every change: the editor doesn't re-render its children.
  const node = useEditorState({
    editor,
    selector: ({ editor: current }) => {
      const { selection } = current.state;
      return selection instanceof NodeSelection &&
        selection.node.type.name === "image"
        ? {
            pos: selection.from,
            alt: String(selection.node.attrs.alt ?? ""),
            uploading: Boolean(selection.node.attrs.upload),
          }
        : null;
    },
  });
  const alt = node?.alt ?? "";
  const uploading = node?.uploading ?? false;
  useEffect(() => {
    if (!node || !imageStorage(editor).askAlt) return;
    imageStorage(editor).askAlt = false;
    // The menu shows a beat after the selection (its update delay): keep
    // trying for about a second until the box can take focus.
    let tries = 0;
    const focus = () => {
      input.current?.focus();
      if (document.activeElement !== input.current && tries++ < 60)
        requestAnimationFrame(focus);
    };
    requestAnimationFrame(focus);
  });
  // A dialog round the field hears Escape first, and would close: in the
  // alt box it goes back to the text instead (onKeyDown below).
  useEffect(() => {
    const keep = (event: KeyboardEvent) => {
      if (event.key === "Escape" && event.target === input.current)
        event.preventDefault();
    };
    window.addEventListener("keydown", keep, true);
    return () => window.removeEventListener("keydown", keep, true);
  }, []);
  const appendTo = useCallback(() => menuHost(editor), [editor]);
  const menu = useRef<HTMLDivElement | null>(null);
  useMenuOnPage(editor, menu, "richTextImageMenu");
  const options = useMemo(
    () =>
      onCanvas ? canvasMenuOptions(editor, imageMenuOptions) : imageMenuOptions,
    [editor, onCanvas],
  );
  const setAlt = (value: string) => {
    const { selection: current } = editor.state;
    if (!(current instanceof NodeSelection)) return;
    const tr = editor.state.tr.setNodeMarkup(current.from, undefined, {
      ...current.node.attrs,
      alt: value,
    });
    // Changing an image replaces it, which would drop the selection and
    // close this menu: the image stays selected.
    editor.view.dispatch(
      tr.setSelection(NodeSelection.create(tr.doc, current.from)),
    );
  };
  return (
    <BubbleMenu
      ref={menu}
      editor={editor}
      appendTo={appendTo}
      pluginKey="richTextImageMenu"
      shouldShow={showImageMenu}
      options={options}
      // The menu's own element hears this with a stand-in for the event
      // whose key can't be read: the browser's event is read instead.
      onKeyDown={(event) =>
        (onCanvas ? keepCanvasKey : keepMenuKey)(event.nativeEvent)
      }
      className={`rich-text-floating ${onCanvas ? "rich-text-bubble-canvas" : "z-40"} flex w-[min(340px,calc(100vw-16px))] items-center gap-1 rounded-xl bg-(--fr-menu) p-1.5 shadow-(--fr-modal-shadow)`}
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
