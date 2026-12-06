/*
 * A doc's ::video lines (PRD 89), played the way the Video block plays a
 * library video (kit/video.tsx): its poster first, nothing loaded until
 * it's near the screen, captions, and clips that play while they're on
 * screen. The server has already resolved each line to a library id and
 * left out any that don't resolve, and sent the videos' manifest entries
 * with the doc (`media`); a line it put on a block of its own becomes a
 * figure with the title under it.
 *
 * On a live page a line that isn't a clip plays through the site's own
 * controls and is measured, as a Video block's library video is (PRD 132,
 * video/measured.tsx), with the Stats switch for an admin. In an editor
 * (`docVideoPreview`) it plays with the browser's controls, unmeasured.
 */
import { isDocVideoLine, parseDocVideo, videoKeyOf } from "@repo/contracts";
import { type CSSProperties, useRef, useState } from "react";
import type { Components } from "react-markdown";
import type { MarkdownExtension } from "../answers/markdown";
import { LibraryVideo, useLibraryVideo, videoShape } from "../site/kit/video";
import { PlayerChrome } from "../video/chrome";
import { useMeasuredVideo } from "../video/measured";

type MdNode = {
  type: string;
  children?: MdNode[];
  position?: { start: { offset?: number }; end: { offset?: number } };
  data?: Record<string, unknown>;
};

const tag = "doc-video";

/**
 * Paragraphs that are a ::video line, read from the source text (a title's
 * own * or _ would otherwise have been parsed as emphasis).
 */
function remarkDocVideos() {
  return (tree: MdNode, file: { value?: unknown }) => {
    const source = String(file.value ?? "");
    tree.children = (tree.children ?? []).flatMap((node) => {
      const start = node.position?.start.offset;
      const end = node.position?.end.offset;
      if (node.type !== "paragraph" || start === undefined || end === undefined)
        return [node];
      const text = source.slice(start, end).trim();
      if (!isDocVideoLine(text)) return [node];
      const parsed = parseDocVideo(text);
      if (!parsed || !("video" in parsed) || !parsed.video.id) return [];
      const { id, title = "", clip } = parsed.video;
      return [
        {
          type: "paragraph",
          children: [],
          data: { hName: tag, hProperties: { videoId: id, title, clip } },
        },
      ];
    });
  };
}

export function DocVideo({
  id,
  title,
  clip,
  measured = true,
}: {
  id: string;
  title: string;
  clip: boolean;
  /** On a live page; an editor's preview isn't. */
  measured?: boolean;
}) {
  const { entry, poster } = useLibraryVideo(id);
  const [file, setFile] = useState<{
    element: HTMLVideoElement;
    start: () => void;
  } | null>(null);
  const box = useRef<HTMLDivElement | null>(null);
  const measure = measured && !clip;
  const key = videoKeyOf({ provider: "media", id });
  const named = title || entry?.alt || "";
  const media = file?.element ?? null;
  const { statsSwitch, insights } = useMeasuredVideo({
    video: key,
    title: named,
    media,
    box,
    measured: measure,
  });
  if (!entry?.video) return null;
  return (
    <>
      <figure className="doc-video">
        <div
          ref={box}
          className="lp-embed lp-video"
          data-provider="library"
          style={{ "--embed-ratio": videoShape(poster) } as CSSProperties}
        >
          <LibraryVideo
            id={id}
            title={title}
            clip={clip}
            sizes="(max-width: 810px) 100vw, 720px"
            onPlayer={measure ? setFile : undefined}
            chrome={measure}
          />
          {measure && key && (
            <PlayerChrome
              media={media}
              box={box}
              video={key}
              title={named || "Video"}
            />
          )}
          {statsSwitch}
        </div>
        {title && <figcaption>{title}</figcaption>}
      </figure>
      {insights}
    </>
  );
}

function docVideoElement(measured: boolean) {
  return function DocVideoElement({
    node,
  }: {
    node?: { properties?: Record<string, unknown> };
  }) {
    const properties = node?.properties ?? {};
    const id = typeof properties.videoId === "string" ? properties.videoId : "";
    if (!id) return null;
    return (
      <DocVideo
        id={id}
        title={typeof properties.title === "string" ? properties.title : ""}
        clip={properties.clip === true}
        measured={measured}
      />
    );
  };
}

/** For AnswerMarkdown's `extend` on a live page: measured. */
export const docVideoMarkdown: MarkdownExtension = {
  remarkPlugins: [remarkDocVideos],
  // A tag of its own, which react-markdown's types don't list.
  components: { [tag]: docVideoElement(true) } as Components,
};

/** The same in an editor: the browser's controls, nothing measured. */
export const docVideoPreview: MarkdownExtension = {
  remarkPlugins: [remarkDocVideos],
  components: { [tag]: docVideoElement(false) } as Components,
};
