/*
 * The email's blocks on the site editor's canvas (PRD 146): Craft
 * components drawn by the server's own renderers (`@repo/emails/canvas`),
 * so a block on the canvas is the block in the inbox. Each has the layer's
 * name and icon, the rules for where it can go, and its Style panel, made
 * from its fields as the site's blocks are. Words are typed in place: a
 * double-click edits a heading, a text, a button or the footer's note.
 */
import {
  type Node as CraftNode,
  Element,
  type NodeData,
  type Nodes,
  type UserComponent,
  useEditor,
  useNode,
} from "@craftjs/core";
import {
  type EmailBlock,
  type EmailBlockName,
  type EmailBlockProps,
  type EmailLeafName,
  type EmailLeafView,
  emailBlockDisplayName,
  emailBlockProps,
  emailFooterSlot,
  emailImageShare,
  emailImageSrc,
  emailNodeSlot,
  emailSectionGroundLabels,
  emailSectionPaddingPx,
  emailSocialNetworks,
  escapeInlineMarkdown,
  inlineMarkdownPlain,
  isEmailLeaf,
} from "@repo/contracts";
import {
  Backdrop,
  Card,
  DesignedButton,
  DesignedColumns,
  DesignedHeading,
  DesignedMessage,
  DesignedSection,
  DesignedText,
  type DesignKit,
  designedColumnCell,
  designedFooterNote,
  designedLeaf,
  designedParagraphs,
  designedWidths,
  emailCanvasStyles,
  FooterLines,
  Logo,
  LookContext,
  lookOf,
  useLook,
  Words,
} from "@repo/emails/canvas";
import {
  Button,
  cn,
  PanelSection,
  PropertyRow,
  Segmented,
  SegmentedItem,
  Tooltip,
} from "@repo/ui";
import {
  AtSign,
  Columns2,
  Columns3,
  Heading,
  ImageIcon,
  ImageOff,
  LockKeyhole,
  type LucideIcon,
  Mail,
  MessageSquareText,
  Minus,
  MousePointerClick,
  MoveVertical,
  Newspaper,
  PanelBottom,
  RectangleHorizontal,
  RectangleVertical,
  ShoppingBag,
  Type,
} from "lucide-react";
import {
  Children,
  type CSSProperties,
  cloneElement,
  createContext,
  Fragment,
  isValidElement,
  type MouseEvent,
  type ReactElement,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { givenName } from "../editor/icons";
import { CardPicker } from "../email/card-picker";
import { useCanvasEditors } from "../site/kit/canvas-text";
import type { Field } from "../site/kit/fields";
import { SchemaSettings } from "../site/kit/fields";
import {
  canvasKit,
  EmailCardsContext,
  type EmailVariable,
  EmailWidthContext,
  useEmailFrame,
} from "./canvas";

/* What the blocks share ------------------------------------------------ */

/** The renderers' kit for this canvas: set by the email, read by each block. */
const EmailKitContext = createContext<DesignKit | null>(null);
const useKit = () => useContext(EmailKitContext) as DesignKit;

/**
 * Words the server writes for a message block as inline Markdown (PRD
 * 151: an abandoned checkout's cart), drawn in the email's own styles.
 */
export function KitMessage({ markdown }: { markdown: string }) {
  return <DesignedMessage markdown={markdown} kit={useKit()} />;
}

/** The sample a first name shows as on the canvas. */
export const sampleFirstName = "Sam";

/** Whether the canvas takes edits (false in view mode and the tests' render). */
function useEnabled() {
  return useEditor((state) => ({ enabled: state.options.enabled })).enabled;
}

/** A block's node: its id, props read as the render reads them, and its ref. */
function useBlock<N extends EmailBlockName>(name: N, draggable = true) {
  const { id, connectors, actions, selected, raw } = useNode((node) => ({
    selected: node.events.selected,
    raw: node.data.props,
  }));
  const props = useMemo(() => emailBlockProps(name, raw), [name, raw]);
  const enabled = useEnabled();
  const ref = (element: HTMLElement | null) => {
    if (!element) return;
    if (draggable) connectors.connect(connectors.drag(element));
    else connectors.connect(element);
  };
  return { id, ref, props, actions, selected, enabled };
}

/** Typing in place: on with a double-click, off when the block isn't chosen. */
function useTyping(selected: boolean, wrapper: HTMLElement | null) {
  const [typing, setTyping] = useState(false);
  const focusAt = useRef<{ x: number; y: number } | null>(null);
  const editors = useCanvasEditors();
  useEffect(() => {
    if (!selected) setTyping(false);
  }, [selected]);
  // While typing, the block doesn't drag: dragging would take the words.
  useEffect(() => {
    if (!typing || !wrapper) return;
    wrapper.setAttribute("draggable", "false");
    return () => wrapper.setAttribute("draggable", "true");
  }, [typing, wrapper]);
  return {
    typing: typing && !!editors,
    InlineText: editors?.InlineText,
    focusAt: focusAt.current,
    start: (event: MouseEvent) => {
      if (!editors) return;
      event.stopPropagation();
      focusAt.current = { x: event.clientX, y: event.clientY };
      setTyping(true);
    },
    stop: () => setTyping(false),
  };
}

/** The element a block draws in, marked for the tests and the checks. */
function useWrapper() {
  const [element, setElement] = useState<HTMLDivElement | null>(null);
  return { element, setElement };
}

/**
 * A value in words, as a chip with its sample; one the sample leaves
 * empty (an event with no doors time) shows its name, faded.
 */
function SlotChip({ variable }: { variable: EmailVariable }) {
  return (
    <Tooltip
      content={
        variable.sample
          ? (variable.hint ?? `${variable.label}, filled in as it sends`)
          : `${variable.label}: empty here, so it's left out`
      }
    >
      <span
        data-email-slot={variable.name}
        className={cn(
          "rounded-[4px] bg-[#0099ff26] px-1 text-[#0b6bcb] [box-decoration-break:clone]",
          !variable.sample && "italic opacity-70",
        )}
      >
        {variable.sample || variable.label}
      </span>
    </Tooltip>
  );
}

// Names are camelCase (`siteName`), not lower case only, and an event's
// fields are dotted (`event.when`, `event.start_time`).
const slotPattern = /(\{\{\s*[a-zA-Z_]+(?:\.[\w-]+)?\s*\}\})/;

/** Words with each `{{name}}` the email is given drawn as its chip. */
function withSlots(
  node: ReactNode,
  variables: readonly EmailVariable[],
): ReactNode {
  if (!variables.length) return node;
  if (typeof node === "string") {
    if (!slotPattern.test(node)) return node;
    return node.split(slotPattern).map((piece, index) => {
      const name = /^\{\{\s*([a-zA-Z_]+(?:\.[\w-]+)?)\s*\}\}$/.exec(piece)?.[1];
      const variable = name
        ? variables.find((each) => each.name === name)
        : undefined;
      return (
        // biome-ignore lint/suspicious/noArrayIndexKey: the words' own pieces
        <Fragment key={index}>
          {variable ? <SlotChip variable={variable} /> : piece}
        </Fragment>
      );
    });
  }
  if (Array.isArray(node))
    return Children.map(node, (child) =>
      withSlots(child as ReactNode, variables),
    );
  if (isValidElement<{ children?: ReactNode }>(node) && node.props.children)
    return cloneElement(
      node,
      undefined,
      withSlots(node.props.children, variables),
    );
  return node;
}

/** Markdown kept as typed, each `{{name}}` unescaped. */
const asMarkdown = (next: { text: string; markdown: boolean }) =>
  (next.markdown ? next.text : escapeInlineMarkdown(next.text)).replace(
    /\{\{([\w\\.-]+)\}\}/g,
    (_, name: string) => `{{${name.replaceAll("\\", "")}}}`,
  );

/** In edit mode, where a block has nothing to draw yet. */
function Placeholder({
  icon: Icon,
  children,
  tone = "neutral",
  style,
}: {
  icon: LucideIcon;
  children: ReactNode;
  tone?: "neutral" | "warning";
  style?: CSSProperties;
}) {
  return (
    <div
      data-email-placeholder
      className={cn(
        "flex min-h-14 items-center justify-center gap-2 rounded-md border border-dashed px-3 py-3 text-center font-sans text-[13px] leading-5",
        tone === "warning"
          ? "border-[#f5a524] bg-[#f5a52414] text-[#a15c07]"
          : // The section's own text colour, faded, so it reads on any ground.
            "border-current/30 bg-current/[0.04] text-current/70",
      )}
      style={{ margin: "0 0 16px", ...style }}
    >
      <Icon aria-hidden className="size-4 shrink-0" />
      <span>{children}</span>
    </div>
  );
}

/** A block's place on the canvas: its layer's element. */
function Block({
  id,
  wrapper,
  blockRef,
  onDoubleClick,
  children,
}: {
  id: string;
  wrapper: ReturnType<typeof useWrapper>;
  blockRef: (element: HTMLElement | null) => void;
  onDoubleClick?: (event: MouseEvent) => void;
  children: ReactNode;
}) {
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: a double-click types in place, as on the site's text; the panel's fields do the same from the keyboard
    <div
      ref={(element) => {
        blockRef(element);
        if (element !== wrapper.element) wrapper.setElement(element);
      }}
      data-email-node={id}
      onDoubleClick={onDoubleClick}
    >
      {children}
    </div>
  );
}

/* Layers ------------------------------------------------------------- */

const icons: Record<EmailBlockName, LucideIcon> = {
  EmailRoot: Mail,
  EmailSection: RectangleHorizontal,
  EmailColumns: Columns2,
  EmailColumn: RectangleVertical,
  EmailHeading: Heading,
  EmailText: Type,
  EmailImage: ImageIcon,
  EmailButton: MousePointerClick,
  EmailDivider: Minus,
  EmailSpacer: MoveVertical,
  EmailSocial: AtSign,
  EmailFooter: PanelBottom,
  EmailCard: Newspaper,
  EmailMessage: MessageSquareText,
  EmailPaywallBreak: LockKeyhole,
};
export const emailBlockIcon = (name: EmailBlockName) => icons[name];

/** What a layer says of itself after its name: its words, or its look. */
function hintFor(data: NodeData, nodes?: Nodes): string | undefined {
  const name = data.name as EmailBlockName;
  switch (name) {
    case "EmailSection": {
      const props = emailBlockProps(name, data.props);
      return props.ground === "card"
        ? undefined
        : emailSectionGroundLabels[props.ground];
    }
    case "EmailColumns": {
      const count = data.nodes.filter((id) => !nodes?.[id]?.data.hidden).length;
      return `${count} columns`;
    }
    case "EmailHeading":
      return emailBlockProps(name, data.props).text || undefined;
    case "EmailText":
    case "EmailFooter":
      return (
        inlineMarkdownPlain(emailBlockProps(name, data.props).text) || undefined
      );
    case "EmailButton":
      return emailBlockProps(name, data.props).label || undefined;
    case "EmailImage":
      return emailBlockProps(name, data.props).alt || undefined;
    case "EmailCard":
      return emailBlockProps(name, data.props).label || undefined;
    default:
      return undefined;
  }
}

/** Each block's layer: the name it was given or its own, a hint and its icon. */
function layerOf(name: EmailBlockName) {
  return (data: NodeData, nodes?: Nodes) => {
    const hint = hintFor(data, nodes)?.replace(/\s+/g, " ").slice(0, 60);
    const own = givenName(data);
    const icon =
      name === "EmailColumns" &&
      data.nodes.filter((id) => !nodes?.[id]?.data.hidden).length > 2
        ? Columns3
        : name === "EmailCard" && data.props.kind === "product"
          ? ShoppingBag
          : icons[name];
    return { name: own, hint: hint && hint !== own ? hint : undefined, icon };
  };
}

/* Where blocks go ------------------------------------------------------ */

const nameOf = (node: CraftNode) => node.data.name as string;
/** Blocks a section or a column holds: every leaf but the footer. */
const leafInside = (node: CraftNode) =>
  isEmailLeaf(nameOf(node)) && nameOf(node) !== "EmailFooter";

/* The email ------------------------------------------------------------ */

/**
 * The email: the inbox's ground, the card with the logo and the sections,
 * and the footer under it, fixed in place.
 */
/** A block holding others; its props are read from its node. */
type Holder = UserComponent<{ children?: ReactNode } & Record<string, unknown>>;

export const EmailRoot: Holder = ({ children }) => {
  const { connectors, empty } = useNode((node) => ({
    empty: node.data.nodes.length === 0,
  }));
  const enabled = useEnabled();
  const frame = useEmailFrame();
  const { cards } = useContext(EmailCardsContext);
  const view = frame.view;
  // With images off the logo's alt text, the site's name, takes its place.
  const look = useMemo(
    () =>
      lookOf(
        view === "images"
          ? { ...frame.design, logo: { ...frame.design.logo, src: "" } }
          : frame.design,
      ),
    [frame.design, view],
  );
  const kit = useMemo(() => {
    const base = canvasKit({
      origin: frame.origin,
      cards,
      design: frame.design,
    });
    return view === "images"
      ? {
          ...base,
          card: (...args: Parameters<DesignKit["card"]>) => {
            const card = base.card(...args);
            return isValidElement<{ image?: unknown }>(card)
              ? cloneElement(card as ReactElement<{ image?: unknown }>, {
                  image: null,
                })
              : card;
          },
        }
      : base;
  }, [frame.origin, frame.design, cards, view]);
  const styles = emailCanvasStyles(look, {
    origin: frame.origin,
    scope: "[data-email-root]",
    darkMode: view === "dark",
    phone: view === "phone",
  });
  return (
    <div
      ref={(element) => {
        if (element) connectors.connect(element);
      }}
      data-email-root
      data-email-view={view}
      // Links are drawn, never followed, on the canvas.
      onClickCapture={(event) => {
        if ((event.target as HTMLElement).closest("a")) event.preventDefault();
      }}
    >
      {/* The app's CSS reset outranks the email's own HTML: a centred
          table's align and a list's bullets are put back as an inbox
          draws them. */}
      <style>{`[data-email-root] table{border-collapse:separate}[data-email-root] table[align=center]{margin-left:auto;margin-right:auto}[data-email-root] ul{list-style:disc}[data-email-root] ol{list-style:decimal}[data-email-root] a{cursor:default}${styles}`}</style>
      <LookContext.Provider value={look}>
        <EmailKitContext.Provider value={kit}>
          <Backdrop look={look}>
            <Card look={look} designed>
              <Logo
                brand={{
                  name: frame.siteName || "Your site",
                  origin: frame.origin,
                }}
                look={look}
                designed
              />
              {children}
              {empty && enabled && (
                <div style={{ padding: "16px 32px 0" }}>
                  <Placeholder icon={RectangleHorizontal}>
                    Add a section from Insert, then blocks into it.
                  </Placeholder>
                </div>
              )}
            </Card>
            <Element id={emailFooterSlot} is={EmailFooter} />
          </Backdrop>
        </EmailKitContext.Provider>
      </LookContext.Provider>
    </div>
  );
};
EmailRoot.craft = {
  displayName: emailBlockDisplayName("EmailRoot"),
  rules: {
    canMoveIn: (incoming) =>
      incoming.every((node) => nameOf(node) === "EmailSection"),
  },
};
Object.assign(EmailRoot, { layer: layerOf("EmailRoot"), linkedLast: true });

/* Sections and columns ------------------------------------------------- */

export const EmailSection: Holder = ({ children }) => {
  const block = useBlock("EmailSection");
  const wrapper = useWrapper();
  const empty = useNode((node) => ({
    empty: node.data.nodes.length === 0,
  })).empty;
  const padding = emailSectionPaddingPx[block.props.padding];
  const width = designedWidths(padding);
  return (
    <Block id={block.id} wrapper={wrapper} blockRef={block.ref}>
      <EmailWidthContext.Provider value={{ padding, width }}>
        <DesignedSection ground={block.props.ground} padding={padding}>
          {children}
          {empty && block.enabled && (
            <Placeholder icon={RectangleHorizontal}>
              Drop blocks here, or add one from Insert.
            </Placeholder>
          )}
        </DesignedSection>
      </EmailWidthContext.Provider>
    </Block>
  );
};
EmailSection.craft = {
  displayName: emailBlockDisplayName("EmailSection"),
  rules: {
    canMoveIn: (incoming) =>
      incoming.every(
        (node) => leafInside(node) || nameOf(node) === "EmailColumns",
      ),
  },
};

export const EmailColumns: Holder = ({ children }) => {
  const block = useBlock("EmailColumns");
  const wrapper = useWrapper();
  return (
    <Block id={block.id} wrapper={wrapper} blockRef={block.ref}>
      <DesignedColumns>{children}</DesignedColumns>
    </Block>
  );
};
EmailColumns.craft = {
  displayName: emailBlockDisplayName("EmailColumns"),
  rules: {
    // Its own columns change places; none come from elsewhere.
    canMoveIn: (incoming, self) =>
      incoming.every(
        (node) =>
          nameOf(node) === "EmailColumn" && node.data.parent === self.id,
      ),
  },
};

export const EmailColumn: Holder = ({ children }) => {
  const { id, connectors, parent, empty } = useNode((node) => ({
    parent: node.data.parent,
    empty: node.data.nodes.length === 0,
  }));
  const enabled = useEnabled();
  // Where it sits in its row, of the columns drawn (hidden ones aren't).
  const { index, count } = useEditor((state) => {
    const siblings = (parent ? state.nodes[parent]?.data.nodes : []) ?? [];
    const shown = siblings.filter((each) => !state.nodes[each]?.data.hidden);
    return { index: Math.max(shown.indexOf(id), 0), count: shown.length || 1 };
  });
  const { padding } = useContext(EmailWidthContext);
  const width = designedWidths(padding, count);
  const cell = designedColumnCell(index, count);
  return (
    <td
      ref={(element) => {
        if (element) connectors.connect(connectors.drag(element));
      }}
      data-email-node={id}
      className={cell.className}
      width={cell.width}
      // biome-ignore lint/suspicious/noExplicitAny: valign is the email's own attribute, as the server writes it
      {...({ valign: cell.valign } as any)}
      style={cell.style}
    >
      <EmailWidthContext.Provider value={{ padding, width }}>
        {children}
        {empty && enabled && (
          <Placeholder icon={RectangleVertical}>Drop blocks here.</Placeholder>
        )}
      </EmailWidthContext.Provider>
    </td>
  );
};
EmailColumn.craft = {
  displayName: emailBlockDisplayName("EmailColumn"),
  rules: {
    canMoveIn: (incoming) => incoming.every(leafInside),
  },
};

/* Words ---------------------------------------------------------------- */

export const EmailHeading: UserComponent = () => {
  const block = useBlock("EmailHeading");
  const wrapper = useWrapper();
  const typing = useTyping(block.selected, wrapper.element);
  const { variables } = useEmailFrame();
  const { text, level, align } = block.props;
  let body: ReactNode = null;
  if (typing.typing && typing.InlineText) {
    const InlineText = typing.InlineText;
    body = (
      <DesignedHeading level={level} align={align}>
        <InlineText
          as="span"
          value={text}
          markdown={false}
          multiline={false}
          heading
          label="Heading"
          focusAt={typing.focusAt}
          onChange={(next) =>
            block.actions.setProp((props: Record<string, unknown>) => {
              props.text = next.text;
            })
          }
          onDone={typing.stop}
        />
      </DesignedHeading>
    );
  } else if (text.trim())
    body = (
      <DesignedHeading level={level} align={align}>
        {withSlots(text, variables)}
      </DesignedHeading>
    );
  else if (block.enabled)
    body = (
      <DesignedHeading level={level} align={align}>
        <span className="opacity-40">Add a heading</span>
      </DesignedHeading>
    );
  return (
    <Block
      id={block.id}
      wrapper={wrapper}
      blockRef={block.ref}
      onDoubleClick={block.enabled ? typing.start : undefined}
    >
      {body}
    </Block>
  );
};

export const EmailText: UserComponent = () => {
  const block = useBlock("EmailText");
  const wrapper = useWrapper();
  const typing = useTyping(block.selected, wrapper.element);
  const kit = useKit();
  const { variables } = useEmailFrame();
  const { text, style, align } = block.props;
  let body: ReactNode = null;
  if (typing.typing && typing.InlineText) {
    const InlineText = typing.InlineText;
    body = (
      <DesignedText
        style={style}
        align={align}
        paragraphs={[
          {
            gap: 0,
            parts: [
              <InlineText
                key="words"
                as="span"
                value={text}
                markdown
                multiline
                heading={false}
                label="Text"
                focusAt={typing.focusAt}
                onChange={(next) =>
                  block.actions.setProp((props: Record<string, unknown>) => {
                    props.text = asMarkdown(next);
                  })
                }
                onDone={typing.stop}
              />,
            ],
          },
        ]}
      />
    );
  } else if (inlineMarkdownPlain(text).trim()) {
    const runs = designedParagraphs(text, kit);
    body = (
      <DesignedText
        style={style}
        align={align}
        paragraphs={
          variables.length
            ? runs.map((run) => ({
                ...run,
                parts: [withSlots(run.parts, variables)],
              }))
            : runs
        }
      />
    );
  } else if (block.enabled)
    body = (
      <DesignedText
        style={style}
        align={align}
        paragraphs={[
          {
            gap: 0,
            parts: [
              <span key="empty" className="opacity-40">
                Double-click to write
              </span>,
            ],
          },
        ]}
      />
    );
  return (
    <Block
      id={block.id}
      wrapper={wrapper}
      blockRef={block.ref}
      onDoubleClick={block.enabled ? typing.start : undefined}
    >
      {body}
    </Block>
  );
};

/* Media and actions ------------------------------------------------------ */

const view = <N extends EmailLeafName>(
  id: string,
  name: N,
  props: EmailBlockProps<N>,
) => ({ id, name, props }) as EmailLeafView;

export const EmailImage: UserComponent = () => {
  const block = useBlock("EmailImage");
  const wrapper = useWrapper();
  const kit = useKit();
  const { width } = useContext(EmailWidthContext);
  const frame = useEmailFrame();
  const { src, alt, size, align } = block.props;
  const shown = Math.round(width * emailImageShare[size]);
  let body: ReactNode;
  if (!src.trim())
    body = block.enabled ? (
      <Placeholder icon={ImageIcon} style={{ width: shown, ...side(align) }}>
        Choose a picture in the panel
      </Placeholder>
    ) : null;
  else if (!emailImageSrc(src))
    body = block.enabled ? (
      <Placeholder icon={ImageOff} tone="warning">
        This picture's address can't be sent
      </Placeholder>
    ) : null;
  else if (frame.view === "images")
    body = <AltText alt={alt} width={shown} align={align} />;
  else
    body = designedLeaf(view(block.id, "EmailImage", block.props), kit, width);
  return (
    <Block id={block.id} wrapper={wrapper} blockRef={block.ref}>
      {body}
    </Block>
  );
};

/** What a reader with images off sees: a picture's alt text, in its place. */
function AltText({
  alt,
  width,
  align,
}: {
  alt: string;
  width: number;
  align: "left" | "center" | "right";
}) {
  return (
    <div
      data-email-alt
      className={cn(
        "flex min-h-16 items-center justify-center border border-dashed px-3 py-3 text-center font-sans text-[13px] leading-5",
        alt.trim()
          ? "border-[#8888885c] text-[#6b6b6b]"
          : "border-[#f5a524] bg-[#f5a52414] text-[#a15c07]",
      )}
      style={{ width, maxWidth: "100%", margin: "0 0 16px", ...side(align) }}
    >
      {alt.trim() || "No alt text: readers with images off see nothing here"}
    </div>
  );
}

/** A box's margins for its alignment. */
const side = (align: "left" | "center" | "right"): CSSProperties =>
  align === "center"
    ? { marginLeft: "auto", marginRight: "auto" }
    : align === "right"
      ? { marginLeft: "auto" }
      : {};

export const EmailButton: UserComponent = () => {
  const block = useBlock("EmailButton");
  const wrapper = useWrapper();
  const typing = useTyping(block.selected, wrapper.element);
  const kit = useKit();
  const { variables } = useEmailFrame();
  const { label, href, align, width } = block.props;
  const full = width === "full";
  let body: ReactNode;
  if (typing.typing && typing.InlineText) {
    const InlineText = typing.InlineText;
    body = (
      <DesignedButton href={href || "#"} align={align} full={full}>
        <InlineText
          as="span"
          value={label}
          markdown={false}
          multiline={false}
          heading
          insideLink
          label="Button"
          focusAt={typing.focusAt}
          onChange={(next) =>
            block.actions.setProp((props: Record<string, unknown>) => {
              props.label = next.text;
            })
          }
          onDone={typing.stop}
        />
      </DesignedButton>
    );
  } else if (label.trim() && href.trim() && slotPattern.test(label))
    // Words the email is given as it sends ("{{title}}") drawn as their sample.
    body = (
      <DesignedButton href={href} align={align} full={full}>
        {withSlots(label, variables)}
      </DesignedButton>
    );
  else if (label.trim() && href.trim())
    body = designedLeaf(view(block.id, "EmailButton", block.props), kit, 0);
  else if (block.enabled)
    // Drawn on the canvas all the same; Checks says what it lacks.
    body = (
      <div className="relative">
        <DesignedButton href="#" align={align} full={full}>
          {label.trim() || <span className="opacity-60">Button words</span>}
        </DesignedButton>
        {!href.trim() && (
          <span className="pointer-events-none absolute -top-1 right-0 rounded-sm bg-[#f5a524] px-1.5 py-0.5 font-sans font-[550] text-[11px] text-white leading-4">
            No link
          </span>
        )}
      </div>
    );
  else body = null;
  return (
    <Block
      id={block.id}
      wrapper={wrapper}
      blockRef={block.ref}
      onDoubleClick={block.enabled ? typing.start : undefined}
    >
      {body}
    </Block>
  );
};

export const EmailDivider: UserComponent = () => {
  const block = useBlock("EmailDivider");
  const wrapper = useWrapper();
  const kit = useKit();
  return (
    <Block id={block.id} wrapper={wrapper} blockRef={block.ref}>
      {designedLeaf(view(block.id, "EmailDivider", block.props), kit, 0)}
    </Block>
  );
};

export const EmailPaywallBreak: UserComponent = () => {
  const block = useBlock("EmailPaywallBreak");
  const wrapper = useWrapper();
  return (
    <Block id={block.id} wrapper={wrapper} blockRef={block.ref}>
      <div
        data-email-paywall-break=""
        style={{
          display: "flex",
          alignItems: "center",
          gap: 10,
          marginBlock: 16,
          paddingBlock: 8,
          paddingInline: 12,
          borderRadius: 6,
          border: "1px dashed #9ca3af",
          backgroundColor: "rgba(15, 23, 42, 0.04)",
          color: "#475569",
          fontSize: 12,
          fontWeight: 500,
          lineHeight: 1.4,
        }}
      >
        <LockKeyhole style={{ width: 14, height: 14, flexShrink: 0 }} />
        <span>Paywall break — only paid members read below this line</span>
      </div>
    </Block>
  );
};

export const EmailSpacer: UserComponent = () => {
  const block = useBlock("EmailSpacer");
  const wrapper = useWrapper();
  const kit = useKit();
  return (
    <Block id={block.id} wrapper={wrapper} blockRef={block.ref}>
      {designedLeaf(view(block.id, "EmailSpacer", block.props), kit, 0)}
    </Block>
  );
};

export const EmailSocial: UserComponent = () => {
  const block = useBlock("EmailSocial");
  const wrapper = useWrapper();
  const kit = useKit();
  return (
    <Block id={block.id} wrapper={wrapper} blockRef={block.ref}>
      {kit.socials.length ? (
        designedLeaf(view(block.id, "EmailSocial", block.props), kit, 0)
      ) : block.enabled ? (
        <Placeholder icon={AtSign}>
          No social links yet: add them in Styles
        </Placeholder>
      ) : null}
    </Block>
  );
};

export const EmailCard: UserComponent = () => {
  const block = useBlock("EmailCard");
  const wrapper = useWrapper();
  const kit = useKit();
  const { width } = useContext(EmailWidthContext);
  const { loading } = useContext(EmailCardsContext);
  const { kind, ref } = block.props;
  const [picking, setPicking] = useState(false);
  const drawn = ref.trim()
    ? designedLeaf(view(block.id, "EmailCard", block.props), kit, width)
    : null;
  const empty = (
    <Placeholder icon={kind === "product" ? ShoppingBag : Newspaper}>
      {ref.trim() ? (
        loading ? (
          "Drawing the card…"
        ) : (
          "This post or product isn't there any more: choose another"
        )
      ) : (
        <>
          A post or a product from your site.{" "}
          <button
            type="button"
            className="font-[550] text-[#0b6bcb] underline"
            onClick={() => setPicking(true)}
          >
            Choose one
          </button>
        </>
      )}
    </Placeholder>
  );
  const isEmpty =
    drawn === null ||
    (isValidElement<{ children?: ReactNode }>(drawn) &&
      drawn.type === Fragment &&
      drawn.props.children == null);
  return (
    <Block id={block.id} wrapper={wrapper} blockRef={block.ref}>
      {isEmpty ? (block.enabled ? empty : null) : drawn}
      {block.enabled && (
        <CardPicker
          open={picking}
          onOpenChange={setPicking}
          onPick={(card) =>
            block.actions.setProp((props: Record<string, unknown>) => {
              props.kind = card.kind;
              props.ref = card.ref;
              props.label = card.label;
            })
          }
        />
      )}
    </Block>
  );
};

/* The footer ----------------------------------------------------------- */

/**
 * A sample message as the email draws it (`Words`): the server's blocks (a
 * ticket's QR codes, "How was it?") when it has some, else its HTML, else
 * its text. With images off, each picture in its blocks is its alt text in
 * its place, as an image block's is.
 */
export function SampleMessage({
  body,
  html,
  blocks,
}: {
  body?: string;
  html?: string;
  blocks?: readonly EmailBlock[];
}) {
  const { view } = useEmailFrame();
  if (view !== "images" || !blocks?.some((block) => block.type === "image"))
    return <Words body={body} html={html} blocks={blocks} />;
  const parts: ReactNode[] = [];
  let run: EmailBlock[] = [];
  const words = () => {
    if (run.length) parts.push(<Words key={parts.length} blocks={run} />);
    run = [];
  };
  for (const block of blocks) {
    if (block.type !== "image") {
      run.push(block);
      continue;
    }
    words();
    parts.push(
      <AltText
        key={parts.length}
        alt={block.alt}
        width={block.width ?? 200}
        align="center"
      />,
    );
  }
  words();
  return <>{parts}</>;
}

/**
 * Where an account email's message goes (a reply's words, an order's
 * lines): written by the site as it sends, drawn here with a sample. It
 * moves, but it stays.
 */
export const EmailMessage: UserComponent = () => {
  const block = useBlock("EmailMessage");
  const wrapper = useWrapper();
  const { message } = useEmailFrame();
  return (
    <Block id={block.id} wrapper={wrapper} blockRef={block.ref}>
      {block.enabled ? (
        <div
          data-email-message
          className="relative rounded-sm outline-1 outline-current/25 outline-offset-4 outline-dashed"
        >
          {message ?? (
            <Placeholder icon={MessageSquareText}>
              The message goes here as it sends
            </Placeholder>
          )}
          <span className="pointer-events-none absolute -top-2.5 right-0 rounded-sm bg-[#0b6bcb] px-1.5 py-0.5 font-sans font-[550] text-[11px] text-white leading-4">
            Message, as it sends
          </span>
        </div>
      ) : (
        // Drawn as it sends, with nothing of the canvas's around it.
        message
      )}
    </Block>
  );
};

/**
 * Under the card: a note of the email's own, then why it came, the
 * unsubscribe link, the postal address and the social links, which are
 * always there. It never moves, hides or goes.
 */
export const EmailFooter: UserComponent = () => {
  const block = useBlock("EmailFooter", false);
  const wrapper = useWrapper();
  const typing = useTyping(block.selected, wrapper.element);
  const kit = useKit();
  const look = useLook();
  const frame = useEmailFrame();
  const { text, align } = block.props;
  let note: ReactNode = null;
  if (typing.typing && typing.InlineText) {
    const InlineText = typing.InlineText;
    note = (
      <InlineText
        as="span"
        value={text}
        markdown
        multiline
        heading={false}
        label="Footer note"
        focusAt={typing.focusAt}
        onChange={(next) =>
          block.actions.setProp((props: Record<string, unknown>) => {
            props.text = asMarkdown(next);
          })
        }
        onDone={typing.stop}
      />
    );
  } else if (inlineMarkdownPlain(text).trim())
    note = designedFooterNote(text, kit);
  else if (block.enabled)
    note = <span className="opacity-50">Double-click to add a note</span>;
  return (
    <Block
      id={block.id}
      wrapper={wrapper}
      blockRef={block.ref}
      onDoubleClick={block.enabled ? typing.start : undefined}
    >
      <FooterLines
        brand={{ origin: frame.origin }}
        look={look}
        reason={frame.reason}
        reasonLink={!!frame.reasonLink}
        links={frame.links}
        address={(
          frame.postalAddress || look.design.footer.postalAddress
        ).trim()}
        note={note}
        align={align}
      />
    </Block>
  );
};

/* Style panels --------------------------------------------------------- */

const alignOptions: [string, string][] = [
  ["left", "Left"],
  ["center", "Centre"],
  ["right", "Right"],
];

const fields: Partial<Record<EmailBlockName, Field[]>> = {
  EmailSection: [
    {
      type: "choice",
      key: "ground",
      label: "Ground",
      options: [
        ["card", "Card"],
        ["background", "Background"],
        ["accent", "Accent"],
      ],
    },
    {
      type: "choice",
      key: "padding",
      label: "Room",
      options: [
        ["none", "None (edge to edge)"],
        ["small", "Small"],
        ["medium", "Medium"],
        ["large", "Large"],
      ],
    },
  ],
  EmailHeading: [
    { type: "text", key: "text", label: "Words", placeholder: "Add a heading" },
    {
      type: "choice",
      key: "level",
      label: "Size",
      options: [
        ["h1", "Large"],
        ["h2", "Medium"],
        ["h3", "Small"],
      ],
    },
    { type: "choice", key: "align", label: "Align", options: alignOptions },
  ],
  EmailText: [
    {
      type: "text",
      key: "text",
      label: "Words",
      multiline: true,
      placeholder: "Double-click the text on the canvas to format it",
    },
    {
      type: "choice",
      key: "style",
      label: "Style",
      options: [
        ["body", "Body"],
        ["large", "Large"],
        ["small", "Small"],
        ["quote", "Quote"],
      ],
    },
    { type: "choice", key: "align", label: "Align", options: alignOptions },
  ],
  EmailImage: [
    { type: "image", key: "", label: "Picture" },
    { type: "href", key: "href", label: "Link" },
    {
      type: "choice",
      key: "size",
      label: "Size",
      options: [
        ["full", "Full"],
        ["medium", "Medium"],
        ["small", "Small"],
      ],
    },
    { type: "choice", key: "align", label: "Align", options: alignOptions },
  ],
  EmailButton: [
    { type: "text", key: "label", label: "Words", placeholder: "Read more" },
    { type: "href", key: "href", label: "Link" },
    { type: "choice", key: "align", label: "Align", options: alignOptions },
    {
      type: "choice",
      key: "width",
      label: "Width",
      options: [
        ["auto", "Fits its words"],
        ["full", "Full width"],
      ],
    },
  ],
  EmailSpacer: [
    {
      type: "choice",
      key: "size",
      label: "Height",
      options: [
        ["small", "Small"],
        ["medium", "Medium"],
        ["large", "Large"],
      ],
    },
  ],
  EmailSocial: [
    { type: "choice", key: "align", label: "Align", options: alignOptions },
  ],
  EmailFooter: [
    {
      type: "text",
      key: "text",
      label: "Note",
      multiline: true,
      placeholder: "Optional: a line of your own",
    },
    { type: "choice", key: "align", label: "Align", options: alignOptions },
  ],
};

/** A short line under a block's panel. */
function Note({ children }: { children: ReactNode }) {
  return (
    <p className="px-2.5 pb-2.5 text-(--fr-text-muted) leading-[1.6]">
      {children}
    </p>
  );
}

/** A row's columns: two or three, the last one's blocks kept when it goes. */
function ColumnsSettings() {
  const { id, columns } = useNode((node) => ({ columns: node.data.nodes }));
  const { actions, query } = useEditor();
  const count = columns.length;
  const setCount = (next: number) => {
    if (next > count)
      for (let at = count; at < next; at++) {
        const tree = query
          .parseReactElement(<Element is={EmailColumn} canvas />)
          .toNodeTree();
        actions.addNodeTree(tree, id);
      }
    else
      for (const extra of columns.slice(next).reverse()) {
        const keep = columns[next - 1];
        if (!keep) continue;
        for (const child of [...query.node(extra).get().data.nodes])
          actions.move(child, keep, query.node(keep).get().data.nodes.length);
        actions.delete(extra);
      }
  };
  return (
    <PanelSection title="Columns">
      <PropertyRow label="Columns">
        <Segmented
          type="single"
          aria-label="Columns"
          value={String(Math.min(Math.max(count, 2), 3))}
          onValueChange={(value) => value && setCount(Number(value))}
        >
          <SegmentedItem value="2">Two</SegmentedItem>
          <SegmentedItem value="3">Three</SegmentedItem>
        </Segmented>
      </PropertyRow>
      <Note>
        On a phone they stack, one under the other. A column that goes passes
        its blocks to the one before it.
      </Note>
    </PanelSection>
  );
}

function CardSettings() {
  const { raw, actions } = useNode((node) => ({ raw: node.data.props }));
  const props = emailBlockProps("EmailCard", raw);
  const [picking, setPicking] = useState(false);
  return (
    <PanelSection title="Card">
      <PropertyRow label={props.kind === "product" ? "Product" : "Post"}>
        <Button
          size="sm"
          variant="secondary"
          className="w-full min-w-0 justify-start"
          onClick={() => setPicking(true)}
        >
          <span className="truncate">{props.label || "Choose…"}</span>
        </Button>
      </PropertyRow>
      <Note>
        Drawn from the post or product as it is when the email goes: its
        picture, name and summary or price.
      </Note>
      <CardPicker
        open={picking}
        onOpenChange={setPicking}
        onPick={(card) =>
          actions.setProp((next: Record<string, unknown>) => {
            next.kind = card.kind;
            next.ref = card.ref;
            next.label = card.label;
          })
        }
      />
    </PanelSection>
  );
}

const notes: Partial<Record<EmailBlockName, ReactNode>> = {
  EmailColumn:
    "A column of its row. Drag blocks into it; reorder the columns in Layers.",
  EmailDivider: "A thin line across, in the brand's border colour.",
  EmailSocial: `Your brand's social links (${Object.values(emailSocialNetworks).slice(0, 3).join(", ")}…), set in Styles.`,
  EmailFooter:
    "It says why they're getting it; marketing email adds the unsubscribe link and your postal address. The footer can't be moved or removed.",
  EmailMessage:
    "The words this email carries (a reply, an order's lines), written as it sends. Move it where it reads best; it can't be removed.",
  EmailPaywallBreak:
    "Everything above this line stays free on the web and in free subscriber emails. Everything below it is sealed server-side for readers who don't pass the post's lock.",
};

/** Attaches each block's Style panel, as the site's blocks have theirs. */
/** A button's, its link fixed when it's the email's action link. */
function ButtonSettings() {
  const { slot } = useNode((node) => ({ slot: emailNodeSlot(node.data) }));
  const all = fields.EmailButton ?? [];
  if (slot !== "url") return <SchemaSettings title="Button" fields={all} />;
  return (
    <>
      <SchemaSettings
        title="Action button"
        fields={all.filter((field) => field.key !== "href")}
      />
      <Note>
        The email's action link (resetting the password, confirming the
        address): its link is filled in for each reader as it sends, so it
        stays. Change its words and look.
      </Note>
    </>
  );
}

function withSettings(name: EmailBlockName, component: UserComponent) {
  const own = fields[name];
  const note = notes[name];
  const settings =
    name === "EmailColumns"
      ? ColumnsSettings
      : name === "EmailCard"
        ? CardSettings
        : name === "EmailButton"
          ? ButtonSettings
          : own
            ? () => (
                <>
                  <SchemaSettings
                    title={emailBlockDisplayName(name)}
                    fields={own}
                  />
                  {note && <Note>{note}</Note>}
                </>
              )
            : note
              ? () => (
                  <PanelSection title={emailBlockDisplayName(name)}>
                    <Note>{note}</Note>
                  </PanelSection>
                )
              : undefined;
  component.craft = {
    ...component.craft,
    displayName: emailBlockDisplayName(name),
    ...(name === "EmailFooter"
      ? { rules: { ...component.craft?.rules, canDrag: () => false } }
      : {}),
    related: settings ? { settings } : undefined,
  };
  Object.assign(component, { layer: layerOf(name) });
  return component;
}

/** The email's blocks by the names designs store. */
export const emailResolver = Object.fromEntries(
  (
    [
      ["EmailRoot", EmailRoot],
      ["EmailSection", EmailSection],
      ["EmailColumns", EmailColumns],
      ["EmailColumn", EmailColumn],
      ["EmailHeading", EmailHeading],
      ["EmailText", EmailText],
      ["EmailImage", EmailImage],
      ["EmailButton", EmailButton],
      ["EmailDivider", EmailDivider],
      ["EmailSpacer", EmailSpacer],
      ["EmailSocial", EmailSocial],
      ["EmailFooter", EmailFooter],
      ["EmailCard", EmailCard],
      ["EmailMessage", EmailMessage],
      ["EmailPaywallBreak", EmailPaywallBreak],
    ] as [EmailBlockName, UserComponent][]
  ).map(([name, component]) => [
    name,
    name === "EmailRoot"
      ? Object.assign(component, { layer: layerOf(name), linkedLast: true })
      : withSettings(name, component),
  ]),
) as Record<EmailBlockName, UserComponent>;

/** Root-level blocks: sections only. */
export const emailPageLevel: ReadonlySet<string> = new Set(["EmailSection"]);
