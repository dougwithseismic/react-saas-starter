/*
 * A post as an email (PRD 100): lean, accessible HTML and a plain-text part
 * from the same Markdown the web page shows, rendered once per copy (the
 * whole post, or the free copy that stops at the paywall break) with
 * placeholders for what differs by recipient: each link's tracked address,
 * the unsubscribe and preferences links, a poll's answers (PRD 120) and
 * the open pixel. The admin's
 * preview, the pre-send check and the queue all render through here, so
 * what's checked is what's sent.
 */
import type { Nodes, Root } from "mdast";
import { markdownText } from "./answers.js";
import { markdownTree } from "./markdown.js";
import {
  breakCallToAction,
  hasPaidPart,
  newsletterLimits,
  type PostAccess,
  type PresendIssue,
  paywallBreakLine,
} from "./newsletter.js";
import type { PostCover } from "./newsletter-site.js";
import { episodeLength } from "./podcast.js";
import { type PollSettings, pollClosed, pollClosingText } from "./polls.js";
import { escapeHtml } from "./seo.js";

/** What a copy is: the whole post, or the free part with the break's call to action. */
export type EmailCopy = "full" | "free";

export type EmailPost = {
  title: string;
  subtitle: string;
  cover: PostCover | null;
  body: string;
  paidBody: string;
  access: PostAccess | null;
  /** The inbox's preview line; empty uses the subtitle. */
  preheader: string;
  authors: string[];
  /**
   * A podcast episode (PRD 122): the email can't play it, so it links to
   * the post's page, whose player (or paywall) the reader gets.
   */
  episode?: { duration: number; paid: boolean } | null;
  /** A poll (PRD 120), at the end of what each copy reads. */
  poll?: Pick<
    PollSettings,
    "question" | "answers" | "multiple" | "closesAt" | "results"
  > | null;
};

export type EmailFrame = {
  siteName: string;
  origin: string;
  /** The post on the web, for "Read it on the web"; null for an email-only post. */
  webUrl: string | null;
  /** Where the break's call to action goes. */
  upgradeUrl: string;
  postalAddress: string;
  /** Referrals are on (part B): the footer links to the reader's page. */
  referrals?: boolean;
  /**
   * An email to one person rather than an issue (PRD 123's automations):
   * no headline or byline (and no open pixel unless asked for), the footer
   * says why they're getting it, and it offers only an unsubscribe.
   */
  lifecycle?: {
    reason: string;
    /** An automation's email carries the open pixel too (PRD 123, part B). */
    pixel?: boolean;
  };
};

/** The per-recipient parts of a rendered email. */
export const emailSlots = {
  unsubscribe: "%%UNSUBSCRIBE%%",
  preferences: "%%PREFERENCES%%",
  referrals: "%%REFERRALS%%",
  pixel: "%%PIXEL%%",
  link: (index: number) => `%%LINK_${index}%%`,
  /** The poll's nth answer: a one-click vote, signed for the reader. */
  vote: (index: number) => `%%VOTE_${index}%%`,
} as const;

export type RenderedEmail = {
  html: string;
  text: string;
  /** Every distinct link, in order: `%%LINK_<n>%%` is the nth. */
  links: string[];
  images: { src: string; alt: string }[];
  words: number;
};

const font =
  "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif";
const linkStyle = "color:#1d4ed8;text-decoration:underline";

/** A site path made absolute; anything else as it is. */
function absolute(origin: string, url: string) {
  if (/^\/(?![/\\])/.test(url)) return `${origin.replace(/\/$/, "")}${url}`;
  return url;
}

type Ctx = {
  origin: string;
  links: string[];
  images: { src: string; alt: string }[];
};

/** The slot for a link, registering it the first time it's seen. */
function linkSlot(ctx: Ctx, raw: string) {
  const url = absolute(ctx.origin, raw);
  // mailto: and tel: aren't tracked: a redirect can't open them.
  if (!/^https?:\/\//i.test(url)) return escapeHtml(url);
  let index = ctx.links.indexOf(url);
  if (index === -1) index = ctx.links.push(url) - 1;
  return emailSlots.link(index);
}

type Any = Nodes & { children?: Nodes[] };

function inlineHtml(nodes: readonly Nodes[], ctx: Ctx): string {
  return nodes.map((node) => html(node, ctx)).join("");
}

function html(node: Nodes, ctx: Ctx): string {
  const kids = () => inlineHtml((node as Any).children ?? [], ctx);
  switch (node.type) {
    case "root":
      return kids();
    case "text":
      return escapeHtml(node.value);
    case "paragraph":
      return `<p style="margin:0 0 16px">${kids()}</p>`;
    case "heading": {
      const size = node.depth <= 2 ? 22 : node.depth === 3 ? 19 : 17;
      return `<h${node.depth} style="margin:28px 0 12px;font-size:${size}px;line-height:1.3">${kids()}</h${node.depth}>`;
    }
    case "strong":
      return `<strong>${kids()}</strong>`;
    case "emphasis":
      return `<em>${kids()}</em>`;
    case "delete":
      return `<s>${kids()}</s>`;
    case "inlineCode":
      return `<code style="font-family:Menlo,Consolas,monospace;font-size:14px;background:#f1f1ef;padding:1px 4px;border-radius:3px">${escapeHtml(node.value)}</code>`;
    case "code":
      return `<pre style="margin:0 0 16px;padding:12px;background:#f1f1ef;border-radius:6px;overflow:auto;font-family:Menlo,Consolas,monospace;font-size:13px;line-height:1.5;white-space:pre-wrap">${escapeHtml(node.value)}</pre>`;
    case "break":
      return "<br>";
    case "thematicBreak":
      return `<hr style="border:0;border-top:1px solid #e4e4e0;margin:24px 0">`;
    case "blockquote":
      return `<blockquote style="margin:0 0 16px;padding:0 0 0 14px;border-left:3px solid #d4d4cf;color:#45453f">${kids()}</blockquote>`;
    case "list": {
      const tag = node.ordered ? "ol" : "ul";
      const start =
        node.ordered && node.start && node.start !== 1
          ? ` start="${node.start}"`
          : "";
      return `<${tag}${start} style="margin:0 0 16px;padding-left:24px">${kids()}</${tag}>`;
    }
    case "listItem": {
      // A tight item's paragraph needs no margin of its own.
      const inner = (node.children ?? [])
        .map((child) =>
          child.type === "paragraph"
            ? inlineHtml(child.children, ctx)
            : html(child, ctx),
        )
        .join("");
      const box =
        node.checked === true ? "☑ " : node.checked === false ? "☐ " : "";
      return `<li style="margin:0 0 6px">${box}${inner}</li>`;
    }
    case "link":
      return `<a href="${linkSlot(ctx, node.url)}" style="${linkStyle}">${kids()}</a>`;
    case "image": {
      const src = absolute(ctx.origin, node.url);
      const alt = node.alt ?? "";
      ctx.images.push({ src, alt });
      return `<img src="${escapeHtml(src)}" alt="${escapeHtml(alt)}" width="536" style="display:block;max-width:100%;height:auto;margin:0 0 16px;border:0">`;
    }
    case "table": {
      const rows = node.children
        .map(
          (row, index) =>
            `<tr>${row.children
              .map((cell) => {
                const tag = index === 0 ? "th" : "td";
                return `<${tag} style="border:1px solid #e4e4e0;padding:6px 8px;text-align:left">${inlineHtml(cell.children, ctx)}</${tag}>`;
              })
              .join("")}</tr>`,
        )
        .join("");
      return `<table style="border-collapse:collapse;margin:0 0 16px;font-size:14px">${rows}</table>`;
    }
    case "html":
      // The editor's dialect has no HTML; anything that got in is text.
      return escapeHtml(node.value);
    default:
      return kids();
  }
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

/**
 * One copy of a post as an email, with the per-recipient slots left in
 * (`fillEmail` puts them in). The free copy of a post with a break stops
 * at it, with the break's line and its call to action; the words below
 * never reach it.
 */
export function renderNewsletterEmail(
  post: EmailPost,
  copy: EmailCopy,
  frame: EmailFrame,
): RenderedEmail {
  const ctx: Ctx = { origin: frame.origin, links: [], images: [] };
  const sealed = copy === "free" && hasPaidPart(post);
  const parts: Root[] = [markdownTree(post.body)];
  if (hasPaidPart(post) && !sealed) parts.push(markdownTree(post.paidBody));

  const webLink = frame.webUrl ? linkSlot(ctx, frame.webUrl) : null;
  const listen =
    post.episode && webLink
      ? `Listen to the episode (${episodeLength(post.episode.duration)})`
      : "";
  if (post.cover)
    ctx.images.push({
      src: absolute(frame.origin, post.cover.src),
      alt: post.cover.alt,
    });
  const bodyHtml = parts.map((tree) => html(tree, ctx)).join("");
  const upgrade = sealed ? linkSlot(ctx, frame.upgradeUrl) : null;
  const action =
    sealed && post.access ? breakCallToAction(post.access.rule) : "";

  const preheader = (post.preheader || post.subtitle).trim();
  const byline = post.authors.length ? `By ${post.authors.join(", ")}` : "";
  const cover = post.cover
    ? `<img src="${escapeHtml(absolute(frame.origin, post.cover.src))}" alt="${escapeHtml(post.cover.alt)}" width="536" style="display:block;max-width:100%;height:auto;margin:0 0 24px;border:0;border-radius:6px">`
    : "";
  const breakBox = sealed
    ? `<div style="margin:24px 0 8px;padding:20px;border:1px solid #e4e4e0;border-radius:8px;text-align:center"><p style="margin:0 0 12px;font-size:14px;color:#55554f">${escapeHtml(paywallBreakLine)}</p><a href="${upgrade}" style="display:inline-block;padding:10px 18px;background:#1a1a17;color:#ffffff;text-decoration:none;border-radius:6px;font-weight:600">${escapeHtml(action)}</a></div>`
    : "";
  const poll = post.poll ?? null;
  const pollNote = poll ? emailPollNote(poll) : "";
  const pollBox = poll
    ? `<div style="margin:24px 0 8px;padding:20px;border:1px solid #e4e4e0;border-radius:8px"><p style="margin:0 0 4px;font-size:13px;color:#6b6b64">Poll</p><p style="margin:0 0 12px;font-size:18px;font-weight:600;line-height:1.35">${escapeHtml(poll.question)}</p>${poll.answers
        .map(
          (answer, index) =>
            `<a href="${emailSlots.vote(index)}" style="display:block;margin:0 0 8px;padding:10px 14px;border:1px solid #c9c9c3;border-radius:6px;color:#1a1a17;text-decoration:none;font-weight:600">${escapeHtml(answer.label)}</a>`,
        )
        .join(
          "",
        )}<p style="margin:4px 0 0;font-size:13px;color:#6b6b64">${escapeHtml(pollNote)}</p></div>`
    : "";
  const lifecycle = frame.lifecycle ?? null;
  const footerLinks = lifecycle
    ? `<a href="${emailSlots.unsubscribe}" style="color:#6b6b64">Unsubscribe</a>`
    : `${frame.referrals ? `<a href="${emailSlots.referrals}" style="color:#6b6b64">Refer a friend</a> · ` : ""}<a href="${emailSlots.preferences}" style="color:#6b6b64">Manage what you get</a> · <a href="${emailSlots.unsubscribe}" style="color:#6b6b64">Unsubscribe</a>`;
  const htmlOut = [
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${escapeHtml(post.title)}</title></head>`,
    `<body style="margin:0;padding:0;background:#f5f5f2">`,
    preheader
      ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0">${escapeHtml(preheader)}</div>`
      : "",
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td align="center" style="padding:24px 12px">`,
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;background:#ffffff;border-radius:8px"><tr><td style="padding:32px;${font};font-size:16px;line-height:1.6;color:#1a1a17">`,
    webLink
      ? `<p style="margin:0 0 20px;font-size:13px"><a href="${webLink}" style="color:#6b6b64">Read it on the web</a></p>`
      : "",
    cover,
    lifecycle
      ? ""
      : `<h1 style="margin:0 0 8px;font-size:28px;line-height:1.25">${escapeHtml(post.title)}</h1>`,
    !lifecycle && post.subtitle
      ? `<p style="margin:0 0 8px;font-size:18px;color:#55554f">${escapeHtml(post.subtitle)}</p>`
      : "",
    lifecycle
      ? ""
      : byline
        ? `<p style="margin:0 0 24px;font-size:14px;color:#6b6b64">${escapeHtml(byline)}</p>`
        : `<div style="height:16px"></div>`,
    listen
      ? `<p style="margin:0 0 24px"><a href="${webLink}" style="display:inline-block;padding:10px 18px;background:#1a1a17;color:#ffffff;text-decoration:none;border-radius:6px;font-weight:600">&#9654; ${escapeHtml(listen)}</a></p>`
      : "",
    bodyHtml,
    pollBox,
    breakBox,
    `</td></tr></table>`,
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px"><tr><td style="padding:20px 32px;${font};font-size:12px;line-height:1.5;color:#6b6b64;text-align:center">`,
    `<p style="margin:0 0 8px">${escapeHtml(lifecycle?.reason ?? `You're getting this because you subscribed to ${frame.siteName}.`)}</p>`,
    frame.postalAddress
      ? `<p style="margin:0 0 8px">${escapeHtml(frame.postalAddress)}</p>`
      : "",
    `<p style="margin:0">${footerLinks}</p>`,
    `</td></tr></table>`,
    `</td></tr></table>`,
    lifecycle && !lifecycle.pixel
      ? ""
      : `<img src="${emailSlots.pixel}" width="1" height="1" alt="" style="display:block;border:0">`,
    `</body></html>`,
  ].join("");

  const textParts = [
    ...(lifecycle ? [] : [post.title, post.subtitle, byline]),
    "",
    frame.webUrl ? `Read it on the web: ${webLink}` : "",
    listen ? `${listen}: ${webLink}` : "",
    "",
    parts
      .map((tree) => text(tree, ctx, ""))
      .join("")
      .trim(),
    poll
      ? `\n---- Poll ----\n\n${poll.question}\n\n${poll.answers
          .map((answer, index) => `${answer.label}: ${emailSlots.vote(index)}`)
          .join("\n")}\n\n${pollNote}`
      : "",
    sealed ? `\n---- ${paywallBreakLine} ----\n\n${action}: ${upgrade}` : "",
    "",
    "----",
    lifecycle?.reason ??
      `You're getting this because you subscribed to ${frame.siteName}.`,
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

  const words = markdownText(
    [post.body, sealed ? "" : post.paidBody].join("\n\n"),
  )
    .split(/\s+/)
    .filter(Boolean).length;
  return {
    html: htmlOut,
    text: `${textOut}\n`,
    links: ctx.links,
    images: ctx.images,
    words,
  };
}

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

/** A rendered email for one recipient: its slots filled in. */
export function fillEmail(
  rendered: Pick<RenderedEmail, "html" | "text">,
  values: {
    link: (index: number) => string;
    unsubscribe: string;
    preferences: string;
    /** The reader's referral page; the preferences page without one. */
    referrals?: string;
    /** The poll's nth answer's vote link. */
    vote: (index: number) => string;
    pixel: string;
  },
) {
  const named: Record<string, string> = {
    UNSUBSCRIBE: values.unsubscribe,
    PREFERENCES: values.preferences,
    REFERRALS: values.referrals ?? values.preferences,
    PIXEL: values.pixel,
  };
  const fill = (source: string, html: boolean) =>
    source.replace(
      /%%(LINK_(\d+)|VOTE_(\d+)|UNSUBSCRIBE|PREFERENCES|REFERRALS|PIXEL)%%/g,
      (_, key: string, link?: string, vote?: string) => {
        const value =
          link !== undefined
            ? values.link(Number(link))
            : vote !== undefined
              ? values.vote(Number(vote))
              : (named[key] ?? "");
        return html ? escapeHtml(value) : value;
      },
    );
  return { html: fill(rendered.html, true), text: fill(rendered.text, false) };
}

/* The pre-send check ---------------------------------------------------- */

/** Phrases spam filters weigh against a message. */
export const spamPhrases = [
  "act now",
  "100% free",
  "risk-free",
  "risk free",
  "no obligation",
  "click here",
  "buy now",
  "order now",
  "limited time offer",
  "urgent",
  "winner",
  "you have been selected",
  "cash bonus",
  "double your",
  "earn money",
  "make money fast",
  "free money",
  "guaranteed",
  "no credit check",
  "lowest price",
  "dear friend",
  "this is not spam",
  "this isn't spam",
  "call now",
  "while supplies last",
  "once in a lifetime",
  "miracle",
] as const;

/**
 * What to fix before a post goes out: errors block the send, warnings
 * don't. Missing alt text, the size against Gmail's clip, mostly images,
 * spammy phrasing, a missing postal address, and links the server found
 * broken (`brokenLinks`).
 */
export function presendIssues({
  post,
  subject,
  rendered,
  postalAddress,
  brokenLinks = [],
}: {
  post: Pick<EmailPost, "body" | "paidBody" | "cover">;
  subject: string;
  /** The largest copy: the whole post. */
  rendered: Pick<RenderedEmail, "html" | "images" | "words">;
  postalAddress: string;
  brokenLinks?: readonly { url: string; problem: string }[];
}): PresendIssue[] {
  const issues: PresendIssue[] = [];
  if (!postalAddress.trim())
    issues.push({
      kind: "address",
      level: "error",
      message:
        "Add your postal address in Sending settings: the law (CAN-SPAM) and the sending provider require one in every newsletter.",
    });
  if (!post.body.trim() && !post.paidBody.trim())
    issues.push({
      kind: "content",
      level: "error",
      message: "The post is empty.",
    });

  const missingAlt = rendered.images.filter((image) => !image.alt.trim());
  if (missingAlt.length)
    issues.push({
      kind: "alt",
      level: "warning",
      message: `${missingAlt.length === 1 ? "An image has" : `${missingAlt.length} images have`} no alt text, so readers with images off or using a screen reader miss ${missingAlt.length === 1 ? "it" : "them"}: ${missingAlt
        .slice(0, 3)
        .map((image) => image.src.split("/").pop())
        .join(", ")}.`,
    });

  const bytes = new TextEncoder().encode(rendered.html).length;
  if (bytes > newsletterLimits.clipWarnBytes)
    issues.push({
      kind: "size",
      level: "warning",
      message: `The email is ${Math.round(bytes / 1000)} KB. Gmail clips anything over about 102 KB behind "View entire message", where the unsubscribe link and opens are lost. Shorten it${bytes > newsletterLimits.clipBytes ? " before sending" : ""}.`,
    });

  const imageCount = rendered.images.length;
  if (imageCount > 0 && rendered.words < imageCount * 60)
    issues.push({
      kind: "images",
      level: "warning",
      message: `Mostly images: ${imageCount} ${imageCount === 1 ? "image" : "images"} to ${rendered.words} words. Spam filters and readers with images off see little; aim for at least 60 words an image.`,
    });

  const words = markdownText(
    `${subject}\n${post.body}\n${post.paidBody}`,
  ).toLowerCase();
  const found = spamPhrases.filter((phrase) => words.includes(phrase));
  if (found.length)
    issues.push({
      kind: "spam",
      level: "warning",
      message: `Phrasing spam filters weigh against you: ${found.map((phrase) => `"${phrase}"`).join(", ")}.`,
    });
  const letters = subject.replace(/[^a-z]/gi, "");
  if (letters.length >= 4 && letters === letters.toUpperCase())
    issues.push({
      kind: "subject",
      level: "warning",
      message:
        "The subject is in capitals, which reads as shouting and as spam.",
    });
  else if (/!{2,}|\${2,}/.test(subject))
    issues.push({
      kind: "subject",
      level: "warning",
      message: "Repeated ! or $ in the subject reads as spam.",
    });
  if (subject.length > 70)
    issues.push({
      kind: "subject",
      level: "warning",
      message: `The subject is ${subject.length} characters; inboxes cut it at about 60 to 70.`,
    });

  for (const link of brokenLinks.slice(0, 5))
    issues.push({
      kind: "links",
      level: "warning",
      message: `A link looks broken (${link.problem}): ${link.url}`,
    });
  if (brokenLinks.length > 5)
    issues.push({
      kind: "links",
      level: "warning",
      message: `${brokenLinks.length - 5} more links look broken.`,
    });
  return issues;
}
