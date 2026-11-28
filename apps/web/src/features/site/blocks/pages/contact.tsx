/*
 * The contact section, measured from the reference's "Free Consultation" on
 * its contact page: a card on the left (image, heading, a line of text and
 * contact links) and the form on the right in the grey frame. The form posts
 * to the server, which stores the enquiry and emails the owner
 * (features/audience/contact-form.tsx).
 */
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
import { Glyph, type GlyphName } from "../../kit/glyph";
import { defineBlock } from "../../kit/ui";
import { cx, Frame, imageField, linkFields, Section, WRAP } from "./shared";

type Image = { src?: string; alt?: string };
export type ContactIntroProps = ContactFormProps & {
  image?: Image;
  title?: string;
  text?: string;
  contacts?: { icon?: string; label?: string; href?: string }[];
  formTitle?: string;
};

const contactIcons: GlyphName[] = [
  "mail",
  "phone",
  "location",
  "document",
  "device",
];
function ContactIntroView(props: ContactIntroProps) {
  const { contacts = [] } = props;
  const editing = useEditing();

  return (
    <Section className="bg-white">
      <div
        className={cx(
          WRAP,
          "flex items-stretch justify-between gap-10 pb-[120px] @max-[1280px]/page:pb-20 @max-[810px]/page:flex-col @max-[810px]/page:items-stretch @max-[810px]/page:pb-14",
        )}
      >
        <Reveal className="flex w-[340px] flex-none flex-col @max-[1280px]/page:w-[234px] @max-[810px]/page:w-full">
          <EImage
            path="image"
            reveal="zoom"
            eager
            className="h-[445px] w-full rounded-[2px] @max-[1280px]/page:h-[256px] @max-[810px]/page:h-[383px]"
          />
          <EText
            path="title"
            as="h2"
            multiline
            className="t-h5 mt-6"
            style={{ color: "var(--deep)" }}
          />
          <EText
            path="text"
            as="p"
            multiline
            className="t-body mt-5"
            style={{ color: "var(--muted)" }}
          />
          <ul className="mt-auto flex flex-col gap-1.5 pt-9 @max-[810px]/page:pt-7">
            {contacts.map((item, i) => {
              const icon = contactIcons.includes(item.icon as GlyphName)
                ? (item.icon as GlyphName)
                : "mail";
              return (
                // biome-ignore lint/suspicious/noArrayIndexKey: contacts have no ids
                <li key={i}>
                  <SiteLink
                    href={item.href ?? ""}
                    className="inline-flex items-center gap-2.5 transition-opacity hover:opacity-70"
                    style={{ color: "var(--ink-2)" }}
                  >
                    <Glyph name={icon} size={24} />
                    <EText path={`contacts.${i}.label`} className="t-btn" />
                  </SiteLink>
                </li>
              );
            })}
          </ul>
        </Reveal>
        <Reveal
          delay={0.1}
          className="w-[664px] min-w-0 @max-[1280px]/page:w-[608px] @max-[810px]/page:w-full"
        >
          <Frame>
            <div
              className="flex flex-col gap-8 rounded-[2px] bg-white p-12 @max-[1280px]/page:gap-6 @max-[1280px]/page:p-7 @max-[810px]/page:gap-5 @max-[810px]/page:p-6"
              style={{ color: "var(--ink)" }}
            >
              <ContactForm editing={editing} {...props} />
            </div>
          </Frame>
        </Reveal>
      </div>
    </Section>
  );
}

const fields: Field[] = [
  imageField("image", "Image"),
  { type: "text", key: "title", label: "Heading", multiline: true },
  { type: "text", key: "text", label: "Text", multiline: true },
  {
    type: "list",
    key: "contacts",
    label: "Contact links",
    title: "label",
    fields: [
      {
        type: "choice",
        key: "icon",
        label: "Icon",
        options: [
          ["mail", "Email"],
          ["phone", "Phone"],
          ["location", "Address"],
          ["document", "Document"],
          ["device", "Device"],
        ],
      },
      ...linkFields,
    ],
    make: () => ({ icon: "mail", label: "hello@example.com", href: "" }),
    max: 4,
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
