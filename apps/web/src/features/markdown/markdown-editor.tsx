/*
 * The admin's Markdown fields (PRD 97): the rich text editor with the app's
 * media library and link search plugged in. Screens use this; the editor in
 * `components/rich-text` knows nothing of either.
 */
import { useQueryClient } from "@tanstack/react-query";
import { Film } from "lucide-react";
import { useMemo } from "react";
import {
  type ImagePickerProps,
  RichTextEditor,
  type RichTextProps,
  type RichTextProviders,
  type RichTextVideo,
  type VideoPickerProps,
} from "../../components/rich-text";
import { DocVideo } from "../docs/doc-video";
import { CardPicker } from "../email/card-picker";
import { EditorMedia } from "../media/editor-media";
import { MediaPicker } from "../media/picker";
import { refreshMedia } from "../media/queries";
import { uploadMedia } from "../media/upload";
import { useLibraryVideo } from "../site/kit/video";
import { checkSiteLink, defaultLinkSources, searchLinkSources } from "./links";
// The writing area shows text in the site's own type styles.
import "../site/kit/site.css";
import "../answers/answers.css";

/** Images go in folderless, as the media library's own uploads do. */
function ImagePicker({ open, onOpenChange, onPick }: ImagePickerProps) {
  return (
    <MediaPicker
      open={open}
      onOpenChange={onOpenChange}
      kind="image"
      onPick={(asset) => onPick({ src: asset.url, alt: asset.alt })}
    />
  );
}

/** A library video, named by its id, titled with the library's description. */
function VideoPicker({ open, onOpenChange, onPick }: VideoPickerProps) {
  return (
    <MediaPicker
      open={open}
      onOpenChange={onOpenChange}
      kind="video"
      onPick={(asset) =>
        onPick({ id: asset.id, title: asset.alt, clip: false })
      }
    />
  );
}

/**
 * A video in the editor as the page plays it: its poster, captions and
 * controls, from the library's manifest (fetched for the ids it shows).
 */
function VideoPreview(video: RichTextVideo) {
  return (
    <EditorMedia>
      <LibraryVideoPreview {...video} />
    </EditorMedia>
  );
}

function LibraryVideoPreview({ id, title, clip }: RichTextVideo) {
  const { entry } = useLibraryVideo(id);
  // Until the library answers: the line's title, where the video will be.
  if (!entry?.video)
    return (
      <div className="rich-text-video-empty">
        <Film aria-hidden className="size-4" />
        {title || "Video"}
      </div>
    );
  return <DocVideo id={id} title={title} clip={clip} measured={false} />;
}

/**
 * The media library and the site's pages, for the editor's link box, image
 * and video pickers and pasted images.
 */
export function useMarkdownProviders(self?: string) {
  const queryClient = useQueryClient();
  return useMemo<RichTextProviders>(
    () => ({
      // The site's pages, the glossary's terms, then the site's search.
      searchLinks: searchLinkSources(defaultLinkSources, self),
      checkLink: (href) => checkSiteLink(href),
      ImagePicker,
      uploadImage: async (file, { onProgress, signal }) => {
        const asset = await uploadMedia(file, { onProgress, signal });
        void refreshMedia(queryClient);
        return { src: asset.url, alt: asset.alt };
      },
      VideoPicker,
      VideoPreview,
      // Only fields with `emailBlocks` offer it.
      CardPicker,
    }),
    [self, queryClient],
  );
}

export type MarkdownEditorProps = Omit<RichTextProps, "providers"> & {
  /**
   * The address of what's being edited (`/answers/how-much`, `/pricing`):
   * the link box never offers it, in any language.
   */
  self?: string;
};

/** A Markdown field: written as it will look, stored as Markdown. */
export function MarkdownEditor({ self, ...props }: MarkdownEditorProps) {
  const providers = useMarkdownProviders(self);
  return <RichTextEditor {...props} providers={providers} />;
}

/** A field's footer hint: its sections by name, or `empty` until it has one. */
export function outlineHint(
  outline: readonly { text: string }[],
  empty: string,
) {
  if (!outline.length) return empty;
  const sections = outline.length === 1 ? "section" : "sections";
  return `${outline.length} ${sections}: ${outline.map((item) => item.text).join(" · ")}`;
}
