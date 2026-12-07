/*
 * The selling pages in the Operator Stack look (PRD 133, part A): the
 * blocks /features, each feature's page and /demos are made of, beside the
 * photo hero, the launch band, the card group and the photo band.
 *
 * - FeatureSplit: one feature, what it does in numbered lines on the left
 *   and its clip on the right, playing while it's on screen, with Watch for
 *   sound. Until the clip is published the words take the width.
 * - FeatureGroup: a group of features on /features, under a photograph
 *   with the group's name, its features as badges that jump to each, then
 *   a card per feature at its own anchor (/features#forms): the clip's
 *   poster, which plays on hover, its name, line, points, page and docs.
 * - ClipLibrary: every feature's clip by group on /demos, with a filter
 *   whose choice is in the address (?group=sell), as the demo library has
 *   it. A clip that isn't published isn't listed.
 *
 * Videos keep square corners; cards and photographs are rounded.
 */
import { blockListLimits, clipOptions } from "@repo/contracts";
import { ArrowUpRight, Check } from "lucide-react";
import type { CSSProperties } from "react";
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
import { ClipPeek, ClipPlayer, useDemoClip } from "../../kit/feature-clip";
import type { Field } from "../../kit/fields";
import { FeatureIconView } from "../../kit/glyph";
import { Block, defineBlock } from "../../kit/ui";
import {
  type DemoLibraryItem,
  groupName,
  groupOf,
  groupSlug,
  useGroupFilter,
  usePublished,
} from "../feature-page";
import { type FeatureSectionsItem, useLandAfterFonts } from "../features";
import { anchorField, linkField } from "./shared";
import "./catalogue.css";

const fill: CSSProperties = { position: "absolute", inset: 0 };

/** A clip key, or nothing for the editor's "No clip". */
const clipOf = (demo?: string) =>
  demo && demo !== "__none" ? demo : undefined;

const clipField: Field = {
  type: "choice",
  key: "demo",
  label: "Demo clip",
  options: clipOptions,
};

// The discs behind the badges' icons, as in the features' marquee.
const tones = ["#ffe270", "#a9d0ff", "#fff3b0", "#cfe2ff"];
const toneAt = (index: number) => tones[index % tones.length] ?? "";

/* ---------- FeatureSplit ---------- */

export type FeatureSplitProps = {
  anchor?: string;
  eyebrow?: string;
  title?: string;
  text?: string;
  points?: { text?: string }[];
  primary?: LinkValue;
  secondary?: LinkValue;
  demo?: string;
  /** The clip's name, for its player and search engines (the feature's). */
  clipTitle?: string;
};

function FeatureSplitView({
  anchor,
  title,
  points = [],
  primary,
  secondary,
  demo,
  clipTitle,
}: FeatureSplitProps) {
  const editing = useEditing();
  const key = clipOf(demo);
  const clip = useDemoClip(key);
  // Visitors see a clip only once it's published; until then the words
  // take the width.
  const film = Boolean(key && (clip.published || editing));
  const buttons = editing || primary?.label || secondary?.label;
  return (
    <Block className="os os-section os-split" id={anchor}>
      <div
        className="os-shell os-split-inner"
        data-clip={film ? "" : undefined}
      >
        <div className="os-split-copy">
          <EText
            path="eyebrow"
            as="p"
            className="os-eyebrow"
            placeholder="Label"
          />
          <EText path="title" as="h2" multiline placeholder="Heading" />
          <EText path="text" as="p" multiline className="os-body-md" />
          {points.length > 0 && (
            <ol className="os-points">
              {points.map((_, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: points sit by position
                <li key={i}>
                  <span className="os-points-n" aria-hidden="true">
                    {String(i + 1).padStart(2, "0")}
                  </span>
                  <EText path={`points.${i}.text`} multiline />
                </li>
              ))}
            </ol>
          )}
          {buttons && (
            <div className="os-buttons">
              <ELink path="primary" variant="dark" />
              <ELink path="secondary" variant="outline-dark" />
            </div>
          )}
        </div>
        {film && key && (
          <ClipPlayer
            demo={key}
            title={clipTitle || title?.replace(/\n/g, " ")}
            editing={editing}
            className="os-split-film"
            sizes="(min-width: 992px) 660px, 100vw"
          />
        )}
      </div>
    </Block>
  );
}

export const FeatureSplit = defineBlock(FeatureSplitView, {
  label: "Feature with its clip",
  fields: [
    anchorField,
    { type: "text", key: "eyebrow", label: "Label" },
    { type: "text", key: "title", label: "Heading", multiline: true },
    { type: "text", key: "text", label: "Text", multiline: true },
    {
      type: "list",
      key: "points",
      label: "Points",
      title: "text",
      fields: [{ type: "text", key: "text", label: "Point", multiline: true }],
      make: () => ({ text: "What it does for you." }),
      max: blockListLimits.FeatureSplit.points,
    },
    linkField("primary", "Main button"),
    linkField("secondary", "Second button"),
    { ...clipField, label: "Clip" },
    { type: "text", key: "clipTitle", label: "Clip's name" },
  ],
});

/* ---------- FeatureGroup ---------- */

export type FeatureGroupProps = {
  /** The group's anchor: /features#build. */
  anchor?: string;
  image?: ImageValue;
  eyebrow?: string;
  title?: string;
  text?: string;
  items?: FeatureSectionsItem[];
};

/** A feature's card, at its own anchor. */
function FeatureEntry({
  item,
  index,
  editing,
}: {
  item: FeatureSectionsItem;
  index: number;
  editing: boolean;
}) {
  const path = `items.${index}`;
  const demo = clipOf(item.demo);
  const points = item.points ?? [];
  const page = item.page?.href;
  return (
    <li className="os-feature" data-peek-tile={demo ? "" : undefined}>
      {/* The anchor: a link to /features#forms lands on the card. */}
      <span id={item.key || undefined} className="os-feature-anchor" />
      {demo && (
        <ClipPeek
          demo={demo}
          title={item.name ?? ""}
          editing={editing}
          sizes="(min-width: 800px) 600px, 100vw"
        />
      )}
      <div className="os-feature-head">
        <span
          className="os-tag-icon"
          aria-hidden="true"
          style={{ background: toneAt(index) }}
        >
          <FeatureIconView name={item.icon || "layers"} size={13} />
        </span>
        <h3>
          {page ? (
            <SiteLink href={page}>
              <EText path={`${path}.name`} placeholder="Feature" />
            </SiteLink>
          ) : (
            <EText path={`${path}.name`} placeholder="Feature" />
          )}
        </h3>
      </div>
      <EText
        path={`${path}.text`}
        as="p"
        multiline
        className="os-feature-pitch"
      />
      {points.length > 0 && (
        <ul className="os-feature-points">
          {points.map((_, point) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: points sit by position
            <li key={point}>
              <Check size={14} strokeWidth={2.5} aria-hidden="true" />
              <EText path={`${path}.points.${point}.text`} multiline />
            </li>
          ))}
        </ul>
      )}
      <div className="os-buttons os-feature-links">
        <ELink path={`${path}.page`} variant="dark" />
        <ELink path={`${path}.docs`} variant="outline-dark" />
      </div>
    </li>
  );
}

function FeatureGroupView({ anchor, eyebrow, items = [] }: FeatureGroupProps) {
  const editing = useEditing();
  const [image] = useBlockProp<ImageValue>("image");
  const named = items.filter((item) => item.key && item.name);
  useLandAfterFonts(
    named.map((item) => item.key ?? ""),
    editing,
  );
  const pictured = Boolean(image?.src) || editing;
  return (
    <Block className="os os-section os-group" id={anchor}>
      <div className="os-shell">
        <header className="os-group-head">
          <div
            className={
              pictured
                ? "os-group-photo"
                : "os-group-photo os-group-photo--none"
            }
          >
            {pictured && <EImage path="image" style={fill} />}
            <div className="os-group-title">
              <EText
                path="eyebrow"
                as="p"
                className="os-eyebrow"
                placeholder="Label"
              />
              <EText path="title" as="h2" multiline placeholder="Heading" />
            </div>
          </div>
          <div className="os-group-intro">
            <EText path="text" as="p" multiline className="os-body-md" />
            {named.length > 1 && (
              <nav
                className="os-group-index"
                aria-label={eyebrow ? `${eyebrow} features` : "Features"}
              >
                <ul>
                  {named.map((item, i) => (
                    <li key={item.key}>
                      <SiteLink href={`#${item.key}`} className="os-tag">
                        <span
                          className="os-tag-icon"
                          aria-hidden="true"
                          style={{ background: toneAt(i) }}
                        >
                          <FeatureIconView
                            name={item.icon || "layers"}
                            size={13}
                          />
                        </span>
                        {item.name}
                      </SiteLink>
                    </li>
                  ))}
                </ul>
              </nav>
            )}
          </div>
        </header>
        <ul className="os-group-list">
          {items.map((item, index) => (
            <FeatureEntry
              key={item.key || index}
              item={item}
              index={index}
              editing={editing}
            />
          ))}
        </ul>
      </div>
    </Block>
  );
}

export const FeatureGroup = defineBlock(FeatureGroupView, {
  label: "Feature group",
  fields: [
    anchorField,
    { type: "image", key: "image", label: "Picture", optional: true },
    { type: "text", key: "eyebrow", label: "Label" },
    { type: "text", key: "title", label: "Heading", multiline: true },
    { type: "text", key: "text", label: "Text", multiline: true },
    {
      type: "list",
      key: "items",
      label: "Features",
      title: "name",
      fields: [
        { type: "text", key: "key", label: "Anchor id" },
        { type: "text", key: "name", label: "Name" },
        { type: "text", key: "text", label: "Line", multiline: true },
        { type: "icon", key: "icon", label: "Icon" },
        clipField,
        {
          type: "list",
          key: "points",
          label: "Points",
          title: "text",
          fields: [
            { type: "text", key: "text", label: "Point", multiline: true },
          ],
          make: () => ({ text: "What it does for you." }),
          max: 5,
        },
        linkField("page", "Page link"),
        linkField("docs", "Docs link"),
      ],
      make: () => ({
        key: "feature",
        name: "A feature",
        text: "What it does, in a line.",
        icon: "layers",
        demo: "",
        points: [{ text: "What it does for you." }],
        page: { label: "Learn more", href: "/features" },
        docs: { label: "Read the docs", href: "/docs" },
      }),
      max: blockListLimits.FeatureGroup.items,
    },
  ],
});

/* ---------- ClipLibrary ---------- */

export type ClipLibraryProps = {
  /** The filter's first choice, every group. */
  allLabel?: string;
  items?: DemoLibraryItem[];
};

function ClipCard({
  item,
  index,
  editing,
}: {
  item: DemoLibraryItem;
  index: number;
  editing: boolean;
}) {
  const path = `items.${index}`;
  return (
    <li className="os-lib-card" data-peek-tile>
      {item.demo && (
        <ClipPeek
          demo={item.demo}
          title={item.name ?? ""}
          editing={editing}
          sizes="(min-width: 1120px) 400px, (min-width: 700px) 50vw, 100vw"
        />
      )}
      <h3>
        {item.href ? (
          <SiteLink href={item.href}>
            <EText path={`${path}.name`} placeholder="Feature" />
          </SiteLink>
        ) : (
          <EText path={`${path}.name`} placeholder="Feature" />
        )}
      </h3>
      <EText path={`${path}.text`} as="p" multiline />
      {item.href && (
        <SiteLink
          href={item.href}
          className="os-lib-more"
          aria-label={`See the feature: ${item.name ?? ""}`}
        >
          See the feature
          <ArrowUpRight aria-hidden="true" size={16} />
        </SiteLink>
      )}
    </li>
  );
}

function ClipLibraryView({ allLabel, items = [] }: ClipLibraryProps) {
  const editing = useEditing();
  const published = usePublished(items);
  const { chosen, choose } = useGroupFilter();
  const listed = items
    .map((item, index) => ({ item, index }))
    .filter(({ index }) => editing || published[index]);
  const groups: { name: string; slug: string }[] = [];
  for (const { item } of listed) {
    const slug = groupOf(item);
    if (!groups.some((group) => group.slug === slug))
      groups.push({ name: groupName(item), slug });
  }
  // A link from before groups had keys named the group by its label's slug
  // (?group=teach-and-community): it opens the same group.
  const active =
    groups.find((group) => group.slug === chosen)?.slug ??
    groups.find((group) => groupSlug(group.name) === chosen)?.slug ??
    "";
  const shownGroups = active
    ? groups.filter((group) => group.slug === active)
    : groups;
  const count = listed.filter(
    ({ item }) => !active || groupOf(item) === active,
  ).length;
  return (
    <Block className="os os-section os-lib">
      <div className="os-shell">
        {listed.length === 0 ? (
          <p className="os-body-md os-lib-empty">
            The clips are being recorded. Each feature's page shows its own as
            soon as it's ready.
          </p>
        ) : (
          <>
            {groups.length > 1 && (
              <fieldset className="os-lib-filter">
                <legend className="sr-only">Show the clips of</legend>
                {[{ name: allLabel || "All", slug: "" }, ...groups].map(
                  (group, i) => {
                    const on = active === group.slug;
                    return (
                      <button
                        key={group.slug || "all"}
                        type="button"
                        className="os-tag os-lib-chip"
                        aria-pressed={on}
                        data-on={on || undefined}
                        onClick={() => choose(group.slug)}
                      >
                        <span
                          className="os-tag-icon"
                          aria-hidden="true"
                          style={on ? undefined : { background: toneAt(i) }}
                        >
                          {on && <Check size={13} strokeWidth={3} />}
                        </span>
                        {group.name}
                      </button>
                    );
                  },
                )}
              </fieldset>
            )}
            <p className="sr-only" aria-live="polite">
              {count === 1 ? "1 clip" : `${count} clips`}
            </p>
            {shownGroups.map((group) => {
              const members = listed.filter(
                ({ item }) => groupOf(item) === group.slug,
              );
              return (
                <section
                  key={group.slug}
                  className="os-lib-group"
                  aria-labelledby={`lib-${group.slug}`}
                >
                  <div className="os-lib-head">
                    <h2 id={`lib-${group.slug}`}>{group.name}</h2>
                    <span className="os-lib-count">
                      {members.length === 1
                        ? "1 clip"
                        : `${members.length} clips`}
                    </span>
                  </div>
                  <ul className="os-lib-grid">
                    {members.map(({ item, index }) => (
                      <ClipCard
                        // Two cards can share a clip: the index keeps keys apart.
                        key={`${index}:${item.demo ?? ""}`}
                        item={item}
                        index={index}
                        editing={editing}
                      />
                    ))}
                  </ul>
                </section>
              );
            })}
          </>
        )}
      </div>
    </Block>
  );
}

export const ClipLibrary = defineBlock(ClipLibraryView, {
  label: "Clip library",
  fields: [
    { type: "text", key: "allLabel", label: "Every group's label" },
    {
      type: "list",
      key: "items",
      label: "Clips",
      title: "name",
      fields: [
        { type: "text", key: "group", label: "Group" },
        { type: "text", key: "name", label: "Name" },
        { type: "text", key: "text", label: "Line", multiline: true },
        clipField,
        { type: "href", key: "href", label: "Feature page" },
      ],
      make: () => ({
        group: "Build",
        name: "A feature",
        text: "What it does, in a line.",
        demo: "",
        href: "/features",
      }),
      max: blockListLimits.ClipLibrary.items,
    },
  ],
});
