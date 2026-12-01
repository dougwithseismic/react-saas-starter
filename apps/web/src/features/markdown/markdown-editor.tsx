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

export type MarkdownEditorProps = Omit<RichTextProps, "providers"> & {
  /**
   * The address of what's being edited (`/answers/how-much`, `/pricing`):
   * the link box never offers it, in any language.
   */
  self?: string;
};

/** A Markdown field: written as it will look, stored as Markdown. */
export function MarkdownEditor({ self, ...props }: MarkdownEditorProps) {
  const queryClient = useQueryClient();
  const providers = useMemo<RichTextProviders>(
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
    }),
    [self, queryClient],
  );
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
