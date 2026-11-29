/*
 * LegalText: the inner pages' dark band (as PageHero: a breadcrumb, the
 * title with the project's mark and the date under it), then the text in
 * the reference's article language (its blog detail): a 1060px column,
 * Tanker headings, grey paragraphs and Tanker bullet lists. NotFound, from
 * the reference's 404: the dark band under the floating header, a giant
 * "404", a grey line with a link in it, and image cards three to a row
 * whose mint arrow disc fades in on hover. The section presets
 * (presets/legal-text.ts, not-found.ts) build the same from primitives.
 */
import { blockListLimits } from "@repo/contracts";
import {
  EImage,
  ELink,
  EText,
  Reveal,
  SiteLink,
  useBlockProp,
  useEditing,
} from "../../kit/editable";
import { Glyph } from "../../kit/glyph";
import { defineBlock } from "../../kit/ui";
import {
  checksField,
  HeroBadge,
  imageField,
  PAD_Y,
  paragraphsField,
  Section,
  WRAP,
} from "./shared";

type Texts = { text?: string }[];
type Link = { label?: string; href?: string };
export type LegalTextProps = {
  title?: string;
  updated?: string;
  notice?: string;
  intro?: Texts;
  sections?: {
    title?: string;
    paragraphs?: Texts;
    bullets?: Texts;
    after?: Texts;
  }[];
};

function Paragraphs({ base, items }: { base: string; items: Texts }) {
  if (items.length === 0) return null;
  return (
    <div className="flex flex-col gap-4">
      {items.map((_, i) => (
        <EText
          // biome-ignore lint/suspicious/noArrayIndexKey: paragraphs have no ids
          key={i}
          path={`${base}.${i}.text`}
          as="p"
          multiline
          className="t-body"
        />
      ))}
    </div>
  );
}

/** Home, then this page's title. */
function LegalCrumbs() {
  const enabled = useEditing();
  const [title] = useBlockProp<string>("title");
  const home = (
    <span className="t-lg" style={{ color: "var(--light-text)" }}>
      Home
    </span>
  );
  return (
    <nav
      aria-label="Breadcrumb"
      className="flex flex-wrap items-center justify-center gap-2"
    >
      {enabled ? home : <SiteLink href="/">{home}</SiteLink>}
      <span
        aria-hidden="true"
        className="size-1 rounded-[8px] bg-(--light-text)"
      />
      <span
        aria-current="page"
        className="t-lg"
        style={{ color: "var(--grey)" }}
      >
        {title}
      </span>
    </nav>
  );
}

function LegalTextView({ intro = [], sections = [] }: LegalTextProps) {
  return (
    <Section>
      <div className="pages-hero">
        <div className={WRAP}>
          <div className="site-appear site-appear-grow flex flex-col items-center">
            <LegalCrumbs />
            <div className="mt-(--pages-hero-title-gap) w-full leading-[0]">
              <EText
                path="title"
                as="h1"
                multiline
                className="t-hero inline"
                style={{ color: "var(--off-white)" }}
              />
              <HeroBadge />
            </div>
            <EText
              path="updated"
              as="p"
              className="t-lg mt-(--pages-hero-text-gap) max-w-[730px]"
              style={{ color: "var(--light-text)" }}
            />
          </div>
        </div>
      </div>
      <div className={`${WRAP} ${PAD_Y} bg-white`}>
        <Reveal
          as="article"
          className="info-prose mx-auto w-full max-w-[1060px]"
          style={{ color: "var(--dark-text)" }}
        >
          <EText
            path="notice"
            as="p"
            multiline
            className="t-body mb-6 rounded-[8px] p-6"
            style={{ background: "var(--sky)", color: "var(--neutral)" }}
          />
          <Paragraphs base="intro" items={intro} />
          {sections.map((section, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: sections have no ids
            <div key={i}>
              <EText
                path={`sections.${i}.title`}
                as="h2"
                className="t-h4 mt-10 mb-4"
                style={{ color: "var(--neutral)" }}
              />
              <Paragraphs
                base={`sections.${i}.paragraphs`}
                items={section.paragraphs ?? []}
              />
              {(section.bullets ?? []).length > 0 && (
                <ul style={{ color: "var(--neutral)" }}>
                  {(section.bullets ?? []).map((_, j) => (
                    <EText
                      // biome-ignore lint/suspicious/noArrayIndexKey: bullets have no ids
                      key={j}
                      path={`sections.${i}.bullets.${j}.text`}
                      as="li"
                      className="t-h6 leading-[1.6] normal-case"
                    />
                  ))}
                </ul>
              )}
              <Paragraphs
                base={`sections.${i}.after`}
                items={section.after ?? []}
              />
            </div>
          ))}
        </Reveal>
      </div>
    </Section>
  );
}

export const LegalText = defineBlock(LegalTextView, {
  label: "Legal text",
  fields: [
    { type: "text", key: "title", label: "Title" },
    { type: "text", key: "updated", label: "Last updated" },
    { type: "text", key: "notice", label: "Notice", multiline: true },
    paragraphsField("intro", "Introduction"),
    {
      type: "list",
      key: "sections",
      label: "Sections",
      title: "title",
      fields: [
        { type: "text", key: "title", label: "Heading" },
        paragraphsField(),
        checksField("bullets", "Bullet points"),
        paragraphsField("after", "Paragraphs after the bullets"),
      ],
      make: () => ({
        title: "New section",
        paragraphs: [{ text: "A paragraph." }],
        bullets: [],
        after: [],
      }),
      max: blockListLimits.LegalText.sections,
    },
  ],
});

/* ------------------------------------------------------------------ */

export type NotFoundProps = {
  title?: string;
  /** The line before the link; `after` follows it. */
  text?: string;
  link?: Link;
  after?: string;
  cards?: {
    image?: { src?: string; alt?: string };
    title?: string;
    href?: string;
  }[];
  /** Earlier layouts' button: shown as the link when there is none. */
  cta?: Link;
};

function NotFoundView({ link, cta, cards = [] }: NotFoundProps) {
  const enabled = useEditing();
  const linkPath = link?.label || !cta?.label ? "link" : "cta";
  return (
    <Section
      className="min-h-screen overflow-hidden pt-(--nav-space)"
      style={{ background: "var(--pages-hero-bg)", color: "var(--off-white)" }}
    >
      <div className={WRAP}>
        <Reveal
          className="flex flex-col items-center text-center"
          style={{
            marginBottom:
              enabled || cards.length > 0 ? "var(--info-404-space)" : 0,
          }}
        >
          <EText
            path="title"
            as="h1"
            className="t-display"
            style={{ lineHeight: 1.2, color: "var(--off-white)" }}
          />
          <p
            className="t-lg max-w-[600px]"
            style={{ color: "var(--light-text)" }}
          >
            <EText path="text" />{" "}
            <ELink
              path={linkPath}
              className="font-semibold text-(--off-white) underline"
            />{" "}
            <EText path="after" />
          </p>
        </Reveal>
        {cards.length > 0 && (
          <div className="grid grid-cols-(--info-404-cols) gap-x-5 gap-y-(--info-404-row-gap)">
            {cards.map((card, i) => (
              <Reveal
                // biome-ignore lint/suspicious/noArrayIndexKey: cards have no ids
                key={i}
                delay={Math.min(i, 3) * 0.2}
              >
                <SiteLink
                  href={card.href ?? "/"}
                  className="flex flex-col gap-(--info-404-card-gap) text-center"
                >
                  <figure className="relative aspect-[437/361] overflow-hidden rounded-[8px] bg-(--secondary)">
                    <EImage path={`cards.${i}.image`} className="size-full" />
                    <span className="info-404-arrow absolute inset-0 m-auto flex size-16 items-center justify-center rounded-[64px] border-2 border-[#fefefe] bg-(--mint) text-(--neutral)">
                      <Glyph name="arrowUpRight" size={32} />
                    </span>
                  </figure>
                  <EText
                    path={`cards.${i}.title`}
                    as="h2"
                    className="t-h4"
                    style={{ color: "var(--off-white)" }}
                  />
                </SiteLink>
              </Reveal>
            ))}
          </div>
        )}
      </div>
    </Section>
  );
}

export const NotFound = defineBlock(NotFoundView, {
  label: "Not found",
  fields: [
    { type: "text", key: "title", label: "Heading" },
    {
      type: "text",
      key: "text",
      label: "Text before the link",
      multiline: true,
    },
    { type: "link", key: "link", label: "Link" },
    { type: "text", key: "after", label: "Text after the link" },
    {
      type: "list",
      key: "cards",
      label: "Cards",
      title: "title",
      fields: [
        imageField("image", "Image"),
        { type: "text", key: "title", label: "Title" },
        { type: "href", key: "href", label: "Link to" },
      ],
      make: () => ({ title: "A page", href: "/" }),
      max: 6,
    },
  ],
});
