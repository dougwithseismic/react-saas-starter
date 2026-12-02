/*
 * The canvas's editors (PRD 97 part B), loaded by the page editor's screens
 * (`CanvasEditorsProvider`) and never by a published page: a Text block's
 * inline formatting and an Article's body, each with the media library and
 * the site's pages plugged in, as the panel's Markdown fields have them.
 */
import { pageLimits } from "@repo/contracts";
import RichTextEditorChunk from "../../components/rich-text/editor";
import {
  InlineTextEditor,
  type InlineTextEditorProps,
} from "../../components/rich-text/inline";
import type {
  CanvasArticleProps,
  CanvasEditors,
} from "../site/kit/canvas-text";
import { useEditedPagePath } from "../site/kit/fields";
import { useMarkdownProviders } from "./markdown-editor";

function InlineText(props: Omit<InlineTextEditorProps, "providers">) {
  const providers = useMarkdownProviders();
  return <InlineTextEditor {...props} providers={providers} />;
}

/** An Article's body on the canvas, the same field as in the panel. */
function Article({
  id,
  value,
  onChange,
  onDone,
  focusAt,
  self,
}: CanvasArticleProps) {
  const page = useEditedPagePath();
  const providers = useMarkdownProviders(self ?? page);
  return (
    <RichTextEditorChunk
      id={id}
      variant="canvas"
      // Its own kind: the panel's Markdown switch doesn't open it as Markdown.
      kind="article-canvas"
      outline="article"
      label="Article"
      value={value}
      limit={pageLimits.markdown}
      commitDelay={250}
      video
      checks
      focusAt={focusAt}
      onChange={onChange}
      onDone={onDone}
      providers={providers}
    />
  );
}

export const canvasEditors: CanvasEditors = { InlineText, Article };
