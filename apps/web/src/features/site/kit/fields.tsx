/*
 * The Style panel for a site section, generated from a list of fields. Text
 * also edits in place on the canvas; here it can be reached even when hidden
 * at a breakpoint, and lists of cards, links or questions can be added to,
 * reordered and trimmed.
 */
import { useEditor, useNode } from "@craftjs/core";
import {
  answerOutline,
  boundField,
  countWords,
  type DataField,
  fieldToken,
  fieldValue,
  formScreenActionLabels,
  formScreenActionOf,
  formScreenActions,
  formScreenActionsFor,
  glossarySlugOf,
  glossaryTermPath,
  hasPlanTokens,
  holdsContent,
  imageAccept,
  isContentPath,
  isMarkdownFormat,
  isSafeUrl,
  type MediaAsset,
  markdownText,
  mediaIdOf,
  overlayCloseHref,
  overlayHref,
  overlayNameFromHref,
  type PageData,
  pageLimits,
  pagePath,
  storeImages,
} from "@repo/contracts";
import {
  Button,
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
  Field as FormField,
  Input,
  PanelSection,
  PropertyRow,
  Segmented,
  SegmentedItem,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { useParams } from "@tanstack/react-router";
import {
  ArrowDown,
  ArrowUp,
  ChevronRight,
  Ellipsis,
  Images,
  Lock,
  Plus,
  Trash2,
  Upload,
} from "lucide-react";
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { CodeCount } from "../../../components/code-count";
import {
  PanelTokenContext,
  type TokenTrigger,
} from "../../../components/token-suggest";
import { overlaysOptions, pageOptions } from "../../admin/queries";
import { FormPlace } from "../../editor/form-place";
import { EventPickSelect } from "../../events/blocks/pick-field";
import { TermSelect } from "../../glossary/link-term";
import { MarkdownEditor } from "../../markdown/markdown-editor";
import { MediaPicker } from "../../media/picker";
import { FileButton, PendingTile } from "../../media/tiles";
import { useUploads } from "../../media/use-uploads";
import { ReviewedSelect } from "../../reviews/pick-field";
import { type StorePick, StorePickField } from "../../store/pick-field";
import {
  canvasEditing,
  canvasEditingKey,
  useOpenOnCanvas,
} from "./canvas-text";
import { getPath, markdownFieldId, setPath, useSite } from "./editable";
import {
  FieldMenuItems,
  FieldTokenNote,
  fieldItemNoun,
  InsertFieldMenu,
  usePageFields,
} from "./field-picker";
import { featureIconOptions } from "./glyph";
import { MediaContext } from "./media";
import { VideoSourceField } from "./video-field";

/** Text as typed into a field: what to store, or why it's refused. */
type FieldParse = (text: string) => { value: string } | { error: string };

/**
 * Shows a field only while another prop of the block (a sibling, in a list
 * item) has one of these values: a grid's category only for that source.
 * A toggle's value is "true" or "false", and an unset prop's is "".
 */
type When = { when?: [key: string, values: string[]] };

export type Field = (
  | {
      type: "text";
      key: string;
      label: string;
      multiline?: boolean;
      placeholder?: string;
      /** Checks and tidies what's typed (an embed's link); refused text isn't saved. */
      parse?: FieldParse;
    }
  /**
   * Code kept as typed (an HTML embed's), counted against `max`; what
   * `validate` refuses isn't saved.
   */
  | {
      type: "code";
      key: string;
      label: string;
      max: number;
      validate?: (code: string) => string | null;
      hint?: string;
    }
  /** A Markdown body, in its own panel section; the canvas renders it live. */
  | { type: "markdown"; key: string; label: string }
  /** { label, href } */
  | { type: "link"; key: string; label: string }
  /** A plain address string. */
  | { type: "href"; key: string; label: string }
  /** { src, alt }; with `srcOnly`, the address alone (a component's prop). */
  | {
      type: "image";
      key: string;
      label: string;
      optional?: boolean;
      srcOnly?: boolean;
    }
  | {
      type: "choice";
      key: string;
      label: string;
      options: [value: string, label: string][];
    }
  /** integer: a whole number, rounded as it's typed in. */
  | {
      type: "number";
      key: string;
      label: string;
      min?: number;
      max?: number;
      integer?: boolean;
    }
  /**
   * fallback: what an unset value means (the toggle shows it). labels: the
   * words for on and off, "Show" and "Hide" unless given.
   */
  | {
      type: "toggle";
      key: string;
      label: string;
      fallback?: boolean;
      labels?: [on: string, off: string];
    }
  | { type: "icon"; key: string; label: string }
  /** A form from Admin → Forms, by id. */
  | { type: "form"; key: string; label: string }
  /** A published glossary term, by its address (PRD 96). */
  | { type: "term"; key: string; label: string }
  /**
   * A Video block's source (PRD 89): `url` (a link, parsed with `parse`)
   * with its `poster`, or `src` (a library video) and `clip`. Key "" is the
   * block's own props.
   */
  | {
      type: "video";
      key: string;
      label: string;
      placeholder?: string;
      parse?: FieldParse;
    }
  | {
      type: "list";
      key: string;
      label: string;
      fields: Field[];
      /** The item key whose text names each row. */
      title?: string;
      /** A new item. */
      make: () => Record<string, unknown>;
      max?: number;
    }
  /**
   * The store's picks (PRD 93): a product's id, several in order, or a
   * category's id.
   */
  | {
      type: "store";
      key: string;
      label: string;
      pick: StorePick;
      /** What an empty pick means: "This page's product" (PRD 156). */
      empty?: string;
    }
  /**
   * What a Reviews block shows (PRD 129): this page's product or course,
   * the community, or one product or course.
   */
  | { type: "reviewed"; key: string; label: string }
  /**
   * An event block's event (PRD 155, part B): this page's, or one picked
   * from every event with a page.
   */
  | { type: "event"; key: string; label: string }
) &
  When;

/**
 * The illustrations bundled with the template, in apps/web/public/site, then
 * the Operator Stack home's photographs and screens in site/home, then the
 * sample store's art in site/store (PRD 98).
 */
const homeImages = [
  "admin-agents-light",
  "admin-audience-enquiry-phone",
  "admin-docs-light",
  "admin-experiment-dark",
  "admin-experiment-light",
  "admin-overview-dark",
  "admin-overview-light",
  "affiliate-dashboard-light",
  "answer-page",
  "answers-library",
  "hero-canyon-1",
  "hero-canyon-2",
  "hero-canyon-3",
  "hero-canyon-4",
  "page-editor-dark",
  "page-editor-light",
  "path-build",
  "path-run",
  "path-sell",
  "site-pricing",
  "tools-ab-test",
  "tools-ab-test-phone",
  "tools-index",
  "tools-revenue",
  "tools-revenue-phone",
];

export const siteImages = [
  "hero",
  "tabs",
  "lounge",
  "window-seat",
  "facade",
  "desk",
  "corridor",
  "talk",
  "consult",
  "about",
  "services",
  "pricing",
  "case-a",
  "case-b",
  "case-c",
  "step-1",
  "step-2",
  "step-3",
  "step-4",
  "post-a",
  "post-b",
  "post-c",
  "home-editor",
  "home-answers",
  "home-docs",
  "home-experiments",
  "home-admin",
  "home-affiliates",
  "home-agents",
  "home-audience",
  "page-404-about",
  "page-404-features",
  "page-404-blog",
]
  .map((name) => `/site/${name}.webp`)
  .concat(homeImages.map((name) => `/site/home/${name}.webp`))
  .concat(storeImages);

type Props = Record<string, unknown>;

const none = "__none";

/** The template's art as the picker's tiles. */
const templateArt = siteImages.map((src) => ({ src, alt: "" }));
/** A file's name from its address: "/site/hero.webp" is "hero". */
const imageName = (src: string) =>
  src
    .split(/[?#]/)[0]
    ?.split("/")
    .pop()
    ?.replace(/\.[a-z0-9]+$/i, "") ?? "";

/**
 * The prop paths the selected block fills in itself (a pricing card's price
 * from billing.ts), with the text it shows. Their fields are read-only.
 */
const BoundContext = createContext<Record<string, string>>({});
const useBound = (path: string) => useContext(BoundContext)[path];

/**
 * A content editor's panel (PRD 83, part B): the layer's content paths, or
 * null for every field. Only fields on those paths show (a link's words
 * without where it goes, a picture already there without Remove), and a
 * list's items can't be added, moved or removed. The server holds a save to
 * the same paths.
 */
export const ContentPathsContext = createContext<readonly string[] | null>(
  null,
);

const pathParts = (path: string) => (path === "" ? [] : path.split("."));

/** A note in a content editor's panel, in place of fields. */
export function PanelNote({ children }: { children: ReactNode }) {
  return (
    <p className="px-2.5 pt-2.5 text-(--fr-text-muted) leading-[1.6]">
      {children}
    </p>
  );
}

/** Said in a content editor's panel for a layer with nothing of theirs. */
export function NoContentNote() {
  return (
    <PanelNote>
      This layer has no words or pictures of its own to change. Select the text
      or picture inside it.
    </PanelNote>
  );
}

/**
 * Whether a field shows in a content editor's panel, with something in it:
 * a list only when it has items.
 */
export function contentShown(
  field: Field,
  path: string,
  paths: readonly string[],
  props: Props,
) {
  if (!showsContent(field, path, paths, props)) return false;
  if (field.type !== "list") return true;
  const items = getPath(props, path);
  return Array.isArray(items) && items.length > 0;
}

/** Whether a field shows in a content editor's panel. */
function showsContent(
  field: Field,
  path: string,
  paths: readonly string[],
  props: Props,
) {
  switch (field.type) {
    case "text":
    case "markdown":
      return isContentPath(paths, pathParts(path));
    case "link":
      return isContentPath(paths, pathParts(`${path}.label`));
    case "image": {
      const src = field.srcOnly ? path : path ? `${path}.src` : "src";
      if (!isContentPath(paths, pathParts(src))) return false;
      // A picture is changed where there is one, never added or removed.
      return !field.optional || getPath(props, path) !== undefined;
    }
    case "list":
      return holdsContent(paths, pathParts(path));
    default:
      return false;
  }
}

function usePath<T>(path: string) {
  const { value, actions } = useNode((node) => ({
    value: getPath(node.data.props, path) as T | undefined,
  }));
  return [
    value,
    (next: T, debounce = 300) =>
      actions.setProp((props: Props) => setPath(props, path, next), debounce),
  ] as const;
}

function DraftInput({
  id,
  value,
  onCommit,
  multiline,
  placeholder,
  validate,
  trigger,
}: {
  id?: string;
  value: string;
  onCommit: (value: string) => void;
  multiline?: boolean;
  placeholder?: string;
  validate?: (value: string) => string | null;
  /** Typing these braces lists what words can hold: "{" a page's fields
   * (PRD 155), "{{" an email's values. */
  trigger?: TokenTrigger;
}) {
  const [draft, setDraft] = useState(value);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setDraft(value), [value]);
  function commit(text: string) {
    const problem = validate?.(text) ?? null;
    setError(problem);
    if (!problem && text !== value) onCommit(text);
  }
  const Control = multiline ? Textarea : Input;
  return (
    <div className="grid w-full gap-1">
      <Control
        id={id}
        value={draft}
        placeholder={placeholder}
        data-token-suggest={trigger}
        aria-invalid={error ? true : undefined}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={(event) => commit(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !multiline)
            commit(event.currentTarget.value);
        }}
        // Words show whole, up to about ten lines, rather than cut off at three.
        className={multiline ? "max-h-60 [field-sizing:content]" : undefined}
      />
      {error && <p className="text-destructive text-[11px]">{error}</p>}
    </div>
  );
}

const linkCheck = (value: string) =>
  isSafeUrl(value) ? null : "Start with https://, /, mailto: or #";

function TextField({
  path,
  label,
  multiline,
  placeholder,
  parse,
}: {
  path: string;
  label: string;
  multiline?: boolean;
  /** Shown while empty, such as the library's alt text an image falls back to. */
  placeholder?: string;
  parse?: FieldParse;
}) {
  const ownId = useId();
  const { id: node, formatted } = useNode((state) => ({
    // A formatted Text block's words (PRD 97 part B) are inline Markdown.
    formatted:
      path === "text" && isMarkdownFormat(state.data.props.format as unknown),
  }));
  // The canvas sends a double-click on formatted text here while its
  // editors can't load, so the field has an id it can find.
  const id = formatted ? markdownFieldId(node, path) : ownId;
  const [value, setValue] = usePath<string>(path);
  const bound = useBound(path);
  // Words can hold the page's fields (PRD 155), or an email's values: an
  // anchor id can't.
  const { data, sources } = usePageFields();
  const panelTrigger = useContext(PanelTokenContext);
  const words = path !== "anchor" && !path.endsWith(".anchor");
  const insertable = words && sources.length > 0;
  if (bound !== undefined)
    return <BoundField id={id} label={label} text={bound} />;
  const input = (
    <DraftInput
      id={id}
      value={value ?? ""}
      multiline={multiline}
      placeholder={placeholder}
      trigger={
        insertable ? "{" : words ? (panelTrigger ?? undefined) : undefined
      }
      validate={
        parse
          ? (text) => {
              const result = parse(text);
              return "error" in result ? result.error : null;
            }
          : undefined
      }
      onCommit={(next) => {
        const result = parse?.(next);
        setValue(result && "value" in result ? result.value : next, 0);
      }}
    />
  );
  return (
    <PropertyRow label={label} htmlFor={id}>
      <div className="grid w-full gap-1">
        {formatted && (
          <p className="text-[11px] text-(--fr-text-muted)">
            Formatted: written here as Markdown (**bold**, _italic_,
            [words](/address)).
          </p>
        )}
        {insertable ? (
          <div className="flex min-w-0 items-start gap-1">
            {input}
            <InsertFieldMenu
              id={id}
              label={label}
              value={value ?? ""}
              sources={sources}
              onChange={(next) => setValue(next, 0)}
            />
          </div>
        ) : (
          input
        )}
        <FieldTokenNote
          text={value ?? ""}
          data={data}
          onFix={(next) => setValue(next, 0)}
        />
        {hasPlanTokens(value ?? "") && (
          <p className="text-[11px] text-(--fr-text-muted)">
            Plan figures in braces are filled in from billing.ts.
          </p>
        )}
      </div>
    </PropertyRow>
  );
}

/** A field the block fills in from billing.ts: shown, not edited. */
function BoundField({
  id,
  label,
  text,
}: {
  id: string;
  label: string;
  text: string;
}) {
  return (
    <PropertyRow label={label} htmlFor={id}>
      <div className="grid w-full gap-1" data-bound-field>
        <div className="relative">
          <Input
            id={id}
            value={text || "Not shown"}
            readOnly
            aria-readonly
            aria-describedby={`${id}-note`}
            className="cursor-default pr-6 text-(--fr-text-muted)"
          />
          <Lock
            aria-hidden
            className="-translate-y-1/2 pointer-events-none absolute top-1/2 right-2 size-3 text-(--fr-text-muted)"
          />
        </div>
        <p id={`${id}-note`} className="text-[11px] text-(--fr-text-muted)">
          {text ? "From billing.ts" : "From billing.ts: this plan has none"}
        </p>
      </div>
    </PropertyRow>
  );
}

function markdownSummary(markdown: string) {
  const words = countWords(markdownText(markdown));
  if (words === 0) return undefined;
  const sections = answerOutline(markdown).length;
  // readingMinutes, from the words already counted.
  const minutes = Math.max(1, Math.round(words / 230));
  return [
    `${words.toLocaleString("en-GB")} words`,
    `${minutes} min read`,
    sections > 0 && `${sections} ${sections === 1 ? "section" : "sections"}`,
  ]
    .filter(Boolean)
    .join(" · ");
}

/**
 * Text written as it will look (PRD 97), stored as Markdown, showing on the
 * canvas as it's typed: the editor passes it on a beat after each pause (and
 * on blur), so every pause is one undo step and autosave sees each commit.
 * Opening it changes nothing; undo from elsewhere refreshes it.
 */
/**
 * The address of the page being edited, which its own text never links to:
 * the editor has the page already, so this only reads it.
 */
export function useEditedPagePath() {
  const { pageId } = useParams({ strict: false }) as { pageId?: string };
  const page = useQuery({
    ...pageOptions(pageId ?? ""),
    enabled: Boolean(pageId),
    staleTime: Number.POSITIVE_INFINITY,
  });
  return page.data ? pagePath(page.data.slug) : undefined;
}

function MarkdownField({ path, label }: { path: string; label: string }) {
  const { id: node } = useNode();
  const [value, setValue] = usePath<string>(path);
  const id = markdownFieldId(node, path);
  const text = value ?? "";
  const hint = useMemo(() => markdownSummary(text), [text]);
  const self = useEditedPagePath();
  // Open on the canvas: one place to type at a time, and the panel doesn't
  // redo the whole text after each pause there.
  const openKey = canvasEditingKey(node, path);
  const onCanvas = useOpenOnCanvas(openKey);
  const editHere = () => {
    canvasEditing.release(openKey);
    // The panel's editor mounts on the next render.
    const focus = (tries: number) =>
      requestAnimationFrame(() => {
        const field = document.getElementById(id);
        if (field) field.focus();
        else if (tries > 0) focus(tries - 1);
      });
    focus(30);
  };
  return (
    <PanelSection title={label}>
      <FormField className="pl-1.25" label="Text" htmlFor={id}>
        {onCanvas ? (
          <div
            role="status"
            className="flex items-center justify-between gap-2 rounded-[10px] bg-(--fr-input) px-3 py-2.5 text-[13px] text-muted-foreground"
          >
            <span>Editing on the canvas</span>
            <Button type="button" variant="ghost" size="sm" onClick={editHere}>
              Edit here instead
            </Button>
          </div>
        ) : (
          <MarkdownEditor
            id={id}
            kind="article"
            outline="article"
            self={self}
            label={label}
            value={text}
            limit={pageLimits.markdown}
            commitDelay={250}
            minHeight={320}
            onChange={(markdown) => setValue(markdown, 0)}
            hint={hint}
            video
            checks
          />
        )}
      </FormField>
    </PanelSection>
  );
}

/**
 * Code kept exactly as typed, saved when the box loses focus, with its
 * length against `max`. What `validate` refuses (too long for the server,
 * say) shows under it as it's typed and isn't saved.
 */
function CodeField({
  path,
  label,
  max,
  validate,
  hint,
}: {
  path: string;
  label: string;
  max: number;
  validate?: (code: string) => string | null;
  hint?: string;
}) {
  const id = useId();
  const [value, setValue] = usePath<string>(path);
  const [draft, setDraft] = useState(value ?? "");
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (document.activeElement !== box.current) setDraft(value ?? "");
  }, [value]);
  const error = validate?.(draft) ?? null;
  return (
    <FormField
      className="px-2.5 pb-1"
      label={label}
      htmlFor={id}
      labelAction={<CodeCount value={draft} max={max} />}
      hint={hint}
      error={error ?? undefined}
    >
      <Textarea
        ref={box}
        id={id}
        rows={10}
        value={draft}
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        aria-invalid={error ? true : undefined}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={(event) => {
          const text = event.target.value;
          if (!validate?.(text) && text !== (value ?? "")) setValue(text, 0);
        }}
        className="min-h-40 font-mono text-[12px] leading-[1.6]"
      />
    </FormField>
  );
}

/** Where a link from a field goes for the item shown, or why it's hidden. */
function FieldLinkNote({
  text,
  data,
  value,
  hint,
}: {
  text: string;
  data: PageData | undefined;
  value: string | undefined;
  hint?: string;
}) {
  if (value === undefined) return <FieldTokenNote text={text} data={data} />;
  return (
    <p className="truncate pl-2.5 text-[11px] text-(--fr-text-muted)">
      {value
        ? `${hint ? `${hint}. ` : ""}Here: ${value}`
        : `This ${fieldItemNoun(text)} has none, so the site hides the link.`}
    </p>
  );
}

type LinkKind = "address" | "overlay" | "close" | "form" | "term" | "field";
const linkKindOf = (href: string): LinkKind =>
  boundField(href)
    ? "field"
    : formScreenActionOf(href)
      ? "form"
      : href === overlayCloseHref
        ? "close"
        : overlayNameFromHref(href)
          ? "overlay"
          : glossarySlugOf(href)
            ? "term"
            : "address";

/**
 * Where a link goes: an address, an overlay it opens (PRD 79, part C),
 * inside an overlay, closing it, or on a form's screen (PRD 87, part A),
 * acting on the form. All are kept as plain `#` links, so the site needs
 * nothing else to follow them. On a page that shows an event, a link can
 * be one of the event's (PRD 155): its registration, its calendar file.
 */
function HrefField({ path, label }: { path: string; label: string }) {
  const id = useId();
  const [value, setValue] = usePath<string>(path);
  const href = value ?? "";
  const { data, sources } = usePageFields(["link"]);
  const use = boundField(href);
  const [kind, setKind] = useState<LinkKind>(() => linkKindOf(href));
  useEffect(() => setKind(linkKindOf(href)), [href]);
  const inOverlay = useEditor((state) =>
    Boolean(state.nodes.ROOT?.data.props.overlay),
  );
  const { screen } = useSite();
  // A screen's links do only what that screen can: Try again on Error.
  const actions = screen ? formScreenActionsFor[screen] : [];
  const action = formScreenActionOf(href);
  const overlays = useQuery({
    ...overlaysOptions,
    enabled: kind === "overlay",
  });
  const list = overlays.data?.overlays ?? [];
  const name = overlayNameFromHref(href);
  const gone =
    name !== null &&
    overlays.isSuccess &&
    !list.some((overlay) => overlay.name === name);
  return (
    <div className="grid gap-1.5">
      <PropertyRow label={label}>
        <Select
          value={kind}
          onValueChange={(next) => {
            const to = next as LinkKind;
            setKind(to);
            if (to === "close") setValue(overlayCloseHref, 0);
            else if (to === "form" && actions[0])
              setValue(formScreenActions[actions[0]], 0);
            // An overlay's link or #close gives way to an empty address.
            else if (to === "address" && linkKindOf(href) !== "address")
              setValue("", 0);
            else if (to === "term" && linkKindOf(href) !== "term")
              setValue("", 0);
            else if (to === "field" && !use && sources[0]) {
              const first = sources[0].groups[0]?.fields[0];
              if (first) setValue(fieldToken(sources[0].id, first.key), 0);
            }
          }}
        >
          <SelectTrigger aria-label={`${label}: kind`}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="address">An address</SelectItem>
            <SelectItem value="term">A glossary term</SelectItem>
            <SelectItem value="overlay">Open an overlay</SelectItem>
            {(inOverlay || kind === "close") && (
              <SelectItem value="close">Close the overlay</SelectItem>
            )}
            {(actions.length > 0 || kind === "form") && (
              <SelectItem value="form">Act on the form</SelectItem>
            )}
            {(sources.length > 0 || kind === "field") && (
              <SelectItem value="field">
                From the {sources[0]?.label.toLowerCase() ?? "page's item"}
              </SelectItem>
            )}
          </SelectContent>
        </Select>
      </PropertyRow>
      {kind === "field" && (
        <>
          <PropertyRow label="Field">
            <Select
              value={use?.token}
              onValueChange={(next) => setValue(next, 0)}
            >
              <SelectTrigger aria-label="Link field">
                <SelectValue placeholder="Choose a field" />
              </SelectTrigger>
              <SelectContent>
                {use && !use.field && (
                  <SelectItem value={use.token}>{use.token}</SelectItem>
                )}
                {sources.flatMap((source) =>
                  source.groups.flatMap((group) =>
                    group.fields.map((item) => (
                      <SelectItem
                        key={`${source.id}.${item.key}`}
                        value={fieldToken(source.id, item.key)}
                      >
                        {item.label}
                      </SelectItem>
                    )),
                  ),
                )}
              </SelectContent>
            </Select>
          </PropertyRow>
          {use && (
            <FieldLinkNote
              text={href}
              data={data}
              value={fieldValue(use, data)}
              hint={use.field?.hint}
            />
          )}
        </>
      )}
      {kind === "address" && (
        <PropertyRow label="Address" htmlFor={id}>
          <DraftInput
            id={id}
            value={href}
            placeholder="/pricing"
            validate={linkCheck}
            onCommit={(next) => setValue(next.trim(), 0)}
          />
        </PropertyRow>
      )}
      {kind === "overlay" && (
        <>
          <PropertyRow label="Overlay">
            <Select
              value={name ? overlayHref(name) : undefined}
              onValueChange={(next) => setValue(next, 0)}
              disabled={overlays.isPending}
            >
              <SelectTrigger aria-label="Overlay to open">
                <SelectValue
                  placeholder={
                    overlays.isPending
                      ? "Loading…"
                      : list.length
                        ? "Choose an overlay"
                        : "No overlays yet"
                  }
                />
              </SelectTrigger>
              <SelectContent>
                {gone && name && (
                  <SelectItem value={overlayHref(name)}>
                    Deleted overlay
                  </SelectItem>
                )}
                {list.map((overlay) => (
                  <SelectItem
                    key={overlay.id}
                    value={overlayHref(overlay.name)}
                  >
                    {overlay.title}
                    {overlay.status === "draft" ? " · Draft" : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </PropertyRow>
          {gone && (
            <p role="alert" className="pl-2.5 text-[11px] text-destructive">
              No overlay has this link now, so the button does nothing.
            </p>
          )}
          <div className="flex justify-end">
            <a
              className="inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground"
              href="/admin/overlays/new"
              target="_blank"
              rel="noreferrer"
            >
              <Plus className="size-3" aria-hidden="true" />
              New overlay
            </a>
          </div>
        </>
      )}
      {kind === "term" && (
        <PropertyRow label="Term">
          <TermSelect
            label="Glossary term"
            value={glossarySlugOf(href) ?? undefined}
            onChange={(slug) => setValue(glossaryTermPath(slug), 0)}
          />
        </PropertyRow>
      )}
      {kind === "close" && (
        <p className="pl-2.5 text-[11px] text-muted-foreground">
          Closes the overlay it's in.
        </p>
      )}
      {kind === "form" && (
        <PropertyRow label="Action">
          <Select value={href} onValueChange={(next) => setValue(next, 0)}>
            <SelectTrigger aria-label="Form action">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {(action && !actions.includes(action)
                ? [...actions, action]
                : actions
              ).map((item) => (
                <SelectItem key={item} value={formScreenActions[item]}>
                  {formScreenActionLabels[item]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </PropertyRow>
      )}
      {kind === "form" && action && !actions.includes(action) && (
        <p role="alert" className="pl-2.5 text-[11px] text-destructive">
          {formScreenActionLabels[action]} does nothing on this screen.
        </p>
      )}
    </div>
  );
}

/** The alt text a picture from a field takes: the cover's, the host's name. */

function ImageField({
  path,
  label,
  optional,
  srcOnly,
}: {
  path: string;
  label: string;
  optional?: boolean;
  /** The path holds the address itself, with no alt text beside it. */
  srcOnly?: boolean;
}) {
  const id = useId();
  // An empty path means src and alt are the block's own props.
  const at = (key: string) => (srcOnly ? path : path ? `${path}.${key}` : key);
  const [src, setSrc] = usePath<string>(at("src"));
  const [image, setImage] = usePath<object | undefined>(path);
  const [alt] = usePath<unknown>(at("alt"));
  const { actions } = useNode();
  const { entries } = useContext(MediaContext);
  const [picking, setPicking] = useState(false);
  // A content editor (PRD 83, part B) picks or uploads a picture from the
  // library, and nothing else: no address, no template art, no removing.
  const contentOnly = useContext(ContentPathsContext) !== null;
  const bundled = siteImages.includes(src ?? "");
  const libraryId = mediaIdOf(src);
  // A picture from the page's item (PRD 155): an event's cover, a host's
  // photo, a product's pictures (PRD 156).
  const { data, sources } = usePageFields(["image"]);
  const use = boundField(src);
  const fromField = use ? fieldValue(use, data) : undefined;
  const bind = (token: string, { alt }: DataField) => {
    const source = use?.source ?? sources[0]?.id;
    actions.setProp((props: Props) => {
      setPath(props, at("src"), token);
      if (!srcOnly && alt && source)
        setPath(props, at("alt"), fieldToken(source, alt));
    }, 0);
  };
  // An optional image can be cleared, which drops the whole prop.
  const empty = optional && path !== "" && image === undefined;
  // A new image takes the library's alt text unless the block sets its own;
  // for a content editor, only where there's alt text to replace.
  const choose = (asset: MediaAsset) => {
    actions.setProp((props: Props) => {
      setPath(props, at("src"), asset.url);
      if (
        !srcOnly &&
        (!contentOnly || typeof getPath(props, at("alt")) === "string")
      )
        setPath(props, at("alt"), "");
    }, 0);
  };
  const uploads = useUploads({ onUploaded: choose });
  const name = label.toLowerCase();
  const removable = optional && path !== "";
  // What the image is called: the template's art by its file, a library
  // image by where it's from, any other by the end of its address.
  const shown = empty ? undefined : use ? fromField || undefined : src;
  const title = use
    ? `From the ${sources[0]?.label.toLowerCase() ?? "page"}: ${use.field?.label ?? use.token}`
    : !shown
      ? undefined
      : bundled
        ? imageName(shown)
        : libraryId
          ? "From the library"
          : imageName(shown) || "An address";
  return (
    <>
      <PropertyRow label={label}>
        <div className="flex w-full min-w-0 gap-1">
          {/* The image as it looks, not a list of names: it opens the
              picker, with the template's art above the library. */}
          <button
            type="button"
            aria-label={
              title ? `${label}: ${title}. Choose another` : `Choose ${name}`
            }
            onClick={() => setPicking(true)}
            className="flex h-7.5 min-w-0 flex-1 items-center gap-1.5 rounded-md bg-input pr-2 pl-1 text-left text-(--fr-input-text) outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span
              aria-hidden
              className="size-5.5 shrink-0 overflow-hidden rounded-sm bg-[repeating-conic-gradient(#9993_0_25%,transparent_0_50%)] bg-[length:8px_8px] shadow-[inset_0_0_0_1px_#8888884d]"
            >
              {shown && (
                <img
                  src={shown}
                  alt=""
                  loading="lazy"
                  className="size-full object-cover"
                />
              )}
            </span>
            <span
              className={cn(
                "min-w-0 flex-1 truncate",
                !title && "text-(--fr-input-placeholder)",
              )}
            >
              {title ?? "Choose…"}
            </span>
            {use && (
              <Lock
                aria-hidden
                className="size-3 shrink-0 text-(--fr-text-muted)"
              />
            )}
          </button>
          {!contentOnly && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  aria-label={`More for ${name}`}
                  className="flex size-7.5 shrink-0 items-center justify-center rounded-lg bg-button text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Ellipsis className="size-3.5" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {/* Off while the image already is an address: choosing it
                  would only empty the one typed. */}
                <DropdownMenuItem
                  disabled={!empty && !bundled && !libraryId && !use}
                  onSelect={() => setSrc("", 0)}
                >
                  Use an address…
                </DropdownMenuItem>
                {sources.length > 0 && (
                  <DropdownMenuSub>
                    <DropdownMenuSubTrigger>
                      From the {sources[0]?.label.toLowerCase()}
                    </DropdownMenuSubTrigger>
                    <DropdownMenuSubContent>
                      <FieldMenuItems sources={sources} onPick={bind} />
                    </DropdownMenuSubContent>
                  </DropdownMenuSub>
                )}
                {use && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onSelect={() => setSrc("", 0)}>
                      Unlink
                    </DropdownMenuItem>
                  </>
                )}
                {removable && (
                  <DropdownMenuItem
                    disabled={empty}
                    onSelect={() => setImage(undefined, 0)}
                  >
                    Remove
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </PropertyRow>
      {use && (
        <div className="pl-2.5">
          {fromField === undefined ? (
            <FieldTokenNote text={src ?? ""} data={data} />
          ) : (
            <p className="text-[11px] text-(--fr-text-muted)">
              {fromField
                ? `Each ${fieldItemNoun(src ?? "")} shows its own.`
                : `This ${fieldItemNoun(src ?? "")} has none, so the site hides the picture.`}
            </p>
          )}
        </div>
      )}
      {!contentOnly && !empty && !bundled && !libraryId && !use && (
        <PropertyRow label="Address" htmlFor={id}>
          <DraftInput
            id={id}
            value={src ?? ""}
            placeholder="https://"
            validate={linkCheck}
            onCommit={(next) => setSrc(next.trim(), 0)}
          />
        </PropertyRow>
      )}
      <div className="grid gap-1.5 py-1.25 pl-2.5">
        <div className="flex gap-1.5">
          <FileButton
            size="sm"
            variant="secondary"
            className="flex-1"
            accept={imageAccept}
            inputLabel={`Image file for ${name}`}
            aria-label={`Upload ${name}`}
            loading={uploads.pending.some((upload) => !upload.error)}
            onFiles={uploads.add}
          >
            <Upload />
            Upload
          </FileButton>
          <Button
            size="sm"
            variant="secondary"
            className="flex-1"
            aria-label={`Choose ${name} from the library`}
            onClick={() => setPicking(true)}
          >
            <Images />
            Library
          </Button>
        </div>
        {uploads.pending.map((upload) => (
          <PendingTile
            key={upload.key}
            compact
            upload={upload}
            uploads={uploads}
          />
        ))}
      </div>
      {!empty && !srcOnly && (!contentOnly || typeof alt === "string") && (
        <TextField
          path={at("alt")}
          label="Alt text"
          placeholder={libraryId ? entries[libraryId]?.alt : undefined}
        />
      )}
      <MediaPicker
        open={picking}
        onOpenChange={setPicking}
        onPick={choose}
        {...(contentOnly
          ? {}
          : {
              bundled: templateArt,
              onPickBundled: (art: (typeof templateArt)[number]) =>
                setSrc(art.src, 0),
            })}
      />
    </>
  );
}

/** A product, products or a category from the store (PRD 93). */
function StoreField({
  path,
  label,
  pick,
  empty,
}: {
  path: string;
  label: string;
  pick: StorePick;
  empty?: string;
}) {
  const [value, setValue] = usePath<unknown>(path);
  return (
    <StorePickField
      pick={pick}
      label={label}
      empty={empty}
      value={value}
      onChange={(next) => setValue(next, 0)}
    />
  );
}

/** What a Reviews block shows (PRD 129). */
function ReviewedField({ path, label }: { path: string; label: string }) {
  const [value, setValue] = usePath<string | undefined>(path);
  return (
    <PropertyRow label={label}>
      <ReviewedSelect
        label={label}
        value={value}
        onChange={(next) => setValue(next, 0)}
      />
    </PropertyRow>
  );
}

/** An event block's event (PRD 155, part B). */
function EventPickField({ path, label }: { path: string; label: string }) {
  const [value, setValue] = usePath<string | undefined>(path);
  return (
    <PropertyRow label={label}>
      <EventPickSelect
        label={label}
        value={value}
        onChange={(next) => setValue(next, 0)}
      />
    </PropertyRow>
  );
}

/** The Form block's form: picked, made and edited in place (PRD 88). */
function FormPickerField({ path, label }: { path: string; label: string }) {
  const [value, setValue] = usePath<string | undefined>(path);
  return (
    <FormPlace
      label={label}
      value={value}
      onChange={(next) => setValue(next, 0)}
    />
  );
}

/** A glossary term, by its address (PRD 96). */
function TermPickerField({ path, label }: { path: string; label: string }) {
  const [value, setValue] = usePath<string | undefined>(path);
  return (
    <PropertyRow label={label}>
      <TermSelect
        label={label}
        value={value}
        onChange={(next) => setValue(next, 0)}
      />
    </PropertyRow>
  );
}

function ChoiceField({
  path,
  label,
  options,
}: {
  path: string;
  label: string;
  options: [string, string][];
}) {
  const [stored, setStored] = usePath<string | undefined>(path);
  // "__none" is the option that clears the prop.
  const value =
    stored ?? (options.some(([option]) => option === none) ? none : undefined);
  const setValue = (next: string, debounce?: number) =>
    setStored(next === none ? undefined : next, debounce);
  const current = value ?? options[0]?.[0] ?? "";
  if (options.length <= 3)
    return (
      <PropertyRow label={label}>
        <Segmented
          type="single"
          aria-label={label}
          value={current}
          onValueChange={(next) => next && setValue(next, 0)}
        >
          {options.map(([option, text]) => (
            <SegmentedItem key={option} value={option} className="text-[11px]">
              {text}
            </SegmentedItem>
          ))}
        </Segmented>
      </PropertyRow>
    );
  return (
    <PropertyRow label={label}>
      <Select value={current} onValueChange={(next) => setValue(next, 0)}>
        <SelectTrigger aria-label={label}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map(([option, text]) => (
            <SelectItem key={option} value={option}>
              {text}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </PropertyRow>
  );
}

function NumberField({
  path,
  label,
  min = 0,
  max = 100,
  integer = false,
}: {
  path: string;
  label: string;
  min?: number;
  max?: number;
  integer?: boolean;
}) {
  const id = useId();
  const [value, setValue] = usePath<number>(path);
  return (
    <PropertyRow label={label} htmlFor={id}>
      <DraftInput
        id={id}
        value={String(value ?? 0)}
        validate={(text) =>
          Number.isFinite(Number(text)) ? null : "Enter a number"
        }
        onCommit={(text) => {
          const number = integer ? Math.round(Number(text)) : Number(text);
          setValue(Math.min(max, Math.max(min, number)), 0);
        }}
      />
    </PropertyRow>
  );
}

function ToggleField({
  path,
  label,
  fallback = false,
  labels = ["Show", "Hide"],
}: {
  path: string;
  label: string;
  fallback?: boolean;
  labels?: [on: string, off: string];
}) {
  const [stored, setValue] = usePath<boolean>(path);
  const value = stored ?? fallback;
  return (
    <PropertyRow label={label}>
      <Segmented
        type="single"
        aria-label={label}
        value={value ? "on" : "off"}
        onValueChange={(next) => next && setValue(next === "on", 0)}
      >
        <SegmentedItem value="on" className="text-[11px]">
          {labels[0]}
        </SegmentedItem>
        <SegmentedItem value="off" className="text-[11px]">
          {labels[1]}
        </SegmentedItem>
      </Segmented>
    </PropertyRow>
  );
}

function ListField({
  field,
  path,
}: {
  field: Extract<Field, { type: "list" }>;
  path: string;
}) {
  const [items = [], setItems] = usePath<Props[]>(path);
  const bound = useContext(BoundContext);
  const [open, setOpen] = useState<number | null>(null);
  // A content editor changes the items' words, not which items there are.
  const locked = useContext(ContentPathsContext) !== null;
  const full = locked || (field.max !== undefined && items.length >= field.max);
  function move(from: number, to: number) {
    if (to < 0 || to >= items.length) return;
    const next = [...items];
    const [item] = next.splice(from, 1);
    if (item) next.splice(to, 0, item);
    setItems(next, 0);
    setOpen(to);
  }
  return (
    <PanelSection
      title={field.label}
      actionLabel={`Add to ${field.label.toLowerCase()}`}
      onAction={
        full
          ? undefined
          : () => {
              setItems([...items, field.make()], 0);
              setOpen(items.length);
            }
      }
    >
      {items.map((item, index) => {
        const name =
          (field.title &&
            (bound[`${path}.${index}.${field.title}`] ??
              (getPath(item, field.title) as string))) ||
          `${field.label} ${index + 1}`;
        const expanded = open === index;
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: items have no ids; order is the identity
          <div key={index} className="border-border border-b last:border-b-0">
            <div className="flex h-8 items-center gap-1 pr-1">
              <button
                type="button"
                aria-expanded={expanded}
                onClick={() => setOpen(expanded ? null : index)}
                className="flex h-full min-w-0 flex-1 items-center gap-1 pl-1 text-left"
              >
                <ChevronRight
                  className="size-3 shrink-0 text-(--fr-text-muted) transition-transform"
                  style={{ transform: expanded ? "rotate(90deg)" : undefined }}
                />
                <span className="truncate">{name}</span>
              </button>
              {!locked && (
                <>
                  <IconButton
                    label="Move up"
                    onClick={() => move(index, index - 1)}
                  >
                    <ArrowUp className="size-3" />
                  </IconButton>
                  <IconButton
                    label="Move down"
                    onClick={() => move(index, index + 1)}
                  >
                    <ArrowDown className="size-3" />
                  </IconButton>
                  <IconButton
                    label="Remove"
                    onClick={() => {
                      setItems(
                        items.filter((_, i) => i !== index),
                        0,
                      );
                      setOpen(null);
                    }}
                  >
                    <Trash2 className="size-3" />
                  </IconButton>
                </>
              )}
            </div>
            {expanded && (
              <div className="pb-2">
                <Fields fields={field.fields} base={`${path}.${index}`} />
              </div>
            )}
          </div>
        );
      })}
      {items.length === 0 && (
        <p className="px-2.5 text-(--fr-text-muted)">Nothing yet.</p>
      )}
    </PanelSection>
  );
}

/** A small square button with an icon, named by `label`. */
export function IconButton({
  label,
  title,
  onClick,
  children,
}: {
  label: string;
  /** A tooltip, when the icon alone may not say enough. */
  title?: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={title}
      onClick={onClick}
      className="flex size-6 items-center justify-center rounded-md text-(--fr-text-muted) hover:bg-input hover:text-foreground"
    >
      {children}
    </button>
  );
}

export function Fields({ fields, base }: { fields: Field[]; base?: string }) {
  const { props } = useNode((node) => ({ props: node.data.props as Props }));
  const paths = useContext(ContentPathsContext);
  const shown = (field: Field) => {
    if (
      paths &&
      !contentShown(
        field,
        base ? `${base}.${field.key}` : field.key,
        paths,
        props,
      )
    )
      return false;
    if (!field.when) return true;
    const [key, values] = field.when;
    const value = getPath(props, base ? `${base}.${key}` : key);
    return values.includes(
      typeof value === "string" || typeof value === "boolean"
        ? String(value)
        : "",
    );
  };
  return (
    <>
      {fields.filter(shown).map((field) => {
        const path = base ? `${base}.${field.key}` : field.key;
        switch (field.type) {
          case "text":
            return (
              <TextField
                key={path}
                path={path}
                label={field.label}
                multiline={field.multiline}
                placeholder={field.placeholder}
                parse={field.parse}
              />
            );
          case "code":
            return (
              <CodeField
                key={path}
                path={path}
                label={field.label}
                max={field.max}
                validate={field.validate}
                hint={field.hint}
              />
            );
          case "markdown":
            return <MarkdownField key={path} path={path} label={field.label} />;
          case "link":
            return (
              <div key={path}>
                <TextField path={`${path}.label`} label={field.label} />
                {!paths && <HrefField path={`${path}.href`} label="Link to" />}
              </div>
            );
          case "href":
            return <HrefField key={path} path={path} label={field.label} />;
          case "image":
            return (
              <ImageField
                key={path}
                path={path}
                label={field.label}
                optional={field.optional && !paths}
                srcOnly={field.srcOnly}
              />
            );
          case "choice":
            return (
              <ChoiceField
                key={path}
                path={path}
                label={field.label}
                options={field.options}
              />
            );
          case "number":
            return (
              <NumberField
                key={path}
                path={path}
                label={field.label}
                min={field.min}
                max={field.max}
                integer={field.integer}
              />
            );
          case "toggle":
            return (
              <ToggleField
                key={path}
                path={path}
                label={field.label}
                fallback={field.fallback}
                labels={field.labels}
              />
            );
          case "icon":
            return (
              <ChoiceField
                key={path}
                path={path}
                label={field.label}
                options={featureIconOptions}
              />
            );
          case "form":
            return (
              <FormPickerField key={path} path={path} label={field.label} />
            );
          case "term":
            return (
              <TermPickerField key={path} path={path} label={field.label} />
            );
          case "video": {
            const at = (key: string) => (path ? `${path}.${key}` : key);
            return (
              <VideoSourceField
                key={path || "video"}
                path={path}
                link={
                  <TextField
                    path={at("url")}
                    label={field.label}
                    placeholder={field.placeholder}
                    parse={field.parse}
                  />
                }
                poster={
                  <ImageField path={at("poster")} label="Poster" optional />
                }
              />
            );
          }
          case "list":
            // Lists inside list items render inline, without their own section.
            return <ListField key={path} field={field} path={path} />;
          case "store":
            return (
              <StoreField
                key={path}
                path={path}
                label={field.label}
                pick={field.pick}
                empty={field.empty}
              />
            );
          case "reviewed":
            return <ReviewedField key={path} path={path} label={field.label} />;
          case "event":
            return (
              <EventPickField key={path} path={path} label={field.label} />
            );
          default:
            return null;
        }
      })}
    </>
  );
}

/** The panel: plain fields under "Content", then a section per list or Markdown body. */
export function SchemaSettings({
  title,
  fields,
  bound,
}: {
  title: string;
  fields: Field[];
  bound?: (props: Props) => Record<string, string>;
}) {
  const { props } = useNode((node) => ({ props: node.data.props as Props }));
  const paths = useContext(ContentPathsContext);
  const own = (field: Field) =>
    field.type === "list" || field.type === "markdown";
  const plain = fields.filter(
    (field) =>
      !own(field) && (!paths || showsContent(field, field.key, paths, props)),
  );
  const lists = fields.filter(own);
  if (
    paths &&
    !fields.some((field) => contentShown(field, field.key, paths, props))
  )
    return <NoContentNote />;
  return (
    <BoundContext.Provider value={bound ? bound(props) : {}}>
      {plain.length > 0 && (
        <PanelSection title={title}>
          <Fields fields={plain} />
        </PanelSection>
      )}
      <Fields fields={lists} />
    </BoundContext.Provider>
  );
}
