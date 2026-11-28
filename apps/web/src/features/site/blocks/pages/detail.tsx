/*
 * A feature's detail section, measured from the reference's "Single Practice
 * Area": a sidebar with the list of features (the current one underlined) and
 * the lime call-to-action card, beside the article: a lead paragraph, a large
 * image and sections of text with a checklist or numbered steps. On phones
 * the sidebar follows the article.
 */
import { useRouterState } from "@tanstack/react-router";
import { EImage, ELink, EText, Line, Reveal } from "../../kit/editable";
import type { Field } from "../../kit/fields";
import { defineBlock } from "../../kit/ui";
import {
  Checklist,
  CtaCard,
  checksField,
  ctaFields,
  cx,
  Frame,
  imageField,
  PAD_Y,
  paragraphsField,
  Section,
  WRAP,
} from "./shared";

type Link = { label?: string; href?: string };
export type ArticlePart = {
  title?: string;
  paragraphs?: { text?: string }[];
  checks?: { text?: string }[];
  steps?: { text?: string }[];
};
export type ServiceDetailProps = {
  menuTitle?: string;
  links?: Link[];
  icons?: { icon?: string }[];
  cta?: { title?: string; text?: string; link?: Link };
  lead?: string;
  image?: { src?: string; alt?: string };
  parts?: ArticlePart[];
};

/** The article's sections: a rule, a heading, paragraphs, then a list. */
export function ArticleParts({
  base = "parts",
  parts,
}: {
  base?: string;
  parts: ArticlePart[];
}) {
  return (
    <>
      {parts.map((part, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: sections have no ids
        <div key={i} className="pages-prose">
          <Line className="mt-12 @max-[1280px]/page:mt-9 @max-[810px]/page:mt-6" />
          <EText
            path={`${base}.${i}.title`}
            as="h2"
            className="t-h4 mt-[49px] @max-[1280px]/page:mt-[38px] @max-[810px]/page:mt-6"
          />
          <div
            className="t-lg mt-[23px] flex flex-col gap-5 @max-[810px]/page:text-[16px]"
            style={{ color: "var(--muted)" }}
          >
            {(part.paragraphs ?? []).map((_, j) => (
              <EText
                // biome-ignore lint/suspicious/noArrayIndexKey: paragraphs have no ids
                key={j}
                path={`${base}.${i}.paragraphs.${j}.text`}
                as="p"
                multiline
              />
            ))}
          </div>
          {(part.checks ?? []).length > 0 && (
            <Checklist
              base={`${base}.${i}.checks`}
              count={part.checks?.length ?? 0}
              className="mt-[26px]"
            />
          )}
          {(part.steps ?? []).length > 0 && (
            <ol
              className="t-lg mt-5 @max-[810px]/page:text-[16px]"
              style={{ color: "var(--muted)" }}
            >
              {(part.steps ?? []).map((_, j) => (
                <EText
                  // biome-ignore lint/suspicious/noArrayIndexKey: steps have no ids
                  key={j}
                  path={`${base}.${i}.steps.${j}.text`}
                  as="li"
                />
              ))}
            </ol>
          )}
        </div>
      ))}
    </>
  );
}

export const articlePartsField: Field = {
  type: "list",
  key: "parts",
  label: "Article sections",
  title: "title",
  fields: [
    { type: "text", key: "title", label: "Heading" },
    paragraphsField(),
    checksField("checks", "Checklist"),
    checksField("steps", "Numbered steps"),
  ],
  make: () => ({
    title: "New section",
    paragraphs: [{ text: "A paragraph." }],
    checks: [],
    steps: [],
  }),
  max: 8,
};

function ServiceDetailView({
  links = [],
  icons = [],
  parts = [],
}: ServiceDetailProps) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  return (
    <Section className={cx("bg-white", PAD_Y)}>
      <div
        className={`${WRAP} grid grid-cols-[352px_minmax(0,1fr)] items-start gap-x-[109px] @max-[1280px]/page:grid-cols-[304px_minmax(0,1fr)] @max-[1280px]/page:gap-x-14 @max-[810px]/page:grid-cols-1 @max-[810px]/page:gap-y-16`}
      >
        <aside className="pages-sticky flex flex-col gap-10 @max-[810px]/page:order-2">
          <Frame>
            <div className="flex flex-col gap-[2px]">
              <div className="rounded-[2px] bg-white px-8 py-6">
                <EText path="menuTitle" as="h2" className="t-h4" />
              </div>
              <ul className="flex flex-col gap-3 rounded-[2px] bg-white px-8 py-[30px]">
                {links.map((link, i) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: links have no ids
                  <li key={i} className="t-btn leading-[1.3]">
                    <ELink
                      path={`links.${i}`}
                      className={cx(
                        "underline-offset-4 hover:underline",
                        link.href === pathname && "underline",
                      )}
                    />
                  </li>
                ))}
              </ul>
            </div>
          </Frame>
          <CtaCard icons={icons} />
        </aside>
        <article className="min-w-0">
          <EText
            path="lead"
            as="p"
            multiline
            className="t-h4"
            style={{ color: "var(--deep)" }}
          />
          <Reveal className="mt-10 @max-[810px]/page:mt-8">
            <EImage
              path="image"
              reveal="zoom"
              className="aspect-[899/599] w-full rounded-[2px]"
            />
          </Reveal>
          <ArticleParts parts={parts} />
        </article>
      </div>
    </Section>
  );
}

export const ServiceDetail = defineBlock(ServiceDetailView, {
  label: "Feature detail",
  fields: [
    { type: "text", key: "menuTitle", label: "Menu title" },
    {
      type: "list",
      key: "links",
      label: "Menu links",
      title: "label",
      fields: [
        { type: "text", key: "label", label: "Label" },
        { type: "href", key: "href", label: "Link to" },
      ],
      make: () => ({ label: "New link", href: "/features" }),
      max: 10,
    },
    ...ctaFields,
    { type: "text", key: "lead", label: "Lead", multiline: true },
    imageField("image", "Image"),
    articlePartsField,
  ],
});
