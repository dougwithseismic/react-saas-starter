/*
 * Pieces the Operator Stack sections share: the section heading (an
 * eyebrow, a title, a line and a link at the far end), cards with a picture
 * or an icon, the hairline grid of short entries, the stack's logo marks,
 * and the fields their Style panels repeat.
 *
 * A card or an entry that names a feature's demo clip (PRD 91) plays it
 * once it's published: a card in place of its picture, an entry as a
 * poster that plays on hover, each with Watch for the full-screen player.
 * Until then visitors see the picture, or nothing; the editor marks it.
 * Its name is then the link (stretched over it), so Watch and the docs
 * link aren't inside another link.
 */

import { clipOptions } from "@repo/contracts";
import type { CSSProperties } from "react";
import {
  type SimpleIcon,
  siDocker,
  siDrizzle,
  siHono,
  siLemonsqueezy,
  siPaddle,
  siPostgresql,
  siReact,
  siStripe,
  siTailwindcss,
  siTanstack,
  siTypescript,
  siVite,
} from "simple-icons";
import {
  EImage,
  ELink,
  EText,
  type ImageValue,
  type LinkValue,
  SiteLink,
  useBlockProp,
  useEditing,
} from "../../kit/editable";
import {
  ClipHint,
  ClipPeek,
  ClipPlayer,
  useDemoClip,
} from "../../kit/feature-clip";
import type { Field } from "../../kit/fields";
import { FeatureIconView } from "../../kit/glyph";
import "./stack.css";

export type Card = {
  name?: string;
  tag?: string;
  text?: string;
  href?: string;
  image?: ImageValue;
  icon?: string;
  /** A feature's demo clip, by key. */
  demo?: string;
  docs?: LinkValue;
};
export type Row = {
  name?: string;
  text?: string;
  href?: string;
  demo?: string;
  docs?: LinkValue;
};

/** An eyebrow, a title, a line under it, and a link at the far end. */
export function Heading({ more = true }: { more?: boolean }) {
  const [link] = useBlockProp<LinkValue>("more");
  const split = more && !!link?.label;
  return (
    <div className={split ? "os-heading os-heading--split" : "os-heading"}>
      <div>
        <EText
          path="eyebrow"
          as="p"
          className="os-eyebrow"
          placeholder="Label"
        />
        <EText path="title" as="h2" multiline placeholder="Heading" />
        <EText path="text" as="p" multiline className="os-body-md" />
      </div>
      {split && <ELink path="more" variant="outline-dark" />}
    </div>
  );
}

/** A clip key, or nothing for the editor's "No clip". */
export const clipOf = (demo?: string) =>
  demo && demo !== "__none" ? demo : undefined;

/** A picture laid over the whole of its box. */
export const fill: CSSProperties = { position: "absolute", inset: 0 };

// The discs behind badges' icons: the page's yellows and blues in turn.
const badgeTones = ["#ffe270", "#a9d0ff", "#fff3b0", "#cfe2ff"];
export const badgeTone = (index: number) =>
  badgeTones[index % badgeTones.length] ?? "";

/** A badge's icon on its disc, the index-th tone. */
export function TagIcon({ icon, index }: { icon: string; index: number }) {
  return (
    <span
      className="os-tag-icon"
      aria-hidden="true"
      style={{ background: badgeTone(index) }}
    >
      <FeatureIconView name={icon} size={13} />
    </span>
  );
}

/** A card's picture, or its icon when it has none. */
function CardPicture({ path, card }: { path: string; card: Card }) {
  return card.image?.src ? (
    <EImage path={`${path}.image`} style={{ position: "absolute", inset: 0 }} />
  ) : (
    <span className="os-card-icon" aria-hidden="true">
      <FeatureIconView name={card.icon ?? "sparkles"} size={56} />
    </span>
  );
}

/** A feature's card: its clip in place of the picture once it's published. */
function FeatureCard({ path, card }: { path: string; card: Card }) {
  const editing = useEditing();
  const demo = clipOf(card.demo);
  const clip = useDemoClip(demo);
  const playing = Boolean(demo && clip.published);
  return (
    <div className="os-card os-card--feature">
      <span className="os-card-media">
        {playing && demo ? (
          <ClipPlayer
            demo={demo}
            title={card.name}
            editing={editing}
            className="os-card-clip"
            sizes="(min-width: 992px) 600px, 100vw"
          />
        ) : (
          <CardPicture path={path} card={card} />
        )}
        {editing && demo && !playing && <ClipHint demo={demo} compact />}
      </span>
      <span className="os-card-copy">
        <h3 className="os-card-title">
          {card.href ? (
            <SiteLink href={card.href} className="os-card-link">
              <EText path={`${path}.name`} />
            </SiteLink>
          ) : (
            <EText path={`${path}.name`} />
          )}
        </h3>
        <EText path={`${path}.tag`} className="os-card-tag" />
      </span>
      <EText path={`${path}.text`} className="os-card-desc" multiline />
      {card.docs?.label && <ELink path={`${path}.docs`} className="os-docs" />}
    </div>
  );
}

/** Cards in a row of two, three or four. One with no picture shows its icon. */
export function Cards({
  path,
  cards,
  across,
}: {
  path: string;
  cards: Card[];
  across: 2 | 3 | 4;
}) {
  if (!cards.length) return null;
  return (
    <ul className={`os-cards os-cards--${across}`}>
      {cards.map((card, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: cards sit by position
        <li key={i}>
          {clipOf(card.demo) || card.docs?.label ? (
            <FeatureCard path={`${path}.${i}`} card={card} />
          ) : (
            <SiteLink className="os-card" href={card.href ?? ""}>
              <span className="os-card-media">
                <CardPicture path={`${path}.${i}`} card={card} />
              </span>
              <span className="os-card-copy">
                <EText path={`${path}.${i}.name`} className="os-card-title" />
                <EText path={`${path}.${i}.tag`} className="os-card-tag" />
              </span>
              <EText
                path={`${path}.${i}.text`}
                className="os-card-desc"
                multiline
              />
            </SiteLink>
          )}
        </li>
      ))}
    </ul>
  );
}

/** A hairline grid of short entries, each a link when it has an address. */
export function Rows({
  path,
  rows,
  across,
}: {
  path: string;
  rows: Row[];
  across: 3 | 4;
}) {
  const editing = useEditing();
  if (!rows.length) return null;
  return (
    <ul className={across === 4 ? "os-uses os-uses--4" : "os-uses"}>
      {rows.map((row, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: rows sit by position
        <li key={i} data-peek-tile={clipOf(row.demo) ? "" : undefined}>
          {clipOf(row.demo) && (
            <ClipPeek
              demo={clipOf(row.demo) ?? ""}
              title={row.name ?? ""}
              editing={editing}
            />
          )}
          <h3>
            {row.href ? (
              <SiteLink href={row.href}>
                <EText path={`${path}.${i}.name`} />
              </SiteLink>
            ) : (
              <EText path={`${path}.${i}.name`} />
            )}
          </h3>
          <EText path={`${path}.${i}.text`} as="p" multiline />
          {row.docs?.label && (
            <ELink path={`${path}.${i}.docs`} className="os-docs" />
          )}
        </li>
      ))}
    </ul>
  );
}

export type StackMark = {
  title: string;
  viewBox?: string;
  path?: string;
  paths?: readonly string[];
  hex: string;
};

const whopMark: StackMark = {
  title: "Whop",
  viewBox: "4.5 10 23 12",
  hex: "FA4616",
  paths: [
    "M8.15426 10C6.64363 10 5.60228 10.6756 4.81422 11.4395C4.81422 11.4395 4.49602 11.7468 4.50004 11.7562L7.80963 15.1293L11.1186 11.7562C10.492 10.8769 9.3105 10 8.15426 10Z",
    "M16.3264 10C14.8158 10 13.7744 10.6756 12.9863 11.4395C12.9863 11.4395 12.6957 11.7386 12.6825 11.7562L8.59177 15.926L11.8962 19.2938L19.2908 11.7562C18.6641 10.8769 17.4832 10 16.3264 10Z",
    "M24.521 10C23.0103 10 21.969 10.6756 21.181 11.4395C21.181 11.4395 20.8782 11.741 20.8668 11.7562L12.6835 20.0976L13.5497 20.9804C14.8898 22.3461 17.0833 22.3461 18.4234 20.9804L27.475 11.7562H27.4854C26.8587 10.8769 25.6778 10 24.521 10Z",
  ],
};

function fromSimpleIcon(icon: SimpleIcon): StackMark {
  return { title: icon.title, path: icon.path, hex: icon.hex };
}

/** The stack's marks (simple-icons CC0 + Whop brandmark), by strip item name. */
export const stackMarks: Record<string, StackMark> = Object.fromEntries(
  [
    fromSimpleIcon(siReact),
    fromSimpleIcon(siTanstack),
    fromSimpleIcon(siHono),
    fromSimpleIcon(siPostgresql),
    fromSimpleIcon(siDrizzle),
    fromSimpleIcon(siStripe),
    fromSimpleIcon(siPaddle),
    fromSimpleIcon(siLemonsqueezy),
    whopMark,
    fromSimpleIcon(siTailwindcss),
    fromSimpleIcon(siVite),
    fromSimpleIcon(siTypescript),
    fromSimpleIcon(siDocker),
  ].map((icon) => [icon.title, icon]),
);

/** Supported payment provider marks for the homepage & billing showcase. */
export const paymentProviderMarks: readonly (StackMark & {
  brandColor: string;
})[] = [
  { ...fromSimpleIcon(siStripe), brandColor: "#635BFF" },
  { ...fromSimpleIcon(siPaddle), brandColor: "#141B33" },
  { ...fromSimpleIcon(siLemonsqueezy), brandColor: "#D99B00" },
  { ...whopMark, brandColor: "#FA4616" },
];

export function StackMarkSvg({
  mark,
  color,
}: {
  mark: StackMark;
  color?: string;
}) {
  return (
    <svg
      aria-hidden="true"
      viewBox={mark.viewBox ?? "0 0 24 24"}
      fill={color ?? "currentColor"}
    >
      {mark.paths ? (
        mark.paths.map((d, idx) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: static brandmark paths
          <path key={idx} d={d} />
        ))
      ) : (
        <path d={mark.path} />
      )}
    </svg>
  );
}

export const linkField = (key: string, label: string): Field => ({
  type: "link",
  key,
  label,
});
export const anchorField: Field = {
  type: "text",
  key: "anchor",
  label: "Anchor id",
};
/** A feature's demo clip, played once it's published. */
export const clipField: Field = {
  type: "choice",
  key: "demo",
  label: "Demo clip",
  options: clipOptions,
};
export const headingFields: Field[] = [
  { type: "text", key: "eyebrow", label: "Label" },
  { type: "text", key: "title", label: "Heading", multiline: true },
  { type: "text", key: "text", label: "Text", multiline: true },
  linkField("more", "Link"),
];
export const cardFields = (key: string, label: string, max = 12): Field => ({
  type: "list",
  key,
  label,
  title: "name",
  fields: [
    { type: "text", key: "name", label: "Name" },
    { type: "text", key: "tag", label: "Tag" },
    { type: "text", key: "text", label: "Text", multiline: true },
    { type: "href", key: "href", label: "Link" },
    { type: "image", key: "image", label: "Picture", optional: true },
    { type: "icon", key: "icon", label: "Icon (with no picture)" },
    clipField,
    linkField("docs", "Docs link"),
  ],
  make: () => ({ name: "New card", tag: "", text: "", href: "/features" }),
  max,
});
export const rowFields = (key: string, label: string): Field => ({
  type: "list",
  key,
  label,
  title: "name",
  fields: [
    { type: "text", key: "name", label: "Name" },
    { type: "text", key: "text", label: "Text", multiline: true },
    { type: "href", key: "href", label: "Link" },
    clipField,
    linkField("docs", "Docs link"),
  ],
  make: () => ({ name: "New entry", text: "" }),
  // The comparison hub lists an alternatives page per platform (PRD 115).
  max: 40,
});
