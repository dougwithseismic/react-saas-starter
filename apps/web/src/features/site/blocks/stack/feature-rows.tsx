/*
 * FeatureRows (2026-12-06): the features as rows, biggest first, in the
 * reference's list (ideogram.ai's video section: the copy on the left,
 * hairline rows on the right, a label at each row's end). Each row's name
 * links to its page. Hovering a row, or focusing its link, shows the
 * feature on the left under the copy, held in view while the rows scroll
 * past: its clip, what it does and a link to it. On a phone the rows are
 * links alone. The first few show; a button shows the rest (the user,
 * 2026-12-06: list them from the biggest things to the smallest, as rows
 * that show more on hover, instead of the groups' cards).
 */
import { clipOptions } from "@repo/contracts";
import { ArrowRight } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  ELink,
  EText,
  type LinkValue,
  SiteLink,
  useEditing,
} from "../../kit/editable";
import { ClipPlayer, useDemoClip } from "../../kit/feature-clip";
import { Block, defineBlock } from "../../kit/ui";
import { anchorField, linkField } from "./shared";
import "./feature-rows.css";

type FeatureRow = {
  name?: string;
  text?: string;
  /** Its group, at the row's end. */
  tag?: string;
  /** What it does, in the preview. */
  pitch?: string;
  href?: string;
  demo?: string;
};

export type FeatureRowsProps = {
  anchor?: string;
  eyebrow?: string;
  title?: string;
  text?: string;
  primary?: LinkValue;
  secondary?: LinkValue;
  rows?: FeatureRow[];
  /** How many rows show before the button. */
  shown?: string;
  /** The button's label; "#" is how many rows there are. */
  allLabel?: string;
  fewerLabel?: string;
  /** The preview's link to the feature's page. */
  moreLabel?: string;
};

const clipOf = (demo?: string) =>
  demo && demo !== "__none" ? demo : undefined;

/** The feature a row shows, beside the rows. */
function Preview({ row, moreLabel }: { row: FeatureRow; moreLabel?: string }) {
  const demo = clipOf(row.demo);
  const clip = useDemoClip(demo);
  return (
    <div className="os-frows-preview">
      {demo && clip.published && (
        <ClipPlayer
          demo={demo}
          title={row.name}
          className="os-frows-film"
          sizes="(min-width: 1280px) 450px, 40vw"
        />
      )}
      <div className="os-frows-preview-copy">
        <h3>{row.name}</h3>
        {row.pitch && <p>{row.pitch}</p>}
        {row.href && (
          <SiteLink
            href={row.href}
            className="os-frows-more"
            aria-label={`${moreLabel || "See more"}: ${row.name ?? ""}`}
          >
            {moreLabel || "See more"}
            <ArrowRight size={14} aria-hidden="true" />
          </SiteLink>
        )}
      </div>
    </div>
  );
}

function FeatureRowsView({
  anchor,
  rows = [],
  shown,
  allLabel = "Show all # features",
  fewerLabel = "Show fewer",
  moreLabel,
}: FeatureRowsProps) {
  const editing = useEditing();
  const count = Math.max(1, Number.parseInt(shown ?? "", 10) || 10);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  // A row passed over on the way to another doesn't load its clip.
  const hover = (index: number) => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setActive(index), 90);
  };
  const current = rows[Math.min(active, rows.length - 1)];
  const all = open || editing;
  return (
    <Block className="os os-section os-frows" id={anchor}>
      <div className="os-shell os-plans">
        <div className="os-plans-copy">
          <EText path="eyebrow" as="p" className="os-eyebrow" />
          <EText path="title" as="h2" multiline />
          <EText path="text" as="p" multiline className="os-body-md" />
          <div className="os-buttons">
            <ELink path="primary" variant="dark" />
            <ELink path="secondary" variant="outline-dark" />
          </div>
          {current && !editing && (
            <Preview key={active} row={current} moreLabel={moreLabel} />
          )}
        </div>
        <div className="os-rates os-frows-list">
          <ul>
            {rows.map((row, i) => (
              <li
                // biome-ignore lint/suspicious/noArrayIndexKey: rows sit by position
                key={i}
                hidden={!all && i >= count}
                data-active={(!editing && i === active) || undefined}
                onPointerEnter={(event) => {
                  if (event.pointerType === "mouse") hover(i);
                }}
                onPointerLeave={() => window.clearTimeout(timer.current)}
                onFocus={() => setActive(i)}
              >
                <div>
                  <h3>
                    <SiteLink href={row.href ?? ""} className="os-frows-link">
                      <EText path={`rows.${i}.name`} />
                    </SiteLink>
                  </h3>
                  <EText path={`rows.${i}.text`} as="p" multiline />
                </div>
                <EText path={`rows.${i}.tag`} as="p" className="os-frows-tag" />
              </li>
            ))}
          </ul>
          {!editing && rows.length > count && (
            <button
              type="button"
              className="site-btn os-frows-all"
              data-variant="outline-dark"
              aria-expanded={open}
              onClick={() => setOpen(!open)}
            >
              {open ? fewerLabel : allLabel.replace("#", String(rows.length))}
            </button>
          )}
        </div>
      </div>
    </Block>
  );
}

export const FeatureRows = defineBlock(FeatureRowsView, {
  label: "Feature rows",
  fields: [
    anchorField,
    { type: "text", key: "eyebrow", label: "Label" },
    { type: "text", key: "title", label: "Heading", multiline: true },
    { type: "text", key: "text", label: "Text", multiline: true },
    linkField("primary", "Main button"),
    linkField("secondary", "Second button"),
    { type: "text", key: "shown", label: "Rows before the button" },
    { type: "text", key: "allLabel", label: "Button (# is how many)" },
    { type: "text", key: "fewerLabel", label: "Button when open" },
    { type: "text", key: "moreLabel", label: "The preview's link" },
    {
      type: "list",
      key: "rows",
      label: "Rows",
      title: "name",
      fields: [
        { type: "text", key: "name", label: "Name" },
        { type: "text", key: "text", label: "Text", multiline: true },
        { type: "text", key: "tag", label: "Label at the end" },
        {
          type: "text",
          key: "pitch",
          label: "What it does, beside the rows",
          multiline: true,
        },
        { type: "href", key: "href", label: "Link" },
        {
          type: "choice",
          key: "demo",
          label: "Demo clip",
          options: clipOptions,
        },
      ],
      make: () => ({
        name: "New feature",
        text: "",
        tag: "",
        pitch: "",
        href: "/features",
      }),
      max: 80,
    },
  ],
});
