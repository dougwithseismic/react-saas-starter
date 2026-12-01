/*
 * The admin's Markdown fields (PRD 97): the rich text editor with the app's
 * media library and link search plugged in. Screens use this; the editor in
 * `components/rich-text` knows nothing of either.
 */
import { useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";
import {
  type ImagePickerProps,
  RichTextEditor,
  type RichTextProps,
  type RichTextProviders,
} from "../../components/rich-text";
import { MediaPicker } from "../media/picker";
import { refreshMedia } from "../media/queries";
import { uploadMedia } from "../media/upload";
import {
  checkSiteLink,
  defaultLinkSources,
  type LinkSource,
  searchLinkSources,
} from "./links";
// The writing area shows text in the site's own type styles.
import "../site/kit/site.css";
import "../answers/answers.css";

export { preloadRichText } from "../../components/rich-text";
export type { LinkSource } from "./links";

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

export type MarkdownEditorProps = Omit<RichTextProps, "providers"> & {
  /**
   * Where the link box looks, in order. The site's pages and its search
   * unless given; the glossary adds its terms here.
   */
  linkSources?: readonly LinkSource[];
  /**
   * The address of what's being edited (`/answers/how-much`, `/pricing`):
   * the link box never offers it, in any language.
   */
  self?: string;
};

/** A Markdown field: written as it will look, stored as Markdown. */
export function MarkdownEditor({
  linkSources = defaultLinkSources,
  self,
  ...props
}: MarkdownEditorProps) {
  const queryClient = useQueryClient();
  const providers = useMemo<RichTextProviders>(
    () => ({
      searchLinks: searchLinkSources(linkSources, self),
      checkLink: (href) => checkSiteLink(href),
      ImagePicker,
      uploadImage: async (file, { onProgress, signal }) => {
        const asset = await uploadMedia(file, { onProgress, signal });
        void refreshMedia(queryClient);
        return { src: asset.url, alt: asset.alt };
      },
    }),
    [linkSources, self, queryClient],
  );
  return <RichTextEditor {...props} providers={providers} />;
}
