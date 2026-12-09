/*
 * Email blocks (PRD 145, part B), for fields that write a newsletter post
 * or an automation email: a button in the brand, a card for a post or a
 * product, and two columns. Each is written as the email renders it, on
 * lines of its own (`emailButtonLine`, `emailCardLine`, `:::columns`), so
 * the server, the site and the editor read the same Markdown.
 */
import {
  blockLabel,
  type EmailCardKind,
  emailBlockAt,
  emailBlockLimits,
  emailButtonHref,
  emailButtonLine,
  emailCardLine,
  emailColumnsAt,
} from "@repo/contracts";
import { type Editor, type JSONContent, Node } from "@tiptap/core";
import {
  NodeViewWrapper,
  type ReactNodeViewProps,
  ReactNodeViewRenderer,
} from "@tiptap/react";
import { Newspaper, RefreshCw, ShoppingBag, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import type { RichTextCard } from "./index";

type CardStorage = { change: ((at: number) => void) | null };

/** What the screen does when a card's Change is pressed (set once it's made). */
export function setCardChanger(
  editor: Editor,
  change: ((at: number) => void) | null,
) {
  const storage = (editor.storage as unknown as Record<string, CardStorage>)
    .emailCard;
  if (storage) storage.change = change;
}

/**
 * Where a block goes: in place of the empty paragraph the cursor is in, or
 * after the block it's in, at the top level or in a column (`columns`: at
 * the top level only, as columns never hold columns).
 */
function insertBlock(editor: Editor, content: JSONContent, columns = false) {
  const { $from } = editor.state.selection;
  let depth = 0;
  for (let at = $from.depth; at > 0; at -= 1) {
    const parent = $from.node(at - 1).type.name;
    if (parent === "doc" || (!columns && parent === "emailColumn")) {
      depth = at;
      break;
    }
  }
  const chain = editor.chain().focus();
  if (!depth) return chain.insertContent(content).run();
  const block = $from.node(depth);
  return (
    block.type.name === "paragraph" && !block.content.size
      ? chain.insertContentAt(
          { from: $from.before(depth), to: $from.after(depth) },
          content,
        )
      : chain.insertContentAt($from.after(depth), content)
  ).run();
}

export const insertEmailButton = (editor: Editor) =>
  insertBlock(editor, {
    type: "emailButton",
    attrs: { label: "Read more", href: "" },
  });

export const insertEmailCard = (editor: Editor, card: RichTextCard) =>
  insertBlock(editor, {
    type: "emailCard",
    attrs: { ...card, label: blockLabel(card.label) },
  });

/** A card in place of the one at `at`, keeping its place. */
export function replaceEmailCard(
  editor: Editor,
  at: number,
  card: RichTextCard,
) {
  const node = editor.state.doc.nodeAt(at);
  if (node?.type.name !== "emailCard") return false;
  editor.view.dispatch(
    editor.state.tr.setNodeMarkup(at, undefined, {
      ...card,
      label: blockLabel(card.label),
    }),
  );
  return true;
}

const column = (): JSONContent => ({
  type: "emailColumn",
  content: [{ type: "paragraph" }],
});

export const insertEmailColumns = (editor: Editor) =>
  insertBlock(
    editor,
    { type: "emailColumns", content: [column(), column()] },
    true,
  );

/* A button ------------------------------------------------------------ */

function ButtonView({
  node,
  editor,
  selected,
  updateAttributes,
  deleteNode,
}: ReactNodeViewProps) {
  const label = String(node.attrs.label ?? "");
  const href = String(node.attrs.href ?? "");
  const [typed, setTyped] = useState(href);
  // An undo or a paste changes the link under the box: the box follows.
  useEffect(() => {
    setTyped((current) =>
      (emailButtonHref(current) ?? "") === href ? current : href,
    );
  }, [href]);
  const problem =
    typed.trim() && !emailButtonHref(typed)
      ? "Use a page on this site (/pricing) or an https:// address"
      : !typed.trim()
        ? "Add where it goes"
        : null;
  return (
    <NodeViewWrapper
      className="rich-text-email-block rich-text-email-button"
      data-selected={selected || undefined}
      data-drag-handle=""
      contentEditable={false}
    >
      <span className="rich-text-email-button-face">{label || "Button"}</span>
      {!href && <span className="rich-text-email-note">No link yet</span>}
      {selected && editor.isEditable && (
        // biome-ignore lint/a11y/useSemanticElements: a group of the button's settings, not a form
        <div className="rich-text-video-bar" role="group" aria-label="Button">
          <input
            type="text"
            aria-label="Button words"
            placeholder="Its words"
            value={label}
            maxLength={emailBlockLimits.label}
            onChange={(event) =>
              // Trimmed when it's written, so a space can be typed.
              updateAttributes({
                label: event.target.value
                  .replace(/[\r\n[\]]+/g, "")
                  .slice(0, emailBlockLimits.label),
              })
            }
          />
          <input
            type="text"
            aria-label="Button link"
            placeholder="/pricing or https://…"
            value={typed}
            maxLength={emailBlockLimits.href}
            aria-invalid={!!typed.trim() && !emailButtonHref(typed)}
            onChange={(event) => {
              setTyped(event.target.value);
              const next = emailButtonHref(event.target.value);
              updateAttributes({ href: next ?? "" });
            }}
          />
          {problem && <span className="rich-text-email-note">{problem}</span>}
          <button
            type="button"
            aria-label="Remove the button"
            title="Remove the button"
            onClick={() => deleteNode()}
          >
            <Trash2 aria-hidden className="size-3.5" />
          </button>
        </div>
      )}
    </NodeViewWrapper>
  );
}

export const EmailButton = Node.create({
  name: "emailButton",
  group: "block",
  atom: true,
  draggable: true,
  selectable: true,
  addAttributes() {
    return { label: { default: "" }, href: { default: "" } };
  },
  parseHTML() {
    return [
      {
        tag: "a[data-email-button]",
        getAttrs: (element) => ({
          label: (element as HTMLElement).textContent ?? "",
          href: (element as HTMLElement).getAttribute("href") ?? "",
        }),
      },
    ];
  },
  renderHTML({ node }) {
    return [
      "a",
      { "data-email-button": "", href: node.attrs.href },
      String(node.attrs.label ?? ""),
    ];
  },
  markdownTokenizer: {
    name: "emailButton",
    level: "block",
    start: (src: string) => src.search(/^::button\[/m),
    tokenize: (src: string) => {
      const found = emailBlockAt(src);
      if (found?.block.type !== "button") return undefined;
      return {
        type: "emailButton",
        raw: found.raw,
        label: found.block.label,
        href: found.block.href,
      };
    },
  },
  parseMarkdown: (token, helpers) =>
    helpers.createNode("emailButton", {
      label: token.label ?? "",
      href: token.href ?? "",
    }),
  renderMarkdown: (node) =>
    emailButtonLine({
      label: String(node.attrs?.label ?? "") || "Button",
      href: String(node.attrs?.href ?? ""),
    }),
  addNodeView() {
    return ReactNodeViewRenderer(ButtonView);
  },
});

/* A card -------------------------------------------------------------- */

const cardKinds: Record<EmailCardKind, string> = {
  post: "Post",
  product: "Product",
};

function CardView({
  node,
  editor,
  selected,
  getPos,
  deleteNode,
}: ReactNodeViewProps) {
  const kind = node.attrs.kind as EmailCardKind;
  const Icon = kind === "product" ? ShoppingBag : Newspaper;
  const change = (editor.storage as unknown as Record<string, CardStorage>)
    .emailCard?.change;
  return (
    <NodeViewWrapper
      className="rich-text-email-block rich-text-email-card"
      data-selected={selected || undefined}
      data-drag-handle=""
      contentEditable={false}
    >
      <Icon aria-hidden className="size-4 shrink-0" />
      <span className="min-w-0">
        <span className="rich-text-email-card-title">
          {String(node.attrs.label || node.attrs.ref)}
        </span>
        <span className="rich-text-email-note">
          {cardKinds[kind] ?? "Card"} card: its picture, name and{" "}
          {kind === "product" ? "price" : "summary"} come in when it's sent
        </span>
      </span>
      {selected && editor.isEditable && (
        // biome-ignore lint/a11y/useSemanticElements: a group of the card's settings, not a form
        <div className="rich-text-video-bar" role="group" aria-label="Card">
          {change && (
            <button
              type="button"
              aria-label="Change the card"
              title="Change the card"
              onClick={() => {
                const at = getPos();
                if (typeof at === "number") change(at);
              }}
            >
              <RefreshCw aria-hidden className="size-3.5" />
            </button>
          )}
          <button
            type="button"
            aria-label="Remove the card"
            title="Remove the card"
            onClick={() => deleteNode()}
          >
            <Trash2 aria-hidden className="size-3.5" />
          </button>
        </div>
      )}
    </NodeViewWrapper>
  );
}

export const EmailCard = Node.create({
  name: "emailCard",
  group: "block",
  atom: true,
  draggable: true,
  selectable: true,
  addAttributes() {
    return {
      kind: { default: "post" },
      ref: { default: "" },
      label: { default: "" },
    };
  },
  addStorage(): CardStorage {
    return { change: null };
  },
  parseHTML() {
    return [
      {
        tag: "div[data-email-card]",
        getAttrs: (element) => ({
          kind:
            (element as HTMLElement).dataset.emailCard === "product"
              ? "product"
              : "post",
          ref: (element as HTMLElement).dataset.ref ?? "",
          label: (element as HTMLElement).textContent ?? "",
        }),
      },
    ];
  },
  renderHTML({ node }) {
    return [
      "div",
      { "data-email-card": node.attrs.kind, "data-ref": node.attrs.ref },
      String(node.attrs.label ?? ""),
    ];
  },
  markdownTokenizer: {
    name: "emailCard",
    level: "block",
    start: (src: string) => src.search(/^::card\[/m),
    tokenize: (src: string) => {
      const found = emailBlockAt(src);
      if (found?.block.type !== "card") return undefined;
      return {
        type: "emailCard",
        raw: found.raw,
        kind: found.block.kind,
        ref: found.block.ref,
        label: found.block.label,
      };
    },
  },
  parseMarkdown: (token, helpers) =>
    helpers.createNode("emailCard", {
      kind: token.kind,
      ref: token.ref,
      label: token.label ?? "",
    }),
  renderMarkdown: (node) =>
    node.attrs?.ref
      ? emailCardLine({
          kind: node.attrs.kind === "product" ? "product" : "post",
          ref: String(node.attrs.ref),
          label: String(node.attrs.label ?? ""),
        })
      : "",
  addNodeView() {
    return ReactNodeViewRenderer(CardView);
  },
});

/* Two columns --------------------------------------------------------- */

export const EmailColumn = Node.create({
  name: "emailColumn",
  content: "block+",
  isolating: true,
  defining: true,
  parseHTML() {
    return [{ tag: "div[data-email-column]" }];
  },
  renderHTML() {
    return ["div", { "data-email-column": "" }, 0];
  },
  renderMarkdown: (node, helpers) =>
    node.content?.length ? helpers.renderChildren(node.content, "\n\n") : "",
});

export const EmailColumns = Node.create({
  name: "emailColumns",
  group: "block",
  content: "emailColumn emailColumn",
  isolating: true,
  draggable: true,
  parseHTML() {
    return [{ tag: "div[data-email-columns]" }];
  },
  renderHTML() {
    return [
      "div",
      { "data-email-columns": "", class: "rich-text-email-columns" },
      0,
    ];
  },
  markdownTokenizer: {
    name: "emailColumns",
    level: "block",
    start: (src: string) => src.search(/^:::columns[ \t]*$/m),
    tokenize: (src, _tokens, lexer) => {
      const found = emailColumnsAt(src);
      if (!found) return undefined;
      return {
        type: "emailColumns",
        raw: found.raw,
        left: lexer.blockTokens(found.left),
        right: lexer.blockTokens(found.right),
      };
    },
  },
  parseMarkdown: (token, helpers) => {
    const side = (tokens: unknown) => {
      const content = helpers.parseChildren(
        (tokens ?? []) as Parameters<typeof helpers.parseChildren>[0],
      );
      return helpers.createNode(
        "emailColumn",
        {},
        content.length ? content : [helpers.createNode("paragraph")],
      );
    };
    return helpers.createNode("emailColumns", {}, [
      side(token.left),
      side(token.right),
    ]);
  },
  renderMarkdown: (node, helpers) => {
    const [left, right] = node.content ?? [];
    const side = (each: JSONContent | undefined) =>
      each ? helpers.renderChildren(each).trim() : "";
    return [":::columns", side(left), "+++", side(right), ":::"]
      .filter((part, index) => part || index % 2 === 0)
      .join("\n\n");
  },
});

/** Every email block's extension, for a dialect with `emailBlocks`. */
export const emailBlockExtensions = [
  EmailButton,
  EmailCard,
  EmailColumns,
  EmailColumn,
];
