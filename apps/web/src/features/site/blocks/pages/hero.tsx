/*
 * The inner pages' hero, measured from the reference's inner pages (pricing,
 * contact, blog, team, case studies): a near-black band with the grid
 * pattern under the floating header, an optional breadcrumb, the title in
 * the hero size with the project's mark on its last line, a grey intro and
 * up to two buttons, all centred. The content grows in from 0.75 over 1s on
 * first paint. Pages saved with the earlier layouts (variant, image, label,
 * note) keep their props and draw in this design. The section preset
 * (presets/page-hero.ts) builds the same band from primitives.
 */
import {
  ELink,
  EText,
  SiteLink,
  useBlockProp,
  useEditing,
} from "../../kit/editable";
import type { Field } from "../../kit/fields";
import { defineBlock } from "../../kit/ui";
import { HeroBadge, Section, WRAP } from "./shared";

type Link = { label?: string; href?: string };
export type PageHeroProps = {
  /** Links back up the site; the last one is this page. */
  crumbs?: Link[];
  /** A line break in the title starts the second line. */
  title?: string;
  text?: string;
  cta?: Link;
  cta2?: Link;
  /** The project's mark after the title (on by default). */
  badge?: boolean;
  // Earlier layouts' props, kept so saved pages still open.
  variant?: string;
  compact?: boolean;
  image?: { src?: string; alt?: string };
  kicker?: string;
  label?: string;
  note?: string;
};

function Crumbs() {
  const enabled = useEditing();
  const [crumbs] = useBlockProp<Link[]>("crumbs");
  const list = crumbs ?? [];
  if (list.length === 0) return null;
  return (
    <nav
      aria-label="Breadcrumb"
      className="flex flex-wrap items-center justify-center gap-2"
    >
      {list.map((crumb, i) => {
        const last = i === list.length - 1;
        const label = (
          <EText
            path={`crumbs.${i}.label`}
            className="t-lg"
            style={{ color: last ? "var(--grey)" : "var(--light-text)" }}
          />
        );
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: crumbs have no ids
          <span key={i} className="flex items-center gap-2">
            {i > 0 && (
              <span
                aria-hidden="true"
                className="size-1 rounded-[8px] bg-(--light-text)"
              />
            )}
            {crumb.href && !last && !enabled ? (
              <SiteLink href={crumb.href}>{label}</SiteLink>
            ) : (
              <span aria-current={last ? "page" : undefined}>{label}</span>
            )}
          </span>
        );
      })}
    </nav>
  );
}

function PageHeroView({ cta, cta2, badge = true }: PageHeroProps) {
  const enabled = useEditing();
  const showCta = enabled || Boolean(cta?.label);
  const showCta2 = enabled || Boolean(cta2?.label);
  return (
    <Section className="pages-hero">
      <div className={WRAP}>
        <div className="site-appear site-appear-grow flex flex-col items-center">
          <Crumbs />
          <div className="mt-(--pages-hero-title-gap) w-full leading-[0]">
            <EText
              path="title"
              as="h1"
              multiline
              className="t-hero inline whitespace-pre-line"
              style={{ color: "var(--off-white)" }}
            />
            {badge && <HeroBadge />}
          </div>
          <EText
            path="text"
            as="p"
            multiline
            className="t-lg mt-(--pages-hero-text-gap) max-w-[730px]"
            style={{ color: "var(--light-text)" }}
          />
          {(showCta || showCta2) && (
            <div className="mt-(--pages-hero-actions-gap) flex w-(--pages-hero-actions-width) items-center [flex-direction:var(--pages-hero-actions-dir)] justify-center gap-(--pages-hero-actions-spacing)">
              {showCta && (
                <ELink path="cta" variant="accent" className="pages-hero-btn" />
              )}
              {showCta2 && (
                <ELink
                  path="cta2"
                  variant="outline-light"
                  className="pages-hero-btn"
                />
              )}
            </div>
          )}
        </div>
      </div>
    </Section>
  );
}

const link = (key: string, label: string): Field => ({
  type: "link",
  key,
  label,
});

const fields: Field[] = [
  {
    type: "list",
    key: "crumbs",
    label: "Breadcrumb",
    title: "label",
    fields: [
      { type: "text", key: "label", label: "Label" },
      { type: "href", key: "href", label: "Link to" },
    ],
    make: () => ({ label: "Page" }),
    max: 4,
  },
  { type: "text", key: "title", label: "Title", multiline: true },
  { type: "toggle", key: "badge", label: "Mark after the title" },
  { type: "text", key: "text", label: "Intro", multiline: true },
  link("cta", "Button"),
  link("cta2", "Second button"),
];

export const PageHero = defineBlock(PageHeroView, {
  label: "Page hero",
  fields,
});
