/** @jsxRuntime automatic */
/** @jsxImportSource react */
/*
 * The frame every email shares (PRD 116, drawn in the brand since PRD 145):
 * the logo or the site's name on top, one card of words, buttons in the
 * accent, and a footer saying why it came, with the postal address and
 * social links. Account mail, the newsletter, automations and reports all
 * draw through it. Templates put their words inside; nothing here knows a
 * kind.
 *
 * Dark mode: clients that follow the reader's setting get the palette's
 * dark colours from the style block (each part is tagged with a class);
 * the others show the light ones, which pass contrast on their own.
 * Images off: the logo's alt text is the site's name.
 */
import {
  defaultEmailDesign,
  type EmailBlock,
  type EmailBrand,
  type EmailDesign,
  type EmailPalette,
  emailButtonRadius,
  emailFontStack,
  emailPalette,
  emailSocialNetworks,
} from "@repo/contracts";
import {
  type CSSProperties,
  createContext,
  type ReactNode,
  useContext,
} from "react";
import {
  Button,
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
 * the preview line. "edited" swaps the template's words for an admin's
 * edit, keeping the frame, the footer and its unsubscribe link.
 */
export type LayoutMode =
  | { mode: "email" }
  | { mode: "words"; seen: { preview?: string } }
  | { mode: "edited"; words: ReactNode; preview?: string };

export const LayoutContext = createContext<LayoutMode>({ mode: "email" });

const useWordsOnly = () => useContext(LayoutContext).mode === "words";

/** The design an email is drawn in, worked out once per email. */
export type Look = {
  design: EmailDesign;
  palette: EmailPalette;
  heading: string;
  body: string;
};

export function lookOf(design: EmailDesign = defaultEmailDesign): Look {
  return {
    design,
    palette: emailPalette(design),
    heading: emailFontStack(design.fonts.heading),
    body: emailFontStack(design.fonts.body),
  };
}

/** The look parts inside the frame draw in; a designed section can change it. */
export const LookContext = createContext<Look>(lookOf());

/** The brand's look, for parts drawn inside the frame. */
export const useLook = () => useContext(LookContext);

/** The words' font, size and colour, which the card sets once. */
function bodyText(look: Look): CSSProperties {
  return {
    color: look.palette.text,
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
 * Class names the dark-mode styles find. Every element with a colour of its
 * own (text or ground) carries one, or dark mode would leave it as it is.
 */
export const dark = {
  bg: "eb-bg",
  card: "eb-card",
  text: "eb-text",
  muted: "eb-muted",
  footer: "eb-footer",
  link: "eb-link",
  border: "eb-border",
  /** Code: the text and its own ground. */
  code: "eb-code",
  /** The button keeps the accent and its label. */
  button: "eb-button",
} as const;

/** Two columns' cells (PRD 145, part B): one under the other on a phone. */
export const columnClass = "eb-col";

/**
 * A designed email's accent section (PRD 146): its ground stays the accent
 * in dark mode, and the words, links and rules on it stay the label's
 * colour; its button turns the other way round, the label's ground.
 */
export const accentClass = "eb-accent";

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
    [dark.muted, { color: d.muted }],
    [dark.footer, { color: d.footer }],
    [dark.link, { color: d.link }],
    [dark.border, { border: d.border }],
    [dark.code, { color: d.text, ground: d.border }],
    [dark.button, { color: palette.label, ground: palette.accent }],
  ];
}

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
  const onAccent = [dark.text, dark.muted, dark.link]
    .map((name) => at(`.${accentClass} .${name}`))
    .join(",");
  return `${rules}${at(`.${accentClass}`)}{background-color:${palette.accent}!important;color:${palette.label}!important}${onAccent}{color:${palette.label}!important}${at(`.${accentClass} .${dark.border}`)}{border-color:${palette.label}!important}${at(`.${accentClass} .${dark.button}`)}{background-color:${palette.label}!important;color:${palette.accent}!important}`;
}

/** Columns one under the other, as on a phone. */
const stackedColumns = (scope = "") =>
  `${scope ? `${scope} ` : ""}.${columnClass}{display:block!important;width:100%!important;padding:0!important}`;

/** The brand's own fonts, where it has them. */
function fontFaces(look: Look, origin: string) {
  const { design } = look;
  return [design.fonts.heading, design.fonts.body]
    .filter(
      (font, index, all) =>
        font.family &&
        font.src &&
        all.findIndex((each) => each.family === font.family) === index,
    )
    .map(
      (font) =>
        `@font-face{font-family:'${font.family}';src:url('${absolute(origin, font.src)}') format('${font.src.split("?")[0]?.endsWith(".woff2") ? "woff2" : "woff"}');font-weight:400 700;font-style:normal;}`,
    )
    .join("");
}

function styleSheet(look: Look, origin: string, designed = false) {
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
  const phone = `@media (max-width:600px){${stackedColumns()}}`;
  const accentOutlook = designed
    ? `[data-ogsb] .${accentClass}{background-color:${palette.accent}!important}${[dark.text, dark.muted, dark.link].map((name) => `[data-ogsc] .${accentClass} .${name}`).join(",")}{color:${palette.label}!important}[data-ogsb] .${accentClass} .${dark.button}{background-color:${palette.label}!important}[data-ogsc] .${accentClass} .${dark.button}{color:${palette.accent}!important}`
    : "";
  return `${fontFaces(look, origin)}:root{color-scheme:light dark;supported-color-schemes:light dark}@media (prefers-color-scheme:dark){${darkRules(look, designed)}}${outlook}${accentOutlook}${phone}`;
}

/**
 * The editor's canvas (PRD 146): the brand's fonts, and dark mode's
 * colours or a phone's stacked columns when its view shows them, under
 * `scope` so nothing else on the page changes.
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
  return `${fontFaces(look, origin)}${darkMode ? darkRules(look, true, scope) : ""}${phone ? stackedColumns(scope) : ""}`;
}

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
            style={{ fontFamily: look.body, padding: "24px 12px" }}
          >
            {children}
          </td>
        </tr>
      </tbody>
    </table>
  );
}

/**
 * The card the words sit on, 600 px at most. A designed email's sections
 * (PRD 146) run to its edges, so it has no padding of its own then.
 */
export function Card({
  look,
  designed = false,
  children,
}: {
  look: Look;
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
        borderRadius: "8px",
        maxWidth: "600px",
        ...(designed ? { overflow: "hidden" } : {}),
      }}
    >
      <tbody>
        <tr>
          {/* The words' font and colour, once: paragraphs and links
              inherit them, as the newsletter's always did, which keeps a
              long post under Gmail's clip. */}
          <td
            className={dark.text}
            style={{
              ...bodyText(look),
              padding: designed ? "0" : "32px",
            }}
          >
            {children}
          </td>
        </tr>
      </tbody>
    </table>
  );
}

/**
 * The brand's logo, or its name: the card's first line. A designed email
 * (PRD 146) has it in a band of its own, its sections bringing their room.
 */
export function Logo({
  brand,
  look,
  designed = false,
}: {
  brand: Pick<EmailBrand, "name" | "origin">;
  look: Look;
  designed?: boolean;
}) {
  const { palette, design } = look;
  const logoGap = designed ? "0 0 16px" : "0 0 24px";
  const logo = design.logo.src ? (
    <Img
      src={absolute(brand.origin, design.logo.src)}
      alt={brand.name}
      width={design.logo.width}
      // With images off the site's name stands in, in the text's
      // colour, so dark mode recolours it too.
      className={dark.text}
      style={{
        border: 0,
        color: palette.text,
        display: "block",
        fontFamily: look.heading,
        fontSize: "18px",
        fontWeight: 700,
        height: "auto",
        margin: logoGap,
        maxWidth: "100%",
      }}
    />
  ) : (
    <Text
      className={dark.text}
      style={{
        ...textStyle(look),
        fontFamily: look.heading,
        fontSize: "18px",
        fontWeight: 700,
        lineHeight: "24px",
        margin: logoGap,
      }}
    >
      {brand.name}
    </Text>
  );
  return designed ? <div style={{ padding: "32px 32px 0" }}>{logo}</div> : logo;
}

/**
 * Under the card: why the email came, its links (the unsubscribe always
 * among them), the postal address and the brand's social links. A designed
 * email's footer (PRD 146) adds a note of its own above and can set the
 * alignment.
 */
export function FooterLines({
  brand,
  look,
  reason,
  reasonLink = true,
  links,
  address,
  note,
  align = "center",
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
    <Section style={{ maxWidth: "600px", padding: "20px 16px 0" }}>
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
              <Link href={link.href} style={footerLink} className={dark.footer}>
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
    </Section>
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
  /** Above the card: "Read it on the web". */
  topLink?: FooterLink;
  /** An address of the email's own; else the brand's. */
  postalAddress?: string;
  /** The document's title, which some clients show. */
  title?: string;
  /** After the footer: the open pixel. */
  after?: ReactNode;
  /**
   * A designed email (PRD 146): its sections run to the card's edges, so
   * the card has no padding of its own and the logo sits in a band above.
   */
  designed?: boolean;
  /** A designed email's footer (PRD 146): its note and alignment. */
  footer?: { note: ReactNode; align: "left" | "center" | "right" };
  children: ReactNode;
}) {
  const slot = useContext(LayoutContext);
  if (slot.mode === "words") {
    slot.seen.preview = preview;
    return <>{children}</>;
  }
  const edited = slot.mode === "edited" ? slot : null;
  const look = lookOf(brand.design);
  const { palette, design } = look;
  const links =
    footerLinks ??
    (unsubscribeUrl ? [{ href: unsubscribeUrl, label: unsubscribeLabel }] : []);
  const address = (postalAddress ?? design.footer.postalAddress).trim();
  return (
    <LookContext.Provider value={look}>
      <Html lang="en">
        <Head>
          <meta name="color-scheme" content="light dark" />
          <meta name="supported-color-schemes" content="light dark" />
          {title ? <title>{title}</title> : null}
          <style
            // Built here from checked colours, family names and addresses.
            // biome-ignore lint/security/noDangerouslySetInnerHtml: see above
            dangerouslySetInnerHTML={{
              __html: styleSheet(look, brand.origin, designed),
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
            {topLink ? (
              <Text
                style={{
                  color: palette.footer,
                  fontFamily: look.body,
                  fontSize: "13px",
                  lineHeight: "20px",
                  margin: "0 auto 12px",
                  textAlign: "center",
                  maxWidth: "600px",
                }}
                className={dark.footer}
              >
                <Link
                  href={topLink.href}
                  style={{
                    color: palette.footer,
                    textDecoration: "underline",
                  }}
                  className={dark.footer}
                >
                  {topLink.label}
                </Link>
              </Text>
            ) : null}
            <Card look={look} designed={designed}>
              <Logo brand={brand} look={look} designed={designed} />
              {edited ? edited.words : children}
            </Card>
            <FooterLines
              brand={brand}
              look={look}
              reason={reason}
              reasonLink={reasonLink}
              links={links}
              address={address}
              note={footer?.note}
              align={footer?.align}
            />
            {after}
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
      className={dark.text}
      style={{
        color: look.palette.text,
        fontFamily: look.heading,
        fontSize: "24px",
        lineHeight: "32px",
        fontWeight: 700,
        margin: "0 0 16px",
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
        color: look.palette.text,
        fontFamily: look.heading,
        fontSize: level === 2 ? "20px" : "17px",
        lineHeight: "1.3",
        fontWeight: 700,
        margin: "28px 0 12px",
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
    <p className={dark.text} style={{ margin: "0 0 16px" }}>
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

/** The accent's button, alone: no link written under it. */
export function BrandButton({
  href,
  children,
}: {
  href: string;
  children: ReactNode;
}) {
  const look = useLook();
  return (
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
        textDecoration: "none",
      }}
    >
      {children}
    </Button>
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
    <Section style={{ margin: "8px 0 24px" }}>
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
          margin: "12px 0 0",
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
      style={{ borderColor: look.palette.border, margin: "24px 0" }}
    />
  );
}

/** Quoted words, set off with a rule. */
export function Quote({ children }: { children: ReactNode }) {
  const look = useLook();
  return (
    <Section
      className={dark.border}
      style={{
        borderLeft: `3px solid ${look.palette.border}`,
        margin: "0 0 16px",
        paddingLeft: "16px",
      }}
    >
      {children}
    </Section>
  );
}

/** A box set off from the words: a poll, a paywall break. */
export function Panel({
  center,
  children,
}: {
  center?: boolean;
  children: ReactNode;
}) {
  const look = useLook();
  return (
    <Section
      className={dark.border}
      style={{
        border: `1px solid ${look.palette.border}`,
        borderRadius: "8px",
        margin: "24px 0 8px",
        padding: "20px",
        textAlign: center ? "center" : "left",
      }}
    >
      {children}
    </Section>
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
        className={dark.text}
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
