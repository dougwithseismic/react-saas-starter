/*
 * TeamList (the reference's "Team") and CaseCards ("Case Studies").
 * TeamList: a label beside a filling heading, then a tall image beside ruled
 * rows (name, a line of detail and an arrow link); the row under the pointer
 * is solid with a heavy rule, the rest fade to 40%. CaseCards: the
 * reference's case-studies grid, two columns of grey cards (an image over a
 * Tanker name and an excerpt; the whole card a link) under a centred heading,
 * with optional buttons below. One column below 992.
 */
import { SectionHead } from "../../kit/brand";
import {
  EImage,
  ELink,
  EText,
  Reveal,
  SiteLink,
  useBlockProp,
  useEditing,
  useInViewRef,
} from "../../kit/editable";
import { Block, defineBlock } from "../../kit/ui";
import { StampTitle, textField, titleField } from "./shared";

type Link = { label?: string; href?: string };
type Image = { src?: string; alt?: string };

/* ------------------------------------------------------------------ */

export type TeamRow = {
  name?: string;
  text?: string;
  value?: string;
  caption?: string;
  image?: Image;
  link?: Link;
};
export type TeamListProps = {
  title?: string;
  explore?: Link;
  rows?: TeamRow[];
};

/**
 * A meet card: the image uncovers upwards from under a card-coloured sheet
 * as it settles from 1.2, then the details rise in (the reference's
 * "Influencers Animation"); the image zooms to 1.1 under the pointer.
 */
function MeetCard({ i, href }: { i: number; href: string }) {
  const editing = useEditing();
  const ref = useInViewRef<HTMLDivElement>(!editing);
  return (
    <div ref={ref} className="home-meet-card">
      <SiteLink
        href={href}
        className="home-meet-media"
        tabIndex={-1}
        aria-hidden="true"
      >
        <span className="home-meet-zoom">
          <EImage path={`rows.${i}.image`} className="home-meet-img" />
        </span>
        <span className="home-meet-overlay" />
      </SiteLink>
      <div className="home-meet-details">
        <div className="home-meet-info">
          <SiteLink href={href} className="home-meet-name t-h5">
            <EText path={`rows.${i}.name`} placeholder="Name" />
          </SiteLink>
          <EText
            path={`rows.${i}.text`}
            as="p"
            className="home-meet-sub t-lg"
          />
        </div>
        <div className="home-meet-info home-meet-end">
          <EText
            path={`rows.${i}.value`}
            as="p"
            className="home-meet-value t-h5"
          />
          <EText
            path={`rows.${i}.caption`}
            as="p"
            className="home-meet-sub t-lg"
          />
        </div>
      </div>
    </div>
  );
}

function TeamListView({ rows = [] }: TeamListProps) {
  return (
    <Block className="home-meet">
      <div className="site-wrap">
        <StampTitle />
        <div className="home-meet-grid">
          {rows.map((row, i) => (
            <MeetCard
              // biome-ignore lint/suspicious/noArrayIndexKey: rows have no ids
              key={i}
              i={i}
              href={row.link?.href ?? ""}
            />
          ))}
        </div>
      </div>
    </Block>
  );
}

export const TeamList = defineBlock(TeamListView, {
  label: "Team list",
  fields: [
    titleField,
    { type: "link", key: "explore", label: "Explore stamp" },
    {
      type: "list",
      key: "rows",
      label: "Cards",
      title: "name",
      fields: [
        { type: "text", key: "name", label: "Name" },
        { type: "text", key: "text", label: "Detail" },
        { type: "text", key: "value", label: "Figure" },
        { type: "text", key: "caption", label: "Under the figure" },
        { type: "image", key: "image", label: "Image" },
        { type: "link", key: "link", label: "Link" },
      ],
      make: () => ({
        name: "New card",
        text: "A line of detail",
        value: "new",
        caption: "Folder",
        image: { src: "/site/home-admin.webp", alt: "" },
        link: { label: "New card", href: "/features" },
      }),
      max: 12,
    },
  ],
});

/* ------------------------------------------------------------------ */

export type CaseCard = {
  /** The earlier design's tag over the image, no longer drawn. */
  tag?: string;
  image?: Image;
  title?: string;
  text?: string;
  /** Where the card leads; the whole card is the link. */
  link?: Link;
};
export type CaseCardsProps = {
  /** "light": white with grey cards (the reference); "dark": near-black. */
  tone?: string;
  /** The earlier design's label, no longer drawn. */
  kicker?: string;
  title?: string;
  cards?: CaseCard[];
  text?: string;
  primary?: Link;
  secondary?: Link;
};

/**
 * One card: the image, wrapped on 8px corners, and the name and excerpt on
 * grey. As it scrolls into view a grey band lifts off the image (1s outQuad)
 * while the image settles from 1.2 and the text rises 20px and fades in
 * (0.2s later); on hover the image grows to 1.1 (0.5s).
 */
function CaseCardView({ i, card }: { i: number; card: CaseCard }) {
  const editing = useEditing();
  const ref = useInViewRef<HTMLElement>(!editing);
  const body = (
    <>
      <span className="home-case-wrap">
        <EImage path={`cards.${i}.image`} className="home-case-img" />
        <span aria-hidden="true" className="home-case-overlay" />
      </span>
      <span className="home-case-text">
        <EText
          path={`cards.${i}.title`}
          as="h3"
          className="home-case-name t-h4"
        />
        <EText
          path={`cards.${i}.text`}
          as="p"
          multiline
          className="home-case-except t-body"
        />
      </span>
    </>
  );
  return editing || !card.link?.href ? (
    <div ref={ref} className="home-case-card" data-case="">
      {body}
    </div>
  ) : (
    <SiteLink
      ref={ref}
      href={card.link.href}
      className="home-case-card"
      data-case=""
    >
      {body}
    </SiteLink>
  );
}

function CaseCardsView({ tone = "light", cards = [] }: CaseCardsProps) {
  const editing = useEditing();
  const dark = tone === "dark";
  const [primary] = useBlockProp<Link>("primary");
  const [secondary] = useBlockProp<Link>("secondary");
  const actions = editing || primary?.label || secondary?.label;
  return (
    <Block className={dark ? "home-case home-case-dark" : "home-case"}>
      <div className="site-wrap">
        <SectionHead dark={dark} />
        <div className="home-case-list">
          {cards.map((card, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: cards have no ids
            <CaseCardView key={i} i={i} card={card} />
          ))}
        </div>
        {actions && (
          <Reveal className="home-case-actions">
            <ELink
              path="primary"
              variant={dark ? "light" : "dark"}
              className="home-case-btn"
            />
            <ELink
              path="secondary"
              variant={dark ? "outline-light" : "outline-dark"}
              className="home-case-btn"
            />
          </Reveal>
        )}
      </div>
    </Block>
  );
}

export const CaseCards = defineBlock(CaseCardsView, {
  label: "Case cards",
  fields: [
    {
      type: "choice",
      key: "tone",
      label: "Colour",
      options: [
        ["light", "White with grey cards"],
        ["dark", "Near-black"],
      ],
    },
    titleField,
    textField("text", "Line under the heading"),
    {
      type: "list",
      key: "cards",
      label: "Cards",
      title: "title",
      fields: [
        { type: "image", key: "image", label: "Image" },
        { type: "text", key: "title", label: "Title" },
        textField(),
        { type: "link", key: "link", label: "Link" },
      ],
      make: () => ({
        image: { src: "/site/case-a.webp", alt: "" },
        title: "New card",
        text: "What it covers.",
        link: { label: "Read more", href: "/guides" },
      }),
      max: 6,
    },
    { type: "link", key: "primary", label: "Main button" },
    { type: "link", key: "secondary", label: "Second button" },
  ],
});
