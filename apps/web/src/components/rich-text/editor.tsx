/*
 * The rich text editor (PRD 97), the lazy chunk behind `RichTextEditor`.
 * It opens Markdown visually when it can show it exactly and as Markdown
 * when it can't, saying why; it passes Markdown on only after an edit, a
 * beat after each pause and whenever it loses focus, on ⌘S or closes, so
 * opening a field never changes it.
 */
import {
  type HeadingLevel,
  isMarkdownImageSrc,
  markdownLinkProblem,
  markdownOutlines,
  shortMarkdownCap,
  shortMarkdownText,
} from "@repo/contracts";
import { cn, Textarea, TooltipProvider } from "@repo/ui";
import {
  type Editor,
  type EditorOptions,
  Extension,
  type JSONContent,
} from "@tiptap/core";
import { Placeholder } from "@tiptap/extensions";
import type { Node as ProseNode } from "@tiptap/pm/model";
import { Plugin, PluginKey, Selection } from "@tiptap/pm/state";
import { EditorContent, useEditor } from "@tiptap/react";
import { AlertTriangle, Check, FileCode2 } from "lucide-react";
import {
  type KeyboardEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import { useUiStore } from "../../stores/ui-store";
import { docPosition, markdownOffset } from "./caret";
import { WritingChecks } from "./checks-view";
import { blockActions, editorDom, keepCanvasKey } from "./commands";
import { dialectFor, openMarkdown } from "./dialect";
import {
  insertEmailCard,
  replaceEmailCard,
  setCardChanger,
} from "./email-blocks";
import {
  ImageMenu,
  placeImage,
  uploadImages,
  uploadMeta,
  useUploading,
  withImageView,
} from "./image";
import type { RichTextProps } from "./index";
import { insertLink, LinkPopover, type LinkState, linkRangeAt } from "./link";
import {
  cleanPastedHtml,
  isStyledPlainText,
  looksLikeMarkdown,
  pastedSlice,
} from "./paste";
import { SelectAllKey } from "./select-all";
import { slashCommands } from "./slash";
import { SelectionMenu, Toolbar } from "./toolbar";
import { insertVideo, setVideoPreview } from "./video";
import "./rich-text.css";

const resetMeta = "richTextReset";

/** Characters the Markdown may write with a backslash before them. */
const escapable = /[\\`*_[\]~<>&#|=+\-.)]/g;

/** Text's length as Markdown at most: each escapable character twice. */
const escapedLength = (text: string) =>
  text.length + (text.match(escapable)?.length ?? 0);

/** The most Markdown a node of its own writes, besides its content's. */
function ownSize(node: ProseNode, parent: ProseNode) {
  if (node.isText) {
    let size = escapedLength(node.text ?? "");
    for (const mark of node.marks)
      size +=
        mark.type.name === "link"
          ? String(mark.attrs.href ?? "").length + 8
          : 4;
    return size;
  }
  if (node.type.name === "image")
    return (
      String(node.attrs.src ?? "").length +
      escapedLength(String(node.attrs.alt ?? "")) +
      8
    );
  return node.isBlock ? 6 + (parent.type.name === "listItem" ? 4 : 0) : 3;
}

/**
 * Each node's content's estimate. Nodes never change, and an edit keeps the
 * ones it didn't touch, so only the edited branch is counted again.
 */
const contentSizes = new WeakMap<ProseNode, number>();

/** A cheap upper bound on the Markdown a document makes, for the limit. */
function estimate(node: ProseNode): number {
  const known = contentSizes.get(node);
  if (known !== undefined) return known;
  let size = 0;
  node.forEach((child) => {
    size += ownSize(child, node) + estimate(child);
  });
  contentSizes.set(node, size);
  return size;
}

/** A field's length for its limit: its Markdown's. */
const markdownLength = (markdown: string) => markdown.length;
/**
 * A short field's (the compact editor's): its words, as the server counts
 * them, so plain text near its limit still fits once it's Markdown.
 */
const wordsLength = (markdown: string) => shortMarkdownText(markdown).length;

/** The writing area's attributes: its id only while it shows. */
const contentAttributes = (
  id: string | undefined,
  label: string | undefined,
  lang: string | undefined,
  describedBy?: string,
) => ({
  ...(id ? { id } : {}),
  ...(label ? { "aria-label": label } : {}),
  ...(lang ? { lang } : {}),
  ...(describedBy ? { "aria-describedby": describedBy } : {}),
  role: "textbox",
  "aria-multiline": "true",
  spellcheck: "true",
  class: "rich-text-content answer-body",
  "data-testid": "rich-text-content",
});

const noLevels: readonly HeadingLevel[] = [];

/**
 * A pasted document kept to the field: headings to its levels, and only the
 * links and images it could save (as pasted HTML is kept).
 */
function tidyPasted(json: JSONContent, levels: readonly number[]): JSONContent {
  const top = levels[0] ?? 2;
  const bottom = levels.at(-1) ?? 3;
  const content = (json.content ?? [])
    .filter(
      (node) =>
        node.type !== "image" || isMarkdownImageSrc(String(node.attrs?.src)),
    )
    .map((node) => tidyPasted(node, levels));
  const next: JSONContent = {
    ...json,
    content: json.content ? content : undefined,
  };
  if (json.marks)
    next.marks = json.marks.filter(
      (mark) =>
        mark.type !== "link" ||
        markdownLinkProblem(String(mark.attrs?.href ?? "")) === null,
    );
  if (json.type === "heading") {
    const level = Number(json.attrs?.level ?? top);
    next.attrs = {
      ...json.attrs,
      level: Math.min(Math.max(level, top), bottom),
    };
  }
  return next;
}

export default function RichTextEditorChunk({
  id,
  value,
  onChange,
  kind,
  outline = "standard",
  limit,
  readOnly,
  placeholder = "Write, or type / for headings, lists, tables and images",
  label,
  lang,
  commitDelay = 250,
  minHeight = 240,
  hint,
  note,
  providers,
  className,
  variant = "field",
  video = false,
  emailBlocks = false,
  checks = false,
  focusAt,
  onDone,
  insertRef,
}: RichTextProps) {
  const code = variant === "comment";
  const compact = variant === "compact" || code;
  const canvas = variant === "canvas";
  const levels = compact ? noLevels : markdownOutlines[outline];
  const dialect = dialectFor(levels, { video, compact, code, emailBlocks });
  // What the limit counts, and how long the Markdown itself can be: a
  // short field counts its words, a comment its Markdown.
  const measure = compact && !code ? wordsLength : markdownLength;
  const cap = compact && !code ? shortMarkdownCap(limit) : limit;
  const prefersMarkdown = useUiStore((state) =>
    state.markdownKinds.includes(kind),
  );
  const setMarkdownKind = useUiStore((state) => state.setMarkdownKind);

  // How it opened, worked out once: visual when the editor can show it exactly.
  const [opening] = useState(() => openMarkdown(value, dialect));
  const [mode, setModeState] = useState<"visual" | "markdown">(
    opening.mode === "markdown" || prefersMarkdown ? "markdown" : "visual",
  );
  const [reason, setReason] = useState<string | null>(
    opening.mode === "markdown"
      ? `Opened as Markdown. ${opening.reason}`
      : null,
  );
  const [source, setSourceState] = useState(value);
  const [length, setLength] = useState(() => measure(value));
  const [message, setMessage] = useState<string | null>(null);
  const [link, setLink] = useState<LinkState>(null);
  const [picking, setPicking] = useState<"insert" | "replace" | null>(null);
  const [pickingVideo, setPickingVideo] = useState(false);
  /** A card being chosen: a new one, or in place of the one at `at`. */
  const [pickingCard, setPickingCard] = useState<{ at: number | null } | null>(
    null,
  );

  const modeRef = useRef(mode);
  const sourceRef = useRef(source);
  /** What the screen has: the last Markdown passed on or given. */
  const last = useRef(value);
  /** The document as it opened, and its Markdown, to give back untouched. */
  const base = useRef<{ doc: ProseNode | null; markdown: string }>({
    doc: null,
    markdown: value,
  });
  const dirty = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const messageTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const live = useRef({
    onChange,
    providers,
    limit,
    cap,
    measure,
    commitDelay,
    onDone,
  });
  live.current = {
    onChange,
    providers,
    limit,
    cap,
    measure,
    commitDelay,
    onDone,
  };
  /** Bumped after each pause, for the writing checks. */
  const [paused, setPaused] = useState(0);

  const setMode = useCallback((next: "visual" | "markdown") => {
    modeRef.current = next;
    setModeState(next);
  }, []);
  const setSource = useCallback((next: string) => {
    sourceRef.current = next;
    setSourceState(next);
  }, []);
  const say = useCallback((text: string) => {
    setMessage(text);
    clearTimeout(messageTimer.current);
    messageTimer.current = setTimeout(() => setMessage(null), 6000);
  }, []);

  const actions = useMemo(
    () =>
      blockActions(levels, { video, compact, code, emailBlocks }).filter(
        (action) =>
          (action.id !== "image" || providers?.ImagePicker) &&
          (action.id !== "email-card" || providers?.CardPicker),
      ),
    [
      levels,
      video,
      compact,
      code,
      emailBlocks,
      providers?.ImagePicker,
      providers?.CardPicker,
    ],
  );
  const actionsRef = useRef(actions);
  actionsRef.current = actions;
  const openLinkRef = useRef<(mode: "view" | "edit") => void>(() => undefined);
  const pickImageRef = useRef<() => void>(() => undefined);
  const pickVideoRef = useRef<() => void>(() => undefined);
  const pickCardRef = useRef<() => void>(() => undefined);
  const flushRef = useRef<() => void>(() => undefined);

  // The editor is made once; what changes is read through refs.
  // biome-ignore lint/correctness/useExhaustiveDependencies: made once
  const extensions = useMemo(
    () => [
      ...dialect.extensions.map((extension) =>
        extension.name === "image"
          ? withImageView(extension as Parameters<typeof withImageView>[0])
          : extension,
      ),
      Placeholder.configure({
        showOnlyCurrent: true,
        includeChildren: false,
        placeholder: ({ editor: current, node }) =>
          current.isEmpty
            ? placeholder
            : node.type.name === "paragraph"
              ? "Type / to add a heading, list, table or image"
              : "",
      }),
      SelectAllKey,
      slashCommands(
        () => actionsRef.current,
        () => ({
          pickImage: () => pickImageRef.current(),
          pickVideo: () => pickVideoRef.current(),
          pickCard: () => pickCardRef.current(),
        }),
      ),
      Extension.create({
        name: "richTextKeys",
        addKeyboardShortcuts() {
          return {
            // A short field has no strikethrough.
            "Mod-Shift-x": () =>
              !compact && this.editor.commands.toggleStrike(),
            // ⌘S passes the text on first, then carries on to the page's save.
            "Mod-s": () => {
              flushSync(() => flushRef.current());
              return false;
            },
            // On the canvas: a selection lets go first, then the text is done.
            Escape: () => {
              const done = live.current.onDone;
              if (!done) return false;
              const { selection } = this.editor.state;
              if (!selection.empty) {
                this.editor.commands.setTextSelection(selection.to);
                return true;
              }
              flushSync(() => flushRef.current());
              done();
              return true;
            },
          };
        },
        addProseMirrorPlugins() {
          return [
            new Plugin({
              key: new PluginKey("richTextLimit"),
              // At the limit, nothing more goes in; taking out always works.
              filterTransaction: (tr, state) => {
                if (
                  !tr.docChanged ||
                  tr.getMeta(resetMeta) ||
                  tr.getMeta(uploadMeta)
                )
                  return true;
                const { limit: max, cap, measure } = live.current;
                // The estimate is at least the Markdown's length, and that
                // at least its words'.
                const after = estimate(tr.doc);
                if (after < max * 0.85) return true;
                if (after <= estimate(state.doc)) return true;
                const markdown = dialect.serialize(tr.doc.toJSON());
                const counted = measure(markdown);
                if (counted <= max && markdown.length <= cap) return true;
                const over =
                  counted > max ? counted - max : markdown.length - cap;
                say(
                  tr.getMeta("uiEvent") === "paste" ||
                    tr.getMeta("uiEvent") === "drop"
                    ? `That's ${over.toLocaleString("en-GB")} ${over === 1 ? "character" : "characters"} too long for this field, so nothing was pasted.`
                    : counted <= max
                      ? `This field's formatting and links are as long as it holds (${cap.toLocaleString("en-GB")} characters of Markdown).`
                      : measure === markdownLength
                        ? `This field holds ${max.toLocaleString("en-GB")} characters of Markdown, and it's full.`
                        : `This field holds ${max.toLocaleString("en-GB")} characters, and it's full.`,
                );
                return false;
              },
            }),
          ];
        },
      }),
    ],
    [],
  );

  const editorRef = useRef<Editor | null>(null);
  // The same object until one of these changes: `useEditor` applies its
  // options again whenever they differ, which moves the id to whichever box
  // is showing. The handlers read the rest through refs.
  const editorProps = useMemo(
    (): EditorOptions["editorProps"] => ({
      attributes: contentAttributes(
        mode === "visual" ? id : undefined,
        label,
        lang,
        canvas ? `${id ?? "rich-text"}-dock` : undefined,
      ),
      transformPastedHTML: (html) => cleanPastedHtml(html, levels),
      handleKeyDown: (_view, event) => {
        if (
          (event.metaKey || event.ctrlKey) &&
          !event.altKey &&
          event.key.toLowerCase() === "k"
        ) {
          // The link box, not the app's command menu.
          event.preventDefault();
          event.stopPropagation();
          openLinkRef.current("edit");
          return true;
        }
        return false;
      },
      handlePaste: (view, event): boolean => {
        const data = event.clipboardData;
        const current = editorRef.current;
        if (!data || !current) return false;
        const html = data.getData("text/html");
        const text = data.getData("text/plain");
        const files = Array.from(data.files ?? []);
        const upload = live.current.providers?.uploadImage;
        if (files.length && upload && (!html || !/<img/i.test(html)))
          return uploadImages(current, files, upload, say);
        if (current.isActive("codeBlock")) return false;
        // ⌘⇧V: plain text, as the editor pastes it by default.
        if (
          (view as unknown as { input?: { shiftKey?: boolean } }).input
            ?.shiftKey
        )
          return false;
        const url = text.trim();
        if (/^https:\/\/\S+$/i.test(url)) {
          insertLink(current, url, url);
          return true;
        }
        if (
          text &&
          (!html || isStyledPlainText(html)) &&
          looksLikeMarkdown(text)
        ) {
          const json = tidyPasted(dialect.parse(text), levels);
          const doc = view.state.schema.nodeFromJSON(json);
          const tr = view.state.tr
            .replaceSelection(pastedSlice(doc, view.state.selection.$from))
            .setMeta("uiEvent", "paste")
            .scrollIntoView();
          view.dispatch(tr);
          return true;
        }
        return false;
      },
      handleDrop: (view, event, _slice, moved): boolean => {
        const current = editorRef.current;
        const upload = live.current.providers?.uploadImage;
        const files = Array.from(event.dataTransfer?.files ?? []);
        if (moved || !current || !upload || !files.length) return false;
        const at = view.posAtCoords({
          left: event.clientX,
          top: event.clientY,
        });
        event.preventDefault();
        return uploadImages(current, files, upload, say, at?.pos);
      },
      handleClick: (_view, pos): boolean => {
        const current = editorRef.current;
        if (!current?.isEditable || !linkRangeAt(current, pos)) return false;
        // After the click has put the cursor in the link. A click on its
        // first letter's left edge leaves the cursor before it, where the
        // box would offer a new link instead of this one.
        requestAnimationFrame(() => {
          if (editorRef.current?.isActive("link")) openLinkRef.current("view");
        });
        return false;
      },
    }),
    [mode, id, label, lang, levels, dialect, say, canvas],
  );
  // What the editor opens on, worked out once.
  const [content] = useState(() =>
    opening.mode === "visual" ? opening.doc : dialect.parse(""),
  );

  const editor: Editor | null = useEditor({
    extensions,
    content,
    editable: !readOnly,
    shouldRerenderOnTransaction: false,
    editorProps,
    // Only an edit to the text counts: `setEditable` and the like emit an
    // update that changes nothing.
    onUpdate: ({ transaction }) => {
      if (!transaction.docChanged || transaction.getMeta(resetMeta)) return;
      schedule();
    },
    onBlur: () => flushRef.current(),
  });
  editorRef.current = editor;
  useEffect(() => {
    if (editor) setVideoPreview(editor, providers?.VideoPreview);
  }, [editor, providers?.VideoPreview]);
  const canPickCard = emailBlocks && !!providers?.CardPicker;
  useEffect(() => {
    if (!editor || !canPickCard) return;
    setCardChanger(editor, (at) => setPickingCard({ at }));
    return () => setCardChanger(editor, null);
  }, [editor, canPickCard]);
  // On the canvas it opens where it was double-clicked, the cursor there,
  // found a frame on: until its videos have drawn, the text is shorter than
  // the page was, and the canvas scrolls up to fit for that moment.
  // biome-ignore lint/correctness/useExhaustiveDependencies: once, on opening
  useEffect(() => {
    if (!editor || !canvas) return;
    const frame = requestAnimationFrame(() => {
      if (!editorDom(editor)) return;
      const at =
        focusAt &&
        editor.view.posAtCoords({ left: focusAt.x, top: focusAt.y })?.pos;
      if (typeof at === "number")
        editor
          .chain()
          .focus(null, { scrollIntoView: false })
          .setTextSelection(at)
          .run();
      else editor.commands.focus("start", { scrollIntoView: false });
    });
    return () => cancelAnimationFrame(frame);
  }, [editor]);
  // The document as it opened, from the first render, so the opening bytes
  // come back for an untouched text whenever it's asked for.
  if (editor && !base.current.doc) base.current.doc = editor.state.doc;

  /** The text as Markdown now: the opening bytes if it's back as it opened. */
  const currentMarkdown = useCallback(() => {
    if (modeRef.current === "markdown") return sourceRef.current;
    const current = editorRef.current;
    if (!current) return last.current;
    if (base.current.doc && current.state.doc.eq(base.current.doc))
      return base.current.markdown;
    return dialect.serialize(current.getJSON());
  }, [dialect]);

  const flush = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = undefined;
    if (!dirty.current) return;
    dirty.current = false;
    const markdown = currentMarkdown();
    setLength(live.current.measure(markdown));
    setPaused((count) => count + 1);
    if (markdown === last.current) return;
    last.current = markdown;
    live.current.onChange(markdown);
  }, [currentMarkdown]);
  flushRef.current = flush;

  function schedule() {
    dirty.current = true;
    // The first edit after a pause passes on at once, so the screen knows
    // straight away there's something unsaved (its leave-the-page check
    // reads that); the rest wait for the next pause.
    if (timer.current === undefined) flushRef.current();
    clearTimeout(timer.current);
    timer.current = setTimeout(
      () => flushRef.current(),
      live.current.commitDelay,
    );
  }

  /**
   * Puts Markdown in the visual editor without an edit or an undo step, the
   * cursor at `at` (a place in the new document), or as near where it was.
   */
  const showDoc = useCallback(
    (json: JSONContent, markdown: string, at?: (doc: ProseNode) => number) => {
      const current = editorRef.current;
      if (!current) return;
      const doc = current.schema.nodeFromJSON(json);
      const tr = current.state.tr
        .replaceWith(0, current.state.doc.content.size, doc.content)
        .setMeta("addToHistory", false)
        .setMeta(resetMeta, true);
      const place = at ? at(tr.doc) : current.state.selection.from;
      tr.setSelection(
        Selection.near(
          tr.doc.resolve(Math.max(0, Math.min(place, tr.doc.content.size))),
        ),
      );
      current.view.dispatch(tr);
      base.current = { doc: current.state.doc, markdown };
    },
    [],
  );

  // Someone else changed the text (undo on the page, a revision, an agent):
  // show theirs.
  useEffect(() => {
    if (value === last.current) return;
    clearTimeout(timer.current);
    dirty.current = false;
    last.current = value;
    setLength(live.current.measure(value));
    if (modeRef.current === "markdown") {
      setSource(value);
      return;
    }
    const next = openMarkdown(value, dialect);
    if (next.mode === "visual") showDoc(next.doc, value);
    else {
      setSource(value);
      setMode("markdown");
      setReason(`Opened as Markdown. ${next.reason}`);
    }
  }, [value, dialect, showDoc, setMode, setSource]);

  useEffect(() => {
    if (
      editor &&
      !editor.isDestroyed &&
      editor.isEditable === Boolean(readOnly)
    )
      editor.setEditable(!readOnly, false);
  }, [editor, readOnly]);

  // Whatever is pending goes to the screen when the field closes.
  useEffect(
    () => () => {
      flushRef.current();
      clearTimeout(messageTimer.current);
    },
    [],
  );

  // And when the page hides: the tab closing, the phone switching apps.
  useEffect(() => {
    const hide = () => {
      if (document.visibilityState === "hidden") flushRef.current();
    };
    document.addEventListener("visibilitychange", hide);
    return () => document.removeEventListener("visibilitychange", hide);
  }, []);

  const uploading = useUploading(editor);

  // Each way, the cursor keeps its place in the text (caret.ts).
  const toMarkdown = () => {
    // An image still uploading has no address to write yet.
    if (uploading) return;
    flush();
    const markdown = last.current;
    const current = editorRef.current;
    const offset = current
      ? markdownOffset(dialect, current.state, markdown)
      : 0;
    setSource(markdown);
    setMode("markdown");
    setReason(null);
    setMarkdownKind(kind, true);
    requestAnimationFrame(() => {
      const box = textarea.current;
      if (!box) return;
      box.setSelectionRange(offset, offset);
      box.focus();
    });
  };
  const toVisual = () => {
    flush();
    const markdown = sourceRef.current;
    const next = openMarkdown(markdown, dialect);
    if (next.mode === "markdown") {
      setReason(`It can't be shown formatted yet. ${next.reason}`);
      return;
    }
    const offset = textarea.current?.selectionStart ?? 0;
    showDoc(next.doc, markdown, (doc) =>
      docPosition(dialect, markdown, offset, doc),
    );
    setMode("visual");
    setReason(null);
    setMarkdownKind(kind, false);
    requestAnimationFrame(() =>
      editorRef.current?.commands.focus(null, { scrollIntoView: true }),
    );
  };

  openLinkRef.current = (linkMode) => {
    if (!editorRef.current?.isEditable) return;
    setLink({ mode: linkMode, key: Date.now() });
  };
  pickImageRef.current = () => {
    if (live.current.providers?.ImagePicker) setPicking("insert");
  };
  pickVideoRef.current = () => {
    if (live.current.providers?.VideoPicker) setPickingVideo(true);
  };
  pickCardRef.current = () => {
    if (live.current.providers?.CardPicker) setPickingCard({ at: null });
  };

  const textarea = useRef<HTMLTextAreaElement>(null);

  // Words put in where the cursor is, from outside: a form's merge tags.
  useEffect(() => {
    if (!insertRef) return;
    insertRef.current = (text: string) => {
      const box = textarea.current;
      if (modeRef.current === "markdown" && box) {
        const at = box.selectionStart ?? sourceRef.current.length;
        const end = box.selectionEnd ?? at;
        const next =
          sourceRef.current.slice(0, at) + text + sourceRef.current.slice(end);
        setSource(next);
        schedule();
        requestAnimationFrame(() => {
          box.focus();
          box.setSelectionRange(at + text.length, at + text.length);
        });
      } else if (editor && !editor.isDestroyed)
        editor.chain().focus().insertContent(text).run();
    };
    return () => {
      insertRef.current = null;
    };
  });
  const onSourceKey = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s")
      flushSync(() => flush());
  };

  const Picker = providers?.ImagePicker;
  const VideoPicker = video ? providers?.VideoPicker : undefined;
  const CardPicker = emailBlocks ? providers?.CardPicker : undefined;
  const sourceLength = useMemo(
    () => (mode === "markdown" ? measure(source) : 0),
    [mode, measure, source],
  );
  const counted = mode === "markdown" ? sourceLength : length;
  const showCount = counted >= limit * 0.8;
  const report = checks && editor && mode === "visual" && (
    <WritingChecks
      editor={editor}
      levels={levels}
      paused={paused}
      checkLink={providers?.checkLink}
    />
  );
  // A short field formats from its own toolbar (Alt+F10 goes there): a
  // menu over the selection would cover it.
  const menus = editor && mode === "visual" && (
    <>
      {!compact && (
        <SelectionMenu
          editor={editor}
          onLink={() => openLinkRef.current("edit")}
          onCanvas={canvas}
        />
      )}
      <ImageMenu
        editor={editor}
        onReplace={() => setPicking("replace")}
        onCanvas={canvas}
      />
      <LinkPopover
        editor={editor}
        state={link}
        providers={providers}
        markdown={currentMarkdown}
        onCanvas={canvas}
        onClose={(refocus) => {
          setLink(null);
          if (refocus) editor.commands.focus();
        }}
      />
    </>
  );
  const pickers = (
    <>
      {Picker && editor && (
        <Picker
          open={picking !== null}
          onOpenChange={(open) => {
            if (!open) setPicking(null);
          }}
          onPick={(image) => {
            placeImage(editor, image, picking === "replace");
            setPicking(null);
          }}
        />
      )}
      {VideoPicker && editor && (
        <VideoPicker
          open={pickingVideo}
          onOpenChange={setPickingVideo}
          onPick={(picked) => {
            insertVideo(editor, picked);
            setPickingVideo(false);
          }}
        />
      )}
      {CardPicker && editor && (
        <CardPicker
          open={pickingCard !== null}
          onOpenChange={(open) => {
            if (!open) setPickingCard(null);
          }}
          onPick={(card) => {
            if (pickingCard?.at != null)
              replaceEmailCard(editor, pickingCard.at, card);
            else insertEmailCard(editor, card);
            setPickingCard(null);
          }}
        />
      )}
    </>
  );
  const sourceBox = mode === "markdown" && (
    <Textarea
      ref={textarea}
      id={id}
      aria-label={label}
      lang={lang}
      value={source}
      maxLength={cap}
      readOnly={readOnly}
      spellCheck
      onChange={(event) => {
        setSource(event.target.value);
        schedule();
      }}
      onBlur={flush}
      onKeyDown={(event) => {
        onSourceKey(event);
        if (event.key === "Escape" && onDone) {
          event.preventDefault();
          flushSync(() => flush());
          onDone();
        }
      }}
      className="rich-text-source font-mono text-[12px] leading-[1.6]"
      style={{ minHeight }}
      data-testid="rich-text-source"
    />
  );

  if (canvas)
    // The page as published: no frame, the text in the page's own styles,
    // and a dock of no height that sticks to the bottom of the view.
    return (
      <TooltipProvider delayDuration={400}>
        {/* biome-ignore lint/a11y/noStaticElementInteractions: keeps the text's keys from the page editor's shortcuts */}
        <div
          className={cn("rich-text-canvas", className)}
          data-mode={mode}
          // Backspace on the Done button, or anywhere in the text's bar, is
          // never "delete the layer".
          onKeyDown={keepCanvasKey}
        >
          <div className="rich-text-canvas-surface" hidden={mode !== "visual"}>
            <EditorContent editor={editor} />
          </div>
          {sourceBox}
          <div className="rich-text-dock">
            {/* biome-ignore lint/a11y/useSemanticElements: a bar of the text's actions, not a form */}
            <div
              id={`${id ?? "rich-text"}-dock`}
              className="rich-text-dock-bar"
              role="group"
              aria-label="Editing the text"
            >
              {message ? (
                <span role="alert" className="rich-text-message">
                  <AlertTriangle aria-hidden className="size-3 shrink-0" />
                  {message}
                </span>
              ) : reason ? (
                <span className="rich-text-message" role="status">
                  <FileCode2 aria-hidden className="size-3 shrink-0" />
                  {reason}
                </span>
              ) : (
                (report ?? <span className="min-w-0 flex-1">{hint}</span>)
              )}
              {showCount && (
                <span
                  className="rich-text-count"
                  data-over={counted >= limit || undefined}
                  aria-live="polite"
                >
                  {counted.toLocaleString("en-GB")} /{" "}
                  {limit.toLocaleString("en-GB")}
                </span>
              )}
              <button
                type="button"
                className="rich-text-done"
                aria-keyshortcuts="Escape"
                title="Finish editing (Esc)"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  flushSync(() => flush());
                  onDone?.();
                }}
              >
                <Check aria-hidden className="size-3.5" />
                Done
              </button>
            </div>
          </div>
          {menus}
          {pickers}
        </div>
      </TooltipProvider>
    );

  return (
    <TooltipProvider delayDuration={400}>
      <div
        className={cn("rich-text", compact && "rich-text-compact", className)}
        data-mode={mode}
        data-readonly={readOnly || undefined}
      >
        <Toolbar
          editor={editor}
          levels={levels}
          compact={compact}
          code={code}
          markdown={mode === "markdown"}
          onMarkdown={(on) => (on ? toMarkdown() : toVisual())}
          uploading={uploading}
          onLink={() => openLinkRef.current("edit")}
          onImage={() => pickImageRef.current()}
          canImage={Boolean(Picker)}
          readOnly={readOnly}
        />
        {reason && (
          <p className="rich-text-notice" role="status">
            <FileCode2 aria-hidden className="mt-0.5 size-3 shrink-0" />
            <span>{reason}</span>
          </p>
        )}
        <div
          className="rich-text-surface site"
          style={{ minHeight }}
          hidden={mode !== "visual"}
        >
          <EditorContent editor={editor} />
        </div>
        {sourceBox}
        {(hint || message || showCount) && (
          <div className="rich-text-footer">
            {message ? (
              <span role="alert" className="rich-text-message">
                <AlertTriangle aria-hidden className="size-3 shrink-0" />
                {message}
              </span>
            ) : (
              <span className="min-w-0 flex-1">{hint}</span>
            )}
            {showCount && (
              <span
                className="rich-text-count"
                data-over={counted >= limit || undefined}
                aria-live="polite"
              >
                {counted.toLocaleString("en-GB")} /{" "}
                {limit.toLocaleString("en-GB")}
              </span>
            )}
          </div>
        )}
        {report && <div className="rich-text-footer">{report}</div>}
        {note && (
          <div className="rich-text-note" role="status">
            {note}
          </div>
        )}
        {menus}
        {pickers}
      </div>
    </TooltipProvider>
  );
}
