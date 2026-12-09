/** @jsxRuntime automatic */
/** @jsxImportSource react */
/*
 * A designed email's blocks (PRD 146, part A), drawn inside the frame the
 * newsletter's emails share: sections that run to the card's edges, each on
 * the card, the background or the accent; columns as table cells that stack
 * on a phone; headings, texts, images, buttons, dividers, spacers, social
 * links, a footer and cards, all in the brand's colours, type and button
 * shape. Tables and inline styles only, no flex or grid, for Outlook.
 *
 * The parts are built here, not as they render: links and images register
 * in reading order through the kit as each block is met, and the text part
 * meets them in the same order, so both carry the same slots.
 */
import {
  type EmailAlign,
  type EmailBlockView,
  type EmailCardKind,
  type EmailLeafView,
  type EmailSectionView,
  emailButtonRadius,
  emailImageShare,
  emailImageSrc,
  emailSectionPaddingPx,
  emailSocialNetworks,
  emailSpacerPx,
  inlineMarkdownRuns,
} from "@repo/contracts";
import type { PhrasingContent } from "mdast";
import { Fragment, type ReactNode } from "react";
import { Button, Heading, Hr, Img } from "react-email";
import {
  accentClass,
  columnClass,
  dark,
  type Look,
  LookContext,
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
};

/** The card is 600 px; a section's sides are 32 px each. */
const cardWidth = 600;
const side = 32;
const columnGap = 24;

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

/** A text's paragraphs: each its own line of words, with the room between kept. */
function paragraphs(markdown: string, kit: DesignKit) {
  return inlineMarkdownRuns(markdown).map((run, index) => ({
    gap: index ? run.gap.length : 0,
    parts: phrasing(run.children, kit, `p${index}`),
  }));
}

/* Blocks -------------------------------------------------------------- */

const textStyles = {
  body: { fontSize: "16px", lineHeight: "26px" },
  large: { fontSize: "19px", lineHeight: "30px" },
  small: { fontSize: "14px", lineHeight: "22px" },
  quote: { fontSize: "16px", lineHeight: "26px" },
} as const;

const headingStyles = {
  h1: { fontSize: "28px", lineHeight: "1.25" },
  h2: { fontSize: "22px", lineHeight: "1.3" },
  h3: { fontSize: "18px", lineHeight: "1.35" },
} as const;

function DesignedHeading({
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
      className={dark.text}
      style={{
        ...headingStyles[level],
        color: look.palette.text,
        fontFamily: look.heading,
        fontWeight: 700,
        margin: "0 0 12px",
        textAlign: align,
      }}
    >
      {children}
    </Heading>
  );
}

function DesignedText({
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
  const quiet = footer || style === "small";
  const size = footer
    ? { fontSize: "13px", lineHeight: "20px" }
    : textStyles[style];
  const lines = runs.map((run, index) => (
    <p
      // biome-ignore lint/suspicious/noArrayIndexKey: the text's own paragraphs
      key={index}
      className={quiet ? dark.muted : dark.text}
      style={{
        ...size,
        color: quiet ? look.palette.muted : look.palette.text,
        fontFamily: look.body,
        margin: `${index ? Math.max(run.gap - 1, 0) * 13 : 0}px 0 ${index === runs.length - 1 ? 16 : 0}px`,
        textAlign: align,
      }}
    >
      {run.parts}
    </p>
  ));
  if (style !== "quote" || footer) return <>{lines}</>;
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
            className={dark.border}
            style={{
              borderLeft: `3px solid ${look.palette.border}`,
              fontStyle: "italic",
              paddingLeft: "16px",
            }}
          >
            {lines}
          </td>
        </tr>
      </tbody>
    </table>
  );
}

function DesignedButton({
  href,
  align,
  full,
  children,
}: {
  href: string;
  align: EmailAlign;
  full: boolean;
  children: ReactNode;
}) {
  const look = useLook();
  return (
    <div style={{ margin: "8px 0 24px", textAlign: align }}>
      <Button
        href={href}
        className={dark.button}
        style={{
          backgroundColor: look.palette.accent,
          borderRadius: `${emailButtonRadius[look.design.button]}px`,
          color: look.palette.label,
          fontFamily: look.body,
          fontSize: "15px",
          fontWeight: 600,
          lineHeight: "20px",
          padding: "12px 22px",
          textAlign: "center",
          textDecoration: "none",
          ...(full
            ? { boxSizing: "border-box", display: "block", width: "100%" }
            : {}),
        }}
      >
        {children}
      </Button>
    </div>
  );
}

function DesignedImage({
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
      style={{ margin: "0 0 16px" }}
    >
      <tbody>
        <tr>
          <td align={align}>{href ? <a href={href}>{img}</a> : img}</td>
        </tr>
      </tbody>
    </table>
  );
}

function DesignedDivider() {
  const look = useLook();
  return (
    <Hr
      className={dark.border}
      style={{ borderColor: look.palette.border, margin: "8px 0 24px" }}
    />
  );
}

function Spacer({ height }: { height: number }) {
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

function SocialLinks({
  align,
  links,
}: {
  align: EmailAlign;
  links: { label: string; href: string }[];
}) {
  const look = useLook();
  return (
    <p
      className={dark.text}
      style={{
        color: look.palette.text,
        fontFamily: look.body,
        fontSize: "15px",
        lineHeight: "22px",
        margin: "0 0 16px",
        textAlign: align,
      }}
    >
      {links.map((link, index) => (
        <Fragment key={link.href}>
          {index ? " · " : null}
          <TextLink href={link.href}>{link.label}</TextLink>
        </Fragment>
      ))}
    </p>
  );
}

/** One block, its links and images registered as it's met. */
function leaf(block: EmailLeafView, kit: DesignKit, width: number): ReactNode {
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
      const runs = paragraphs(block.props.text, kit);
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
        >
          {label}
        </DesignedButton>
      );
    }
    case "EmailDivider":
      return <DesignedDivider key={key} />;
    case "EmailSpacer":
      return <Spacer key={key} height={emailSpacerPx[block.props.size]} />;
    case "EmailSocial": {
      if (!kit.socials.length) return null;
      const links = kit.socials.map((social) => ({
        label: emailSocialNetworks[social.network],
        href: kit.link(social.url),
      }));
      return <SocialLinks key={key} align={block.props.align} links={links} />;
    }
    case "EmailCard":
      if (!block.props.ref.trim()) return null;
      return (
        <Fragment key={key}>
          {kit.card(block.props.kind, block.props.ref.trim(), width < 400)}
        </Fragment>
      );
    default:
      return null;
  }
}

function block(view: EmailBlockView, kit: DesignKit, width: number): ReactNode {
  if (view.name !== "EmailColumns") return leaf(view, kit, width);
  const count = view.columns.length;
  const share = Math.floor(100 / count);
  const columnWidth = Math.floor((width - columnGap * (count - 1)) / count);
  return (
    <table
      key={view.id}
      role="presentation"
      width="100%"
      border={0}
      cellPadding="0"
      cellSpacing="0"
      style={{ borderCollapse: "collapse" }}
    >
      <tbody>
        <tr>
          {view.columns.map((column, index) => (
            <td
              // biome-ignore lint/suspicious/noArrayIndexKey: the row's own columns
              key={index}
              className={columnClass}
              width={`${share}%`}
              valign="top"
              style={{
                paddingLeft: index ? `${columnGap / 2}px` : 0,
                paddingRight: index < count - 1 ? `${columnGap / 2}px` : 0,
                verticalAlign: "top",
                width: `${share}%`,
              }}
            >
              {column.map((each) => leaf(each, kit, columnWidth))}
            </td>
          ))}
        </tr>
      </tbody>
    </table>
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
      muted: palette.label,
      link: palette.label,
      border: palette.label,
      accent: palette.label,
      label: palette.accent,
    },
  };
}

function Section({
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
  const cell = (
    <td
      className={
        ground === "accent"
          ? accentClass
          : ground === "background"
            ? dark.bg
            : undefined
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
      {ground === "accent" ? <AccentLook>{children}</AccentLook> : children}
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
      <Section key={section.id} ground={section.props.ground} padding={padding}>
        {parts}
      </Section>
    );
  });
}

function AccentLook({ children }: { children: ReactNode }) {
  const look = useLook();
  return (
    <LookContext.Provider value={accentLook(look)}>
      {children}
    </LookContext.Provider>
  );
}

/**
 * The footer's note (PRD 146): its paragraphs as one line of the footer,
 * links tracked like the rest.
 */
export function designedFooterNote(markdown: string, kit: DesignKit) {
  const runs = paragraphs(markdown, kit);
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
