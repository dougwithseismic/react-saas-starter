// Email blocks (PRD 145, part B): parts of a newsletter post's or an
// automation email's Markdown that Markdown itself has no words for, each on
// lines of its own, as the docs' videos are:
//
//   ::button[Read the notes](https://example.com/notes)
//   ::card[Spring pricing notes]{post="spring-pricing"}
//   ::card[Field notebook]{product="field-notebook"}
//
//   :::columns
//   ![The new editor](/media/editor.png)
//   +++
//   Words beside it.
//   :::
//
// A button is the brand's button (its address in Markdown's own link
// brackets, so everything that reads links reads it); a card is a post from the newsletter or a
// product from the store, drawn with its picture and words when the email is
// sent (the label is what it's called if it's gone, and what the site and the
// plain text show); two columns sit side by side in an email and one under
// the other on the site. Images, quotes and dividers are Markdown's own.
// Lines inside fenced code are left alone, so the syntax can be shown.

export const emailBlockLimits = { label: 120, href: 2000, ref: 200 } as const;

export type EmailCardKind = "post" | "product";

export type EmailButton = { label: string; href: string };
export type EmailCard = { label: string; kind: EmailCardKind; ref: string };

/**
 * A post's Markdown in order: plain Markdown and the blocks between it,
 * each with the line it starts on (from 1).
 */
export type EmailPart = { line: number } & (
  | { type: "markdown"; markdown: string }
  | ({ type: "button" } & EmailButton)
  | ({ type: "card" } & EmailCard)
  | { type: "columns"; columns: [EmailPart[], EmailPart[]] }
);

const buttonPattern = /^::button\[([^\]\n]*)\]\(([^()\s]*)\)[ \t]*$/;
const cardPattern =
  /^::card\[([^\]\n]*)\]\{(post|product)="([^"\n]*)"\}[ \t]*$/;
const refPattern = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;
const columnsOpen = /^:::columns[ \t]*$/;
const columnsSplit = /^\+\+\+[ \t]*$/;
const columnsClose = /^:::[ \t]*$/;

/**
 * An address a button can take, or null: a page on this site, an https://
 * address, an email or a phone number, as a link in the words can.
 */
export function emailButtonHref(href: string) {
  const value = href.trim();
  if (value.length > emailBlockLimits.href || /[\s\p{Cc}<>"()]/u.test(value))
    return null;
  return /^\/(?![/\\])/.test(value) ||
    /^https:\/\/[^/?#\s]+\.[^/?#\s]+/i.test(value) ||
    /^mailto:[^@\s/]+@[^@\s/]+\.[^@\s/]+$/i.test(value) ||
    /^tel:\+?[\d().-]{3,}$/i.test(value)
    ? value
    : null;
}

/** A label as a block writes it: one line, no square brackets. */
export const blockLabel = (label: string) =>
  label
    .replace(/[\r\n]+/g, " ")
    .replace(/[[\]]/g, "")
    .trim()
    .slice(0, emailBlockLimits.label);

/** A button as its line. */
export const emailButtonLine = (button: EmailButton) =>
  `::button[${blockLabel(button.label)}](${button.href.replace(/[()\s]/g, "")})`;

/** A card as its line. */
export const emailCardLine = (card: EmailCard) =>
  `::card[${blockLabel(card.label)}]{${card.kind}="${card.ref}"}`;

type Line = { text: string; line: number; code: boolean };

/** Each line, numbered from 1, and whether it's inside fenced code. */
function linesOf(markdown: string): Line[] {
  let fence: { char: string; size: number } | null = null;
  return markdown.split(/\r\n|\r|\n/).map((text, index) => {
    const line = index + 1;
    const open = /^ {0,3}(`{3,}|~{3,})/.exec(text);
    if (fence) {
      const close = open?.[1];
      if (
        close?.[0] === fence.char &&
        close.length >= fence.size &&
        /^ {0,3}[`~]+[ \t]*$/.test(text)
      )
        fence = null;
      return { text, line, code: true };
    }
    if (open?.[1]) {
      fence = { char: open[1][0] ?? "`", size: open[1].length };
      return { text, line, code: true };
    }
    return { text, line, code: false };
  });
}

type Block =
  | ({ type: "button" } & EmailButton)
  | ({ type: "card" } & EmailCard);

/** One block line as its block, or what's wrong with it; null for any other line. */
export function emailBlockOf(
  text: string,
): { block: Block } | { problem: string } | null {
  const line = text.trimEnd();
  if (line.startsWith("::button")) {
    const match = buttonPattern.exec(line);
    const href = match ? emailButtonHref(match[2] ?? "") : null;
    if (!match || !blockLabel(match[1] ?? "") || !href)
      return {
        problem:
          "Write a button as ::button[Its words](https://…) on a line of its own, going to a page on this site, an https:// address, mailto: or tel:.",
      };
    return {
      block: { type: "button", label: blockLabel(match[1] ?? ""), href },
    };
  }
  if (line.startsWith("::card")) {
    const match = cardPattern.exec(line);
    const ref = match?.[3] ?? "";
    if (!match || !refPattern.test(ref) || ref.length > emailBlockLimits.ref)
      return {
        problem:
          'Write a card as ::card[Its name]{post="<slug>"} or ::card[Its name]{product="<slug>"} on a line of its own.',
      };
    return {
      block: {
        type: "card",
        label: blockLabel(match[1] ?? ""),
        kind: match[2] as EmailCardKind,
        ref,
      },
    };
  }
  return null;
}

/**
 * A post's Markdown as its parts, and the lines that try to be a block but
 * aren't (with their line numbers). A line that isn't right stays in the
 * Markdown around it, as text.
 */
export function emailPartsOf(markdown: string): {
  parts: EmailPart[];
  problems: { line: number; problem: string }[];
} {
  const problems: { line: number; problem: string }[] = [];
  const lines = linesOf(markdown);

  function partsOf(from: Line[], nested: boolean): EmailPart[] {
    const parts: EmailPart[] = [];
    let words: string[] = [];
    let start = 0;
    const flush = () => {
      const text = words.join("\n");
      if (text.trim())
        parts.push({ type: "markdown", markdown: text, line: start });
      words = [];
    };
    const word = (line: Line) => {
      if (!words.length) start = line.line;
      words.push(line.text);
    };
    for (let at = 0; at < from.length; at += 1) {
      const each = from[at] as Line;
      if (each.code) {
        word(each);
        continue;
      }
      if (columnsOpen.test(each.text)) {
        if (nested) {
          problems.push({
            line: each.line,
            problem: "Columns can't hold more columns.",
          });
          word(each);
          continue;
        }
        // The columns run to the first closing ::: outside code.
        const close = from.findIndex(
          (line, index) =>
            index > at && !line.code && columnsClose.test(line.text),
        );
        if (close === -1) {
          problems.push({
            line: each.line,
            problem: "These columns have no closing ::: line.",
          });
          word(each);
          continue;
        }
        const inside = from.slice(at + 1, close);
        const split = inside.findIndex(
          (line) => !line.code && columnsSplit.test(line.text),
        );
        flush();
        parts.push({
          type: "columns",
          line: each.line,
          columns:
            split === -1
              ? [partsOf(inside, true), []]
              : [
                  partsOf(inside.slice(0, split), true),
                  partsOf(inside.slice(split + 1), true),
                ],
        });
        at = close;
        continue;
      }
      const found = emailBlockOf(each.text);
      if (!found) {
        word(each);
        continue;
      }
      if ("problem" in found) {
        problems.push({ line: each.line, problem: found.problem });
        word(each);
        continue;
      }
      flush();
      parts.push({ ...found.block, line: each.line });
    }
    flush();
    return parts;
  }

  return { parts: partsOf(lines, false), problems };
}

/**
 * The block on the first line of `src`, with the blank lines after it, when
 * it's a button or a card written right: how the visual editor reads one.
 */
export function emailBlockAt(src: string) {
  const raw = /^[^\n]*(?:\n+|$)/.exec(src)?.[0] ?? "";
  const found = emailBlockOf(raw.trimEnd());
  return found && "block" in found ? { raw, block: found.block } : null;
}

/**
 * Two columns at the start of `src`, as the visual editor reads them: from
 * `:::columns` to the first closing `:::` outside code, split at the first
 * `+++`, with the blank lines after. Null when they don't close, or hold
 * more columns (the editor leaves those to the Markdown view).
 */
export function emailColumnsAt(src: string) {
  if (!/^:::columns[ \t]*(?:\n|$)/.test(src)) return null;
  const lines = linesOf(src);
  const text = (from: number, to: number) =>
    lines
      .slice(from, to)
      .map((line) => line.text)
      .join("\n");
  let split = -1;
  for (let index = 1; index < lines.length; index += 1) {
    const line = lines[index] as Line;
    if (line.code) continue;
    if (columnsOpen.test(line.text)) return null;
    if (split === -1 && columnsSplit.test(line.text)) split = index;
    else if (columnsClose.test(line.text)) {
      let end = index + 1;
      while (end < lines.length && !lines[end]?.text.trim()) end += 1;
      return {
        raw: `${text(0, end)}${end < lines.length ? "\n" : ""}`,
        left: split === -1 ? text(1, index) : text(1, split),
        right: split === -1 ? "" : text(split + 1, index),
      };
    }
  }
  return null;
}

/** Every card, columns' included, in order. */
export function emailCardsIn(markdown: string): EmailCard[] {
  const cards: EmailCard[] = [];
  const visit = (parts: readonly EmailPart[]) => {
    for (const part of parts) {
      if (part.type === "card")
        cards.push({ label: part.label, kind: part.kind, ref: part.ref });
      else if (part.type === "columns")
        for (const side of part.columns) visit(side);
    }
  };
  visit(emailPartsOf(markdown).parts);
  return cards;
}
