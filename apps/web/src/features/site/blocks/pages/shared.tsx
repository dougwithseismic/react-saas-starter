/*
 * Pieces the inner pages' sections share: the section gutter and rhythm (the
 * kit's container and section gap), the hero's badge and dark band, and
 * common Style panel fields.
 */
import type { ReactNode } from "react";
import { EText, SiteLink, useEditing } from "../../kit/editable";
import type { Field } from "../../kit/fields";
import { Block } from "../../kit/ui";
import "./pages.css";
import "./info.css";

/** The section gutter (the kit's): 40px desktop, 32px tablet, 20px phone. */
export const WRAP = "site-wrap";
/**
 * Section padding: the reference's section gap, which the kit sets per tier
 * (100px, 130 from 1440, 160 from 1920, 80 below 992, 60 below 768).
 */
export const PAD_Y = "py-(--section-gap)";
export const PAD_B = "pb-(--section-gap)";

export const cx = (...names: (string | false | undefined | null)[]) =>
  names.filter(Boolean).join(" ");

/**
 * The project's mark after a hero title (the reference's logo icon on the
 * title's last line): an orange disc with a dark square, sized, pulled over
 * the last letter and dropped onto the line's bottom by pages.css
 * (--pages-hero-badge*). Put it straight after an inline title.
 */
export function HeroBadge({ className }: { className?: string }) {
  return (
    <span aria-hidden="true" className={cx("pages-hero-badge", className)} />
  );
}

/**
 * The inner pages' dark band for a block that leads with it (a post, a
 * guide): a breadcrumb of the given pieces (the last in grey, the rest
 * linking up the site), then the title prop in the hero size with the badge,
 * growing in on first paint as PageHero does. Children go under the title.
 */
export function HeroBand({
  crumbs,
  title = "title",
  children,
}: {
  crumbs: { label: ReactNode; href?: string }[];
  title?: string;
  children?: ReactNode;
}) {
  const enabled = useEditing();
  return (
    <div className="pages-hero">
      <div className={WRAP}>
        <div className="site-appear site-appear-grow flex flex-col items-center">
          {crumbs.length > 0 && (
            <nav
              aria-label="Breadcrumb"
              className="flex flex-wrap items-center justify-center gap-2"
            >
              {crumbs.map((crumb, i) => {
                const last = i === crumbs.length - 1;
                const label = (
                  <span
                    className="t-lg"
                    style={{
                      color: last ? "var(--grey)" : "var(--light-text)",
                    }}
                  >
                    {crumb.label}
                  </span>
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
                      label
                    )}
                  </span>
                );
              })}
            </nav>
          )}
          <div className="mt-(--pages-hero-title-gap) w-full leading-[0]">
            <EText
              path={title}
              as="h1"
              multiline
              className="t-hero inline whitespace-pre-line"
              style={{ color: "var(--off-white)" }}
            />
            <HeroBadge />
          </div>
          {children}
        </div>
      </div>
    </div>
  );
}

// Style panel fields.
export const linkFields: Field[] = [
  { type: "text", key: "label", label: "Label" },
  { type: "href", key: "href", label: "Link to" },
];
export const checksField = (key = "checks", label = "Checklist"): Field => ({
  type: "list",
  key,
  label,
  title: "text",
  fields: [{ type: "text", key: "text", label: "Text" }],
  make: () => ({ text: "New point" }),
  max: 10,
});
export const paragraphsField = (
  key = "paragraphs",
  label = "Paragraphs",
): Field => ({
  type: "list",
  key,
  label,
  title: "text",
  fields: [{ type: "text", key: "text", label: "Text", multiline: true }],
  make: () => ({ text: "A new paragraph." }),
  max: 12,
});
export const imageField = (key = "image", label = "Image"): Field => ({
  type: "image",
  key,
  label,
});

/** A section root (the kit's Block) marked as one of the inner pages' blocks. */
export function Section({ className, ...rest }: Parameters<typeof Block>[0]) {
  return <Block {...rest} className={cx("pages-block", className)} />;
}
