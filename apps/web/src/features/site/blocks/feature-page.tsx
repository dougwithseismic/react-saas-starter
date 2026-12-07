/*
 * A page per feature, and the demos page (PRD 104). The template makes
 * each feature's page from its catalogue entry
 * (packages/contracts/src/site-template/features.ts): FeatureHero and
 * FeaturePoints open it, then the use-case pages' DemoSteps (how it works,
 * with Try it) and SolutionCards (the features that go with it). After
 * that they're the page's own props, edited in place like any section.
 *
 * - FeatureHero: the dark opening, with the feature's name and promise,
 *   and its clip under them once the clip is published.
 * - FeaturePoints: what it does, in numbered cards.
 * - DemoLibrary: every feature's clip by group, with a filter whose choice
 *   is in the address (?group=sell), each opening full screen and linking
 *   to its feature's page. A clip that isn't published isn't listed, and a
 *   group with none isn't offered.
 */
import { blockListLimits, clipOptions, demoClipId } from "@repo/contracts";
import { useRouter, useRouterState } from "@tanstack/react-router";
import { ArrowUpRight } from "lucide-react";
import { useContext, useState } from "react";
import {
  ELink,
  EText,
  Reveal,
  SiteLink,
  useBlockProp,
  useEditing,
} from "../kit/editable";
import { ClipPeek, ClipPlayer } from "../kit/feature-clip";
import type { Field } from "../kit/fields";
import { MediaContext } from "../kit/media";
import { defineBlock } from "../kit/ui";
import { Section } from "./pages/shared";
import { MarketingHead } from "./solutions";
import "./marketing.css";
import "./features.css";
import "./feature-page.css";

type Link = { label?: string; href?: string };

const clipField: Field = {
  type: "choice",
  key: "demo",
  label: "Demo clip",
  options: clipOptions,
};

// ---------------------------------------------------------------- Hero

export type FeatureHeroProps = {
  /** The breadcrumb: the features page, then the feature's group on it. */
  parent?: Link;
  group?: Link;
  title?: string;
  text?: string;
  cta?: Link;
  docs?: Link;
  /** The feature's clip, under the buttons once it's published. */
  demo?: string;
};

function FeatureHeroView({ demo = "" }: FeatureHeroProps) {
  const editing = useEditing();
  const [title] = useBlockProp<string>("title");
  return (
    <Section className="pages-hero fh">
      <div className="site-wrap">
        <div className="mk-hero-wrap site-appear site-appear-grow">
          <nav aria-label="Breadcrumb" className="mk-crumbs">
            <ELink path="parent" />
            <span aria-hidden="true" className="mk-crumbs-dot" />
            <ELink path="group" />
            {/* The page itself, for a screen reader: the heading below shows it. */}
            {title && (
              <span aria-current="page" className="sr-only">
                {title.replace(/\n/g, " ")}
              </span>
            )}
          </nav>
          <div className="mk-hero-title">
            <EText path="title" as="h1" multiline className="t-hero" />
          </div>
          <EText path="text" as="p" multiline className="t-lg mk-hero-text" />
          <div className="mk-hero-actions">
            <ELink path="cta" variant="accent" className="pages-hero-btn" />
            <ELink
              path="docs"
              variant="outline-dark"
              className="pages-hero-btn"
            />
          </div>
          {demo && (
            <ClipPlayer
              demo={demo}
              title={title?.replace(/\n/g, " ")}
              editing={editing}
              className="fh-clip"
              sizes="(min-width: 1280px) 1120px, 100vw"
              until="Visitors see the page without it until it's published."
            />
          )}
        </div>
      </div>
    </Section>
  );
}

export const FeatureHero = defineBlock(FeatureHeroView, {
  label: "Feature opening",
  fields: [
    { type: "link", key: "parent", label: "Breadcrumb link" },
    { type: "link", key: "group", label: "Group link" },
    { type: "text", key: "title", label: "Heading", multiline: true },
    { type: "text", key: "text", label: "Text", multiline: true },
    { type: "link", key: "cta", label: "Button" },
    { type: "link", key: "docs", label: "Second button" },
    clipField,
  ],
});

// ---------------------------------------------------------------- Points

export type FeaturePointsProps = {
  kicker?: string;
  title?: string;
  text?: string;
  items?: { text?: string }[];
};

/** The cards' fills, in the includes grid's order. */
const pointTones = ["sky", "apricot", "rose", "lemon", "mint", "peach"];

function FeaturePointsView({ text, items = [] }: FeaturePointsProps) {
  const editing = useEditing();
  return (
    <Section className="mk-section bg-white">
      <div className="site-wrap">
        <MarketingHead text={text || editing ? "text" : false} />
        <ol className="fp-list" data-count={items.length}>
          {items.map((_, i) => (
            <Reveal
              as="li"
              // biome-ignore lint/suspicious/noArrayIndexKey: points have no ids
              key={i}
              delay={0.08 * (i % 3)}
              className="fp-item"
              style={{
                background: `var(--${pointTones[i % pointTones.length]})`,
              }}
            >
              <span aria-hidden="true" className="fp-number t-h6">
                {String(i + 1).padStart(2, "0")}
              </span>
              <EText
                path={`items.${i}.text`}
                as="p"
                multiline
                className="t-lg fp-text"
              />
            </Reveal>
          ))}
        </ol>
      </div>
    </Section>
  );
}

export const FeaturePoints = defineBlock(FeaturePointsView, {
  label: "Feature points",
  fields: [
    { type: "text", key: "kicker", label: "Label" },
    { type: "text", key: "title", label: "Heading", multiline: true },
    { type: "text", key: "text", label: "Text", multiline: true },
    {
      type: "list",
      key: "items",
      label: "Points",
      title: "text",
      fields: [{ type: "text", key: "text", label: "Point", multiline: true }],
      make: () => ({ text: "What it does for you." }),
      max: blockListLimits.FeaturePoints.items,
    },
  ],
});

// ---------------------------------------------------------------- Demos

export type DemoLibraryItem = {
  /** Its group's name, which the filter offers. */
  group?: string;
  /**
   * The group's catalogue key (teach), its name in the address, so a
   * shared link still works after the group's label is reworded.
   */
  groupKey?: string;
  name?: string;
  text?: string;
  demo?: string;
  /** The feature's page. */
  href?: string;
};

export type DemoLibraryProps = {
  /** The filter's first choice, every group. */
  allLabel?: string;
  items?: DemoLibraryItem[];
};

/** A name made into an address part: "Teach and community" is teach-and-community. */
const groupSlug = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

const groupName = (item: DemoLibraryItem) => item.group?.trim() || "Other";
/** An item's group in the address: its catalogue key, else its name's slug. */
const groupOf = (item: DemoLibraryItem) =>
  item.groupKey?.trim() || groupSlug(groupName(item));

/**
 * The chosen group, in the address for visitors (so a link opens the same
 * view) and in the block's own state in the editor.
 */
function useGroupFilter() {
  const editing = useEditing();
  const router = useRouter();
  const search = useRouterState({ select: (s) => s.location.searchStr });
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const [local, setLocal] = useState("");
  const fromAddress = new URLSearchParams(search).get("group") ?? "";
  const chosen = editing ? local : fromAddress;
  const choose = (slug: string) => {
    if (editing) return setLocal(slug);
    const params = new URLSearchParams(search);
    if (slug) params.set("group", slug);
    else params.delete("group");
    const query = params.toString();
    void router.navigate({
      href: `${pathname}${query ? `?${query}` : ""}`,
      replace: true,
      resetScroll: false,
      viewTransition: false,
    });
  };
  return { chosen, choose };
}

function DemoCard({
  item,
  index,
  editing,
}: {
  item: DemoLibraryItem;
  index: number;
  editing: boolean;
}) {
  return (
    <div className="dl-card" data-peek-tile>
      {item.demo && (
        <ClipPeek
          demo={item.demo}
          title={item.name ?? ""}
          editing={editing}
          sizes="(min-width: 992px) 400px, (min-width: 768px) 50vw, 100vw"
        />
      )}
      <div className="dl-card-body">
        <h3 className="t-h5 dl-card-name">
          {item.href ? (
            <SiteLink href={item.href} className="fb-name-link">
              <EText path={`items.${index}.name`} placeholder="Feature" />
            </SiteLink>
          ) : (
            <EText path={`items.${index}.name`} placeholder="Feature" />
          )}
        </h3>
        <EText
          path={`items.${index}.text`}
          as="p"
          multiline
          className="t-body dl-card-text"
        />
        {item.href && (
          <SiteLink
            href={item.href}
            className="fb-more dl-card-more"
            aria-label={`See the feature: ${item.name ?? ""}`}
          >
            See the feature
            <ArrowUpRight aria-hidden="true" size={16} className="fb-arrow" />
          </SiteLink>
        )}
      </div>
    </div>
  );
}

/**
 * Whether each item's clip is published, from the page's media manifest
 * (known on the server, so the list hydrates as it rendered): the library
 * only lists those.
 */
function usePublished(items: DemoLibraryItem[]) {
  const { entries } = useContext(MediaContext);
  return items.map((item) =>
    Boolean(item.demo && entries[demoClipId(item.demo)]?.video),
  );
}

/**
 * A clip library's clips by group (the demo library's and the Operator
 * Stack's): those listed (published, or all of them in the editor), their
 * groups, the chosen one and the groups it shows, how many clips that is,
 * and each group's clips.
 */
export function useClipGroups(items: DemoLibraryItem[]) {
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
  const membersOf = (slug: string) =>
    listed.filter(({ item }) => groupOf(item) === slug);
  return { listed, groups, active, shownGroups, count, membersOf, choose };
}

/** A clip library's list of clips, up to `max`. */
export const clipLibraryItems = (max: number): Field => ({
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
  max,
});

function DemoLibraryView({ allLabel, items = [] }: DemoLibraryProps) {
  const editing = useEditing();
  const { listed, groups, active, shownGroups, count, membersOf, choose } =
    useClipGroups(items);

  return (
    <Section className="mk-section bg-white dl">
      <div className="site-wrap">
        {listed.length === 0 ? (
          <p className="t-lg dl-empty">
            The clips are being recorded. Each feature's page shows its own as
            soon as it's ready.
          </p>
        ) : (
          <>
            {groups.length > 1 && (
              <fieldset className="dl-filter">
                <legend className="sr-only">Show the clips of</legend>
                {[{ name: allLabel || "All", slug: "" }, ...groups].map(
                  (group) => (
                    <button
                      key={group.slug || "all"}
                      type="button"
                      className="dl-chip"
                      aria-pressed={active === group.slug}
                      onClick={() => choose(group.slug)}
                    >
                      {group.name}
                    </button>
                  ),
                )}
              </fieldset>
            )}
            <p className="sr-only" aria-live="polite">
              {count === 1 ? "1 clip" : `${count} clips`}
            </p>
            {shownGroups.map((group) => {
              const members = membersOf(group.slug);
              return (
                <section
                  key={group.slug}
                  className="dl-group"
                  aria-labelledby={`dl-${group.slug}`}
                >
                  <div className="dl-group-head">
                    <h2 id={`dl-${group.slug}`} className="t-h4">
                      {group.name}
                    </h2>
                    <span className="t-body dl-group-count">
                      {members.length === 1
                        ? "1 clip"
                        : `${members.length} clips`}
                    </span>
                  </div>
                  <ul className="dl-grid">
                    {members.map(({ item, index }, turn) => (
                      <Reveal
                        as="li"
                        // Two cards can share a clip: the index keeps keys apart.
                        key={`${index}:${item.demo ?? ""}`}
                        kind="fade"
                        delay={0.05 * (turn % 3)}
                      >
                        <DemoCard item={item} index={index} editing={editing} />
                      </Reveal>
                    ))}
                  </ul>
                </section>
              );
            })}
          </>
        )}
      </div>
    </Section>
  );
}

export const DemoLibrary = defineBlock(DemoLibraryView, {
  label: "Demo library",
  fields: [
    { type: "text", key: "allLabel", label: "Every group's label" },
    clipLibraryItems(blockListLimits.DemoLibrary.items),
  ],
});
