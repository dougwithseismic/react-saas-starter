/*
 * The newsletter's email renderer as it was before PRD 145 moved it onto
 * React Email, frozen here so the parity tests can compare the old and new
 * renders' links, slots, images and text. Not used by the product.
 */

import {
  breakCallToAction,
  type EmailCopy,
  type EmailFrame,
  type EmailPost,
  emailSlots,
  episodeLength,
  escapeHtml,
  hasPaidPart,
  markdownText,
  markdownTree,
  paywallBreakLine,
  pollClosed,
  pollClosingText,
  type RenderedEmail,
} from "@repo/contracts";
import type { Nodes, Root } from "mdast";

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
export function renderNewsletterEmailV1(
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
  const pollNote = poll ? emailPollNoteV1(poll) : "";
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
function emailPollNoteV1(poll: NonNullable<EmailPost["poll"]>) {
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
