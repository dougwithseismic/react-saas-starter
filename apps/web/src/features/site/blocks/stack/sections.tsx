/*
 * The Operator Stack's sections below the hero, each a block of its own:
 * the three photo paths and their counters, the features' marquee, card
 * groups (a group of features, the values, the solutions, the notes), the
 * film between the free lesson and the community, the plans, the agents
 * band with its terminal, the dark launch band (a feature's steps, too),
 * the screens, the questions and the photo band that closes a page.
 */
import { ArrowUpRight } from "lucide-react";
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
import { Block, defineBlock } from "../../kit/ui";
import {
  anchorField,
  type Card,
  Cards,
  cardFields,
  fill,
  Heading,
  headingFields,
  linkField,
  paymentProviderMarks,
  type Row,
  Rows,
  rowFields,
  StackMarkSvg,
  TagIcon,
} from "./shared";
// The dark band's steps without pictures, and the photo band (PRD 133).
import "./catalogue.css";

/* ---------- PathCards ---------- */

type Path = {
  image?: ImageValue;
  name?: string;
  title?: string;
  text?: string;
  primary?: LinkValue;
  secondary?: LinkValue;
};

export type PathCardsProps = {
  anchor?: string;
  title?: string;
  items?: Path[];
  stats?: { value?: string; label?: string }[];
};

function PathCardsView({ anchor, items = [], stats = [] }: PathCardsProps) {
  return (
    <Block className="os os-paths" id={anchor}>
      <div className="os-shell">
        <header className="os-paths-heading">
          <EText path="title" as="h2" multiline placeholder="Heading" />
        </header>
        <div className="os-paths-grid">
          {items.map((_, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: cards sit by position
            <article className="os-path" key={i}>
              <div className="os-path-media">
                <EImage path={`items.${i}.image`} style={fill} />
                <EText path={`items.${i}.name`} as="h3" />
              </div>
              <div className="os-path-copy">
                <div>
                  <EText path={`items.${i}.title`} as="h4" multiline />
                  <EText path={`items.${i}.text`} as="p" multiline />
                </div>
                <div className="os-buttons">
                  <ELink path={`items.${i}.primary`} variant="dark" />
                  <ELink path={`items.${i}.secondary`} variant="outline-dark" />
                </div>
              </div>
            </article>
          ))}
        </div>
        {stats.length > 0 && (
          <dl className="os-stats">
            {stats.map((_, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: counters sit by position
              <div key={i}>
                <EText path={`stats.${i}.label`} as="dt" />
                <EText path={`stats.${i}.value`} as="dd" />
              </div>
            ))}
          </dl>
        )}
      </div>
    </Block>
  );
}

export const PathCards = defineBlock(PathCardsView, {
  label: "Photo paths",
  fields: [
    anchorField,
    { type: "text", key: "title", label: "Heading", multiline: true },
    {
      type: "list",
      key: "items",
      label: "Paths",
      title: "name",
      fields: [
        { type: "image", key: "image", label: "Picture" },
        { type: "text", key: "name", label: "Name" },
        { type: "text", key: "title", label: "Heading", multiline: true },
        { type: "text", key: "text", label: "Text", multiline: true },
        linkField("primary", "Main button"),
        linkField("secondary", "Second button"),
      ],
      make: () => ({
        image: { src: "/site/home/path-build.webp", alt: "" },
        name: "New path",
        title: "",
        text: "",
      }),
      max: 3,
    },
    {
      type: "list",
      key: "stats",
      label: "Counters",
      title: "label",
      fields: [
        { type: "text", key: "value", label: "Number" },
        { type: "text", key: "label", label: "Label" },
      ],
      make: () => ({ value: "10", label: "New counter" }),
      max: 4,
    },
  ],
});

/* ---------- BadgeMarquee ---------- */

type Badge = { label?: string; href?: string; icon?: string };

export type BadgeMarqueeProps = {
  anchor?: string;
  eyebrow?: string;
  title?: string;
  text?: string;
  more?: LinkValue;
  badges?: Badge[];
};

function BadgeSet({ badges, hidden }: { badges: Badge[]; hidden?: boolean }) {
  return (
    <ul className="os-badges-set" aria-hidden={hidden || undefined}>
      {badges.map((badge, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: badges sit by position
        <li key={i}>
          <SiteLink
            className="os-tag"
            href={badge.href ?? ""}
            tabIndex={hidden ? -1 : undefined}
          >
            <TagIcon icon={badge.icon ?? "sparkles"} index={i} />
            {hidden ? badge.label : <EText path={`badges.${i}.label`} />}
          </SiteLink>
        </li>
      ))}
    </ul>
  );
}

function BadgeMarqueeView({ anchor, badges = [] }: BadgeMarqueeProps) {
  return (
    <Block className="os os-section os-section--intro" id={anchor}>
      <div className="os-shell">
        <Heading />
      </div>
      {badges.length > 0 && (
        <nav className="os-badges" aria-label="Features">
          <div className="os-badges-track">
            <BadgeSet badges={badges} />
            <BadgeSet badges={badges} hidden />
          </div>
        </nav>
      )}
    </Block>
  );
}

export const BadgeMarquee = defineBlock(BadgeMarqueeView, {
  label: "Badge marquee",
  fields: [
    anchorField,
    ...headingFields,
    {
      type: "list",
      key: "badges",
      label: "Badges",
      title: "label",
      fields: [
        { type: "text", key: "label", label: "Label" },
        { type: "href", key: "href", label: "Link" },
        { type: "icon", key: "icon", label: "Icon" },
      ],
      make: () => ({
        label: "New feature",
        href: "/features",
        icon: "sparkles",
      }),
      max: 40,
    },
  ],
});

/* ---------- CardGroup ---------- */

export type CardGroupProps = {
  anchor?: string;
  eyebrow?: string;
  title?: string;
  text?: string;
  more?: LinkValue;
  cards?: Card[];
  /** "2", "3" or "4" a row; by default three for three cards, else two. */
  across?: string;
  rows?: Row[];
  rowsAcross?: string;
  subTitle?: string;
  subMore?: LinkValue;
  subCards?: Card[];
  /** Less room above, under a section that ends in cards. */
  tight?: boolean;
};

const acrossOf = (value: string | undefined, count: number): 2 | 3 | 4 =>
  value === "2" || value === "3" || value === "4"
    ? (Number(value) as 2 | 3 | 4)
    : count === 3
      ? 3
      : count >= 4 && count % 4 === 0
        ? 4
        : count % 3 === 0
          ? 3
          : 2;

function CardGroupView({
  anchor,
  cards = [],
  across,
  rows = [],
  rowsAcross,
  subCards = [],
  tight = false,
}: CardGroupProps) {
  const [subTitle] = useBlockProp<string>("subTitle");
  return (
    <Block
      className={tight ? "os os-section os-section--tight" : "os os-section"}
      id={anchor}
    >
      <div className="os-shell">
        <Heading />
        <Cards
          path="cards"
          cards={cards}
          across={acrossOf(across, cards.length)}
        />
        {rows.length > 0 && (
          <div className={cards.length ? "os-rest" : undefined}>
            <Rows path="rows" rows={rows} across={rowsAcross === "4" ? 4 : 3} />
          </div>
        )}
        {subCards.length > 0 && (
          <>
            <div className="os-subhead">
              {subTitle !== undefined && <EText path="subTitle" as="h3" />}
              <ELink path="subMore" variant="outline-dark" />
            </div>
            <Cards path="subCards" cards={subCards} across={4} />
          </>
        )}
      </div>
    </Block>
  );
}

const acrossOptions: [string, string][] = [
  ["", "Fit the cards"],
  ["2", "Two"],
  ["3", "Three"],
  ["4", "Four"],
];

export const CardGroup = defineBlock(CardGroupView, {
  label: "Card group",
  fields: [
    anchorField,
    ...headingFields,
    cardFields("cards", "Cards"),
    {
      type: "choice",
      key: "across",
      label: "Cards a row",
      options: acrossOptions,
    },
    rowFields("rows", "Entries"),
    {
      type: "choice",
      key: "rowsAcross",
      label: "Entries a row",
      options: [
        ["3", "Three"],
        ["4", "Four"],
      ],
    },
    { type: "text", key: "subTitle", label: "Second heading" },
    linkField("subMore", "Second link"),
    cardFields("subCards", "Second cards", 8),
    {
      type: "toggle",
      key: "tight",
      label: "Less room above",
      labels: ["On", "Off"],
    },
  ],
});

/* ---------- FilmSplit ---------- */

export type FilmSplitProps = {
  anchor?: string;
  badge?: string;
  title?: string;
  text?: string;
  cta?: LinkValue;
  image?: ImageValue;
  afterBadge?: string;
  afterTitle?: string;
  afterText?: string;
  afterPrimary?: LinkValue;
  afterSecondary?: LinkValue;
};

function FilmSplitView({ anchor }: FilmSplitProps) {
  const [cta] = useBlockProp<LinkValue>("cta");
  const [afterTitle] = useBlockProp<string>("afterTitle");
  return (
    <Block className="os os-section" id={anchor}>
      <div className="os-shell">
        <div className="os-film-copy">
          <EText path="badge" as="p" className="os-badge" />
          <EText path="title" as="h2" multiline />
          <EText path="text" as="p" multiline className="os-body-md" />
          <ELink path="cta" variant="dark" />
        </div>
        <div className="os-film">
          <EImage path="image" style={fill} />
          <SiteLink
            className="os-film-play"
            href={cta?.href ?? ""}
            aria-label={cta?.label}
          >
            <span className="os-film-play-icon" aria-hidden="true">
              <svg
                aria-hidden="true"
                width="26"
                height="26"
                viewBox="0 0 20 20"
                fill="none"
              >
                <path d="M7 5.5v9l7.5-4.5L7 5.5z" fill="currentColor" />
              </svg>
            </span>
          </SiteLink>
        </div>
        {afterTitle !== undefined && (
          <div className="os-film-copy os-film-copy--after">
            <EText path="afterBadge" as="p" className="os-badge" />
            <EText path="afterTitle" as="h2" multiline />
            <EText path="afterText" as="p" multiline className="os-body-md" />
            <div className="os-buttons">
              <ELink path="afterPrimary" variant="dark" />
              <ELink path="afterSecondary" variant="outline-dark" />
            </div>
          </div>
        )}
      </div>
    </Block>
  );
}

export const FilmSplit = defineBlock(FilmSplitView, {
  label: "Film",
  fields: [
    anchorField,
    { type: "text", key: "badge", label: "Badge" },
    { type: "text", key: "title", label: "Heading", multiline: true },
    { type: "text", key: "text", label: "Text", multiline: true },
    linkField("cta", "Button (and the film's link)"),
    { type: "image", key: "image", label: "Film picture" },
    { type: "text", key: "afterBadge", label: "Badge under it" },
    {
      type: "text",
      key: "afterTitle",
      label: "Heading under it",
      multiline: true,
    },
    { type: "text", key: "afterText", label: "Text under it", multiline: true },
    linkField("afterPrimary", "Main button under it"),
    linkField("afterSecondary", "Second button under it"),
  ],
});

/* ---------- PlanRates ---------- */

export type PlanRatesProps = {
  anchor?: string;
  eyebrow?: string;
  title?: string;
  text?: string;
  primary?: LinkValue;
  secondary?: LinkValue;
  rows?: { name?: string; text?: string; price?: string; note?: string }[];
  note?: string;
  /** Show the Stripe, Paddle, Lemon Squeezy & Whop logo strip (default true). */
  showProviders?: boolean;
};

function PlanRatesView({
  anchor,
  rows = [],
  showProviders = true,
}: PlanRatesProps) {
  return (
    <Block className="os os-section os-section--tight" id={anchor}>
      <div className="os-shell os-plans">
        <div className="os-plans-copy">
          <EText path="eyebrow" as="p" className="os-eyebrow" />
          <EText path="title" as="h2" multiline />
          <EText path="text" as="p" multiline className="os-body-md" />
          <div className="os-buttons">
            <ELink path="primary" variant="dark" />
            <ELink path="secondary" variant="outline-dark" />
          </div>
          {showProviders && (
            <div className="os-payment-providers">
              <p className="os-eyebrow">
                Payments &amp; Merchant of Record ready
              </p>
              <ul aria-label="Supported payment providers">
                {paymentProviderMarks.map((provider) => (
                  <li key={provider.title}>
                    <SiteLink href="/docs/payment-providers">
                      <StackMarkSvg
                        mark={provider}
                        color={provider.brandColor}
                      />
                      <span>{provider.title}</span>
                    </SiteLink>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
        <div className="os-rates">
          <ul>
            {rows.map((_, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: plans sit by position
              <li key={i}>
                <div>
                  <EText path={`rows.${i}.name`} as="h3" />
                  <EText path={`rows.${i}.text`} as="p" multiline />
                </div>
                <div className="os-rate">
                  <EText path={`rows.${i}.price`} />
                  <EText path={`rows.${i}.note`} />
                </div>
              </li>
            ))}
          </ul>
          <EText path="note" as="p" multiline className="os-rates-note" />
        </div>
      </div>
    </Block>
  );
}

export const PlanRates = defineBlock(PlanRatesView, {
  label: "Plan rates",
  fields: [
    anchorField,
    { type: "text", key: "eyebrow", label: "Label" },
    { type: "text", key: "title", label: "Heading", multiline: true },
    { type: "text", key: "text", label: "Text", multiline: true },
    linkField("primary", "Main button"),
    linkField("secondary", "Second button"),
    {
      type: "list",
      key: "rows",
      label: "Plans",
      title: "name",
      fields: [
        { type: "text", key: "name", label: "Name" },
        { type: "text", key: "text", label: "Text", multiline: true },
        { type: "text", key: "price", label: "Price" },
        { type: "text", key: "note", label: "Under the price" },
      ],
      make: () => ({ name: "New plan", text: "", price: "", note: "" }),
      max: 6,
    },
    { type: "text", key: "note", label: "Note", multiline: true },
  ],
});

/* ---------- AgentBand ---------- */

export type AgentBandProps = {
  anchor?: string;
  eyebrow?: string;
  title?: string;
  text?: string;
  points?: { text?: string }[];
  primary?: LinkValue;
  secondary?: LinkValue;
  codeLabel?: string;
};

function AgentBandView({ anchor, points = [] }: AgentBandProps) {
  return (
    <Block className="os os-band" id={anchor}>
      <div className="os-shell os-band-inner">
        <div className="os-band-copy">
          <div>
            <EText path="eyebrow" as="p" className="os-eyebrow" />
            <EText path="title" as="h2" multiline />
            <EText path="text" as="p" multiline className="os-body-md" />
          </div>
          {points.length > 0 && (
            <ul>
              {points.map((_, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: points sit by position
                <EText key={i} path={`points.${i}.text`} as="li" multiline />
              ))}
            </ul>
          )}
          <div className="os-buttons">
            <ELink path="primary" variant="dark" />
            <ELink path="secondary" variant="outline-dark" />
          </div>
        </div>
        <div className="os-code">
          <EText path="codeLabel" className="os-code-bar" as="div" />
          <pre>
            <code>
              <span className="k">claude</span> mcp add{" "}
              <span className="p">--transport</span> http my-app \{"\n"}
              {"  "}
              <span className="s">
                https://{"<your domain>"}
                <span className="caret">/api/mcp</span>
              </span>{" "}
              \{"\n"}
              {"  "}
              <span className="p">--header</span>{" "}
              <span className="s">"Authorization: Bearer sst_…"</span>
              {"\n\n"}
              <span className="k">pnpm</span> install{"\n"}
              <span className="k">pnpm</span> dev{"\n"}
              <span className="k">pnpm</span> verify
            </code>
          </pre>
        </div>
      </div>
    </Block>
  );
}

export const AgentBand = defineBlock(AgentBandView, {
  label: "Agents band",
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
      fields: [{ type: "text", key: "text", label: "Text", multiline: true }],
      make: () => ({ text: "New point" }),
      max: 6,
    },
    linkField("primary", "Main button"),
    linkField("secondary", "Second button"),
    { type: "text", key: "codeLabel", label: "Terminal label" },
  ],
});

/* ---------- LaunchBand ---------- */

export type LaunchBandProps = {
  anchor?: string;
  eyebrow?: string;
  title?: string;
  text?: string;
  primary?: LinkValue;
  secondary?: LinkValue;
  /** A small line under the buttons (a feature's page: the demo account). */
  note?: string;
  stepLabel?: string;
  steps?: { name?: string; text?: string }[];
  /** Links under the steps, like a feature's docs (PRD 133). */
  docsTitle?: string;
  docs?: LinkValue[];
  tiles?: { image?: ImageValue }[];
  wide?: ImageValue;
};

function Steps({
  stepLabel,
  steps,
}: {
  stepLabel: string;
  steps: LaunchBandProps["steps"] & {};
}) {
  return (
    <ol className="os-steps">
      {steps.map((_, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: steps sit by position
        <li key={i}>
          <span className="os-eyebrow">
            {stepLabel} {i + 1}
          </span>
          <div>
            <EText path={`steps.${i}.name`} as="h3" />
            <EText path={`steps.${i}.text`} as="p" multiline />
          </div>
        </li>
      ))}
    </ol>
  );
}

/** The links under the steps, each on its own line with an arrow. */
function DocLinks({ docs }: { docs: LinkValue[] }) {
  const [docsTitle] = useBlockProp<string>("docsTitle");
  if (!docs.length) return null;
  return (
    <div className="os-dark-docs">
      {docsTitle !== undefined && (
        <EText path="docsTitle" as="p" className="os-eyebrow" />
      )}
      <ul>
        {docs.map((doc, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: links sit by position
          <li key={i}>
            <SiteLink href={doc.href ?? ""}>
              <EText path={`docs.${i}.label`} placeholder="Link" />
              <ArrowUpRight aria-hidden="true" size={18} />
            </SiteLink>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * The dark band of steps. With pictures (the home page's launch) the
 * steps go under the heading and the screens on the right; without, the
 * steps take the right (a feature's "How it works", PRD 133).
 */
function LaunchBandView({
  anchor,
  primary,
  secondary,
  stepLabel = "Step",
  steps = [],
  docs = [],
  tiles = [],
  wide,
}: LaunchBandProps) {
  const editing = useEditing();
  const pictured = tiles.length > 0 || Boolean(wide?.src);
  // A feature with nothing to open has no buttons: no empty row for them.
  const buttons = editing || Boolean(primary?.label || secondary?.label);
  const list = (
    <>
      <Steps stepLabel={stepLabel} steps={steps} />
      <DocLinks docs={docs} />
    </>
  );
  return (
    <Block
      className={pictured ? "os os-dark" : "os os-dark os-dark--steps"}
      id={anchor}
    >
      <div className="os-shell os-dark-inner">
        <div className="os-dark-copy">
          <div className="os-dark-heading">
            <EText path="eyebrow" as="p" className="os-eyebrow" />
            <EText path="title" as="h2" multiline />
            <EText path="text" as="p" multiline className="os-body-md" />
            {buttons && (
              <div className="os-buttons">
                <ELink path="primary" variant="light" />
                <ELink path="secondary" variant="outline-light" />
              </div>
            )}
            <EText path="note" as="p" multiline className="os-dark-note" />
          </div>
          {pictured && list}
        </div>
        {pictured ? (
          <div className="os-dark-media">
            <div className="os-dark-media-row">
              {tiles.slice(0, 2).map((_, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: tiles sit by position
                <div className="os-dark-tile" key={i}>
                  <EImage path={`tiles.${i}.image`} style={fill} />
                </div>
              ))}
            </div>
            <div className="os-dark-wide">
              <EImage path="wide" style={fill} />
            </div>
          </div>
        ) : (
          <div className="os-dark-side">{list}</div>
        )}
      </div>
    </Block>
  );
}

export const LaunchBand = defineBlock(LaunchBandView, {
  label: "Launch band",
  fields: [
    anchorField,
    { type: "text", key: "eyebrow", label: "Label" },
    { type: "text", key: "title", label: "Heading", multiline: true },
    { type: "text", key: "text", label: "Text", multiline: true },
    linkField("primary", "Main button"),
    linkField("secondary", "Second button"),
    { type: "text", key: "note", label: "Under the buttons", multiline: true },
    { type: "text", key: "stepLabel", label: "Step label" },
    {
      type: "list",
      key: "steps",
      label: "Steps",
      title: "name",
      fields: [
        { type: "text", key: "name", label: "Name" },
        { type: "text", key: "text", label: "Text", multiline: true },
      ],
      make: () => ({ name: "New step", text: "" }),
      max: 6,
    },
    { type: "text", key: "docsTitle", label: "Over the links" },
    {
      type: "list",
      key: "docs",
      label: "Links under the steps",
      title: "label",
      fields: [
        { type: "text", key: "label", label: "Label" },
        { type: "href", key: "href", label: "Link" },
      ],
      make: () => ({ label: "Read the docs", href: "/docs" }),
      max: 4,
    },
    // With no pictures the steps take the right of the band.
    {
      type: "list",
      key: "tiles",
      label: "Square pictures",
      title: "image.alt",
      fields: [{ type: "image", key: "image", label: "Picture" }],
      make: () => ({ image: { src: "/site/home-admin.webp", alt: "" } }),
      max: 2,
    },
    { type: "image", key: "wide", label: "Wide picture", optional: true },
  ],
});

/* ---------- PhotoBand ---------- */

export type PhotoBandProps = {
  anchor?: string;
  image?: ImageValue;
  eyebrow?: string;
  title?: string;
  text?: string;
  primary?: LinkValue;
  secondary?: LinkValue;
};

/**
 * The call that closes a page (PRD 133): a landscape photograph with the
 * heading, a line and the buttons in white at its foot, as the photo hero
 * opens one.
 */
function PhotoBandView({ anchor }: PhotoBandProps) {
  return (
    <Block className="os os-section os-photoband" id={anchor}>
      <div className="os-shell">
        <div className="os-photoband-frame">
          <EImage path="image" style={fill} />
          <div className="os-photoband-shade" aria-hidden="true" />
          <div className="os-photoband-copy">
            <EText path="eyebrow" as="p" className="os-eyebrow" />
            <EText path="title" as="h2" multiline placeholder="Heading" />
            <EText path="text" as="p" multiline className="os-body-md" />
            <div className="os-buttons">
              <ELink path="primary" variant="accent" />
              <ELink path="secondary" variant="outline-light" />
            </div>
          </div>
        </div>
      </div>
    </Block>
  );
}

export const PhotoBand = defineBlock(PhotoBandView, {
  label: "Photo band",
  fields: [
    anchorField,
    { type: "image", key: "image", label: "Picture" },
    { type: "text", key: "eyebrow", label: "Label" },
    { type: "text", key: "title", label: "Heading", multiline: true },
    { type: "text", key: "text", label: "Text", multiline: true },
    linkField("primary", "Main button"),
    linkField("secondary", "Second button"),
  ],
});

/* ---------- ScreenMosaic ---------- */

type Tile = {
  image?: ImageValue;
  /** Width over height, as "360 / 317". */
  aspect?: string;
  /** Its column on a wide screen, 1 to 4. */
  column?: string;
  /** Its column on a phone, 1 or 2; none leaves it out there. */
  phone?: string;
  phoneAspect?: string;
};

export type ScreenMosaicProps = {
  anchor?: string;
  title?: string;
  text?: string;
  primary?: LinkValue;
  secondary?: LinkValue;
  tiles?: Tile[];
};

const aspectStyle = (value: string | undefined) =>
  ({ "--os-aspect": value || "360 / 360" }) as CSSProperties;

function MosaicCols({
  tiles,
  size,
}: {
  tiles: { tile: Tile; index: number }[];
  size: "desktop" | "phone";
}) {
  const count = size === "desktop" ? 4 : 2;
  const columns = Array.from({ length: count }, (_, column) =>
    tiles.filter(({ tile }) =>
      size === "desktop"
        ? Number(tile.column ?? 1) === column + 1
        : Number(tile.phone ?? 0) === column + 1,
    ),
  );
  return (
    <div className={`os-mosaic-cols os-mosaic-cols--${size}`}>
      {columns.map((column, c) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: columns sit by position
        <div className="os-mosaic-col" key={c}>
          {column.map(({ tile, index }) => (
            <span
              className="os-mosaic-item"
              style={aspectStyle(
                size === "phone"
                  ? (tile.phoneAspect ?? tile.aspect)
                  : tile.aspect,
              )}
              key={index}
            >
              <EImage path={`tiles.${index}.image`} style={fill} />
            </span>
          ))}
        </div>
      ))}
    </div>
  );
}

function ScreenMosaicView({ anchor, tiles = [] }: ScreenMosaicProps) {
  const indexed = tiles.map((tile, index) => ({ tile, index }));
  return (
    <Block className="os os-section" id={anchor}>
      <div className="os-shell">
        <div className="os-mosaic-heading">
          <EText path="title" as="h2" multiline />
          <EText path="text" as="p" multiline className="os-body-md" />
        </div>
        <div className="os-mosaic">
          <MosaicCols tiles={indexed} size="desktop" />
          <MosaicCols tiles={indexed} size="phone" />
          <div className="os-mosaic-fade">
            <div className="os-buttons">
              <ELink path="primary" variant="dark" />
              <ELink path="secondary" variant="light" />
            </div>
          </div>
        </div>
      </div>
    </Block>
  );
}

const columnOptions = (count: number, none?: string): [string, string][] => [
  ...(none ? ([["", none]] as [string, string][]) : []),
  ...Array.from(
    { length: count },
    (_, i) => [String(i + 1), `Column ${i + 1}`] as [string, string],
  ),
];

export const ScreenMosaic = defineBlock(ScreenMosaicView, {
  label: "Screen mosaic",
  fields: [
    anchorField,
    { type: "text", key: "title", label: "Heading", multiline: true },
    { type: "text", key: "text", label: "Text", multiline: true },
    linkField("primary", "Main button"),
    linkField("secondary", "Second button"),
    {
      type: "list",
      key: "tiles",
      label: "Screens",
      title: "image.alt",
      fields: [
        { type: "image", key: "image", label: "Picture" },
        { type: "text", key: "aspect", label: "Shape (width / height)" },
        {
          type: "choice",
          key: "column",
          label: "Column",
          options: columnOptions(4),
        },
        {
          type: "choice",
          key: "phone",
          label: "On a phone",
          options: columnOptions(2, "Left out"),
        },
        { type: "text", key: "phoneAspect", label: "Shape on a phone" },
      ],
      make: () => ({
        image: { src: "/site/home-admin.webp", alt: "" },
        aspect: "360 / 317",
        column: "1",
      }),
      max: 16,
    },
  ],
});

/* ---------- QuestionStack ---------- */

export type QuestionStackProps = {
  anchor?: string;
  title?: string;
  titleEnd?: string;
  items?: { question?: string; answer?: string; source?: LinkValue }[];
};

function QuestionStackView({ anchor, items = [] }: QuestionStackProps) {
  return (
    <Block className="os os-faq" id={anchor}>
      <div className="os-faq-inner">
        <h2>
          <EText path="title" />{" "}
          <EText path="titleEnd" className="os-faq-break" />
        </h2>
        <div className="os-faq-list">
          {items.map((item, i) => (
            <details
              className="os-faq-item"
              // biome-ignore lint/suspicious/noArrayIndexKey: questions sit by position
              key={i}
              open={i === 0}
            >
              <summary>
                <EText path={`items.${i}.question`} />
                <span className="os-faq-icon" aria-hidden="true" />
              </summary>
              <div className="os-faq-answer">
                <p>
                  <EText path={`items.${i}.answer`} multiline />
                  {item.source?.label ? (
                    <>
                      {" "}
                      <ELink path={`items.${i}.source`} />.
                    </>
                  ) : null}
                </p>
              </div>
            </details>
          ))}
        </div>
      </div>
    </Block>
  );
}

export const QuestionStack = defineBlock(QuestionStackView, {
  label: "Questions",
  fields: [
    anchorField,
    { type: "text", key: "title", label: "Heading" },
    { type: "text", key: "titleEnd", label: "Heading's second line" },
    {
      type: "list",
      key: "items",
      label: "Questions",
      title: "question",
      fields: [
        { type: "text", key: "question", label: "Question" },
        { type: "text", key: "answer", label: "Answer", multiline: true },
        linkField("source", "Where it's from"),
      ],
      make: () => ({ question: "New question", answer: "" }),
      max: 16,
    },
  ],
});
