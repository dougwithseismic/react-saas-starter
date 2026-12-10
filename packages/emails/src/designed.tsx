/** @jsxRuntime automatic */
/** @jsxImportSource react */
/*
 * A designed email's blocks (PRD 146, part A), drawn inside the frame the
 * newsletter's emails share: sections that run to the card's edges, each on
 * the card, the background or the accent; columns as table cells that stack
 * on a phone; headings, texts, images, buttons, dividers, spacers, social
 * links, a footer and cards, all in the brand's colours, type and button
 * shape, set as the site sets its own: display headings in capitals when
 * the face has only capitals, pill buttons, soft-cornered pictures, cards
 * and quotes, outlined social pills. Tables and inline styles only, no flex
 * or grid, for Outlook.
 *
 * The parts are built here, not as they render: links and images register
 * in reading order through the kit as each block is met, and the text part
 * meets them in the same order, so both carry the same slots.
 */
import {
  type EmailAlign,
  type EmailBlockView,
  type EmailCardData,
  type EmailCardKind,
  type EmailLeafView,
  type EmailSectionView,
  emailImageShare,
  emailImageSrc,
  emailSectionPaddingPx,
  emailSocialNetworks,
  emailSpacerPx,
  inlineMarkdownRuns,
} from "@repo/contracts";
import type { PhrasingContent } from "mdast";
import { Fragment, type ReactNode } from "react";
import { Heading, Hr, Img } from "react-email";
import {
  accentClass,
  accentTint,
  BrandButton,
  columnClass,
  dark,
  displayType,
  frameSide,
  frameWidth,
  insetClass,
  type Look,
  LookContext,
  padClass,
  stackClass,
  TextLink,
  useLook,
} from "./layout.js";

/** What the blocks need from the email they're in. */
export type DesignKit = {
  /** A link's slot: tracked when it's http(s), registered as met. */
  link: (raw: string) => string;
  /** An image's address made absolute, registered as met. */
  image: (src: string, alt: string) => string;
  /** A card in the brand, its link and picture registered; null when it's gone. */
  card: (kind: EmailCardKind, ref: string, narrow: boolean) => ReactNode;
  /** A card's lines for the text part, its link registered. */
  cardText: (kind: EmailCardKind, ref: string) => string;
  /** The brand's social links, for the social block. */
  socials: readonly {
    network: keyof typeof emailSocialNetworks;
    url: string;
  }[];
  /**
   * An account email's message (PRD 146, part C), for the message block:
   * the words the server writes for each one. Without it, there's none.
   */
  message?: () => ReactNode;
  /**
   * The message block's words as inline Markdown (PRD 151: an abandoned
   * checkout's cart), drawn as a body text block, in the text part too.
   * `message` comes first when both are given.
   */
  messageMarkdown?: string;
};

/** The card is 600 px; a section's sides are 40 px each, as the frame's words. */
const cardWidth = frameWidth;
const side = frameSide;
const columnGap = 24;

/**
 * The width a section's blocks have, and each column's in a row of
 * `count`: what images and cards are sized to.
 */
export function designedWidths(padding: number, count = 1) {
  const width = padding ? cardWidth - side * 2 : cardWidth;
  return count > 1
    ? Math.floor((width - columnGap * (count - 1)) / count)
    : width;
}

/* Words --------------------------------------------------------------- */

/** Inline Markdown's phrasing as React Email parts; line breaks kept as typed. */
function phrasing(
  nodes: readonly PhrasingContent[],
  kit: DesignKit,
  key: string,
): ReactNode[] {
  return nodes.map((node, index) => {
    const at = `${key}-${index}`;
    switch (node.type) {
      case "text": {
        const lines = node.value.split("\n");
        return (
          <Fragment key={at}>
            {lines.map((line, row) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: the text's own lines
              <Fragment key={row}>
                {row ? <br /> : null}
                {line}
              </Fragment>
            ))}
          </Fragment>
        );
      }
      case "strong":
        return <strong key={at}>{phrasing(node.children, kit, at)}</strong>;
      case "emphasis":
        return <em key={at}>{phrasing(node.children, kit, at)}</em>;
      case "inlineCode":
        return (
          <code
            key={at}
            style={{ fontFamily: "Menlo, Consolas, 'Courier New', monospace" }}
          >
            {node.value}
          </code>
        );
      case "break":
        return <br key={at} />;
      case "link":
        return (
          <TextLink key={at} href={kit.link(node.url)}>
            {phrasing(node.children, kit, at)}
          </TextLink>
        );
      default:
        return "children" in node ? (
          <Fragment key={at}>
            {phrasing(node.children as PhrasingContent[], kit, at)}
          </Fragment>
        ) : null;
    }
  });
}

function phrasingText(
  nodes: readonly PhrasingContent[],
  kit: DesignKit,
): string {
  return nodes
    .map((node) => {
      switch (node.type) {
        case "text":
        case "inlineCode":
          return node.value;
        case "break":
          return "\n";
        case "link": {
          const label = phrasingText(node.children, kit);
          const slot = kit.link(node.url);
          return label && label !== node.url ? `${label} (${slot})` : slot;
        }
        default:
          return "children" in node
            ? phrasingText(node.children as PhrasingContent[], kit)
            : "";
      }
    })
    .join("");
}

/**
 * Words the server writes for a message block (PRD 151), as inline
 * Markdown: drawn as a body text block, the same on the canvas as in the
 * inbox.
 */
export function DesignedMessage({
  markdown,
  kit,
}: {
  markdown: string;
  kit: DesignKit;
}) {
  return (
    <DesignedText
      style="body"
      align="left"
      paragraphs={designedParagraphs(markdown, kit)}
    />
  );
}

/** A message block's inline Markdown in the text part. */
export function designedMessageText(markdown: string, kit: DesignKit) {
  return inlineMarkdownRuns(markdown)
    .map((run) => phrasingText(run.children, kit))
    .join("\n\n");
}

/** A text's paragraphs: each its own line of words, with the room between kept. */
export function designedParagraphs(markdown: string, kit: DesignKit) {
  return inlineMarkdownRuns(markdown).map((run, index) => ({
    gap: index ? run.gap.length : 0,
    parts: phrasing(run.children, kit, `p${index}`),
  }));
}

/* Blocks -------------------------------------------------------------- */

const textStyles = {
  body: { fontSize: "16px", lineHeight: "26px" },
  large: { fontSize: "18px", lineHeight: "28px" },
  small: { fontSize: "14px", lineHeight: "22px" },
  quote: { fontSize: "18px", lineHeight: "28px" },
} as const;

/** Each level's size: a face with capitals only is narrower, so it's set larger. */
const headingStyles = {
  h1: {
    caps: { fontSize: "40px", lineHeight: "44px" },
    plain: { fontSize: "32px", lineHeight: "40px" },
  },
  h2: {
    caps: { fontSize: "30px", lineHeight: "34px" },
    plain: { fontSize: "24px", lineHeight: "32px" },
  },
  h3: {
    caps: { fontSize: "22px", lineHeight: "26px" },
    plain: { fontSize: "19px", lineHeight: "26px" },
  },
} as const;

export function DesignedHeading({
  level,
  align,
  children,
}: {
  level: keyof typeof headingStyles;
  align: EmailAlign;
  children: ReactNode;
}) {
  const look = useLook();
  return (
    <Heading
      as={level}
      className={level === "h1" ? `${dark.text} eb-h1` : dark.text}
      style={{
        ...headingStyles[level][look.caps ? "caps" : "plain"],
        ...displayType(look),
        color: look.palette.text,
        // A little room above, so a heading after a picture or a row
        // starts a part of its own.
        margin: level === "h1" ? "4px 0 16px" : "8px 0 12px",
        textAlign: align,
      }}
    >
      {children}
    </Heading>
  );
}

export function DesignedText({
  style,
  align,
  paragraphs: runs,
  footer = false,
}: {
  style: keyof typeof textStyles;
  align: EmailAlign;
  paragraphs: { gap: number; parts: ReactNode[] }[];
  footer?: boolean;
}) {
  const look = useLook();
  const { palette } = look;
  const quiet = footer || style === "small";
  const quote = style === "quote" && !footer;
  const size = footer
    ? { fontSize: "13px", lineHeight: "20px" }
    : textStyles[style];
  // Paragraphs in the body's quieter ink, as the site's; a quote in the
  // text's own, on a tint.
  const [color, className] = quiet
    ? [palette.muted, dark.muted]
    : quote
      ? [palette.text, dark.text]
      : [palette.body, dark.body];
  const lines = runs.map((run, index) => (
    <p
      // biome-ignore lint/suspicious/noArrayIndexKey: the text's own paragraphs
      key={index}
      className={className}
      style={{
        ...size,
        color,
        fontFamily: look.body,
        margin: `${index ? Math.max(run.gap - 1, 0) * 13 : 0}px 0 ${index === runs.length - 1 && !quote ? 16 : 0}px`,
        textAlign: align,
      }}
    >
      {run.parts}
    </p>
  ));
  if (!quote) return <>{lines}</>;
  return (
    <table
      role="presentation"
      width="100%"
      border={0}
      cellPadding="0"
      cellSpacing="0"
      style={{ borderCollapse: "separate", margin: "0 0 16px" }}
    >
      <tbody>
        <tr>
          <td
            className={dark.tint}
            style={{
              backgroundColor: palette.tint,
              borderRadius: "12px",
              padding: "20px 24px",
            }}
          >
            {lines}
          </td>
        </tr>
      </tbody>
    </table>
  );
}

export function DesignedButton({
  href,
  align,
  full,
  width,
  children,
}: {
  href: string;
  align: EmailAlign;
  full: boolean;
  /** The room it has, for Outlook's drawing of a full button. */
  width?: number;
  children: ReactNode;
}) {
  return (
    <div style={{ margin: "8px 0 24px", textAlign: align }}>
      <BrandButton href={href} full={full} width={width}>
        {children}
      </BrandButton>
    </div>
  );
}

export function DesignedImage({
  src,
  alt,
  width,
  align,
  href,
}: {
  src: string;
  alt: string;
  width: number;
  align: EmailAlign;
  href: string | null;
}) {
  const img = (
    <Img
      src={src}
      alt={alt}
      width={String(width)}
      style={{
        border: 0,
        // Soft corners inside the section's sides; edge to edge, none.
        borderRadius: width < cardWidth ? "12px" : 0,
        display: "block",
        height: "auto",
        margin:
          align === "center"
            ? "0 auto"
            : align === "right"
              ? "0 0 0 auto"
              : "0",
        maxWidth: "100%",
      }}
    />
  );
  return (
    <table
      role="presentation"
      width="100%"
      border={0}
      cellPadding="0"
      cellSpacing="0"
      style={{ margin: "0 0 24px" }}
    >
      <tbody>
        <tr>
          <td align={align}>{href ? <a href={href}>{img}</a> : img}</td>
        </tr>
      </tbody>
    </table>
  );
}

export function DesignedDivider() {
  const look = useLook();
  return (
    <Hr
      className={dark.border}
      style={{ borderColor: look.palette.border, margin: "8px 0 24px" }}
    />
  );
}

export function DesignedSpacer({ height }: { height: number }) {
  return (
    <table
      role="presentation"
      width="100%"
      border={0}
      cellPadding="0"
      cellSpacing="0"
    >
      <tbody>
        <tr>
          <td
            height={height}
            style={{
              fontSize: "1px",
              height: `${height}px`,
              lineHeight: `${height}px`,
            }}
          >
            &nbsp;
          </td>
        </tr>
      </tbody>
    </table>
  );
}

export function DesignedSocialLinks({
  align,
  links,
}: {
  align: EmailAlign;
  links: { label: string; href: string }[];
}) {
  const look = useLook();
  const { palette } = look;
  // Outlined pills, as the site's secondary buttons, that wrap on a phone.
  const gap =
    align === "center"
      ? "0 4px 8px"
      : align === "right"
        ? "0 0 8px 8px"
        : "0 8px 8px 0";
  return (
    <p
      style={{
        fontFamily: look.body,
        margin: "0 0 8px",
        textAlign: align,
      }}
    >
      {links.map((link) => (
        <a
          key={link.href}
          href={link.href}
          className={`${dark.text} ${dark.border}`}
          style={{
            border: `1px solid ${palette.border}`,
            borderRadius: "999px",
            color: palette.text,
            display: "inline-block",
            fontSize: "14px",
            fontWeight: 500,
            lineHeight: "20px",
            margin: gap,
            padding: "7px 16px",
            textDecoration: "none",
          }}
        >
          {link.label}
        </a>
      ))}
    </p>
  );
}

/** One block, its links and images registered as it's met. */
export function designedLeaf(
  block: EmailLeafView,
  kit: DesignKit,
  width: number,
): ReactNode {
  const key = block.id;
  switch (block.name) {
    case "EmailHeading":
      if (!block.props.text.trim()) return null;
      return (
        <DesignedHeading
          key={key}
          level={block.props.level}
          align={block.props.align}
        >
          {block.props.text}
        </DesignedHeading>
      );
    case "EmailText":
    case "EmailFooter": {
      const runs = designedParagraphs(block.props.text, kit);
      if (!runs.length) return null;
      return (
        <DesignedText
          key={key}
          style={block.name === "EmailText" ? block.props.style : "small"}
          align={block.props.align}
          paragraphs={runs}
          footer={block.name === "EmailFooter"}
        />
      );
    }
    case "EmailImage": {
      const src = emailImageSrc(block.props.src);
      if (!src) return null;
      const href = block.props.href.trim()
        ? kit.link(block.props.href.trim())
        : null;
      return (
        <DesignedImage
          key={key}
          src={kit.image(src, block.props.alt)}
          alt={block.props.alt}
          width={Math.round(width * emailImageShare[block.props.size])}
          align={block.props.align}
          href={href}
        />
      );
    }
    case "EmailButton": {
      const label = block.props.label.trim();
      const href = block.props.href.trim();
      if (!label || !href) return null;
      return (
        <DesignedButton
          key={key}
          href={kit.link(href)}
          align={block.props.align}
          full={block.props.width === "full"}
          width={width}
        >
          {label}
        </DesignedButton>
      );
    }
    case "EmailDivider":
      return <DesignedDivider key={key} />;
    case "EmailSpacer":
      return (
        <DesignedSpacer key={key} height={emailSpacerPx[block.props.size]} />
      );
    case "EmailSocial": {
      if (!kit.socials.length) return null;
      const links = kit.socials.map((social) => ({
        label: emailSocialNetworks[social.network],
        href: kit.link(social.url),
      }));
      return (
        <DesignedSocialLinks
          key={key}
          align={block.props.align}
          links={links}
        />
      );
    }
    case "EmailCard":
      if (!block.props.ref.trim()) return null;
      return (
        <Fragment key={key}>
          {kit.card(block.props.kind, block.props.ref.trim(), width < 400)}
        </Fragment>
      );
    case "EmailMessage":
      return kit.message ? (
        <Fragment key={key}>{kit.message()}</Fragment>
      ) : kit.messageMarkdown ? (
        <DesignedMessage key={key} markdown={kit.messageMarkdown} kit={kit} />
      ) : null;
    default:
      return null;
  }
}

/** A row of columns: a table whose cells stack on a phone. */
export function DesignedColumns({ children }: { children: ReactNode }) {
  return (
    <table
      role="presentation"
      width="100%"
      border={0}
      cellPadding="0"
      cellSpacing="0"
      style={{ borderCollapse: "collapse" }}
    >
      <tbody>
        <tr>{children}</tr>
      </tbody>
    </table>
  );
}

/** The cell's attributes for column `index` of `count`. */
export function designedColumnCell(index: number, count: number) {
  const share = Math.floor(100 / count);
  return {
    className: columnClass,
    width: `${share}%`,
    valign: "top" as const,
    style: {
      paddingLeft: index ? `${columnGap / 2}px` : 0,
      paddingRight: index < count - 1 ? `${columnGap / 2}px` : 0,
      verticalAlign: "top" as const,
      width: `${share}%`,
    },
  };
}

function block(view: EmailBlockView, kit: DesignKit, width: number): ReactNode {
  if (view.name !== "EmailColumns") return designedLeaf(view, kit, width);
  const count = view.columns.length;
  const columnWidth = Math.floor((width - columnGap * (count - 1)) / count);
  return (
    <DesignedColumns key={view.id}>
      {view.columns.map((column, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: the row's own columns
        <td key={index} {...designedColumnCell(index, count)}>
          {column.map((each) => designedLeaf(each, kit, columnWidth))}
        </td>
      ))}
    </DesignedColumns>
  );
}

/** A post or a product, as a card that links to it: the site's white card, its picture across the top. */
export function DesignedCard({
  data,
  href,
  image,
  narrow,
}: {
  data: EmailCardData;
  href: string;
  image: { src: string; alt: string } | null;
  narrow: boolean;
}) {
  // A card is white in any section: its words take the brand's own colours.
  const outside = useLook();
  const look = outside.plain ?? outside;
  const { palette } = look;
  const words = (
    <>
      <a
        href={href}
        className={dark.text}
        style={{
          color: palette.text,
          display: "block",
          fontFamily: look.body,
          fontSize: "17px",
          fontWeight: 600,
          letterSpacing: "-0.01em",
          lineHeight: "24px",
          textDecoration: "none",
        }}
      >
        {data.title}
      </a>
      {data.detail ? (
        <p
          className={dark.muted}
          style={{
            color: palette.muted,
            fontFamily: look.body,
            fontSize: "14px",
            lineHeight: "22px",
            margin: "4px 0 0",
          }}
        >
          {data.detail}
        </p>
      ) : null}
      <p
        style={{
          fontFamily: look.body,
          fontSize: "14px",
          fontWeight: 600,
          lineHeight: "22px",
          margin: "12px 0 0",
        }}
      >
        <TextLink href={href}>{data.action}</TextLink>
        <span className={dark.link} style={{ color: palette.link }}>
          &nbsp;&rarr;
        </span>
      </p>
    </>
  );
  // In a column, the picture across the top; across the section, beside
  // the words (under them on a phone), so a tall picture stays in scale.
  const wide = cardWidth - side * 2;
  const picture = (width: number, radius: string) =>
    image ? (
      <a href={href}>
        <Img
          src={image.src}
          alt={image.alt}
          width={String(width)}
          style={{
            border: 0,
            borderRadius: radius,
            display: "block",
            height: "auto",
            maxWidth: "100%",
            width: "100%",
          }}
        />
      </a>
    ) : null;
  return (
    <LookContext.Provider value={look}>
      <table
        role="presentation"
        width="100%"
        border={0}
        cellPadding="0"
        cellSpacing="0"
        className={dark.card}
        style={{
          backgroundColor: palette.card,
          border: `1px solid ${palette.border}`,
          borderCollapse: "separate",
          borderRadius: "16px",
          margin: "0 0 16px",
          overflow: "hidden",
        }}
      >
        <tbody>
          {narrow ? (
            <>
              {image ? (
                <tr>
                  <td style={{ padding: 0 }}>
                    {picture(
                      Math.floor((wide - columnGap) / 2),
                      "15px 15px 0 0",
                    )}
                  </td>
                </tr>
              ) : null}
              <tr>
                <td style={{ padding: "18px 20px 20px" }}>{words}</td>
              </tr>
            </>
          ) : (
            <tr>
              {image ? (
                <td
                  className={`${stackClass} ${insetClass}`}
                  width="40%"
                  valign="top"
                  style={{
                    padding: "12px 0 12px 12px",
                    verticalAlign: "top",
                    width: "40%",
                  }}
                >
                  {picture(Math.round(wide * 0.4) - 12, "10px")}
                </td>
              ) : null}
              <td
                className={stackClass}
                valign="middle"
                style={{
                  padding: image ? "20px 24px 20px 20px" : "20px 24px",
                  verticalAlign: "middle",
                }}
              >
                {words}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </LookContext.Provider>
  );
}

/** On the accent, the words and links are the label's colour and the button turns round. */
export function accentLook(look: Look): Look {
  const { palette } = look;
  return {
    ...look,
    palette: {
      ...palette,
      text: palette.label,
      body: palette.label,
      muted: palette.label,
      link: palette.label,
      backgroundLink: palette.label,
      border: palette.label,
      tint: accentTint(palette),
      accent: palette.label,
      label: palette.accent,
    },
    plain: look.plain ?? look,
  };
}

/** On the background's grey, quiet words and links in the colours that read there. */
function backgroundLook(look: Look): Look {
  const { palette } = look;
  return {
    ...look,
    palette: {
      ...palette,
      muted: palette.footer,
      link: palette.backgroundLink,
      tint: palette.card,
    },
    plain: look.plain ?? look,
  };
}

export function DesignedSection({
  ground,
  padding,
  children,
}: {
  ground: EmailSectionView["props"]["ground"];
  padding: number;
  children: ReactNode;
}) {
  const look = useLook();
  const sides = padding ? side : 0;
  const groundClass =
    ground === "accent"
      ? accentClass
      : ground === "background"
        ? dark.bg
        : undefined;
  const cell = (
    <td
      className={
        [groundClass, sides ? padClass : undefined].filter(Boolean).join(" ") ||
        undefined
      }
      style={{
        ...(ground === "accent"
          ? { backgroundColor: look.palette.accent, color: look.palette.label }
          : ground === "background"
            ? { backgroundColor: look.palette.background }
            : {}),
        // The blocks keep 16 px under them; the section's own room is the rest.
        padding: `${padding}px ${sides}px ${Math.max(padding - 16, 0)}px`,
      }}
    >
      {ground === "accent" ? (
        <LookContext.Provider value={accentLook(look)}>
          {children}
        </LookContext.Provider>
      ) : ground === "background" ? (
        <LookContext.Provider value={backgroundLook(look)}>
          {children}
        </LookContext.Provider>
      ) : (
        children
      )}
    </td>
  );
  return (
    <table
      role="presentation"
      width="100%"
      border={0}
      cellPadding="0"
      cellSpacing="0"
    >
      <tbody>
        <tr>{cell}</tr>
      </tbody>
    </table>
  );
}

/** A design's sections in the frame, in order. */
export function designedParts(
  view: readonly EmailSectionView[],
  kit: DesignKit,
): ReactNode[] {
  return view.map((section) => {
    const padding = emailSectionPaddingPx[section.props.padding];
    const width = padding ? cardWidth - side * 2 : cardWidth;
    const parts = section.blocks.map((each) => block(each, kit, width));
    return (
      <DesignedSection
        key={section.id}
        ground={section.props.ground}
        padding={padding}
      >
        {parts}
      </DesignedSection>
    );
  });
}

/**
 * The footer's note (PRD 146): its paragraphs as one line of the footer,
 * links tracked like the rest.
 */
export function designedFooterNote(markdown: string, kit: DesignKit) {
  const runs = designedParagraphs(markdown, kit);
  if (!runs.length) return null;
  return (
    <>
      {runs.map((run, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: the note's own paragraphs
        <Fragment key={index}>
          {index ? (
            <>
              <br />
              <br />
            </>
          ) : null}
          {run.parts}
        </Fragment>
      ))}
    </>
  );
}

/** The footer's note as plain text, its links registered in the same order. */
export function designedFooterText(markdown: string, kit: DesignKit) {
  return inlineMarkdownRuns(markdown)
    .map((run) => phrasingText(run.children, kit))
    .join("\n\n")
    .trim();
}

/* Text ---------------------------------------------------------------- */

function leafText(block: EmailLeafView, kit: DesignKit): string {
  switch (block.name) {
    case "EmailHeading":
      return block.props.text.trim()
        ? `${block.props.text.trim().toUpperCase()}\n\n`
        : "";
    case "EmailText":
    case "EmailFooter": {
      const runs = inlineMarkdownRuns(block.props.text);
      if (!runs.length) return "";
      const words = runs
        .map((run) => phrasingText(run.children, kit))
        .join("\n\n");
      return block.name === "EmailText" && block.props.style === "quote"
        ? `${words
            .split("\n")
            .map((line) => `> ${line}`)
            .join("\n")}\n\n`
        : `${words}\n\n`;
    }
    case "EmailImage": {
      if (!emailImageSrc(block.props.src)) return "";
      const href = block.props.href.trim()
        ? kit.link(block.props.href.trim())
        : "";
      const alt = block.props.alt.trim()
        ? `[Image: ${block.props.alt.trim()}]`
        : "";
      return alt || href ? `${[alt, href].filter(Boolean).join(" ")}\n\n` : "";
    }
    case "EmailButton": {
      const label = block.props.label.trim();
      const href = block.props.href.trim();
      return label && href ? `${label}: ${kit.link(href)}\n\n` : "";
    }
    case "EmailDivider":
      return "----\n\n";
    case "EmailSocial":
      return kit.socials.length
        ? `${kit.socials.map((social) => `${emailSocialNetworks[social.network]}: ${kit.link(social.url)}`).join("\n")}\n\n`
        : "";
    case "EmailCard":
      return block.props.ref.trim()
        ? kit.cardText(block.props.kind, block.props.ref.trim())
        : "";
    case "EmailMessage": {
      const words = kit.messageMarkdown
        ? designedMessageText(kit.messageMarkdown, kit).trim()
        : "";
      return words ? `${words}\n\n` : "";
    }
    default:
      return "";
  }
}

/** A design as plain text, its links registered in the same order as the HTML's. */
export function designedText(
  view: readonly EmailSectionView[],
  kit: DesignKit,
): string {
  return view
    .flatMap((section) =>
      section.blocks.flatMap((each) =>
        each.name === "EmailColumns"
          ? each.columns.flatMap((column) =>
              column.map((one) => leafText(one, kit)),
            )
          : [leafText(each, kit)],
      ),
    )
    .join("");
}
