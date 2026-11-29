/*
 * ConsultForm, PostCards and LetsTalk.
 *
 * ConsultForm: the reference's contact page form as a section of its own. A
 * centred heading (wiped in) and a line of text, then the form
 * (features/audience/contact-form.tsx, which posts to the server, stores the
 * enquiry and emails the owner) beside an image on 8px corners with a grey
 * rim, 56px apart at 1440, then the contact cards 100px down: a Tanker
 * heading over a bold underlined link, the first set left, the last right,
 * a middle one centred. Below 992 the image goes; below 480 the cards go two
 * to a row, centred.
 *
 * PostCards: the "Stories that inspire" band, three posts under a centred
 * heading with the Explore stamp. LetsTalk: the closing call-to-action card.
 */

import type { CSSProperties } from "react";
import {
  ContactForm,
  type ContactFormProps,
  contactSuccessFields,
} from "../../../audience/contact-form";
import { SectionHead } from "../../kit/brand";
import {
  EImage,
  ELink,
  EText,
  Reveal,
  SiteLink,
  useEditing,
} from "../../kit/editable";
import { Block, defineBlock } from "../../kit/ui";
import { StampTitle, textField, titleField } from "./shared";

type Link = { label?: string; href?: string };
type Image = { src?: string; alt?: string };

/* ------------------------------------------------------------------ */

export type ConsultContact = {
  title?: string;
  label?: string;
  href?: string;
  /** The earlier design's icon, no longer drawn. */
  icon?: string;
};
export type ConsultFormProps = ContactFormProps & {
  image?: Image;
  title?: string;
  text?: string;
  contacts?: ConsultContact[];
  formTitle?: string;
  /** The earlier design's label and buttons, no longer drawn. */
  kicker?: string;
  primary?: Link;
  secondary?: Link;
};

function ConsultFormView(props: ConsultFormProps) {
  const { contacts = [] } = props;
  const editing = useEditing();
  const last = contacts.length - 1;
  return (
    <Block className="home-consult">
      <div className="site-wrap">
        <SectionHead />
        <div className="home-consult-main">
          <Reveal className="home-consult-form">
            <ContactForm editing={editing} {...props} />
          </Reveal>
          <div className="home-consult-media">
            <Reveal kind="grow" className="home-consult-shrink">
              <EImage path="image" className="home-consult-img" />
            </Reveal>
          </div>
        </div>
        {contacts.length > 0 && (
          <ul
            className="home-consult-cards"
            style={
              {
                "--home-consult-cols": Math.min(contacts.length, 3),
              } as CSSProperties
            }
          >
            {contacts.map((item, i) => (
              <Reveal
                as="li"
                // biome-ignore lint/suspicious/noArrayIndexKey: contacts have no ids
                key={i}
                delay={i * 0.2}
                className={`home-consult-card ${
                  i === 0 ? "is-left" : i === last ? "is-right" : "is-center"
                }`}
              >
                <EText
                  path={`contacts.${i}.title`}
                  as="h3"
                  className="home-consult-card-title t-h5"
                />
                <SiteLink
                  href={item.href ?? ""}
                  className="home-consult-link t-body"
                >
                  <EText path={`contacts.${i}.label`} />
                </SiteLink>
              </Reveal>
            ))}
          </ul>
        )}
      </div>
    </Block>
  );
}

export const ConsultForm = defineBlock(ConsultFormView, {
  label: "Consult form",
  fields: [
    titleField,
    textField(),
    { type: "image", key: "image", label: "Image" },
    {
      type: "list",
      key: "contacts",
      label: "Contact cards",
      title: "title",
      fields: [
        { type: "text", key: "title", label: "Heading" },
        { type: "text", key: "label", label: "Link text" },
        { type: "href", key: "href", label: "Link to" },
      ],
      make: () => ({
        title: "Say hello",
        label: "hello@example.com",
        href: "mailto:hello@example.com",
      }),
      max: 3,
    },
    { type: "text", key: "formTitle", label: "Form heading" },
    { type: "text", key: "nameLabel", label: "Name label" },
    { type: "text", key: "namePlaceholder", label: "Name hint" },
    { type: "text", key: "emailLabel", label: "Email label" },
    { type: "text", key: "emailPlaceholder", label: "Email hint" },
    { type: "text", key: "companyLabel", label: "Company label" },
    { type: "text", key: "companyPlaceholder", label: "Company hint" },
    { type: "text", key: "projectLabel", label: "Website label" },
    { type: "text", key: "projectPlaceholder", label: "Website hint" },
    { type: "text", key: "topicLabel", label: "Topic prompt" },
    {
      type: "list",
      key: "topics",
      label: "Topics",
      title: "text",
      fields: [{ type: "text", key: "text", label: "Topic" }],
      make: () => ({ text: "New topic" }),
      max: 10,
    },
    { type: "text", key: "messageLabel", label: "Message label" },
    { type: "text", key: "messagePlaceholder", label: "Message hint" },
    { type: "text", key: "consent", label: "Consent" },
    { type: "href", key: "termsHref", label: "Terms page" },
    { type: "text", key: "submit", label: "Send button" },
    ...contactSuccessFields,
  ],
});

/* ------------------------------------------------------------------ */

export type PostCard = {
  image?: Image;
  date?: string;
  tags?: string;
  title?: string;
  text?: string;
  href?: string;
};
export type PostCardsProps = {
  title?: string;
  explore?: Link;
  posts?: PostCard[];
};

/**
 * PostCards: the reference's "Stories that inspire" band. A centred heading
 * wiped in with the Explore stamp on its last line, over three posts: an
 * image that zooms to 1.1 on hover, the date and tags in grey, and the title,
 * which turns orange. Below 992px only the first two show, as there.
 */
function PostCardsView({ posts = [] }: PostCardsProps) {
  const editing = useEditing();
  return (
    <Block className="home-post">
      <div className="site-wrap">
        <StampTitle />
        <div className="home-post-list" data-all={editing || undefined}>
          {posts.map((post, i) => (
            <Reveal
              // biome-ignore lint/suspicious/noArrayIndexKey: posts have no ids
              key={i}
              className="home-post-item"
            >
              <SiteLink href={post.href ?? ""} className="home-post-card">
                <span className="home-post-media">
                  <EImage path={`posts.${i}.image`} className="home-post-img" />
                </span>
                <span className="home-post-details">
                  <span className="home-post-info t-body">
                    <EText path={`posts.${i}.date`} />
                    <span aria-hidden="true">-</span>
                    <EText path={`posts.${i}.tags`} />
                  </span>
                  <EText
                    path={`posts.${i}.title`}
                    as="h3"
                    className="home-post-title t-h5"
                  />
                </span>
              </SiteLink>
            </Reveal>
          ))}
        </div>
      </div>
    </Block>
  );
}

export const PostCards = defineBlock(PostCardsView, {
  label: "Post cards",
  fields: [
    titleField,
    { type: "link", key: "explore", label: "Explore stamp" },
    {
      type: "list",
      key: "posts",
      label: "Posts",
      title: "title",
      fields: [
        { type: "image", key: "image", label: "Image" },
        { type: "text", key: "date", label: "Date" },
        { type: "text", key: "tags", label: "Tags" },
        { type: "text", key: "title", label: "Title" },
        textField("text", "Summary (for the blog page)"),
        { type: "href", key: "href", label: "Link to" },
      ],
      make: () => ({
        image: { src: "/site/post-a.webp", alt: "" },
        date: "Nov 28, 2026",
        tags: "News",
        title: "A new post",
        text: "What it is about.",
        href: "/blog",
      }),
      max: 9,
    },
  ],
});

/* ------------------------------------------------------------------ */

export type LetsTalkProps = {
  /** The old full-bleed design's photo; the card has none. */
  image?: Image;
  title?: string;
  cta?: Link;
  /** "dark": the dark card on near-black; "sky": the pale blue card on white. */
  tone?: string;
  joined?: boolean;
};

function LetsTalkView({ tone, joined = false }: LetsTalkProps) {
  const sky = tone === "sky";
  return (
    <Block
      className={[
        "home-talk",
        sky ? "home-talk-sky" : "home-talk-dark",
        joined ? "home-talk-joined" : undefined,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <div className="site-wrap">
        <Reveal className="home-talk-card">
          <div className="home-talk-wrap">
            <EText
              path="title"
              as="h2"
              multiline
              className="home-talk-title t-h3"
            />
            <ELink
              path="cta"
              variant={sky ? "dark" : "accent"}
              className="home-talk-btn"
            />
          </div>
        </Reveal>
      </div>
    </Block>
  );
}

export const LetsTalk = defineBlock(LetsTalkView, {
  label: "Let's talk",
  fields: [
    { type: "text", key: "title", label: "Heading", multiline: true },
    { type: "link", key: "cta", label: "Button" },
    {
      type: "choice",
      key: "tone",
      label: "Colour",
      options: [
        ["dark", "Dark card on near-black"],
        ["sky", "Sky card on white"],
      ],
    },
    { type: "toggle", key: "joined", label: "Join the section above" },
  ],
});
