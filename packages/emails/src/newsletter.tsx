/** @jsxRuntime automatic */
/** @jsxImportSource react */
/*
 * A post as an email (PRD 100, on React Email since PRD 145): the same
 * Markdown the web page shows, drawn in the brand's frame, with a plain-text
 * part from the same tree. Rendered once per copy (the whole post, or the
 * free copy that stops at the paywall break) with slots for what differs by
 * recipient: each link's tracked address, the unsubscribe and preferences
 * links, a poll's answers (PRD 120) and the open pixel; `fillEmail` puts
 * them in. The admin's preview, the pre-send check, the queue and
 * automations' emails all render through here, so what's checked is what's
 * sent. Email blocks (PRD 145, part B) sit between the Markdown on lines of
 * their own: a button in the brand, a card for a post or a product (looked
 * up before drawing, in `post.cards`), and two columns. A designed email
 * (PRD 146) draws its blocks (`designed.tsx`) in place of the words, in the
 * same frame with the same slots.
 */
import {
  breakCallToAction,
  defaultEmailDesign,
  type EmailCardData,
  type EmailCardKind,
  type EmailCopy,
  type EmailFrame,
  type EmailPart,
  type EmailPost,
  emailCardKey,
  emailPartsOf,
  emailSlots,
  emailTreeFooter,
  emailTreePlain,
  emailTreeView,
  episodeLength,
  hasPaidPart,
  markdownText,
  markdownTree,
  paywallBreakLine,
  plainEmailMarkdown,
  pollClosed,
  pollClosingText,
  type RenderedEmail,
} from "@repo/contracts";
import type { Nodes } from "mdast";
import { Fragment, type ReactNode } from "react";
import { Heading, Img, Link, render, Text } from "react-email";
import {
  type DesignKit,
  designedFooterNote,
  designedFooterText,
  designedParts,
  designedText,
} from "./designed.js";
import {
  BrandButton,
  columnClass,
  Divider,
  dark,
  Layout,
  Panel,
  Paragraph,
  Quote,
  TextLink,
  textStyle,
  useLook,
} from "./layout.js";

/** A site path made absolute; anything else as it is. */
function absolute(origin: string, url: string) {
  if (/^\/(?![/\\])/.test(url)) return `${origin.replace(/\/$/, "")}${url}`;
  return url;
}

type Ctx = {
  origin: string;
  links: string[];
  images: { src: string; alt: string }[];
  cards: Record<string, EmailCardData>;
  /** Each part's Markdown parsed once, for the HTML and the text alike. */
  trees: Map<string, ReturnType<typeof markdownTree>>;
  /** Inside a column: images are drawn half as wide. */
  narrow?: boolean;
};

function treeOf(ctx: Ctx, markdown: string) {
  const found = ctx.trees.get(markdown);
  if (found) return found;
  const tree = markdownTree(markdown);
  ctx.trees.set(markdown, tree);
  return tree;
}

/** An image's width in the card, or in a column. */
const imageWidth = (ctx: Ctx) => (ctx.narrow ? "256" : "536");

/** The slot for a link, registering it the first time it's seen. */
function linkSlot(ctx: Ctx, raw: string) {
  const url = absolute(ctx.origin, raw);
  // mailto: and tel: aren't tracked: a redirect can't open them.
  if (!/^https?:\/\//i.test(url)) return url;
  let index = ctx.links.indexOf(url);
  if (index === -1) index = ctx.links.push(url) - 1;
  return emailSlots.link(index);
}

type Any = Nodes & { children?: Nodes[] };

/* HTML ---------------------------------------------------------------- */

const mono = "Menlo, Consolas, 'Courier New', monospace";

function PostHeading({
  depth,
  children,
}: {
  depth: number;
  children: ReactNode;
}) {
  const look = useLook();
  const size = depth <= 2 ? 22 : depth === 3 ? 19 : 17;
  return (
    <Heading
      as={`h${Math.min(Math.max(depth, 1), 6)}` as "h2"}
      className="eb-text"
      style={{
        color: look.palette.text,
        fontFamily: look.heading,
        fontSize: `${size}px`,
        fontWeight: 700,
        lineHeight: "1.3",
        margin: "28px 0 12px",
      }}
    >
      {children}
    </Heading>
  );
}

function InlineCode({ children }: { children: string }) {
  const look = useLook();
  return (
    <code
      className={dark.code}
      style={{
        backgroundColor: look.palette.border,
        color: look.palette.text,
        borderRadius: "3px",
        fontFamily: mono,
        fontSize: "14px",
        padding: "1px 4px",
      }}
    >
      {children}
    </code>
  );
}

function CodeBlock({ children }: { children: string }) {
  const look = useLook();
  return (
    <pre
      className={dark.code}
      style={{
        backgroundColor: look.palette.border,
        borderRadius: "6px",
        color: look.palette.text,
        fontFamily: mono,
        fontSize: "13px",
        lineHeight: "1.5",
        margin: "0 0 16px",
        overflow: "auto",
        padding: "12px",
        whiteSpace: "pre-wrap",
      }}
    >
      {children}
    </pre>
  );
}

function List({
  ordered,
  start,
  children,
}: {
  ordered: boolean;
  start?: number;
  children: ReactNode;
}) {
  // The card's font and colour, inherited.
  const style = { margin: "0 0 16px", paddingLeft: "24px" };
  return ordered ? (
    <ol start={start} className={dark.text} style={style}>
      {children}
    </ol>
  ) : (
    <ul className={dark.text} style={style}>
      {children}
    </ul>
  );
}

function Cell({ head, children }: { head: boolean; children: ReactNode }) {
  const look = useLook();
  const style = {
    border: `1px solid ${look.palette.border}`,
    color: look.palette.text,
    padding: "6px 8px",
    textAlign: "left" as const,
  };
  const className = `${dark.text} ${dark.border}`;
  return head ? (
    <th className={className} style={style}>
      {children}
    </th>
  ) : (
    <td className={className} style={style}>
      {children}
    </td>
  );
}

function inline(nodes: readonly Nodes[], ctx: Ctx): ReactNode[] {
  return nodes.map((node, index) => element(node, ctx, index));
}

/** A Markdown node as React Email parts; links and images register as met. */
function element(node: Nodes, ctx: Ctx, key: number | string): ReactNode {
  const kids = () => inline((node as Any).children ?? [], ctx);
  switch (node.type) {
    case "root":
      return <Fragment key={key}>{kids()}</Fragment>;
    case "text":
      return node.value;
    case "paragraph":
      return <Paragraph key={key}>{kids()}</Paragraph>;
    case "heading":
      return (
        <PostHeading key={key} depth={node.depth}>
          {kids()}
        </PostHeading>
      );
    case "strong":
      return <strong key={key}>{kids()}</strong>;
    case "emphasis":
      return <em key={key}>{kids()}</em>;
    case "delete":
      return <s key={key}>{kids()}</s>;
    case "inlineCode":
      return <InlineCode key={key}>{node.value}</InlineCode>;
    case "code":
      return <CodeBlock key={key}>{node.value}</CodeBlock>;
    case "break":
      return <br key={key} />;
    case "thematicBreak":
      return <Divider key={key} />;
    case "blockquote":
      return <Quote key={key}>{kids()}</Quote>;
    case "list":
      return (
        <List
          key={key}
          ordered={!!node.ordered}
          start={
            node.ordered && node.start && node.start !== 1
              ? node.start
              : undefined
          }
        >
          {kids()}
        </List>
      );
    case "listItem": {
      // A tight item's paragraph needs no margin of its own.
      const inner = (node.children ?? []).map((child, index) =>
        child.type === "paragraph" ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: the post's own order, never reordered
          <span key={index}>{inline(child.children, ctx)}</span>
        ) : (
          element(child, ctx, index)
        ),
      );
      const box =
        node.checked === true ? "☑ " : node.checked === false ? "☐ " : "";
      return (
        <li key={key} style={{ margin: "0 0 6px" }}>
          {box}
          {inner}
        </li>
      );
    }
    case "link":
      return (
        <TextLink key={key} href={linkSlot(ctx, node.url)}>
          {kids()}
        </TextLink>
      );
    case "image": {
      const src = absolute(ctx.origin, node.url);
      const alt = node.alt ?? "";
      ctx.images.push({ src, alt });
      return (
        <Img
          key={key}
          src={src}
          alt={alt}
          width={imageWidth(ctx)}
          style={{
            border: 0,
            display: "block",
            height: "auto",
            margin: "0 0 16px",
            maxWidth: "100%",
          }}
        />
      );
    }
    case "table":
      return (
        <table
          key={key}
          style={{
            borderCollapse: "collapse",
            fontSize: "14px",
            margin: "0 0 16px",
          }}
        >
          <tbody>
            {node.children.map((row, index) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: the table's own order
              <tr key={index}>
                {row.children.map((cell, at) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: the row's own order
                  <Cell key={at} head={index === 0}>
                    {inline(cell.children, ctx)}
                  </Cell>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      );
    case "html":
      // The editor's dialect has no HTML; anything that got in is text.
      return node.value;
    default:
      return <Fragment key={key}>{kids()}</Fragment>;
  }
}

/** A post or a product, as a card that links to it. */
function Card({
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
  const look = useLook();
  return (
    <table
      role="presentation"
      width="100%"
      className={dark.border}
      style={{
        border: `1px solid ${look.palette.border}`,
        borderCollapse: "separate",
        borderRadius: "8px",
        margin: "0 0 16px",
      }}
    >
      <tbody>
        <tr>
          <td style={{ padding: "16px" }}>
            {image ? (
              <a href={href}>
                <Img
                  src={image.src}
                  alt={image.alt}
                  width={narrow ? "222" : "502"}
                  style={{
                    border: 0,
                    borderRadius: "4px",
                    display: "block",
                    height: "auto",
                    margin: "0 0 12px",
                    maxWidth: "100%",
                  }}
                />
              </a>
            ) : null}
            <a
              href={href}
              className={dark.text}
              style={{
                color: look.palette.text,
                fontFamily: look.heading,
                fontSize: "18px",
                fontWeight: 700,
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
                  color: look.palette.muted,
                  fontSize: "15px",
                  lineHeight: "22px",
                  margin: "4px 0 0",
                }}
              >
                {data.detail}
              </p>
            ) : null}
            <p style={{ margin: "10px 0 0" }}>
              <TextLink href={href}>{data.action}</TextLink>
            </p>
          </td>
        </tr>
      </tbody>
    </table>
  );
}

/** A card's look-up, its link and picture registered as met. */
function cardParts(ctx: Ctx, kind: EmailCardKind, ref: string) {
  const data = ctx.cards[emailCardKey({ kind, ref })];
  if (!data) return null;
  // Registered here, in reading order, as the text part meets them.
  const href = linkSlot(ctx, data.path);
  const image = data.image
    ? { ...data.image, src: absolute(ctx.origin, data.image.src) }
    : null;
  if (image) ctx.images.push(image);
  return { data, href, image };
}

/** A card's lines in the text part. */
function cardText(ctx: Ctx, kind: EmailCardKind, ref: string) {
  const data = ctx.cards[emailCardKey({ kind, ref })];
  if (!data) return "";
  const detail = data.detail ? `\n${data.detail}` : "";
  return `${data.title}${detail}\n${data.action}: ${linkSlot(ctx, data.path)}\n\n`;
}

/** What a design's blocks (PRD 146) need from this email. */
function designKit(ctx: Ctx, frame: EmailFrame): DesignKit {
  return {
    link: (raw) => linkSlot(ctx, raw),
    image: (src, alt) => {
      const url = absolute(ctx.origin, src);
      ctx.images.push({ src: url, alt });
      return url;
    },
    card: (kind, ref, narrow) => {
      const found = cardParts(ctx, kind, ref);
      return found ? <Card {...found} narrow={narrow} /> : null;
    },
    cardText: (kind, ref) => cardText(ctx, kind, ref),
    socials: (frame.design ?? defaultEmailDesign).footer.socials,
  };
}

/** A post's parts: its Markdown, and the email blocks between it. */
function blocks(
  parts: readonly EmailPart[],
  ctx: Ctx,
  key: string,
): ReactNode[] {
  return parts.map((part, index) => {
    const at = `${key}-${index}`;
    switch (part.type) {
      case "markdown":
        return element(treeOf(ctx, part.markdown), ctx, at);
      case "button":
        return (
          <div key={at} style={{ margin: "8px 0 24px" }}>
            <BrandButton href={linkSlot(ctx, part.href)}>
              {part.label}
            </BrandButton>
          </div>
        );
      case "card": {
        const found = cardParts(ctx, part.kind, part.ref);
        if (!found) return null;
        return <Card key={at} {...found} narrow={!!ctx.narrow} />;
      }
      case "columns": {
        const narrow = { ...ctx, narrow: true };
        const cell = (side: 0 | 1) => (
          <td
            className={columnClass}
            width="50%"
            valign="top"
            style={{
              [side ? "paddingLeft" : "paddingRight"]: "12px",
              verticalAlign: "top",
              width: "50%",
            }}
          >
            {blocks(part.columns[side], narrow, `${at}-${side}`)}
          </td>
        );
        return (
          <table
            key={at}
            role="presentation"
            width="100%"
            style={{ borderCollapse: "collapse", margin: "0 0 8px" }}
          >
            <tbody>
              <tr>
                {cell(0)}
                {cell(1)}
              </tr>
            </tbody>
          </table>
        );
      }
      default:
        return null;
    }
  });
}

/* Text ---------------------------------------------------------------- */

/** The parts as plain text, links registered in the same order. */
function blocksText(parts: readonly EmailPart[], ctx: Ctx): string {
  return parts
    .map((part) => {
      switch (part.type) {
        case "markdown":
          return text(treeOf(ctx, part.markdown), ctx, "");
        case "button":
          return `${part.label}: ${linkSlot(ctx, part.href)}\n\n`;
        case "card":
          return cardText(ctx, part.kind, part.ref);
        case "columns":
          return part.columns.map((side) => blocksText(side, ctx)).join("");
        default:
          return "";
      }
    })
    .join("");
}

function inlineText(nodes: readonly Nodes[], ctx: Ctx): string {
  return nodes.map((node) => text(node, ctx, "")).join("");
}

function text(node: Nodes, ctx: Ctx, indent: string): string {
  const kids = (children: readonly Nodes[] = (node as Any).children ?? []) =>
    children.map((child) => text(child, ctx, indent)).join("");
  switch (node.type) {
    case "root":
      return node.children.map((child) => text(child, ctx, indent)).join("");
    case "text":
      return node.value;
    case "inlineCode":
      return node.value;
    case "paragraph":
      return `${indent}${inlineText(node.children, ctx)}\n\n`;
    case "heading":
      return `${inlineText(node.children, ctx).toUpperCase()}\n\n`;
    case "code":
      return `${node.value}\n\n`;
    case "break":
      return "\n";
    case "thematicBreak":
      return "----\n\n";
    case "blockquote":
      return kids()
        .trimEnd()
        .split("\n")
        .map((line) => `> ${line}`)
        .join("\n")
        .concat("\n\n");
    case "list":
      return `${node.children
        .map((item, index) => {
          const marker = node.ordered ? `${(node.start ?? 1) + index}. ` : "- ";
          const body = item.children
            .map((child) =>
              child.type === "paragraph"
                ? inlineText(child.children, ctx)
                : text(child, ctx, `${indent}  `).trimEnd(),
            )
            .join("\n");
          return `${indent}${marker}${body}`;
        })
        .join("\n")}\n\n`;
    case "link": {
      const label = inlineText(node.children, ctx);
      const slot = linkSlot(ctx, node.url);
      return label && label !== node.url ? `${label} (${slot})` : slot;
    }
    case "image":
      return node.alt ? `[Image: ${node.alt}]` : "";
    case "table":
      return `${node.children
        .map((row) =>
          row.children
            .map((cell) => inlineText(cell.children, ctx))
            .join(" | "),
        )
        .join("\n")}\n\n`;
    default:
      return kids();
  }
}

/* The email ------------------------------------------------------------ */

/** What the email says under a poll's question. */
function emailPollNote(poll: NonNullable<EmailPost["poll"]>) {
  if (pollClosed(poll))
    return poll.results === "voters"
      ? "This poll has closed. Click an answer to see the results."
      : "This poll has closed.";
  const how = poll.multiple
    ? "Choose any that fit: each one you click is added."
    : "Click an answer to vote. You can change it later.";
  // The reader's zone isn't known here.
  const closing = pollClosingText(poll, { timeZone: "UTC" });
  return closing ? `${how} ${closing}` : how;
}

function PollPanel({
  poll,
  note,
}: {
  poll: NonNullable<EmailPost["poll"]>;
  note: string;
}) {
  const look = useLook();
  const small = {
    ...textStyle(look),
    color: look.palette.muted,
    fontSize: "13px",
    lineHeight: "20px",
  };
  return (
    <Panel>
      <Text className="eb-muted" style={{ ...small, margin: "0 0 4px" }}>
        Poll
      </Text>
      <Text
        className="eb-text"
        style={{
          ...textStyle(look),
          fontFamily: look.heading,
          fontSize: "18px",
          fontWeight: 700,
          lineHeight: "1.35",
          margin: "0 0 12px",
        }}
      >
        {poll.question}
      </Text>
      {poll.answers.map((answer, index) => (
        <Link
          key={answer.id ?? index}
          href={emailSlots.vote(index)}
          className="eb-text eb-border"
          style={{
            border: `1px solid ${look.palette.border}`,
            borderRadius: "6px",
            color: look.palette.text,
            display: "block",
            fontFamily: look.body,
            fontWeight: 600,
            margin: "0 0 8px",
            padding: "10px 14px",
            textDecoration: "none",
          }}
        >
          {answer.label}
        </Link>
      ))}
      <Text className="eb-muted" style={{ ...small, margin: "4px 0 0" }}>
        {note}
      </Text>
    </Panel>
  );
}

function BreakPanel({ href, action }: { href: string; action: string }) {
  const look = useLook();
  return (
    <Panel center>
      <Text
        className="eb-muted"
        style={{
          ...textStyle(look),
          color: look.palette.muted,
          fontSize: "14px",
          lineHeight: "22px",
          margin: "0 0 12px",
          textAlign: "center",
        }}
      >
        {paywallBreakLine}
      </Text>
      <BrandButton href={href}>{action}</BrandButton>
    </Panel>
  );
}

function PostHead({ post, byline }: { post: EmailPost; byline: string }) {
  const look = useLook();
  return (
    <>
      <Heading
        as="h1"
        className="eb-text"
        style={{
          color: look.palette.text,
          fontFamily: look.heading,
          fontSize: "28px",
          fontWeight: 700,
          lineHeight: "1.25",
          margin: "0 0 8px",
        }}
      >
        {post.title}
      </Heading>
      {post.subtitle ? (
        <Text
          className="eb-muted"
          style={{
            ...textStyle(look),
            color: look.palette.muted,
            fontSize: "18px",
            lineHeight: "26px",
            margin: "0 0 8px",
          }}
        >
          {post.subtitle}
        </Text>
      ) : null}
      {byline ? (
        <Text
          className="eb-muted"
          style={{
            ...textStyle(look),
            color: look.palette.muted,
            fontSize: "14px",
            lineHeight: "20px",
            margin: "0 0 24px",
          }}
        >
          {byline}
        </Text>
      ) : (
        <div style={{ height: "16px" }} />
      )}
    </>
  );
}

/**
 * One copy of a post as an email, with the per-recipient slots left in
 * (`fillEmail` puts them in). The free copy of a post with a break stops
 * at it, with the break's line and its call to action; the words below
 * never reach it.
 */
export async function renderNewsletterEmail(
  post: EmailPost,
  copy: EmailCopy,
  frame: EmailFrame,
): Promise<RenderedEmail> {
  const ctx: Ctx = {
    origin: frame.origin,
    links: [],
    images: [],
    cards: post.cards ?? {},
    trees: new Map(),
  };
  // A design (PRD 146) is the whole email: no headline, cover or break.
  const design = post.design ? emailTreeView(post.design) : null;
  const sealed = !design && copy === "free" && hasPaidPart(post);
  const parts: EmailPart[][] = design ? [] : [emailPartsOf(post.body).parts];
  if (!design && hasPaidPart(post) && !sealed)
    parts.push(emailPartsOf(post.paidBody).parts);
  const kit = design ? designKit(ctx, frame) : null;

  // Links are numbered as met: the web link, the words, then the upgrade.
  const webLink = frame.webUrl ? linkSlot(ctx, frame.webUrl) : null;
  const listen =
    post.episode && webLink && !design
      ? `Listen to the episode (${episodeLength(post.episode.duration)})`
      : "";
  const cover = design ? null : post.cover;
  const coverSrc = cover ? absolute(frame.origin, cover.src) : null;
  if (cover && coverSrc) ctx.images.push({ src: coverSrc, alt: cover.alt });
  const words =
    design && kit
      ? designedParts(design, kit)
      : parts.map((each, index) => blocks(each, ctx, `part-${index}`));
  // A design's footer (PRD 146): its note's links come after the words'.
  const footer = post.design && kit ? emailTreeFooter(post.design) : null;
  const footerNote =
    footer && kit ? designedFooterNote(footer.text, kit) : null;
  const upgrade = sealed ? linkSlot(ctx, frame.upgradeUrl) : null;
  const action =
    sealed && post.access ? breakCallToAction(post.access.rule) : "";

  const preheader = (post.preheader || post.subtitle).trim();
  const byline = post.authors.length ? `By ${post.authors.join(", ")}` : "";
  const poll = post.poll ?? null;
  const pollNote = poll ? emailPollNote(poll) : "";
  const lifecycle = frame.lifecycle ?? null;
  // An automation's email, or a campaign, has no headline: the words open.
  const headless = !!lifecycle || !!post.campaign || !!design;
  const reason =
    lifecycle?.reason ??
    `You're getting this because you subscribed to ${frame.siteName}.`;
  const footerLinks = lifecycle
    ? [{ href: emailSlots.unsubscribe, label: "Unsubscribe" }]
    : [
        ...(frame.referrals
          ? [{ href: emailSlots.referrals, label: "Refer a friend" }]
          : []),
        { href: emailSlots.preferences, label: "Manage what you get" },
        { href: emailSlots.unsubscribe, label: "Unsubscribe" },
      ];

  const html = await render(
    <Layout
      brand={{
        name: frame.siteName,
        origin: frame.origin,
        design: frame.design,
      }}
      preview={preheader}
      reason={reason}
      reasonLink={false}
      footerLinks={footerLinks}
      topLink={
        webLink ? { href: webLink, label: "Read it on the web" } : undefined
      }
      postalAddress={frame.postalAddress}
      designed={!!design}
      footer={footer ? { note: footerNote, align: footer.align } : undefined}
      title={post.campaign ? post.subject || post.title : post.title}
      after={
        lifecycle && !lifecycle.pixel ? null : (
          <img
            src={emailSlots.pixel}
            width="1"
            height="1"
            alt=""
            style={{ border: 0, display: "block" }}
          />
        )
      }
    >
      {cover && coverSrc ? (
        <Img
          src={coverSrc}
          alt={cover.alt}
          width="536"
          style={{
            border: 0,
            borderRadius: "6px",
            display: "block",
            height: "auto",
            margin: "0 0 24px",
            maxWidth: "100%",
          }}
        />
      ) : null}
      {headless ? null : <PostHead post={post} byline={byline} />}
      {listen && webLink ? (
        <Text style={{ margin: "0 0 24px" }}>
          <BrandButton href={webLink}>&#9654; {listen}</BrandButton>
        </Text>
      ) : null}
      {words}
      {poll ? (
        design ? (
          // A designed card has no padding of its own.
          <div style={{ padding: "0 32px 16px" }}>
            <PollPanel poll={poll} note={pollNote} />
          </div>
        ) : (
          <PollPanel poll={poll} note={pollNote} />
        )
      ) : null}
      {sealed && upgrade ? <BreakPanel href={upgrade} action={action} /> : null}
    </Layout>,
  );

  const textParts = [
    ...(headless ? [] : [post.title, post.subtitle, byline]),
    "",
    frame.webUrl ? `Read it on the web: ${webLink}` : "",
    listen ? `${listen}: ${webLink}` : "",
    "",
    (design && kit
      ? designedText(design, kit)
      : parts.map((each) => blocksText(each, ctx)).join("")
    ).trim(),
    poll
      ? `\n---- Poll ----\n\n${poll.question}\n\n${poll.answers
          .map((answer, index) => `${answer.label}: ${emailSlots.vote(index)}`)
          .join("\n")}\n\n${pollNote}`
      : "",
    sealed ? `\n---- ${paywallBreakLine} ----\n\n${action}: ${upgrade}` : "",
    "",
    "----",
    footer && kit ? designedFooterText(footer.text, kit) : "",
    reason,
    frame.postalAddress,
    ...(frame.referrals && !lifecycle
      ? [`Refer a friend: ${emailSlots.referrals}`]
      : []),
    ...(lifecycle ? [] : [`Manage what you get: ${emailSlots.preferences}`]),
    `Unsubscribe: ${emailSlots.unsubscribe}`,
  ];
  const textOut = textParts
    .filter((line, index, all) => line !== "" || all[index - 1] !== "")
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  const count = (
    post.design
      ? emailTreePlain(post.design)
      : markdownText(
          plainEmailMarkdown(
            [post.body, sealed ? "" : post.paidBody].join("\n\n"),
          ),
        )
  )
    .split(/\s+/)
    .filter(Boolean).length;
  return {
    html,
    text: `${textOut}\n`,
    links: ctx.links,
    images: ctx.images,
    words: count,
  };
}
