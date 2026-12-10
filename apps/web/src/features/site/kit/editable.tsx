/*
 * Inline editing for the site's section blocks. A section keeps its content in
 * nested props (a title, a list of cards each with a link), and these
 * components read and write one of them by path, like "cards.2.title". On the
 * published page they render plain markup; in the editor a double-click edits
 * text in place and links stop navigating.
 */
import { useNode } from "@craftjs/core";
import {
  boundField,
  type DataField,
  emptyFieldsIn,
  type FieldUse,
  type FormDefinition,
  type FormScreenKind,
  fieldTokensIn,
  fieldValue,
  hiddenNote,
  inlineMarkdownFormat,
  inlineMarkdownPlain,
  isMarkdownFormat,
  isSitePath,
  type NavMode,
  overlayNameFromHref,
  type PageAlternate,
  type PageData,
  pageDataOf,
  resolveFieldTokens,
  type ShownSiteStatus,
  type SiteCommunity,
  type SiteCourse,
  type SiteEvents,
  type SiteNewsletter,
  type SiteStore,
  shownWords,
} from "@repo/contracts";
import { useRouter } from "@tanstack/react-router";
import {
  type AnchorHTMLAttributes,
  type CSSProperties,
  createContext,
  type ElementType,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  type Ref,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { InlineValue } from "../../../components/rich-text/inline";
import { TermSegments, useTermPlan } from "../../glossary/links";
import { useCanvasEditors } from "./canvas-text";
import { contentText, useContentOnly } from "./content-only";
import { ButtonArrow } from "./glyph";
import { type InlineLink, InlineMarkdown } from "./inline-text";
import { useMediaImage } from "./media";
import {
  CharReveal,
  CountUp,
  FillText,
  useEditing,
  useInViewRef,
} from "./motion";
import { markBlock, PreviewMarks } from "./preview-marks";
import { mergeRefs } from "./refs";

export { Line, Reveal, useEditing, useInViewRef } from "./motion";

/**
 * Where a block renders: which header mode the page asked for, whether it is a
 * shared part, and whether it's being edited on the live site (laid out as
 * visitors see it) rather than in the editor's canvas.
 */
export const SiteContext = createContext<{
  nav: NavMode;
  part: boolean;
  live?: boolean;
  /**
   * The languages this page is published in, for the footer's switcher
   * (PRD 54); only on the public site, and only with more than one.
   */
  languages?: PageAlternate[];
  /** The language of the page on screen. */
  language?: string;
  /**
   * A preview link's draft (PRD 81, part B): the Form block runs its
   * preview, which sends nothing.
   */
  preview?: boolean;
  /**
   * Inside a form's designed screen (PRD 87, part A), which one: its Page
   * root sits in the page around it, so breakpoints follow that page's
   * width, and its links can act on the form.
   */
  screen?: FormScreenKind;
  /**
   * An overlay's content (PRD 88): its Page root sits in the overlay's
   * frame, whose box is its container: breakpoints follow the frame's
   * width (the screen's, full screen).
   */
  overlay?: boolean;
  /**
   * The editor's Teaser screen (PRD 88, part C): the overlay's Page root
   * draws its teaser canvas instead of its layers.
   */
  teaser?: boolean;
  /**
   * A form to draw where a Form block has none chosen: the new-overlay
   * gallery shows each starter with the form it will make.
   */
  formSample?: FormDefinition;
  /**
   * The new-overlay gallery's cards (PRD 95, part B): Social proof and
   * What's new show a sample count and entry, not the site's.
   */
  samples?: boolean;
  /**
   * The coming soon or maintenance page on screen instead of the site
   * (PRD 92): its launch or back-by time, for the countdown.
   */
  siteStatus?: ShownSiteStatus;
  /**
   * On a store page (PRD 93): the product or category it shows, and the
   * store's currency. The store's blocks read it; elsewhere they show what
   * their own settings pick.
   */
  store?: SiteStore;
  /**
   * On a course page, a lesson or /courses (PRD 99): the course, the
   * lesson the page is, or the list. The course blocks and the player read
   * it; elsewhere the blocks show a sample in the editor.
   */
  course?: SiteCourse;
  /**
   * On a community address (PRD 102): the community's base address and
   * what this one shows. The Reviews block (PRD 129) shows the community's
   * reviews on its home only.
   */
  community?: SiteCommunity;
  /**
   * On a newsletter address (PRD 100): the post or the archive's first
   * page. The newsletter's blocks read it; elsewhere they fetch the archive.
   */
  newsletter?: SiteNewsletter;
  /**
   * On an events address (PRD 147): the event or the list. The event
   * blocks read it; elsewhere they fetch the list.
   */
  events?: SiteEvents;
  /**
   * A component's main on its own canvas (PRD 78), when it isn't a
   * section: drawn centred at the width it had where it was made (or its
   * own, up to 640px), not across the page.
   */
  main?: { width?: number };
}>({
  nav: "light",
  part: false,
});
export const useSite = () => useContext(SiteContext);

/**
 * The items this page shows, for the fields in its layers (PRD 155): the
 * event on an event's page, or the one the editor previews.
 */
export function usePageData(): PageData | undefined {
  const { events } = useSite();
  return useMemo(() => pageDataOf(events), [events]);
}

/**
 * A prop that may be bound to a field (an Image's `{event.cover}`, a
 * Button's `{event.register}`): its value on this page, the field, and why
 * it's hidden on the site when the item has none.
 */
export function useBoundValue(raw: string | undefined): {
  value: string;
  use?: FieldUse;
  hidden?: string;
} {
  const data = usePageData();
  const use = boundField(raw);
  if (!use) return { value: raw ?? "" };
  const value = fieldValue(use, data);
  if (value === undefined) return { value: "", use };
  return value === "" && use.field
    ? { value, use, hidden: hiddenNote([use.field]) }
    : { value, use };
}

/** Words with their plan figures and fields filled in, and what hides them. */
export function useFieldWords(
  raw: string,
  mode: "plain" | "inline" = "plain",
): { text: string; empty: DataField[]; data: PageData | undefined } {
  const data = usePageData();
  return {
    text: resolveFieldTokens(shownWords(raw), data, mode),
    empty: emptyFieldsIn(raw, data),
    data,
  };
}

/**
 * Plain words with their fields marked, for the canvas: each value has a
 * dotted underline and says which field it is.
 */
function FieldMarks({ raw, data }: { raw: string; data: PageData }) {
  const uses = fieldTokensIn(raw);
  const parts: ReactNode[] = [];
  let rest = shownWords(raw);
  for (const [index, use] of uses.entries()) {
    const at = rest.indexOf(use.token);
    if (at < 0) continue;
    if (at > 0) parts.push(rest.slice(0, at));
    const value = use.field ? fieldValue(use, data) : undefined;
    parts.push(
      <span
        key={`${use.token}-${index}`}
        className="site-field"
        data-field-missing={value === undefined || undefined}
        title={
          use.field
            ? `${use.field.label}, from the ${use.source}`
            : `${use.token} isn't a field`
        }
      >
        {value === undefined
          ? use.token
          : resolveFieldTokens(use.token, data, "plain")}
      </span>,
    );
    rest = rest.slice(at + use.token.length);
  }
  if (rest) parts.push(rest);
  return <>{parts}</>;
}

type Props = Record<string, unknown>;

export function getPath(source: unknown, path: string): unknown {
  let value: unknown = source;
  for (const key of path.split(".")) {
    if (value === null || typeof value !== "object") return undefined;
    value = (value as Props)[key];
  }
  return value;
}

/** Writes into a draft of the props (inside Craft's setProp). */
export function setPath(target: Props, path: string, value: unknown) {
  const keys = path.split(".");
  let node: Props = target;
  keys.slice(0, -1).forEach((key, index) => {
    const next = node[key];
    if (next === null || typeof next !== "object") {
      node[key] = /^\d+$/.test(keys[index + 1] ?? "") ? [] : {};
    }
    node = node[key] as Props;
  });
  const last = keys.at(-1);
  if (last !== undefined) node[last] = value;
}

/** The id of a block's Markdown box in the Style panel, so the canvas can focus it. */
export const markdownFieldId = (node: string, path: string) =>
  `markdown-${node}-${path.replaceAll(".", "-")}`;

/**
 * Puts the cursor in a panel field by id. The panel loads on demand, so it
 * may take a few frames to be there.
 */
export function focusPanelField(id: string, tries = 30) {
  requestAnimationFrame(() => {
    const field = document.getElementById(id);
    if (field) field.focus();
    else if (tries > 0) focusPanelField(id, tries - 1);
  });
}

/** ⌘S (Ctrl+S): the page's save, which text being edited passes on. */
const savesPage = (event: KeyboardEvent) =>
  (event.metaKey || event.ctrlKey) &&
  !event.altKey &&
  !event.shiftKey &&
  event.key.toLowerCase() === "s";

/** A prop of the current block by path, and a setter for it. */
export function useBlockProp<T>(path: string) {
  const { value, actions } = useNode((node) => ({
    value: getPath(node.data.props, path) as T | undefined,
  }));
  return [
    value,
    (next: T, debounce?: number) =>
      actions.setProp((props: Props) => setPath(props, path, next), debounce),
  ] as const;
}

/**
 * Connects a section's root element to the editor (select, hover, drag). On
 * the live site it carries the block's mark while a test is previewed.
 */
export function useBlockRoot<T extends HTMLElement>() {
  const {
    id,
    connectors: { connect, drag },
  } = useNode();
  const enabled = useEditing();
  const marks = useContext(PreviewMarks);
  return useCallback(
    (element: T | null) => {
      if (!element) return;
      if (enabled) connect(drag(element));
      else markBlock(element, id, marks);
    },
    [connect, drag, enabled, id, marks],
  );
}

type TextEffect = "fill" | "chars" | "count";

/**
 * Text kept in a prop, edited in place: double-click, then Escape, Enter or
 * click away to stop. Body text takes Enter as a new line (⌘Enter stops);
 * a heading takes Shift+Enter as one; one-line text (a button's label) takes
 * none. Empty text renders nothing on the published page.
 * Plan tokens ("{plan.team.price}") show filled in from billing.ts, and as
 * typed while editing.
 *
 * With `formattable` (a Text block, PRD 97 part B) the text can hold bold,
 * italic, code and links: on the canvas it edits with a menu over the
 * selection, and once anything is formatted it's kept as inline Markdown with
 * the block's `format: "markdown"`. Without that flag it's plain text, shown
 * as typed. Effects show its words without the formatting. Until the
 * canvas's editors load (or if they can't), formatted text isn't typed into
 * as plain text, which would show its Markdown: a double-click goes to its
 * field in the panel instead.
 *
 * A content editor (PRD 83, part B) types only in a layer's words (its
 * content paths): other text, like a command, stays as it is. Their text
 * keeps its format: formatted text edits with the menu, without adding
 * links, and plain text stays plain.
 */
export function EText({
  path,
  as: Tag = "span",
  className: classNameProp,
  style,
  multiline = false,
  placeholder = "Add text",
  effect,
  fill,
  rootRef,
  attributes,
  bound,
  heading: headingProp,
  formattable = false,
  insideLink = false,
}: {
  path: string;
  as?: ElementType;
  className?: string;
  style?: CSSProperties;
  multiline?: boolean;
  /** Enter finishes it, Shift+Enter breaks the line (default: an h1–h6). */
  heading?: boolean;
  placeholder?: string;
  /** On the published page: a scroll-linked colour fill, a per-letter reveal, or a counter. */
  effect?: TextEffect;
  /** For the fill effect: the colours letters start and end in. */
  fill?: { from: string; to: string };
  /** Called with the element (a layer connects itself to the editor here). */
  rootRef?: (element: HTMLElement | null) => void;
  /** Extra attributes for the element, like data-reveal. */
  attributes?: Record<string, string | undefined>;
  /**
   * Text the block fills in itself instead of the prop (a pricing card's
   * price, from billing.ts). It can't be edited on the canvas.
   */
  bound?: string;
  /** Bold, italic, code and links, kept as inline Markdown (a Text block). */
  formattable?: boolean;
  /** Inside a link box: its own links show as words, and none are added. */
  insideLink?: boolean;
}) {
  const enabled = useEditing();
  const [value, setValue] = useBlockProp<string>(path);
  const [format] = useBlockProp<string>("format");
  const raw = bound ?? (typeof value === "string" ? value : "");
  const markdown =
    formattable && bound === undefined && isMarkdownFormat(format);
  // As the link checks read it (shownWords): plan tokens filled in, then the
  // page's fields (PRD 155), escaped in formatted words.
  const {
    text,
    empty: emptyFields,
    data,
  } = useFieldWords(raw, markdown ? "inline" : "plain");
  // A field this page's item leaves empty hides the layer on the site.
  const fieldHidden = emptyFields.length > 0 ? hiddenNote(emptyFields) : null;
  const { id, selected, actions, words } = useNode((node) => ({
    selected: node.events.selected,
    words: contentText(node.data.name, node.data.props as Props, path),
  }));
  const contentOnly = useContentOnly();
  // Text a content editor can't change: not typed in at all.
  const fixed = contentOnly && !words;
  const canvasEditors = useCanvasEditors();
  // Formatted, with no formatting editor to type it in.
  const panelOnly = markdown && !canvasEditors;
  // "rich" with the canvas's formatting editor, else plain text. A content
  // editor's plain text stays plain: formatting it would change its format.
  const rich = formattable && !!canvasEditors && (!contentOnly || markdown);
  const [editing, setEditingState] = useState<false | "plain" | "rich">(false);
  const setEditing = (on: boolean) =>
    setEditingState(on ? (rich ? "rich" : "plain") : false);
  // Where the double-click was, for the formatting editor's cursor.
  const focusAt = useRef<{ x: number; y: number } | null>(null);
  const ref = useRef<HTMLElement | null>(null);
  // Saves what's being typed, when editing.
  const finish = useRef(() => {});
  const heading =
    headingProp ?? (typeof Tag === "string" && /^h[1-6]$/.test(Tag));
  // Glossary terms this text links (PRD 96): the page's plan decides, so
  // the first mention on the page links and its cap holds across blocks.
  const termPlan = useTermPlan();
  const planned =
    path === "text" && bound === undefined && !markdown
      ? termPlan?.plan.text.get(id)
      : undefined;
  const segments =
    planned &&
    planned
      .map((segment) => (typeof segment === "string" ? segment : segment.text))
      .join("") === text
      ? planned
      : undefined;
  const linked = segments ? (
    <TermSegments
      segments={segments}
      editor={termPlan?.editor}
      onSkip={termPlan?.onSkip}
    />
  ) : null;

  // Kept current after each commit, never during render, so a render
  // React throws away can't leave a stale one behind.
  useLayoutEffect(() => {
    finish.current = () => {
      if (editing === "plain") commit();
      else if (editing) setEditing(false);
    };
  });
  // Choosing something else ends the edit and keeps what was typed: the
  // selection moves before the blur that would have saved it.
  useEffect(() => {
    if (!selected) finish.current();
  }, [selected]);
  useEffect(() => {
    const element = ref.current;
    if (!element || editing !== "plain") return;
    // The section is draggable; while typing, dragging would steal the selection.
    const handle = element.closest<HTMLElement>('[draggable="true"]');
    handle?.setAttribute("draggable", "false");
    element.focus();
    const range = document.createRange();
    range.selectNodeContents(element);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    return () => handle?.setAttribute("draggable", "true");
  }, [editing]);

  // Formatted words, with the site's links unless already inside one.
  const link: InlineLink | null = insideLink ? null : siteInlineLink;
  const formatted = markdown ? (
    <InlineMarkdown text={text} link={link} />
  ) : null;
  const mdClass = markdown
    ? [classNameProp, "site-md"].filter(Boolean).join(" ")
    : classNameProp;

  if (!enabled) {
    if (!text || fieldHidden) return null;
    // Authored line breaks show as they do in the editor (kit/site.css).
    const className = multiline
      ? [mdClass, "site-lines"].filter(Boolean).join(" ")
      : mdClass;
    // Effects work letter by letter on the words alone.
    const words = markdown ? inlineMarkdownPlain(text) : text;
    if (effect === "fill")
      return (
        <FillText
          as={Tag}
          className={className}
          style={style}
          text={words}
          {...fill}
          rootRef={rootRef}
          attributes={attributes}
        />
      );
    if (effect === "chars")
      return (
        <CharReveal
          as={Tag}
          className={className}
          style={style}
          text={words}
          rootRef={rootRef}
          attributes={attributes}
        />
      );
    if (effect === "count")
      return (
        <CountUp
          as={Tag}
          className={className}
          style={style}
          text={words}
          rootRef={rootRef}
          attributes={attributes}
        />
      );
    return (
      <Tag ref={rootRef} className={className} style={style} {...attributes}>
        {formatted ?? linked ?? text}
      </Tag>
    );
  }

  /**
   * Saves the formatting editor's text and whether it's Markdown, as one
   * step. A content editor's text stays Markdown, as it was.
   */
  function save(next: InlineValue) {
    try {
      actions.setProp((props: Props) => {
        setPath(props, path, next.text);
        if (contentOnly) return;
        if (next.markdown) props.format = inlineMarkdownFormat;
        else delete props.format;
      });
    } catch {
      // The block was removed while it was being typed in.
    }
  }

  const InlineText = canvasEditors?.InlineText;
  if (editing === "rich" && InlineText)
    return (
      <InlineText
        as={Tag}
        value={raw}
        markdown={markdown}
        multiline={multiline}
        heading={heading}
        className={classNameProp}
        style={style}
        attributes={attributes}
        rootRef={mergeRefs(ref, rootRef)}
        label={placeholder}
        // A content editor keeps the links there are and adds none.
        insideLink={insideLink || contentOnly}
        focusAt={focusAt.current}
        onChange={save}
        onDone={() => setEditing(false)}
      />
    );

  function commit() {
    const element = ref.current;
    let next = "";
    if (element) {
      // innerText keeps typed line breaks but applies text-transform, so an
      // uppercase heading would save in capitals; read it with that off.
      const transform = element.style.textTransform;
      element.style.textTransform = "none";
      next = element.innerText;
      element.style.textTransform = transform;
    }
    setValue(multiline ? next : next.replace(/\n+/g, " ").trim());
    setEditing(false);
  }
  return (
    <Tag
      ref={mergeRefs(ref, rootRef)}
      {...attributes}
      className={editing ? classNameProp : mdClass}
      style={{ ...style, whiteSpace: multiline ? "pre-line" : undefined }}
      contentEditable={editing ? "plaintext-only" : undefined}
      suppressContentEditableWarning
      spellCheck={Boolean(editing)}
      data-editing={editing || undefined}
      data-empty={!text && !editing ? true : undefined}
      data-placeholder={placeholder}
      data-bound={bound !== undefined || undefined}
      data-field-hidden={(fieldHidden && !editing) || undefined}
      title={
        bound !== undefined
          ? "Set by billing.ts"
          : fixed
            ? "Only an admin can change this"
            : panelOnly
              ? "Formatted text: edit it in the panel's Text field"
              : (fieldHidden ?? undefined)
      }
      onDoubleClick={(event: MouseEvent) => {
        event.stopPropagation();
        focusAt.current = { x: event.clientX, y: event.clientY };
        if (bound !== undefined || fixed) return;
        if (panelOnly) focusPanelField(markdownFieldId(id, path));
        else setEditing(true);
      }}
      onBlur={() => editing && commit()}
      onKeyDown={(event: KeyboardEvent<HTMLElement>) => {
        if (!editing) return;
        // ⌘S keeps what was typed and goes on to save the page.
        if (savesPage(event)) {
          event.currentTarget.blur();
          return;
        }
        event.stopPropagation();
        if (event.key !== "Escape" && event.key !== "Enter") return;
        if (event.key === "Enter" && multiline) {
          const command = event.metaKey || event.ctrlKey;
          // A line break: Shift+Enter in a heading, Enter in body text.
          if (heading ? event.shiftKey && !command : !command) return;
        }
        event.preventDefault();
        event.currentTarget.blur();
      }}
    >
      {editing
        ? raw
        : (formatted ??
          linked ??
          (data && fieldTokensIn(raw).length > 0 ? (
            <FieldMarks raw={raw} data={data} />
          ) : (
            text
          )))}
    </Tag>
  );
}

/** A link in formatted text: the site's own, which stays put in the editor. */
const siteInlineLink: InlineLink = ({ href, children }) => (
  <SiteLink href={href}>{children}</SiteLink>
);

const isInternal = (href: string) => /^\/(?![/\\])/.test(href);

type SiteLinkProps = AnchorHTMLAttributes<HTMLAnchorElement> & {
  href: string;
  children?: ReactNode;
  ref?: Ref<HTMLAnchorElement>;
};

/**
 * A link on the site. Addresses on this site navigate in the app (with the
 * view transition); in the editor no link navigates.
 */
export function SiteLink(props: SiteLinkProps) {
  return <PageLink {...props} still={useEditing()} />;
}

/**
 * A site link outside the page's editors (the spotting layer, beside the
 * page): it navigates unless `still`.
 */
export function PageLink({
  href,
  children,
  onClick,
  still: enabled = false,
  ...rest
}: SiteLinkProps & { still?: boolean }) {
  const router = useRouter();
  const external = /^https?:\/\//i.test(href);
  // The app's own screens aren't for search engines to follow: a feature
  // page's Try it signs in to the demo (PRD 106).
  const screen = isInternal(href) && !isSitePath(href.split(/[?#]/)[0] ?? href);
  return (
    <a
      href={href || undefined}
      target={external ? "_blank" : undefined}
      rel={external ? "noreferrer" : screen ? "nofollow" : undefined}
      // It opens an overlay (PRD 79, part C).
      aria-haspopup={overlayNameFromHref(href) ? "dialog" : undefined}
      {...rest}
      onClick={(event) => {
        onClick?.(event);
        if (enabled) {
          event.preventDefault();
          return;
        }
        if (
          event.defaultPrevented ||
          !isInternal(href) ||
          event.button !== 0 ||
          event.metaKey ||
          event.ctrlKey ||
          event.shiftKey ||
          event.altKey
        )
          return;
        event.preventDefault();
        router.navigate({ href });
      }}
    >
      {children}
    </a>
  );
}

export type LinkValue = { label?: string; href?: string };
export type ButtonVariant =
  | "accent"
  | "light"
  | "dark"
  | "outline-light"
  | "outline-dark";

/**
 * A button's label in a 28px window over a copy of itself, which rolls up into
 * view on hover (kit/site.css .site-roll). The copy is hidden from readers.
 */
export function RollLabel({
  path,
  placeholder,
}: {
  path: string;
  placeholder?: string;
}) {
  const [value] = useBlockProp<string>(path);
  const { text } = useFieldWords(typeof value === "string" ? value : "");
  return (
    <span className="site-roll">
      <span className="site-roll-inner">
        <EText path={path} placeholder={placeholder} />
        <span aria-hidden="true">{text}</span>
      </span>
    </span>
  );
}

/**
 * A link kept in a prop as { label, href }. The label edits in place; the
 * address is set in the Style panel. As a button it is the template's button,
 * its label rolling on hover.
 */
export function ELink({
  path,
  variant,
  className,
  arrow = false,
  children,
  href,
  onClick,
}: {
  path: string;
  /** A pill button in this style; plain text link when left out. */
  variant?: ButtonVariant;
  className?: string;
  arrow?: boolean;
  children?: ReactNode;
  /** Where it goes when the block decides (a pricing card's checkout). */
  href?: string;
  onClick?: (event: MouseEvent<HTMLAnchorElement>) => void;
}) {
  const enabled = useEditing();
  const [value] = useBlockProp<LinkValue>(path);
  const link = useBoundValue(value?.href);
  const label = useFieldWords(value?.label ?? "");
  if (!enabled && !value?.label && !children) return null;
  // A link or words from a field the item leaves empty: not on the site.
  if (!enabled && (link.hidden || label.empty.length > 0)) return null;
  const pill = variant !== undefined;
  return (
    <SiteLink
      href={href ?? link.value}
      onClick={onClick}
      className={[pill ? "site-btn" : undefined, className]
        .filter(Boolean)
        .join(" ")}
      data-variant={variant}
    >
      {children}
      {pill ? (
        <RollLabel path={`${path}.label`} placeholder="Link" />
      ) : (
        <EText path={`${path}.label`} placeholder="Link" />
      )}
      {pill && arrow && <ButtonArrow />}
    </SiteLink>
  );
}

export type ImageValue = { src?: string; alt?: string };

/**
 * An image kept in a prop as { src, alt }, picked in the Style panel. It
 * fills its frame (object-fit: cover); "zoom" scales it in from 1.2 when it
 * comes into view.
 */
export function EImage({
  path,
  className,
  imgClassName,
  style,
  reveal,
  eager,
  children,
}: {
  path: string;
  className?: string;
  imgClassName?: string;
  style?: CSSProperties;
  reveal?: "zoom";
  eager?: boolean;
  children?: ReactNode;
}) {
  const enabled = useEditing();
  const [value] = useBlockProp<ImageValue>(path);
  const picture = useBoundValue(value?.src);
  const alt = useFieldWords(value?.alt ?? "").text;
  const src = picture.value;
  const ref = useInViewRef<HTMLImageElement>(reveal !== undefined && !enabled);
  const attributes = useMediaImage(src, alt, {
    eager,
    style: { width: "100%", height: "100%" },
  });
  return (
    <div
      className={className}
      style={{ position: "relative", overflow: "hidden", ...style }}
    >
      {src ? (
        <img
          ref={ref}
          {...attributes}
          alt={attributes.alt}
          data-reveal={reveal}
          className={imgClassName}
        />
      ) : (
        enabled && (
          <div
            style={{
              width: "100%",
              height: "100%",
              minHeight: 120,
              background:
                "repeating-linear-gradient(45deg, #11111110 0 10px, transparent 10px 20px)",
            }}
          />
        )
      )}
      {children}
    </div>
  );
}
