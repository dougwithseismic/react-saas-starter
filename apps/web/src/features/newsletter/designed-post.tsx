/*
 * A newsletter post designed on the canvas (PRD 146, part C), on its page
 * at /newsletter/<slug>: the design the email draws, in the site's own
 * styles. The blocks come in the order the email reads them
 * (`emailTreeView`), each drawn with the site's classes and tokens, not the
 * email's inline styles: a section on the background is the site's grey
 * panel, one on the accent its yellow; a heading is one size under the
 * page's title (the post's title stays the page's only h1); words are inline
 * Markdown with the site's links; a button is the site's pill; a row of
 * columns stacks on a phone. A card shows what the server looked up (one
 * that's gone is left out), and the social block the email brand's links.
 * What only an email has (its footer, an account email's message) isn't
 * drawn.
 */
import {
  type EmailAlign,
  type EmailBlockView,
  type EmailCardData,
  type EmailLeafView,
  type EmailTree,
  emailButtonHref,
  emailCardKey,
  emailImageSrc,
  emailTreeView,
} from "@repo/contracts";
import { type ReactNode, useMemo } from "react";
import { SiteLink } from "../site/kit/editable";
import { type InlineLink, InlineMarkdown } from "../site/kit/inline-text";
import { useMediaImage } from "../site/kit/media";

export type DesignedPostProps = {
  design: EmailTree;
  /** What each card shows, by its key; one that isn't here is left out. */
  cards?: Record<string, EmailCardData>;
  /** The email brand's social links, for the social block. */
  socials?: readonly { label: string; url: string }[];
};

type Kit = {
  cards: Record<string, EmailCardData>;
  socials: readonly { label: string; url: string }[];
  /** A section on the accent: its buttons turn round. */
  accent: boolean;
  /** In a row of columns: a card's picture goes across its top. */
  narrow: boolean;
};

const link: InlineLink = ({ href, children }) => (
  <SiteLink href={href}>{children}</SiteLink>
);

/** The page's title is its h1, so a design's headings sit one level under. */
const headings = {
  h1: { tag: "h2", type: "t-h2" },
  h2: { tag: "h3", type: "t-h3" },
  h3: { tag: "h4", type: "t-h4" },
} as const;

function DesignedImage({
  src,
  alt,
  href,
  size,
  align,
}: {
  src: string;
  alt: string;
  href: string | null;
  size: string;
  align: EmailAlign;
}) {
  const attributes = useMediaImage(src, alt, {
    sizes: "(max-width: 810px) 100vw, 760px",
  });
  const image = <img {...attributes} alt={alt} />;
  return (
    <figure className="nl-design-image" data-size={size} data-align={align}>
      {href ? <SiteLink href={href}>{image}</SiteLink> : image}
    </figure>
  );
}

function CardImage({ src, alt }: { src: string; alt: string }) {
  const attributes = useMediaImage(src, alt, {
    sizes: "(max-width: 810px) 100vw, 320px",
  });
  return (
    <div className="nl-design-card-image">
      <img {...attributes} alt={alt} />
    </div>
  );
}

/** A post or a product, as a card whose title links to it. */
function DesignedCard({
  data,
  narrow,
}: {
  data: EmailCardData;
  narrow: boolean;
}) {
  return (
    <article
      className="nl-design-card"
      data-narrow={narrow || undefined}
      data-image={data.image ? "" : undefined}
    >
      {data.image && <CardImage src={data.image.src} alt={data.image.alt} />}
      <div className="nl-design-card-text">
        <p className="t-h5 nl-design-card-title">
          <SiteLink href={data.path} className="nl-design-card-link">
            {data.title}
          </SiteLink>
        </p>
        {data.detail && (
          <p className="t-sm nl-design-card-detail">{data.detail}</p>
        )}
        <p className="t-sm nl-design-card-action" aria-hidden="true">
          {data.action} &rarr;
        </p>
      </div>
    </article>
  );
}

/** One block, or nothing when it has nothing to show. */
function leaf(block: EmailLeafView, kit: Kit): ReactNode {
  switch (block.name) {
    case "EmailHeading": {
      const text = block.props.text.trim();
      if (!text) return null;
      const { tag: Tag, type } = headings[block.props.level];
      return (
        <Tag
          key={block.id}
          className={`${type} nl-design-heading`}
          data-align={block.props.align}
        >
          {text}
        </Tag>
      );
    }
    case "EmailText": {
      if (!block.props.text.trim()) return null;
      const words = <InlineMarkdown text={block.props.text} link={link} />;
      return block.props.style === "quote" ? (
        <blockquote
          key={block.id}
          className="nl-design-quote"
          data-align={block.props.align}
        >
          {words}
        </blockquote>
      ) : (
        <p
          key={block.id}
          className="nl-design-text"
          data-style={block.props.style}
          data-align={block.props.align}
        >
          {words}
        </p>
      );
    }
    case "EmailImage": {
      const src = emailImageSrc(block.props.src);
      if (!src) return null;
      return (
        <DesignedImage
          key={block.id}
          src={src}
          alt={block.props.alt}
          href={emailButtonHref(block.props.href)}
          size={block.props.size}
          align={block.props.align}
        />
      );
    }
    case "EmailButton": {
      const label = block.props.label.trim();
      const href = emailButtonHref(block.props.href);
      if (!label || !href) return null;
      return (
        <div
          key={block.id}
          className="nl-design-action"
          data-align={block.props.align}
          data-width={block.props.width}
        >
          <SiteLink
            href={href}
            className="site-btn"
            data-variant={kit.accent ? "dark" : "accent"}
          >
            <span className="site-roll">
              <span className="site-roll-inner">
                <span>{label}</span>
                <span aria-hidden="true">{label}</span>
              </span>
            </span>
          </SiteLink>
        </div>
      );
    }
    case "EmailDivider":
      return <hr key={block.id} className="nl-design-divider" />;
    case "EmailPaywallBreak":
      return null;
    case "EmailSpacer":
      return (
        <div
          key={block.id}
          className="nl-design-spacer"
          data-size={block.props.size}
          aria-hidden="true"
        />
      );
    case "EmailSocial":
      if (!kit.socials.length) return null;
      return (
        <ul
          key={block.id}
          className="nl-design-social"
          data-align={block.props.align}
          aria-label="Follow along"
        >
          {kit.socials.map((social) => (
            <li key={social.url}>
              <SiteLink
                href={social.url}
                className="site-btn"
                data-variant="outline-dark"
              >
                {social.label}
              </SiteLink>
            </li>
          ))}
        </ul>
      );
    case "EmailCard": {
      const ref = block.props.ref.trim();
      const data = ref
        ? kit.cards[emailCardKey({ kind: block.props.kind, ref })]
        : undefined;
      if (!data) return null;
      return <DesignedCard key={block.id} data={data} narrow={kit.narrow} />;
    }
    default:
      return null;
  }
}

function block(view: EmailBlockView, kit: Kit): ReactNode {
  if (view.name !== "EmailColumns") return leaf(view, kit);
  const narrow = { ...kit, narrow: true };
  return (
    <div
      key={view.id}
      className="nl-design-columns"
      data-count={view.columns.length}
    >
      {view.columns.map((column, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: the row's own columns
        <div key={index} className="nl-design-column">
          {column.map((each) => leaf(each, narrow))}
        </div>
      ))}
    </div>
  );
}

export function DesignedPost({
  design,
  cards = {},
  socials = [],
}: DesignedPostProps) {
  const sections = useMemo(() => emailTreeView(design), [design]);
  return (
    <div className="nl-design">
      {sections.map((section) => {
        const kit: Kit = {
          cards,
          socials,
          accent: section.props.ground === "accent",
          narrow: false,
        };
        const blocks = section.blocks.map((each) => block(each, kit));
        if (!blocks.some(Boolean)) return null;
        return (
          <section
            key={section.id}
            className="nl-design-section"
            data-ground={section.props.ground}
            data-padding={section.props.padding}
          >
            {blocks}
          </section>
        );
      })}
    </div>
  );
}
