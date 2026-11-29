/*
 * LegalText, measured from the reference's legal pages: a centred title and
 * date, then a narrow column of headed sections (paragraphs, a bulleted list
 * and closing paragraphs). NotFound, from its 404 page: a centred heading, a
 * line and a button in the middle of the screen.
 */
import { blockListLimits } from "@repo/contracts";
import { ELink, EText, Reveal } from "../../kit/editable";
import { defineBlock } from "../../kit/ui";
import {
  appear,
  checksField,
  cx,
  PAD_B,
  paragraphsField,
  Section,
  WRAP,
} from "./shared";

type Texts = { text?: string }[];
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
  return items.map((_, i) => (
    // biome-ignore lint/suspicious/noArrayIndexKey: paragraphs have no ids
    <EText key={i} path={`${base}.${i}.text`} as="p" multiline />
  ));
}

function LegalTextView({ intro = [], sections = [] }: LegalTextProps) {
  return (
    <Section className="bg-white">
      <div
        className={cx(
          WRAP,
          "flex flex-col items-center pt-[72px] pb-[72px] text-center @max-[1280px]/page:pt-[34px] @max-[1280px]/page:pb-[76px] @max-[810px]/page:pt-9 @max-[810px]/page:pb-10",
        )}
      >
        <EText
          path="title"
          as="h1"
          className="t-hero site-appear"
          style={{ ...appear(0.1, 24), color: "var(--deep)" }}
        />
        <EText
          path="updated"
          as="p"
          className="t-body site-appear mt-3"
          style={{ ...appear(0.2, 16), color: "var(--muted)" }}
        />
      </div>
      <div className={cx(WRAP, PAD_B)}>
        <Reveal
          className="pages-prose t-lg mx-auto flex max-w-[680px] flex-col @max-[1280px]/page:max-w-[749px] @max-[810px]/page:text-[16px]"
          style={{ color: "var(--muted)" }}
        >
          <EText
            path="notice"
            as="p"
            multiline
            className="t-body mb-10 rounded-[2px] px-5 py-4"
            style={{ background: "var(--lime)", color: "var(--ink)" }}
          />
          <div className="flex flex-col gap-5">
            <Paragraphs base="intro" items={intro} />
          </div>
          {sections.map((section, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: sections have no ids
            <div key={i} className="mt-10">
              <EText
                path={`sections.${i}.title`}
                as="h2"
                className="t-h4"
                style={{ color: "var(--deep)" }}
              />
              <div className="mt-5 flex flex-col gap-5">
                {((section.paragraphs ?? []).length > 0 ||
                  (section.bullets ?? []).length > 0) && (
                  <div>
                    <div className="flex flex-col gap-5">
                      <Paragraphs
                        base={`sections.${i}.paragraphs`}
                        items={section.paragraphs ?? []}
                      />
                    </div>
                    {(section.bullets ?? []).length > 0 && (
                      <ul className="pages-bullets @max-[810px]/page:pl-[22px]">
                        {(section.bullets ?? []).map((_, j) => (
                          <EText
                            // biome-ignore lint/suspicious/noArrayIndexKey: bullets have no ids
                            key={j}
                            path={`sections.${i}.bullets.${j}.text`}
                            as="li"
                          />
                        ))}
                      </ul>
                    )}
                  </div>
                )}
                <Paragraphs
                  base={`sections.${i}.after`}
                  items={section.after ?? []}
                />
              </div>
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
  text?: string;
  cta?: { label?: string; href?: string };
};

function NotFoundView(_: NotFoundProps) {
  return (
    <Section className="bg-white">
      <div
        className={cx(
          WRAP,
          "flex h-[802px] flex-col items-center justify-center text-center @max-[810px]/page:h-[820px]",
        )}
      >
        <EText
          path="title"
          as="h1"
          className="t-hero site-appear max-w-[688px] @max-[1280px]/page:max-w-[668px] @max-[810px]/page:max-w-[286px]"
          style={appear(0.1, 24)}
        />
        <EText
          path="text"
          as="p"
          multiline
          className="t-lg site-appear mt-6 max-w-[688px] @max-[810px]/page:max-w-[286px] @max-[810px]/page:text-[16px]"
          style={{ ...appear(0.2, 16), color: "var(--ink)" }}
        />
        <div className="site-appear mt-6" style={appear(0.3, 16)}>
          <ELink path="cta" variant="dark" />
        </div>
      </div>
    </Section>
  );
}

export const NotFound = defineBlock(NotFoundView, {
  label: "Not found",
  fields: [
    { type: "text", key: "title", label: "Heading" },
    { type: "text", key: "text", label: "Text", multiline: true },
    { type: "link", key: "cta", label: "Button" },
  ],
});
