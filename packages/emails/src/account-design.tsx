/** @jsxRuntime automatic */
/** @jsxImportSource react */
/*
 * An account email sent with its design (PRD 146, part C): the blocks an
 * admin built on the canvas, drawn by the same renderers as a campaign's,
 * with each `{{name}}` filled with the email's values as it's sent. Values
 * are escaped for where they go (Markdown in a text, a link's address);
 * a link that isn't a web address, mailto or tel after filling is left
 * out, and the message block draws the words the server wrote for it.
 * Account mail is one person's, so its links aren't tracked.
 */
import {
  defaultEmailDesign,
  type EmailBrand,
  type EmailData,
  type EmailTree,
  emailTreeFooter,
  emailTreeView,
  escapeInlineMarkdown,
  fillEmailTree,
} from "@repo/contracts";
import type { ReactNode } from "react";
import {
  type DesignKit,
  designedFooterNote,
  designedParts,
} from "./designed.js";
import { fill, variableValues } from "./edited.js";
import { Words } from "./layout.js";

/** An address made absolute against the site; null when it can't be followed. */
export function accountHref(origin: string, raw: string): string | null {
  const href = raw.trim();
  if (!href) return null;
  if (/^(https?:\/\/|mailto:|tel:)/i.test(href)) return href;
  if (/^\/(?![/\\])/.test(href)) return `${origin.replace(/\/$/, "")}${href}`;
  return null;
}

/** A design with the email's values in place, escaped for each field. */
export function filledDesign(
  design: EmailTree,
  data: EmailData,
  brand: EmailBrand,
): EmailTree {
  const values = variableValues(data, brand);
  const escaped = Object.fromEntries(
    Object.entries(values).map(([name, value]) => [
      name,
      escapeInlineMarkdown(value),
    ]),
  ) as typeof values;
  return fillEmailTree(design, (value, kind) =>
    kind === "markdown"
      ? fill(value, escaped)
      : kind === "href"
        ? (accountHref(brand.origin, fill(value, values)) ?? "")
        : fill(value, values),
  );
}

/** What a design's blocks need from an account email. */
function accountKit(data: EmailData, brand: EmailBrand): DesignKit {
  return {
    link: (raw) => accountHref(brand.origin, raw) ?? brand.origin,
    image: (src) => accountHref(brand.origin, src) ?? src,
    // Account mail names no posts or products.
    card: () => null,
    cardText: () => "",
    socials: (brand.design ?? defaultEmailDesign).footer.socials,
    message: () => (
      <Words body={data.body} html={data.html} blocks={data.blocks} />
    ),
  };
}

/** An account email's design as the frame draws it: its sections and footer note. */
export function designedAccountWords(
  design: EmailTree,
  data: EmailData,
  brand: EmailBrand,
): {
  words: ReactNode;
  footer?: { note: ReactNode; align: "left" | "center" | "right" };
} {
  const tree = filledDesign(design, data, brand);
  const kit = accountKit(data, brand);
  const footer = emailTreeFooter(tree);
  return {
    words: designedParts(emailTreeView(tree), kit),
    footer: footer
      ? { note: designedFooterNote(footer.text, kit), align: footer.align }
      : undefined,
  };
}
