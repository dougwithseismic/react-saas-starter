/*
 * The contact section, measured from the reference's contact page: the form
 * (features/audience/contact-form.tsx, which posts to the server, stores the
 * enquiry and emails the owner) beside an image on 8px corners with a grey
 * rim, 56px apart at 1440; under them the contact cards in a row, 100px
 * down at 1440: a Tanker heading over a bold link, the first set left, the
 * last right and any middle one centred. The form slides in, the image
 * settles from 1.3 and the cards slide in 0.2s apart. Below 992 the image
 * goes and the form takes the width; below 480 the cards go two to a row,
 * centred.
 *
 * Pages saved with the earlier design keep their heading and text (no
 * longer drawn) and their contact icons (not drawn either).
 */
import type { CSSProperties } from "react";
import {
  ContactForm,
  type ContactFormProps,
  contactSuccessFields,
} from "../../../audience/contact-form";
import {
  EImage,
  EText,
  Reveal,
  SiteLink,
  useEditing,
} from "../../kit/editable";
import type { Field } from "../../kit/fields";
import { defineBlock } from "../../kit/ui";
import { imageField, linkFields, Section, WRAP } from "./shared";

type Image = { src?: string; alt?: string };
export type ContactIntroProps = ContactFormProps & {
  image?: Image;
  /** The earlier design's card heading and text, no longer drawn. */
  title?: string;
  text?: string;
  contacts?: { icon?: string; title?: string; label?: string; href?: string }[];
  formTitle?: string;
};

function ContactIntroView(props: ContactIntroProps) {
  const { contacts = [] } = props;
  const editing = useEditing();
  const last = contacts.length - 1;
  return (
    <Section className="pages-contact">
      <div className={WRAP}>
        <div className="pages-contact-main">
          <Reveal className="min-w-0">
            <ContactForm editing={editing} {...props} />
          </Reveal>
          <EImage
            path="image"
            reveal="zoom"
            className="pages-contact-img pages-shrink"
            imgClassName="pages-contact-photo"
          />
        </div>
        {contacts.length > 0 && (
          <ul
            className="pages-contact-cards"
            style={
              {
                "--pages-contact-cols": Math.min(contacts.length, 3),
              } as CSSProperties
            }
          >
            {contacts.map((item, i) => (
              <Reveal
                as="li"
                // biome-ignore lint/suspicious/noArrayIndexKey: contacts have no ids
                key={i}
                delay={i * 0.2}
                className={`pages-contact-card ${
                  i === 0 ? "is-left" : i === last ? "is-right" : "is-center"
                }`}
              >
                <EText
                  path={`contacts.${i}.title`}
                  as="h3"
                  className="t-h5 mb-1"
                  style={{ color: "var(--neutral)" }}
                />
                <SiteLink
                  href={item.href ?? ""}
                  className="pages-contact-link t-body"
                >
                  <EText path={`contacts.${i}.label`} />
                </SiteLink>
              </Reveal>
            ))}
          </ul>
        )}
      </div>
    </Section>
  );
}

const fields: Field[] = [
  imageField("image", "Image"),
  {
    type: "list",
    key: "contacts",
    label: "Contact cards",
    title: "title",
    fields: [{ type: "text", key: "title", label: "Heading" }, ...linkFields],
    make: () => ({
      title: "Say hello",
      label: "hello@example.com",
      href: "mailto:hello@example.com",
    }),
    max: 3,
  },
  { type: "text", key: "formTitle", label: "Form heading" },
  { type: "text", key: "nameLabel", label: "Name label" },
  { type: "text", key: "namePlaceholder", label: "Name placeholder" },
  { type: "text", key: "emailLabel", label: "Email label" },
  { type: "text", key: "emailPlaceholder", label: "Email placeholder" },
  { type: "text", key: "companyLabel", label: "Company label" },
  { type: "text", key: "companyPlaceholder", label: "Company placeholder" },
  { type: "text", key: "projectLabel", label: "Website label" },
  { type: "text", key: "projectPlaceholder", label: "Website placeholder" },
  { type: "text", key: "topicLabel", label: "Topic label" },
  {
    type: "list",
    key: "topics",
    label: "Topics",
    title: "text",
    fields: [{ type: "text", key: "text", label: "Topic" }],
    make: () => ({ text: "Something else" }),
    max: 8,
  },
  { type: "text", key: "messageLabel", label: "Message label" },
  { type: "text", key: "messagePlaceholder", label: "Message placeholder" },
  { type: "text", key: "consent", label: "Consent" },
  { type: "href", key: "termsHref", label: "Terms page" },
  { type: "text", key: "submit", label: "Button" },
  ...contactSuccessFields,
];

export const ContactIntro = defineBlock(ContactIntroView, {
  label: "Contact",
  fields,
});
