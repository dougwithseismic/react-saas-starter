/*
 * The contact section, measured from the reference's "Free Consultation" on
 * its contact page: a card on the left (image, heading, a line of text and
 * contact links) and the form on the right in the grey frame. There is no
 * backend for the form: sending opens an email to the configured address
 * with the answers filled in.
 */
import { ChevronDown } from "lucide-react";
import { type FormEvent, useId } from "react";
import {
  EImage,
  EText,
  Reveal,
  SiteLink,
  useBlockProp,
  useEditing,
} from "../../kit/editable";
import type { Field } from "../../kit/fields";
import { ButtonArrow, Glyph, type GlyphName } from "../../kit/glyph";
import { defineBlock } from "../../kit/ui";
import { cx, Frame, imageField, linkFields, Section, WRAP } from "./shared";

type Image = { src?: string; alt?: string };
export type ContactIntroProps = {
  image?: Image;
  title?: string;
  text?: string;
  contacts?: { icon?: string; label?: string; href?: string }[];
  /** Where the form's email goes. */
  email?: string;
  formTitle?: string;
  nameLabel?: string;
  namePlaceholder?: string;
  emailLabel?: string;
  emailPlaceholder?: string;
  companyLabel?: string;
  companyPlaceholder?: string;
  projectLabel?: string;
  projectPlaceholder?: string;
  topicLabel?: string;
  topics?: { text?: string }[];
  messageLabel?: string;
  messagePlaceholder?: string;
  consent?: string;
  termsHref?: string;
  submit?: string;
};

const contactIcons: GlyphName[] = [
  "mail",
  "phone",
  "location",
  "document",
  "device",
];
const LABEL = "t-sm block";
const LABEL_COLOR = { color: "rgba(77, 96, 100, 0.6)" };
const INPUT =
  "t-body h-[50px] w-full border-0 border-b bg-transparent py-4 pr-4 pl-0 outline-none placeholder:text-[color:rgba(77,96,100,0.6)] focus:border-[color:var(--ink-2)]";

type TextKey =
  | "nameLabel"
  | "emailLabel"
  | "companyLabel"
  | "projectLabel"
  | "namePlaceholder"
  | "emailPlaceholder"
  | "companyPlaceholder"
  | "projectPlaceholder";
const inputs: [string, TextKey, TextKey, string, boolean][] = [
  ["name", "nameLabel", "namePlaceholder", "text", true],
  ["email", "emailLabel", "emailPlaceholder", "email", true],
  ["company", "companyLabel", "companyPlaceholder", "text", false],
  ["project", "projectLabel", "projectPlaceholder", "text", false],
];

function ContactIntroView(props: ContactIntroProps) {
  const { contacts = [], topics = [] } = props;
  const editing = useEditing();
  const id = useId();
  const [email] = useBlockProp<string>("email");

  function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (editing || !email) return;
    const data = new FormData(event.currentTarget);
    const value = (key: string) => String(data.get(key) ?? "").trim();
    const label = (text: string | undefined, fallback: string) =>
      (text || fallback).replace(/\*$/, "");
    const lines = [
      `${label(props.nameLabel, "Name")}: ${value("name")}`,
      `${label(props.emailLabel, "Email")}: ${value("email")}`,
    ];
    if (value("company"))
      lines.push(
        `${label(props.companyLabel, "Company")}: ${value("company")}`,
      );
    if (value("project"))
      lines.push(
        `${label(props.projectLabel, "Website")}: ${value("project")}`,
      );
    lines.push("", value("message"));
    const subject = value("topic") || props.formTitle || "Hello";
    window.location.href = `mailto:${email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(lines.join("\n"))}`;
  }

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
              <EText path="formTitle" as="h2" className="t-h4" />
              <form
                onSubmit={send}
                className="flex flex-col gap-5 @max-[810px]/page:gap-4"
              >
                <div className="grid grid-cols-2 gap-x-8 gap-y-5 @max-[1280px]/page:gap-x-6 @max-[810px]/page:grid-cols-1 @max-[810px]/page:gap-4">
                  {inputs.map(([name, label, placeholder, type, required]) => (
                    <label
                      key={name}
                      htmlFor={`${id}-${name}`}
                      className="flex flex-col"
                    >
                      <EText
                        path={label}
                        className={LABEL}
                        style={LABEL_COLOR}
                      />
                      <input
                        id={`${id}-${name}`}
                        name={name}
                        type={type}
                        required={required && !editing}
                        disabled={editing}
                        placeholder={props[placeholder] ?? ""}
                        className={INPUT}
                        style={{ borderColor: "var(--line)" }}
                      />
                    </label>
                  ))}
                </div>
                {topics.length > 0 && (
                  <div className="relative">
                    <select
                      name="topic"
                      aria-label={props.topicLabel || "Topic"}
                      disabled={editing}
                      defaultValue=""
                      className={`${INPUT} cursor-pointer appearance-none`}
                      style={{ borderColor: "var(--line)" }}
                    >
                      <option value="" disabled>
                        {props.topicLabel}
                      </option>
                      {topics.map((topic, i) => (
                        // biome-ignore lint/suspicious/noArrayIndexKey: topics have no ids
                        <option key={i} value={topic.text}>
                          {topic.text}
                        </option>
                      ))}
                    </select>
                    <span className="pointer-events-none absolute top-1/2 right-0 -translate-y-1/2">
                      <ChevronDown aria-hidden="true" size={18} />
                    </span>
                  </div>
                )}
                <label htmlFor={`${id}-message`} className="flex flex-col">
                  <EText
                    path="messageLabel"
                    className={LABEL}
                    style={LABEL_COLOR}
                  />
                  <textarea
                    id={`${id}-message`}
                    name="message"
                    required={!editing}
                    disabled={editing}
                    placeholder={props.messagePlaceholder ?? ""}
                    className={`${INPUT} h-[124px] resize-none`}
                    style={{ borderColor: "var(--line)" }}
                  />
                </label>
                <div className="flex flex-col gap-6 @max-[810px]/page:gap-4">
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      required={!editing}
                      disabled={editing}
                      className="size-4 flex-none rounded-[2px] accent-[color:var(--ink-2)]"
                      style={{ width: 16, height: 16 }}
                    />
                    <EText
                      path="consent"
                      className="t-sm"
                      style={{ color: "var(--muted)" }}
                    />
                    {props.termsHref && (
                      <SiteLink
                        href={props.termsHref}
                        aria-label="Read the terms"
                        className="inline-flex"
                        style={{ color: "var(--muted)" }}
                      >
                        <Glyph name="arrowUpRight" size={12} />
                      </SiteLink>
                    )}
                  </label>
                  <button
                    type="submit"
                    className="site-btn t-btn w-full justify-center rounded-[32px]"
                    data-variant="dark"
                  >
                    <EText path="submit" placeholder="Send" />
                    <ButtonArrow />
                  </button>
                </div>
              </form>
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
  { type: "text", key: "email", label: "Send the form to (email)" },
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
];

export const ContactIntro = defineBlock(ContactIntroView, {
  label: "Contact",
  fields,
});
