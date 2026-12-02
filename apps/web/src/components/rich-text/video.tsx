/*
 * A library video on a line of its own (PRD 97 part B), written as the docs
 * write one: `::video{src="media:<id>" title="…" clip}`. In the editor it's a
 * block showing the video as the page plays it (the screen's `VideoPreview`),
 * with its title and whether it plays as a muted loop beside it when chosen.
 */
import {
  docVideoLimits,
  docVideoTitle,
  formatDocVideo,
  parseDocVideo,
} from "@repo/contracts";
import { type Editor, Node } from "@tiptap/core";
import {
  NodeViewWrapper,
  type ReactNodeViewProps,
  ReactNodeViewRenderer,
} from "@tiptap/react";
import { Film, Trash2 } from "lucide-react";
import type { ComponentType } from "react";
import type { RichTextVideo } from "./index";

type VideoStorage = { Preview: ComponentType<RichTextVideo> | null };

/** The screen's preview for the editor's videos (set once it's made). */
export function setVideoPreview(
  editor: Editor,
  Preview: ComponentType<RichTextVideo> | undefined,
) {
  const storage = (editor.storage as unknown as Record<string, VideoStorage>)
    .video;
  if (storage) storage.Preview = Preview ?? null;
}

/**
 * Puts a picked video in at the cursor, or after the list or quote the
 * cursor is in: the page plays a video on a line of its own, as the docs
 * do. Its title is kept to one line and the limit.
 */
export function insertVideo(editor: Editor, video: RichTextVideo) {
  const { $from } = editor.state.selection;
  const content = {
    type: "video",
    attrs: { ...video, title: docVideoTitle(video.title) },
  };
  const chain = editor.chain().focus();
  return (
    $from.depth > 1
      ? chain.insertContentAt($from.after(1), content)
      : chain.insertContent(content)
  ).run();
}

// A title keeps to one line and its own quotes (formatDocVideo curls them).
const tidyTitle = (title: string) =>
  title.replace(/[\r\n]+/g, " ").slice(0, docVideoLimits.title);

function VideoView({
  node,
  editor,
  selected,
  updateAttributes,
  deleteNode,
}: ReactNodeViewProps) {
  const Preview = (editor.storage as unknown as Record<string, VideoStorage>)
    .video?.Preview;
  const id = String(node.attrs.id ?? "");
  const title = String(node.attrs.title ?? "");
  const clip = Boolean(node.attrs.clip);
  return (
    <NodeViewWrapper
      className="rich-text-video"
      data-selected={selected || undefined}
      data-drag-handle=""
      contentEditable={false}
    >
      {Preview ? (
        <Preview id={id} title={title} clip={clip} />
      ) : (
        <div className="rich-text-video-empty">
          <Film aria-hidden className="size-4" />
          {title || "Video"}
        </div>
      )}
      {selected && editor.isEditable && (
        // biome-ignore lint/a11y/useSemanticElements: a group of the video's settings, not a form
        <div className="rich-text-video-bar" role="group" aria-label="Video">
          <input
            type="text"
            aria-label="Video title"
            placeholder="Title, shown under it"
            value={title}
            maxLength={200}
            onChange={(event) =>
              updateAttributes({ title: tidyTitle(event.target.value) })
            }
          />
          <label>
            <input
              type="checkbox"
              checked={clip}
              onChange={(event) =>
                updateAttributes({ clip: event.target.checked })
              }
            />
            Muted loop
          </label>
          <button
            type="button"
            aria-label="Remove the video"
            title="Remove the video"
            onClick={() => deleteNode()}
          >
            <Trash2 aria-hidden className="size-3.5" />
          </button>
        </div>
      )}
    </NodeViewWrapper>
  );
}

const directive = /^::video\{[^\n]*\}[ \t]*(?:\n+|$)/;

export const Video = Node.create({
  name: "video",
  group: "block",
  atom: true,
  draggable: true,
  selectable: true,
  addAttributes() {
    return {
      id: { default: "" },
      title: { default: "" },
      clip: { default: false },
    };
  },
  addStorage(): VideoStorage {
    return { Preview: null };
  },
  parseHTML() {
    return [
      {
        tag: "figure[data-video]",
        getAttrs: (element) => ({
          id: (element as HTMLElement).dataset.video ?? "",
          title: (element as HTMLElement).dataset.title ?? "",
          clip: (element as HTMLElement).dataset.clip === "true",
        }),
      },
    ];
  },
  renderHTML({ node }) {
    return [
      "figure",
      {
        "data-video": node.attrs.id,
        "data-title": node.attrs.title,
        "data-clip": String(Boolean(node.attrs.clip)),
      },
    ];
  },
  markdownTokenizer: {
    name: "video",
    level: "block",
    start: (src: string) => src.search(/^::video\{/m),
    tokenize: (src: string) => {
      const match = directive.exec(src);
      if (!match) return undefined;
      const parsed = parseDocVideo(match[0].trim());
      if (!parsed || !("video" in parsed) || !parsed.video.id) return undefined;
      return {
        type: "video",
        raw: match[0],
        id: parsed.video.id,
        title: parsed.video.title ?? "",
        clip: parsed.video.clip,
      };
    },
  },
  parseMarkdown: (token, helpers) =>
    helpers.createNode("video", {
      id: token.id,
      title: token.title ?? "",
      clip: Boolean(token.clip),
    }),
  renderMarkdown: (node) =>
    node.attrs?.id
      ? formatDocVideo({
          id: String(node.attrs.id),
          title: String(node.attrs.title ?? "").trim() || undefined,
          clip: Boolean(node.attrs.clip),
        })
      : "",
  addNodeView() {
    return ReactNodeViewRenderer(VideoView);
  },
});
