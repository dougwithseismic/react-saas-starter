/*
 * Pieces the inner pages' sections share, measured from the reference: the
 * section gutter (40/32/20) and rhythm (132/96/64), the grey card frame, the
 * small chips, the lime call-to-action card of the detail pages, checklists
 * and common Style panel fields.
 */
import { Check } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";
import { ELink, EText, Line, Reveal } from "../../kit/editable";
import type { Field } from "../../kit/fields";
import { FeatureIconView } from "../../kit/glyph";
import { Block } from "../../kit/ui";
import "./pages.css";

/** The section gutter (the kit's): 40px desktop, 32px tablet, 20px phone. */
export const WRAP = "site-wrap";
/** Section padding: 132px desktop, 96px tablet, 64px phone. */
export const PAD_Y =
  "py-[132px] @max-[1280px]/page:py-24 @max-[810px]/page:py-16";
export const PAD_T =
  "pt-[132px] @max-[1280px]/page:pt-24 @max-[810px]/page:pt-16";
export const PAD_B =
  "pb-[132px] @max-[1280px]/page:pb-24 @max-[810px]/page:pb-16";

/** The faint rule over the image heroes. */
export const FAINT = "rgba(219, 223, 223, 0.25)";

/** A first-fold entrance (CSS, from first paint). */
export const appear = (delay: number, y?: number) =>
  ({
    "--appear-delay": `${delay}s`,
    ...(y === undefined ? {} : { "--appear-y": `${y}px` }),
  }) as CSSProperties;

export const cx = (...names: (string | false | undefined | null)[]) =>
  names.filter(Boolean).join(" ");

/**
 * The reference's card frame: 2px of grey (or deep teal on dark) around the
 * cards, 12px at the bottom, 4px corners, 2px gutters between cards.
 */
export function Frame({
  dark = false,
  deep = false,
  className,
  style,
  children,
}: {
  dark?: boolean;
  /** the darkest teal, for the call-to-action card */
  deep?: boolean;
  className?: string;
  style?: CSSProperties;
  children: ReactNode;
}) {
  return (
    <div
      className={cx("rounded-[4px] px-[2px] pt-[2px] pb-3", className)}
      style={{
        background: deep
          ? "var(--deep)"
          : dark
            ? "var(--deep-2)"
            : "var(--line)",
        ...style,
      }}
    >
      {children}
    </div>
  );
}

/** A 12px chip: lime on deep teal for tags, ink on white or lime for dates. */
export function Chip({
  path,
  tone = "tag",
  className,
}: {
  path: string;
  tone?: "tag" | "date" | "lime";
  className?: string;
}) {
  const colours = {
    tag: { background: "var(--ink-2)", color: "var(--lime)" },
    date: { background: "#ffffff", color: "var(--ink)" },
    lime: { background: "var(--lime)", color: "var(--ink)" },
  }[tone];
  return (
    <EText
      path={path}
      className={cx(
        "t-tag inline-block rounded-[1px] px-1.5 py-1 leading-[1.2]",
        className,
      )}
      style={{ ...colours, letterSpacing: "0.02em" }}
    />
  );
}

/** "✓ point" rows separated by faint rules. */
export function Checklist({
  base,
  count,
  className,
  textClass = "t-body",
}: {
  base: string;
  count: number;
  className?: string;
  textClass?: string;
}) {
  return (
    <ul className={cx("flex flex-col", className)}>
      {Array.from({ length: count }, (_, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: checklist rows have no ids
        <li key={i} className="flex flex-col">
          {i > 0 && <Line className="mt-3 mb-[15px]" />}
          <span className="flex items-center gap-3">
            <Check
              aria-hidden="true"
              size={16}
              strokeWidth={2}
              className="flex-none text-(--deep)"
            />
            <EText
              path={`${base}.${i}.text`}
              className={textClass}
              style={{ color: "var(--muted)" }}
            />
          </span>
        </li>
      ))}
    </ul>
  );
}

/**
 * The detail pages' call to action: a lime card in a deep teal frame with a
 * row of overlapping icon circles, a heading, a line of text and a button.
 */
export function CtaCard({
  base = "cta",
  icons = [],
  className,
}: {
  base?: string;
  icons?: { icon?: string }[];
  className?: string;
}) {
  return (
    <Frame deep className={className}>
      <div
        className="flex flex-col rounded-[2px] p-8 @max-[1280px]/page:p-6"
        style={{ background: "var(--lime)", color: "var(--ink)" }}
      >
        {icons.length > 0 && (
          <div className="mb-4 flex">
            {icons.map((item, i) => (
              <span
                // biome-ignore lint/suspicious/noArrayIndexKey: icons have no ids
                key={i}
                className="-ml-[17px] flex size-10 items-center justify-center rounded-full border-2 first:ml-0"
                style={{
                  background: "var(--deep)",
                  borderColor: "var(--lime)",
                  color: "var(--lime)",
                }}
              >
                <FeatureIconView name={item.icon ?? "layers"} size={18} />
              </span>
            ))}
          </div>
        )}
        <EText path={`${base}.title`} as="h3" className="t-h4" />
        <EText
          path={`${base}.text`}
          as="p"
          multiline
          className="t-body mt-[17px]"
        />
        <ELink
          path={`${base}.link`}
          variant="dark"
          className="pages-cta-btn pages-btn-phone mt-5 self-start"
        />
      </div>
    </Frame>
  );
}

// Style panel fields.
export const linkFields: Field[] = [
  { type: "text", key: "label", label: "Label" },
  { type: "href", key: "href", label: "Link to" },
];
export const ctaFields: Field[] = [
  {
    type: "list",
    key: "icons",
    label: "Card icons",
    title: "icon",
    fields: [{ type: "icon", key: "icon", label: "Icon" }],
    make: () => ({ icon: "layers" }),
    max: 5,
  },
  { type: "text", key: "cta.title", label: "Card heading" },
  { type: "text", key: "cta.text", label: "Card text", multiline: true },
  { type: "link", key: "cta.link", label: "Card button" },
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

/**
 * A "▪ label" and a 64px heading whose letters fill with colour on scroll.
 * "split" puts the label in a left column beside the heading on desktop;
 * "stacked" puts it above. Below desktop both stack.
 */
export function FillHead({
  kicker = "kicker",
  title = "title",
  layout = "stacked",
  dark = false,
  className,
}: {
  kicker?: string;
  title?: string;
  layout?: "split" | "stacked";
  dark?: boolean;
  className?: string;
}) {
  const heading = (
    <EText
      path={title}
      as="h2"
      effect="fill"
      fill={
        dark
          ? { from: "var(--muted)", to: "#ffffff" }
          : { from: "var(--fog)", to: "var(--ink)" }
      }
      className={cx(
        "t-h1",
        layout === "stacked"
          ? "max-w-[952px] @max-[1280px]/page:max-w-[796px]"
          : "@max-[1280px]/page:max-w-[796px]",
      )}
      style={{ color: dark ? "#ffffff" : "var(--ink)" }}
    />
  );
  const label = (
    <EText
      path={kicker}
      as="p"
      placeholder="Label"
      className="site-kicker t-body"
      style={{ color: dark ? "var(--lime)" : "var(--muted)" }}
    />
  );
  if (layout === "split")
    return (
      <div
        className={cx(
          "grid grid-cols-[minmax(0,581fr)_minmax(0,779fr)] items-center @max-[1280px]/page:flex @max-[1280px]/page:flex-col @max-[1280px]/page:items-start @max-[1280px]/page:gap-2 @max-[810px]/page:gap-1.5",
          className,
        )}
      >
        <Reveal>{label}</Reveal>
        {heading}
      </div>
    );
  return (
    <div
      className={cx(
        "flex flex-col gap-[11px] @max-[1280px]/page:gap-2 @max-[810px]/page:gap-1.5",
        className,
      )}
    >
      <Reveal>{label}</Reveal>
      {heading}
    </div>
  );
}

/** A section root (the kit's Block) marked as one of the inner pages' blocks. */
export function Section({ className, ...rest }: Parameters<typeof Block>[0]) {
  return <Block {...rest} className={cx("pages-block", className)} />;
}
