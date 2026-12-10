/** @jsxRuntime automatic */
/** @jsxImportSource react */
/*
 * The frame every email shares (PRD 116, drawn in the brand since PRD 145,
 * in the site's own design since PRD 146): a header band like the site's
 * nav (its mark or logo beside its name, a hairline under it), one white
 * card of words on the brand's ground, pill buttons in the accent, and a
 * footer in small grey type saying why it came, with the postal address
 * and social links. Account mail, the newsletter, automations and reports
 * all draw through it. Templates put their words inside; nothing here
 * knows a kind.
 *
 * Email-safe: tables and inline styles, 600 px, no flex or grid. Outlook
 * on Windows gets a 600 px table round the frame and its buttons drawn in
 * VML, so pills stay pills there (`withOutlook` writes the parts React
 * can't). Web fonts are linked from the site's origin, never inlined; the
 * clients that don't load them show the design's fallback stack, which for
 * a capitals-only face such as Tanker is set in capitals too.
 *
 * Dark mode: clients that follow the reader's setting get the palette's
 * dark colours, the site's night and deep ink, from the style block (each
 * part is tagged with a class); the others show the light ones, which pass
 * contrast on their own. Buttons keep the accent. Images off: the logo's
 * alt text is the site's name.
 */
import {
  defaultEmailDesign,
  type EmailBlock,
  type EmailBrand,
  type EmailDesign,
  type EmailPalette,
  emailButtonRadius,
  emailCapsFamilies,
  emailFontPath,
  emailFontStack,
  emailLogoMarkMax,
  emailPalette,
  emailSocialNetworks,
  emailTemplateFaces,
} from "@repo/contracts";
import {
  type CSSProperties,
  createContext,
  isValidElement,
  type ReactNode,
  useContext,
} from "react";
import {
  Head,
  Heading,
  Hr,
  Html,
  Img,
  Link,
  Preview,
  Section,
  Text,
} from "react-email";

/**
 * How the frame renders (PRD 116, part B). "email" is the email. "words" is
 * only a template's words, as plain tags the admin's editor reads, noting
 * the preview line and the footer's reason and links. "edited" swaps the
 * template's words for an admin's edit, keeping the frame, the footer and
 * its unsubscribe link. "designed" swaps them for an account email's design
 * (PRD 146, part C): its sections, edge to edge, and its footer's note.
 */
export type LayoutMode =
  | { mode: "email" }
  | {
      mode: "words";
      seen: {
        preview?: string;
        reason?: string;
        reasonLink?: boolean;
        links?: FooterLink[];
      };
    }
  | { mode: "edited"; words: ReactNode; preview?: string }
  | {
      mode: "designed";
      words: ReactNode;
      preview?: string;
      footer?: { note: ReactNode; align: "left" | "center" | "right" };
    };

export const LayoutContext = createContext<LayoutMode>({ mode: "email" });

const useWordsOnly = () => useContext(LayoutContext).mode === "words";

/** The design an email is drawn in, worked out once per email. */
export type Look = {
  design: EmailDesign;
  palette: EmailPalette;
  heading: string;
  body: string;
  /**
   * The heading face has capitals only (Tanker): headings are set in
   * capitals at its one weight, so a fallback reads the same, and the
   * smaller headings inside the words take the body's face.
   */
  caps: boolean;
  /**
   * The look outside a section that changed it (PRD 146): a card is white
   * on any ground, so its words go back to the brand's own colours.
   */
  plain?: Look;
};

export function lookOf(design: EmailDesign = defaultEmailDesign): Look {
  const heading = design.fonts.heading;
  return {
    design,
    palette: emailPalette(design),
    heading: emailFontStack(heading),
    body: emailFontStack(design.fonts.body),
    caps: heading.family
      ? emailCapsFamilies.includes(heading.family)
      : heading.fallback === "condensed",
  };
}

/** The look parts inside the frame draw in; a designed section can change it. */
export const LookContext = createContext<Look>(lookOf());

/** The brand's look, for parts drawn inside the frame. */
export const useLook = () => useContext(LookContext);

/** The words' font, size and colour, which the card sets once. */
function bodyText(look: Look): CSSProperties {
  return {
    color: look.palette.body,
    fontFamily: look.body,
    fontSize: "16px",
    lineHeight: "26px",
  };
}

/** Body text, in the brand's font and colour, for parts that set their own. */
export function textStyle(look: Look): CSSProperties {
  return { ...bodyText(look), margin: "0 0 16px" };
}

/**
 * A display heading's face, weight and case: the heading font, in capitals
 * at its one weight when it has only capitals, else bold.
 */
export function displayType(look: Look): CSSProperties {
  return {
    fontFamily: look.heading,
    fontWeight: look.caps ? 400 : 700,
    ...(look.caps ? { textTransform: "uppercase" as const } : {}),
  };
}

/** A heading inside the words: the body's face when the heading's is capitals only. */
function innerHeadingType(look: Look): CSSProperties {
  return look.caps
    ? { fontFamily: look.body, fontWeight: 600, letterSpacing: "-0.01em" }
    : { fontFamily: look.heading, fontWeight: 700 };
}

/**
 * Class names the dark-mode styles find. Every element with a colour of its
 * own (text or ground) carries one, or dark mode would leave it as it is.
 */
export const dark = {
  bg: "eb-bg",
  card: "eb-card",
  text: "eb-text",
  /** Paragraphs: the text, a little quieter. */
  body: "eb-body",
  muted: "eb-muted",
  footer: "eb-footer",
  link: "eb-link",
  border: "eb-border",
  /** A box set off from the words: quotes, polls. */
  tint: "eb-tint",
  /** Code: the text and its own ground. */
  code: "eb-code",
  /** A block of code: light on the text's colour. */
  pre: "eb-pre",
  /** The site's mark, a disc in the text's colour. */
  mark: "eb-mark",
  /** The button keeps the accent and its label. */
  button: "eb-button",
} as const;

/** Two columns' cells (PRD 145, part B): one under the other on a phone. */
export const columnClass = "eb-col";

/** A cell whose sides narrow on a phone, so the words have the room. */
export const padClass = "eb-pad";

/** A first-level heading, smaller on a phone. */
const titleClass = "eb-h1";

/**
 * Cells side by side that go one under the other on a phone, as columns
 * do, for the frame's own rows (the header band, a wide card).
 */
export const stackClass = "eb-stack";
/** The header band's right-hand part, a little under the name on a phone. */
const asideClass = "eb-aside";
/** A picture inset beside words: inset on every side once stacked on a phone. */
export const insetClass = "eb-inset";

/**
 * A designed email's accent section (PRD 146): its ground stays the accent
 * in dark mode, and the words, links and rules on it stay the label's
 * colour; its button turns the other way round, the label's ground.
 */
export const accentClass = "eb-accent";

/** The card's width, and the room each side of its words. */
export const frameWidth = 600;
export const frameSide = 40;
const phoneSide = 24;

/** A site path made absolute; an https:// address as it is. */
const absolute = (origin: string, src: string) =>
  src.startsWith("/") ? `${origin.replace(/\/$/, "")}${src}` : src;

type DarkPart = { color?: string; ground?: string; border?: string };

const declare = (part: DarkPart) =>
  [
    part.ground ? `background-color:${part.ground}!important` : "",
    part.color ? `color:${part.color}!important` : "",
    part.border ? `border-color:${part.border}!important` : "",
  ]
    .filter(Boolean)
    .join(";");

/** Each class's colours in dark mode: its text, its ground, its rules. */
function darkLooks(look: Look): [string, DarkPart][] {
  const { palette } = look;
  const d = palette.dark;
  return [
    [dark.bg, { ground: d.background }],
    [dark.card, { ground: d.card, border: d.border }],
    [dark.text, { color: d.text }],
    [dark.body, { color: d.body }],
    [dark.muted, { color: d.muted }],
    [dark.footer, { color: d.footer }],
    [dark.link, { color: d.link }],
    [dark.border, { border: d.border }],
    [dark.tint, { ground: d.tint, border: d.border }],
    [dark.code, { color: d.text, ground: d.background }],
    [dark.pre, { color: d.text, ground: d.background }],
    [dark.mark, { ground: d.text }],
    [dark.button, { color: palette.label, ground: palette.accent }],
  ];
}

/** The accent's own quieter ground, for a quote on it. */
export const accentTint = (palette: EmailPalette) =>
  mixHex(palette.accent, palette.label, 0.08);

function mixHex(from: string, to: string, amount: number) {
  const parts = (hex: string) =>
    [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16));
  const a = parts(from);
  const b = parts(to);
  return `#${a
    .map((value, index) =>
      Math.round(value + ((b[index] ?? 0) - value) * amount)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

/** The parts on an accent section that take the label's colour. */
const onAccentText = [dark.text, dark.body, dark.muted, dark.link];

/**
 * Dark mode's rules, each selector under `scope` (the style block's own
 * are under none; the editor's canvas puts them under its dark view).
 */
function darkRules(look: Look, designed: boolean, scope = "") {
  const { palette } = look;
  const at = (selector: string) => (scope ? `${scope} ${selector}` : selector);
  const rules = darkLooks(look)
    .map(([name, part]) => `${at(`.${name}`)}{${declare(part)}}`)
    .join("");
  if (!designed) return rules;
  // Only a designed email (PRD 146) has accent sections.
  const onAccent = onAccentText
    .map((name) => at(`.${accentClass} .${name}`))
    .join(",");
  return `${rules}${at(`.${accentClass}`)}{background-color:${palette.accent}!important;color:${palette.label}!important}${onAccent}{color:${palette.label}!important}${at(`.${accentClass} .${dark.border}`)}{border-color:${palette.label}!important}${at(`.${accentClass} .${dark.tint}`)}{background-color:${accentTint(palette)}!important;border-color:${palette.label}!important}${at(`.${accentClass} .${dark.button}`)}{background-color:${palette.label}!important;color:${palette.accent}!important}${cardOnAccent(look, at)}`;
}

/** A card on the accent keeps dark mode's own colours: it's deep ink there too. */
function cardOnAccent(look: Look, at: (selector: string) => string) {
  const d = look.palette.dark;
  const inCard = (name: string) => at(`.${accentClass} .${dark.card} .${name}`);
  return [
    [dark.text, d.text],
    [dark.body, d.body],
    [dark.muted, d.muted],
    [dark.link, d.link],
  ]
    .map(([name = "", color]) => `${inCard(name)}{color:${color}!important}`)
    .join("");
}

/** Columns one under the other, as on a phone. */
const stackedColumns = (scope = "") =>
  `${scope ? `${scope} ` : ""}.${columnClass}{display:block!important;width:100%!important;padding:0!important}`;

/** A phone's narrower sides and smaller first heading. */
const phoneRules = (scope = "") => {
  const at = (selector: string) => (scope ? `${scope} ${selector}` : selector);
  return `${at(`.${padClass}`)}{padding-left:${phoneSide}px!important;padding-right:${phoneSide}px!important}${at(`.${titleClass}`)}{font-size:32px!important;line-height:36px!important}${at(`.${stackClass}`)}{box-sizing:border-box!important;display:block!important;width:100%!important}${at(`.${asideClass}`)}{padding:4px 0 0!important;text-align:left!important}${at(`.${insetClass}`)}{padding:12px 12px 0!important}`;
};

/**
 * The brand's fonts: its own files where it has them, else the template's
 * faces (Tanker, Geist) the server serves on the site's origin. Behind
 * `@media screen`, which Outlook on Windows skips: seeing a face it can't
 * load, it would set the words in Times instead of the fallback stack.
 */
function fontFaces(look: Look, origin: string) {
  const { design } = look;
  const faces = [design.fonts.heading, design.fonts.body]
    .filter(
      (font, index, all) =>
        font.family &&
        all.findIndex((each) => each.family === font.family) === index,
    )
    .flatMap((font) => {
      if (font.src)
        return [
          `@font-face{font-family:'${font.family}';src:url('${absolute(origin, font.src)}') format('${font.src.split("?")[0]?.endsWith(".woff2") ? "woff2" : "woff"}');font-weight:400 700;font-style:normal;}`,
        ];
      const own = emailTemplateFaces[font.family];
      if (!own) return [];
      // A face with one weight covers them all, so it's never thickened.
      return own.map(
        (face) =>
          `@font-face{font-family:'${font.family}';src:url('${absolute(origin, emailFontPath(face.file))}') format('woff2');font-weight:${own.length === 1 ? "400 700" : face.weight};font-style:normal;}`,
      );
    })
    .join("");
  return faces ? `@media screen{${faces}}` : "";
}

function styleSheet(look: Look, designed = false) {
  const { palette } = look;
  const looks = darkLooks(look);
  // Outlook.com marks its dark mode with data-ogsc (text) and data-ogsb
  // (grounds).
  const outlook = looks
    .flatMap(([name, { color, ground, border }]) => [
      color || (border && !ground)
        ? `[data-ogsc] .${name}{${declare({ color, border: ground ? undefined : border })}}`
        : "",
      ground ? `[data-ogsb] .${name}{${declare({ ground, border })}}` : "",
    ])
    .join("");
  const phone = `@media (max-width:600px){${stackedColumns()}${phoneRules()}}`;
  const accentOutlook = designed
    ? `[data-ogsb] .${accentClass}{background-color:${palette.accent}!important}${onAccentText.map((name) => `[data-ogsc] .${accentClass} .${name}`).join(",")}{color:${palette.label}!important}[data-ogsb] .${accentClass} .${dark.button}{background-color:${palette.label}!important}[data-ogsc] .${accentClass} .${dark.button}{color:${palette.accent}!important}`
    : "";
  return `:root{color-scheme:light dark;supported-color-schemes:light dark}@media (prefers-color-scheme:dark){${darkRules(look, designed)}}${outlook}${accentOutlook}${phone}`;
}

/**
 * The editor's canvas (PRD 146): the brand's fonts, and dark mode's
 * colours or a phone's stacked columns and narrower sides when its view
 * shows them, under `scope` so nothing else on the page changes.
 */
export function emailCanvasStyles(
  look: Look,
  {
    origin,
    scope,
    darkMode,
    phone,
  }: { origin: string; scope: string; darkMode: boolean; phone: boolean },
) {
  return `${fontFaces(look, origin)}${darkMode ? darkRules(look, true, scope) : ""}${phone ? `${stackedColumns(scope)}${phoneRules(scope)}` : ""}`;
}

/* Outlook ------------------------------------------------------------- */

/**
 * Markup only Outlook on Windows reads, which React can't write: a
 * conditional comment, in a span the others show as nothing.
 */
function OutlookOnly({ html }: { html: string }) {
  return (
    <span
      // Built here from checked colours, escaped words and slot addresses.
      // biome-ignore lint/security/noDangerouslySetInnerHtml: see above
      dangerouslySetInnerHTML={{ __html: `<!--[if mso]>${html}<![endif]-->` }}
    />
  );
}

/** What Outlook on Windows skips: the start and end, each in a span. */
function NotOutlook({ children }: { children: ReactNode }) {
  return (
    <>
      <span
        // biome-ignore lint/security/noDangerouslySetInnerHtml: a fixed comment
        dangerouslySetInnerHTML={{ __html: "<!--[if !mso]><!-->" }}
      />
      {children}
      <span
        // biome-ignore lint/security/noDangerouslySetInnerHtml: a fixed comment
        dangerouslySetInnerHTML={{ __html: "<!--<![endif]-->" }}
      />
    </>
  );
}

/** Where the frame's Outlook-only table opens and closes, until `withOutlook` writes it. */
const outlookMarks = {
  open: '<i data-outlook="open"></i>',
  close: '<i data-outlook="close"></i>',
} as const;

function OutlookMark({ at }: { at: keyof typeof outlookMarks }) {
  return <i data-outlook={at} />;
}

/**
 * The parts of a rendered email only Outlook on Windows reads: a 600 px
 * table round the frame, which it would otherwise stretch to the window,
 * and its settings for pictures at the right size. Every renderer of the
 * frame passes its HTML through this.
 */
export function withOutlook(html: string) {
  return html
    .replace(
      outlookMarks.open,
      `<!--[if mso]><table role="presentation" align="center" width="${frameWidth}" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->`,
    )
    .replace(outlookMarks.close, "<!--[if mso]></td></tr></table><![endif]-->")
    .replace(
      "</head>",
      "<!--[if mso]><noscript><xml><o:OfficeDocumentSettings><o:AllowPNG/><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml></noscript><style>table{border-collapse:collapse}</style><![endif]--></head>",
    )
    .replace(
      /<html\b/,
      '<html xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office"',
    );
}

/** A button's words as plain text, for the copy Outlook draws. */
function textOf(node: ReactNode): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (isValidElement(node))
    return textOf((node.props as { children?: ReactNode }).children);
  return "";
}

const escapeHtml = (value: string) =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

/* The frame ----------------------------------------------------------- */

export type FooterLink = { href: string; label: string };

/** The inbox's ground the card sits on, edge to edge. */
export function Backdrop({
  look,
  children,
}: {
  look: Look;
  children: ReactNode;
}) {
  return (
    <table
      role="presentation"
      width="100%"
      border={0}
      cellPadding="0"
      cellSpacing="0"
      className={dark.bg}
      style={{ backgroundColor: look.palette.background }}
    >
      <tbody>
        <tr>
          <td
            className={dark.bg}
            style={{ fontFamily: look.body, padding: "32px 12px 40px" }}
          >
            {children}
          </td>
        </tr>
      </tbody>
    </table>
  );
}

/**
 * The card the words sit on, 600 px at most, with soft corners and a
 * hairline, as the site's cards. Its header band and its words bring their
 * own room; a designed email's sections (PRD 146) run to its edges.
 */
export function Card({
  look,
  children,
}: {
  look: Look;
  /** Kept for the editor's canvas: a designed card is drawn the same. */
  designed?: boolean;
  children: ReactNode;
}) {
  const { palette } = look;
  return (
    <table
      role="presentation"
      align="center"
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
        maxWidth: `${frameWidth}px`,
        overflow: "hidden",
      }}
    >
      <tbody>
        <tr>
          {/* The words' font and colour, once: paragraphs and links
              inherit them, as the newsletter's always did, which keeps a
              long post under Gmail's clip. */}
          <td className={dark.body} style={{ ...bodyText(look), padding: 0 }}>
            {children}
          </td>
        </tr>
      </tbody>
    </table>
  );
}

/** The site's mark, drawn: a disc in the text's colour round a small square. */
function Mark({ look }: { look: Look }) {
  const { palette } = look;
  const cell = { fontSize: "1px", lineHeight: "1px" } as const;
  return (
    <table
      role="presentation"
      border={0}
      cellPadding="0"
      cellSpacing="0"
      aria-hidden="true"
      style={{ borderCollapse: "separate" }}
    >
      <tbody>
        <tr>
          <td
            className={dark.mark}
            width="22"
            height="22"
            align="center"
            valign="middle"
            style={{
              ...cell,
              backgroundColor: palette.text,
              borderRadius: "11px",
              height: "22px",
              width: "22px",
            }}
          >
            <table
              role="presentation"
              align="center"
              border={0}
              cellPadding="0"
              cellSpacing="0"
              style={{ borderCollapse: "separate" }}
            >
              <tbody>
                <tr>
                  <td
                    className={dark.card}
                    width="8"
                    height="8"
                    style={{
                      ...cell,
                      backgroundColor: palette.card,
                      borderRadius: "2px",
                      height: "8px",
                      width: "8px",
                    }}
                  />
                </tr>
              </tbody>
            </table>
          </td>
        </tr>
      </tbody>
    </table>
  );
}

/**
 * The card's header band, as the site's nav: the brand's mark beside its
 * name (its logo, when that's a mark, or the site's drawn mark when it has
 * none), or a wider logo on its own; anything `aside` on the right; a
 * hairline under it. With a logo, the name beside it is for the eye only:
 * the text part never had it.
 */
export function Logo({
  brand,
  look,
  aside,
}: {
  brand: Pick<EmailBrand, "name" | "origin">;
  look: Look;
  /** Kept for the editor's canvas, which draws a designed email's band. */
  designed?: boolean;
  /** On the band's right: "Read it on the web". */
  aside?: ReactNode;
}) {
  const { palette, design } = look;
  const src = design.logo.src ? absolute(brand.origin, design.logo.src) : "";
  const isMark = !src || design.logo.width <= emailLogoMarkMax;
  // The name is a wordmark in the heading face, as the before; a display
  // face in capitals only (Tanker) is for headlines, so the name is in the
  // body face beside it, as the site's own bar has it.
  const nameFont = look.caps ? look.body : look.heading;
  const name = (
    <p
      className={dark.text}
      data-skip-in-text={src ? true : undefined}
      style={{
        color: palette.text,
        fontFamily: nameFont,
        fontSize: "17px",
        fontWeight: 600,
        letterSpacing: "-0.02em",
        lineHeight: "26px",
        margin: 0,
      }}
    >
      {brand.name}
    </p>
  );
  const image = src ? (
    <Img
      src={src}
      alt={brand.name}
      width={design.logo.width}
      // With images off the site's name stands in, in the text's
      // colour, so dark mode recolours it too.
      className={dark.text}
      style={{
        border: 0,
        color: palette.text,
        display: "block",
        fontFamily: nameFont,
        fontSize: "17px",
        fontWeight: 600,
        height: "auto",
        maxWidth: "100%",
      }}
    />
  ) : null;
  const mark = isMark ? (
    <table role="presentation" border={0} cellPadding="0" cellSpacing="0">
      <tbody>
        <tr>
          <td valign="middle" style={{ paddingRight: "10px" }}>
            {image ?? <Mark look={look} />}
          </td>
          <td valign="middle">{name}</td>
        </tr>
      </tbody>
    </table>
  ) : (
    image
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
        <tr>
          <td
            className={`${padClass} ${dark.border}`}
            style={{
              borderBottom: `1px solid ${palette.border}`,
              padding: `20px ${frameSide}px`,
            }}
          >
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
                    className={aside ? stackClass : undefined}
                    valign="middle"
                  >
                    {mark}
                  </td>
                  {aside ? (
                    <td
                      className={`${stackClass} ${asideClass}`}
                      align="right"
                      valign="middle"
                      style={{ paddingLeft: "16px", textAlign: "right" }}
                    >
                      {aside}
                    </td>
                  ) : null}
                </tr>
              </tbody>
            </table>
          </td>
        </tr>
      </tbody>
    </table>
  );
}

/**
 * Under the card, in small grey type at the words' inset: why the email
 * came, its links (the unsubscribe always among them), the postal address
 * and the brand's social links. A designed email's footer (PRD 146) adds a
 * note of its own above and can set the alignment.
 */
export function FooterLines({
  brand,
  look,
  reason,
  reasonLink = true,
  links,
  address,
  note,
  align = "left",
}: {
  brand: Pick<EmailBrand, "origin">;
  look: Look;
  reason: string;
  reasonLink?: boolean;
  links: readonly FooterLink[];
  address: string;
  note?: ReactNode;
  align?: "left" | "center" | "right";
}) {
  const { palette, design } = look;
  const small: CSSProperties = {
    color: palette.footer,
    fontFamily: look.body,
    fontSize: "13px",
    lineHeight: "20px",
    margin: "0 0 8px",
    textAlign: align,
  };
  const footerLink: CSSProperties = {
    color: palette.footer,
    textDecoration: "underline",
  };
  return (
    <Section style={{ maxWidth: `${frameWidth}px` }}>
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
              className={padClass}
              style={{ padding: `24px ${frameSide}px 0` }}
            >
              {note ? (
                <Text style={small} className={dark.footer}>
                  {note}
                </Text>
              ) : null}
              <Text style={small} className={dark.footer}>
                {reason}
                {reasonLink ? (
                  <>
                    {" "}
                    <Link
                      href={brand.origin}
                      style={footerLink}
                      className={dark.footer}
                    >
                      {new URL(brand.origin).host}
                    </Link>
                  </>
                ) : null}
              </Text>
              {links.length ? (
                <Text style={small} className={dark.footer}>
                  {links.map((link, index) => (
                    <span key={link.label}>
                      {index ? " · " : null}
                      <Link
                        href={link.href}
                        style={footerLink}
                        className={dark.footer}
                      >
                        {link.label}
                      </Link>
                    </span>
                  ))}
                </Text>
              ) : null}
              {address ? (
                <Text style={small} className={dark.footer}>
                  {address}
                </Text>
              ) : null}
              {design.footer.socials.length ? (
                <Text style={small} className={dark.footer}>
                  {design.footer.socials.map((social, index) => (
                    <span key={social.url}>
                      {index ? " · " : null}
                      <Link
                        href={social.url}
                        style={footerLink}
                        className={dark.footer}
                      >
                        {emailSocialNetworks[social.network]}
                      </Link>
                    </span>
                  ))}
                </Text>
              ) : null}
            </td>
          </tr>
        </tbody>
      </table>
    </Section>
  );
}

/** The words' cell: the card's inset, narrower on a phone. */
function WordsCell({ children }: { children: ReactNode }) {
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
            className={padClass}
            style={{ padding: `36px ${frameSide}px 20px` }}
          >
            {children}
          </td>
        </tr>
      </tbody>
    </table>
  );
}

export function Layout({
  brand,
  preview,
  reason,
  reasonLink = true,
  unsubscribeUrl,
  unsubscribeLabel = "Unsubscribe",
  footerLinks,
  topLink,
  postalAddress,
  title,
  after,
  designed = false,
  footer,
  children,
}: {
  brand: EmailBrand;
  /** The inbox's preview line. */
  preview: string;
  /** Why this email came, for the footer. */
  reason: string;
  /** The reason ends with a link to the site; false for a whole sentence. */
  reasonLink?: boolean;
  unsubscribeUrl?: string;
  unsubscribeLabel?: string;
  /** The footer's links, in place of the unsubscribe (the newsletter's three). */
  footerLinks?: FooterLink[];
  /** In the header band, on the right: "Read it on the web". */
  topLink?: FooterLink;
  /** An address of the email's own; else the brand's. */
  postalAddress?: string;
  /** The document's title, which some clients show. */
  title?: string;
  /** After the footer: the open pixel. */
  after?: ReactNode;
  /**
   * A designed email (PRD 146): its sections run to the card's edges, so
   * its words have no inset of their own.
   */
  designed?: boolean;
  /** A designed email's footer (PRD 146): its note and alignment. */
  footer?: { note: ReactNode; align: "left" | "center" | "right" };
  children: ReactNode;
}) {
  const slot = useContext(LayoutContext);
  const links =
    footerLinks ??
    (unsubscribeUrl ? [{ href: unsubscribeUrl, label: unsubscribeLabel }] : []);
  if (slot.mode === "words") {
    Object.assign(slot.seen, { preview, reason, reasonLink, links });
    return <>{children}</>;
  }
  const edited =
    slot.mode === "edited" || slot.mode === "designed" ? slot : null;
  const edgeToEdge = designed || slot.mode === "designed";
  const note = slot.mode === "designed" ? slot.footer : footer;
  const look = lookOf(brand.design);
  const { palette, design } = look;
  const address = (postalAddress ?? design.footer.postalAddress).trim();
  const words = edited ? edited.words : children;
  const faces = fontFaces(look, brand.origin);
  const aside = topLink ? (
    <p
      className={dark.muted}
      style={{
        color: palette.muted,
        fontFamily: look.body,
        fontSize: "13px",
        lineHeight: "20px",
        margin: 0,
      }}
    >
      <Link
        href={topLink.href}
        className={dark.muted}
        style={{ color: palette.muted, textDecoration: "underline" }}
      >
        {topLink.label}
      </Link>
    </p>
  ) : null;
  return (
    <LookContext.Provider value={look}>
      <Html lang="en">
        <Head>
          <meta name="color-scheme" content="light dark" />
          <meta name="supported-color-schemes" content="light dark" />
          {title ? <title>{title}</title> : null}
          {faces ? (
            // A block of its own: a client that refuses web fonts and
            // drops the block keeps the rest.
            <style
              // Built here from checked family names and addresses.
              // biome-ignore lint/security/noDangerouslySetInnerHtml: see above
              dangerouslySetInnerHTML={{ __html: faces }}
            />
          ) : null}
          <style
            // Built here from checked colours and class names.
            // biome-ignore lint/security/noDangerouslySetInnerHtml: see above
            dangerouslySetInnerHTML={{
              __html: styleSheet(look, edgeToEdge),
            }}
          />
        </Head>
        {edited?.preview || preview ? (
          <Preview>{edited?.preview || preview}</Preview>
        ) : null}
        {/* React Email's Body copies its style onto a cell without the
            class, so dark mode couldn't reach that cell's ground. */}
        <body
          className={dark.bg}
          style={{ backgroundColor: palette.background, margin: 0, padding: 0 }}
        >
          <Backdrop look={look}>
            <OutlookMark at="open" />
            <Card look={look} designed={edgeToEdge}>
              <Logo brand={brand} look={look} aside={aside} />
              {edgeToEdge ? words : <WordsCell>{words}</WordsCell>}
            </Card>
            <FooterLines
              brand={brand}
              look={look}
              reason={reason}
              reasonLink={reasonLink}
              links={links}
              address={address}
              note={note?.note}
              align={note?.align}
            />
            {after}
            <OutlookMark at="close" />
          </Backdrop>
        </body>
      </Html>
    </LookContext.Provider>
  );
}

export function Title({ children }: { children: ReactNode }) {
  const look = useLook();
  if (useWordsOnly()) return <h1>{children}</h1>;
  return (
    <Heading
      as="h1"
      className={`${dark.text} ${titleClass}`}
      style={{
        ...displayType(look),
        color: look.palette.text,
        fontSize: look.caps ? "40px" : "32px",
        lineHeight: look.caps ? "44px" : "40px",
        margin: "0 0 20px",
      }}
    >
      {children}
    </Heading>
  );
}

/** A heading inside the words: level 2 or 3. */
export function Subheading({
  level = 2,
  children,
}: {
  level?: 2 | 3;
  children: ReactNode;
}) {
  const look = useLook();
  return (
    <Heading
      as={level === 2 ? "h2" : "h3"}
      className={dark.text}
      style={{
        ...innerHeadingType(look),
        color: look.palette.text,
        fontSize: level === 2 ? "22px" : "18px",
        lineHeight: level === 2 ? "30px" : "26px",
        margin: "32px 0 12px",
      }}
    >
      {children}
    </Heading>
  );
}

export function Paragraph({ children }: { children: ReactNode }) {
  if (useWordsOnly()) return <p>{children}</p>;
  return (
    // The card's font and colour, inherited: a post has many of these.
    <p className={dark.body} style={{ margin: "0 0 16px" }}>
      {children}
    </p>
  );
}

/** A line under the button, quieter than the rest. */
export function Note({ children }: { children: ReactNode }) {
  const look = useLook();
  if (useWordsOnly()) return <p>{children}</p>;
  return (
    <Text
      className={dark.muted}
      style={{
        ...textStyle(look),
        color: look.palette.muted,
        fontSize: "14px",
        lineHeight: "22px",
      }}
    >
      {children}
    </Text>
  );
}

/** A link in the words, in the brand's link colour. */
export function TextLink({
  href,
  children,
}: {
  href: string;
  children: ReactNode;
}) {
  const look = useLook();
  return (
    // No target: mail clients open links on their own, as the newsletter's
    // always did.
    <a
      href={href}
      className={dark.link}
      style={{ color: look.palette.link, textDecoration: "underline" }}
    >
      {children}
    </a>
  );
}

/** A button's height, which Outlook's drawing needs. */
const buttonHeight = 48;

/**
 * The accent's button, alone: a pill (or the brand's shape) with the
 * label's words, as the site's buttons. Outlook on Windows gets the same
 * button drawn in VML, sized from its words, as it can't round a link's
 * corners; `full` runs it across `width`.
 */
export function BrandButton({
  href,
  full = false,
  width = frameWidth - frameSide * 2,
  children,
}: {
  href: string;
  full?: boolean;
  /** How wide a full button is, for Outlook's drawing. */
  width?: number;
  children: ReactNode;
}) {
  const look = useLook();
  const { palette } = look;
  const radius = emailButtonRadius[look.design.button];
  const words = textOf(children).trim();
  const drawn = full
    ? width
    : Math.min(width, Math.max(140, Math.round(words.length * 8.4 + 60)));
  const arc = Math.min(50, Math.round((radius / buttonHeight) * 100));
  const font = escapeHtml(look.body);
  const vml = `<v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" xmlns:w="urn:schemas-microsoft-com:office:word" href="${escapeHtml(href)}" style="height:${buttonHeight}px;v-text-anchor:middle;width:${drawn}px;" arcsize="${arc}%" stroke="f" fillcolor="${palette.accent}"><w:anchorlock/><center class="${dark.button}" style="color:${palette.label};font-family:${font};font-size:15px;font-weight:600;">${escapeHtml(words)}</center></v:roundrect>`;
  return (
    <>
      <OutlookOnly html={vml} />
      <NotOutlook>
        <a
          href={href}
          className={dark.button}
          style={{
            backgroundColor: palette.accent,
            borderRadius: `${radius}px`,
            color: palette.label,
            display: full ? "block" : "inline-block",
            fontFamily: look.body,
            fontSize: "15px",
            fontWeight: 500,
            letterSpacing: "-0.005em",
            lineHeight: "20px",
            padding: "14px 28px",
            textAlign: "center",
            textDecoration: "none",
          }}
        >
          {children}
        </a>
      </NotOutlook>
    </>
  );
}

export function Action({
  href,
  children,
}: {
  href: string;
  children: ReactNode;
}) {
  const look = useLook();
  // The editor reads this as its own button (PRD 116, part B).
  if (useWordsOnly())
    return (
      <a data-id="react-email-button" href={href}>
        {children}
      </a>
    );
  return (
    <Section style={{ margin: "12px 0 28px" }}>
      <BrandButton href={href}>{children}</BrandButton>
      <Text
        // The text part already shows the link beside the button's words.
        data-skip-in-text={true}
        className={dark.muted}
        style={{
          ...textStyle(look),
          color: look.palette.muted,
          fontSize: "13px",
          lineHeight: "20px",
          margin: "16px 0 0",
          wordBreak: "break-all",
        }}
      >
        Or open this link: <TextLink href={href}>{href}</TextLink>
      </Text>
    </Section>
  );
}

/** A rule across the words. */
export function Divider() {
  const look = useLook();
  return (
    <Hr
      className={dark.border}
      style={{
        borderColor: look.palette.border,
        borderTopWidth: "1px",
        margin: "32px 0",
      }}
    />
  );
}

/** Quoted words, set off on a tint with soft corners, as the site's quotes. */
export function Quote({ children }: { children: ReactNode }) {
  const look = useLook();
  return (
    <table
      role="presentation"
      width="100%"
      border={0}
      cellPadding="0"
      cellSpacing="0"
      style={{ borderCollapse: "separate", margin: "8px 0 24px" }}
    >
      <tbody>
        <tr>
          <td
            className={`${dark.tint} ${dark.text}`}
            style={{
              backgroundColor: look.palette.tint,
              borderRadius: "12px",
              color: look.palette.text,
              padding: "20px 24px 4px",
            }}
          >
            {children}
          </td>
        </tr>
      </tbody>
    </table>
  );
}

/** A box set off from the words on a tint: a poll, a paywall break. */
export function Panel({
  center,
  children,
}: {
  center?: boolean;
  children: ReactNode;
}) {
  const look = useLook();
  return (
    <table
      role="presentation"
      width="100%"
      border={0}
      cellPadding="0"
      cellSpacing="0"
      style={{ borderCollapse: "separate", margin: "28px 0 16px" }}
    >
      <tbody>
        <tr>
          <td
            className={dark.tint}
            style={{
              backgroundColor: look.palette.tint,
              border: `1px solid ${look.palette.border}`,
              borderRadius: "16px",
              padding: "24px",
              textAlign: center ? "center" : "left",
            }}
          >
            {children}
          </td>
        </tr>
      </tbody>
    </table>
  );
}

/** Parts of the words the server wrote as data (a report, an audit). */
function Blocks({ blocks }: { blocks: readonly EmailBlock[] }) {
  const look = useLook();
  const cell: CSSProperties = {
    borderBottom: `1px solid ${look.palette.border}`,
    color: look.palette.text,
    fontFamily: look.body,
    fontSize: "14px",
    lineHeight: "20px",
    padding: "6px 12px 6px 0",
  };
  return (
    <>
      {blocks.map((block, index) => {
        const key = `${block.type}-${index}`;
        switch (block.type) {
          case "heading":
            return (
              <Subheading key={key} level={3}>
                {block.text}
              </Subheading>
            );
          case "paragraph":
            return block.quiet ? (
              <Note key={key}>{block.text}</Note>
            ) : (
              <Paragraph key={key}>{block.text}</Paragraph>
            );
          case "list":
            return (
              <ul
                key={key}
                className={dark.text}
                style={{ margin: "0 0 16px", paddingLeft: "20px" }}
              >
                {block.items.map((item, at) => (
                  <li
                    // biome-ignore lint/suspicious/noArrayIndexKey: the list's own order
                    key={at}
                    className={item.quiet ? dark.muted : dark.text}
                    style={{
                      color: item.quiet
                        ? look.palette.muted
                        : look.palette.text,
                      margin: "0 0 4px",
                    }}
                  >
                    {item.text}
                  </li>
                ))}
              </ul>
            );
          case "table":
            return (
              <table
                key={key}
                role="presentation"
                cellPadding={0}
                cellSpacing={0}
                style={{
                  borderCollapse: "collapse",
                  margin: "0 0 16px",
                  width: "100%",
                }}
              >
                <tbody>
                  {block.rows.map((row, at) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: the table's own order
                    <tr key={at}>
                      {row.map((value, column) => (
                        <td
                          // biome-ignore lint/suspicious/noArrayIndexKey: the row's own order
                          key={column}
                          className={`${dark.text} ${dark.border}`}
                          style={{
                            ...cell,
                            fontWeight: column === block.strong ? 700 : 400,
                            textAlign: column ? "right" : "left",
                          }}
                        >
                          {value}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            );
          case "link":
            return (
              <Paragraph key={key}>
                <TextLink href={block.href}>{block.label}</TextLink>
              </Paragraph>
            );
          case "image":
            // A ticket's QR code (PRD 147, part B): on white whatever the
            // theme, so a phone can read it in dark mode too.
            return (
              <table
                key={key}
                role="presentation"
                cellPadding={0}
                cellSpacing={0}
                style={{ margin: "0 auto 16px" }}
              >
                <tbody>
                  <tr>
                    <td
                      style={{
                        background: "#ffffff",
                        borderRadius: "8px",
                        padding: "12px",
                      }}
                    >
                      <Img
                        src={block.src}
                        alt={block.alt}
                        width={block.width ?? 200}
                        height={block.width ?? 200}
                        style={{ border: 0, display: "block" }}
                      />
                    </td>
                  </tr>
                </tbody>
              </table>
            );
          case "choices":
            // A row of choices side by side (an event's "How was it?", PRD
            // 147 part C2): each a link in a bordered cell, the whole cell
            // to tap on a phone.
            return (
              <table
                key={key}
                role="presentation"
                cellPadding={0}
                cellSpacing={0}
                width="100%"
                style={{ borderCollapse: "separate", margin: "0 0 20px" }}
              >
                <tbody>
                  <tr>
                    {block.options.map((option, at) => (
                      <td
                        // biome-ignore lint/suspicious/noArrayIndexKey: the choices' own order
                        key={at}
                        align="center"
                        className={dark.border}
                        style={{
                          border: `1px solid ${look.palette.border}`,
                          borderRadius: "8px",
                          padding: 0,
                          width: `${Math.floor(100 / block.options.length)}%`,
                        }}
                      >
                        <a
                          href={option.href}
                          className={dark.link}
                          style={{
                            color: look.palette.link,
                            display: "block",
                            fontFamily: look.body,
                            fontSize: "15px",
                            fontWeight: 700,
                            lineHeight: "20px",
                            padding: "12px 4px",
                            textDecoration: "none",
                          }}
                        >
                          {option.label}
                        </a>
                      </td>
                    ))}
                  </tr>
                </tbody>
              </table>
            );
        }
        return null;
      })}
    </>
  );
}

/**
 * Words written elsewhere (a notice, a form's reply, an order, a report):
 * its blocks when it has some, else the server's HTML when it made some,
 * else the plain text, a paragraph per blank line.
 */
export function Words({
  body,
  html,
  blocks,
}: {
  body?: string;
  html?: string;
  blocks?: readonly EmailBlock[];
}) {
  const look = useLook();
  if (blocks?.length) return <Blocks blocks={blocks} />;
  if (html)
    return (
      <div
        className={dark.body}
        style={textStyle(look)}
        // Made by the server from escaped values (orders, a form's
        // formatted reply), never from a visitor's raw input.
        // biome-ignore lint/security/noDangerouslySetInnerHtml: server-made HTML, see above
        dangerouslySetInnerHTML={{ __html: html }}
      />
    );
  if (!body) return null;
  return (
    <>
      {body
        .split(/\n\s*\n/)
        .filter((part) => part.trim())
        .map((part, index) => {
          const lines = part.split("\n");
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: the text's own order, never reordered
            <Paragraph key={index}>
              {lines.map((line, at) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: the text's own order, never reordered
                <span key={at}>
                  {at > 0 ? <br /> : null}
                  {line}
                </span>
              ))}
            </Paragraph>
          );
        })}
    </>
  );
}

/** "Hi Sam," or "Hi there,". */
export function greeting(name: string) {
  return `Hi ${name.trim() || "there"},`;
}
