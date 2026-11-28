/*
 * ConsultForm (the reference's "Free Consultation"), PostCards ("Blog") and
 * LetsTalk ("Footer CTA"). ConsultForm: a darkened image behind a heading,
 * buttons and contact links, beside a white form in the grey frame; the form
 * has no backend, so sending opens an email to the configured address with
 * the answers filled in. PostCards: a 64px heading and three post cards (a
 * fourth shows only in the two-column tablet grid).
 * LetsTalk: 144px type that settles from twice its size over an image.
 */

import { ChevronDown } from "lucide-react";
import { type FormEvent, useId } from "react";
import {
  EImage,
  ELink,
  EText,
  Line,
  Reveal,
  SiteLink,
  useBlockProp,
  useEditing,
} from "../../kit/editable";
import { ButtonArrow, Glyph, type GlyphName } from "../../kit/glyph";
import { Block, defineBlock } from "../../kit/ui";
import { HomeKicker, PAD_Y, textField, titleField, WRAP } from "./shared";

type Link = { label?: string; href?: string };
type Image = { src?: string; alt?: string };

/* ------------------------------------------------------------------ */

export type ConsultContact = { icon?: string; label?: string; href?: string };
export type ConsultFormProps = {
  image?: Image;
  kicker?: string;
  title?: string;
  text?: string;
  primary?: Link;
  secondary?: Link;
  contacts?: ConsultContact[];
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

function ContactLink({ i, item }: { i: number; item: ConsultContact }) {
  const icon = contactIcons.includes(item.icon as GlyphName)
    ? (item.icon as GlyphName)
    : "mail";
  return (
    <SiteLink
      href={item.href ?? ""}
      className="flex items-center gap-2.5 text-white transition-opacity hover:opacity-80"
    >
      <Glyph name={icon} size={24} />
      <EText path={`contacts.${i}.label`} className="t-btn" />
    </SiteLink>
  );
}

function ConsultFormView(props: ConsultFormProps) {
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

  const [first, second, ...rest] = contacts;
  return (
    <Block
      className="relative overflow-hidden text-white"
      style={{ background: "var(--deep)" }}
    >
      <EImage path="image" style={{ position: "absolute", inset: 0 }} />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-55"
        style={{ background: "var(--deep)" }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-45"
        style={{
          background:
            "linear-gradient(90deg, #001c21 0%, rgba(0, 28, 33, 0) 66%)",
        }}
      />
      <div className={`${WRAP} ${PAD_Y} relative`}>
        <div className="mx-auto grid max-w-[1216px] grid-cols-[430fr_122fr_664fr] @max-[1280px]/page:grid-cols-[429fr_75fr_433fr] @max-[810px]/page:grid-cols-1 @max-[810px]/page:gap-12">
          <div className="flex flex-col justify-between gap-10">
            <div className="flex flex-col gap-6 @max-[810px]/page:gap-4">
              <div className="flex flex-col gap-3 @max-[810px]/page:gap-1.5">
                <HomeKicker path="kicker" tone="dark" />
                <EText path="title" as="h2" multiline className="t-h2" />
              </div>
              <EText
                path="text"
                as="p"
                multiline
                className="t-lg @max-[810px]/page:text-[16px]"
                style={{ color: "var(--fog)" }}
              />
              <div className="flex flex-wrap gap-4 @max-[810px]/page:gap-3">
                <ELink path="primary" variant="light" className="home-btn" />
                <ELink
                  path="secondary"
                  variant="outline-light"
                  className="home-btn"
                />
              </div>
            </div>
            {contacts.length > 0 && (
              <div className="flex flex-col @max-[1280px]/page:hidden">
                <div className="flex items-start gap-8 pb-6">
                  {first && <ContactLink i={0} item={first} />}
                  {second && (
                    <>
                      <span
                        aria-hidden="true"
                        className="h-12 w-px"
                        style={{ background: "rgba(219, 223, 223, 0.25)" }}
                      />
                      <ContactLink i={1} item={second} />
                    </>
                  )}
                </div>
                {rest.length > 0 && (
                  <>
                    <Line color="rgba(219, 223, 223, 0.25)" />
                    <div className="flex flex-col gap-4 pt-6">
                      {rest.map((item, j) => (
                        // biome-ignore lint/suspicious/noArrayIndexKey: contacts have no ids
                        <ContactLink key={j} i={j + 2} item={item} />
                      ))}
                    </div>
                  </>
                )}
              </div>
            )}
            {/* Tablet and phone: one contact per row, ruled between. */}
            {contacts.length > 0 && (
              <ul className="hidden flex-col gap-4 @max-[1280px]/page:flex @max-[810px]/page:gap-3">
                {contacts.map((item, i) => (
                  <li
                    // biome-ignore lint/suspicious/noArrayIndexKey: contacts have no ids
                    key={i}
                    className="flex flex-col gap-4 @max-[810px]/page:gap-3"
                  >
                    {i > 0 && <Line color="rgba(219, 223, 223, 0.25)" />}
                    <ContactLink i={i} item={item} />
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div aria-hidden="true" className="@max-[810px]/page:hidden" />
          <Reveal
            className="rounded-[4px] px-[2px] pt-[2px] pb-3 @max-[810px]/page:pb-2"
            style={{
              background: "var(--line)",
              boxShadow: "0 4px 22px rgba(31, 31, 21, 0.12)",
            }}
          >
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
                  {(
                    [
                      ["name", "nameLabel", "namePlaceholder", "text", true],
                      [
                        "email",
                        "emailLabel",
                        "emailPlaceholder",
                        "email",
                        true,
                      ],
                      [
                        "company",
                        "companyLabel",
                        "companyPlaceholder",
                        "text",
                        false,
                      ],
                      [
                        "project",
                        "projectLabel",
                        "projectPlaceholder",
                        "text",
                        false,
                      ],
                    ] as const
                  ).map(([name, label, placeholder, type, required]) => (
                    <label
                      key={name}
                      htmlFor={`${id}-${name}`}
                      className="flex flex-col gap-0"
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
                    <ChevronDown
                      size={18}
                      aria-hidden="true"
                      className="pointer-events-none absolute top-1/2 right-0 -translate-y-1/2"
                      style={{ color: "var(--ink)" }}
                    />
                  </div>
                )}
                <label
                  htmlFor={`${id}-message`}
                  className="flex flex-col gap-0"
                >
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
                <div className="flex flex-col gap-6">
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      required={!editing}
                      disabled={editing}
                      className="size-4 rounded-[2px] accent-[color:var(--ink-2)]"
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
          </Reveal>
        </div>
      </div>
    </Block>
  );
}

export const ConsultForm = defineBlock(ConsultFormView, {
  label: "Consult form",
  fields: [
    { type: "image", key: "image", label: "Background" },
    { type: "text", key: "kicker", label: "Label" },
    titleField,
    textField(),
    { type: "link", key: "primary", label: "Main button" },
    { type: "link", key: "secondary", label: "Second button" },
    {
      type: "list",
      key: "contacts",
      label: "Contacts",
      title: "label",
      fields: [
        {
          type: "choice",
          key: "icon",
          label: "Icon",
          options: [
            ["mail", "Mail"],
            ["phone", "Phone"],
            ["location", "Location"],
            ["document", "Document"],
            ["device", "Device"],
          ],
        },
        { type: "text", key: "label", label: "Label" },
        { type: "href", key: "href", label: "Link to" },
      ],
      make: () => ({ icon: "mail", label: "New contact", href: "/contact" }),
      max: 4,
    },
    { type: "text", key: "email", label: "Send the form to" },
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
export type PostCardsProps = { title?: string; cta?: Link; posts?: PostCard[] };

function PostCardsView({ posts = [] }: PostCardsProps) {
  /* As in CaseCards: a fourth post fills the two-column tablet grid only. */
  const editing = useEditing();
  const tabletOnly = (i: number) => !editing && posts.length === 4 && i === 3;
  return (
    <Block className="bg-white" style={{ color: "var(--ink)" }}>
      <div
        className={`${WRAP} ${PAD_Y} flex flex-col gap-12 @max-[1280px]/page:gap-9 @max-[810px]/page:gap-7`}
      >
        <div className="flex items-end justify-between gap-8 @max-[810px]/page:flex-col @max-[810px]/page:items-start @max-[810px]/page:gap-4">
          <EText
            path="title"
            as="h2"
            multiline
            className="t-h1 max-w-[680px] !leading-[1.1] @max-[1280px]/page:max-w-[608px]"
          />
          <div className="flex-none pb-[13px] @max-[810px]/page:pb-0">
            <ELink path="cta" variant="dark" className="home-btn" />
          </div>
        </div>
        <div className="grid grid-cols-3 gap-x-8 gap-y-12 @max-[1280px]/page:grid-cols-2 @max-[1280px]/page:gap-x-7 @max-[810px]/page:grid-cols-1 @max-[810px]/page:gap-y-[60px]">
          {posts.map((post, i) => (
            <Reveal
              // biome-ignore lint/suspicious/noArrayIndexKey: posts have no ids
              key={i}
              delay={(i % 3) * 0.1}
              className={
                tabletOnly(i)
                  ? "hidden @max-[1280px]/page:block @max-[810px]/page:hidden"
                  : undefined
              }
            >
              <SiteLink
                href={post.href ?? ""}
                className="group flex flex-col gap-5"
              >
                <div className="relative h-[256px] overflow-hidden @max-[810px]/page:h-[230px]">
                  <EImage
                    path={`posts.${i}.image`}
                    reveal="zoom"
                    className="size-full transition-transform duration-700 group-hover:scale-[1.04]"
                  />
                  <div className="absolute bottom-2 left-2 flex gap-1.5">
                    <EText
                      path={`posts.${i}.date`}
                      className="t-tag rounded-[1px] bg-white px-1.5 py-1"
                      style={{ color: "var(--ink)" }}
                    />
                    <EText
                      path={`posts.${i}.tags`}
                      className="t-tag rounded-[1px] px-1.5 py-1"
                      style={{
                        background: "var(--ink-2)",
                        color: "var(--lime)",
                      }}
                    />
                  </div>
                </div>
                <div className="flex flex-col gap-3">
                  <EText
                    path={`posts.${i}.title`}
                    as="h3"
                    className="t-h4 max-w-[410px]"
                    style={{ color: "var(--ink-2)" }}
                  />
                  <EText
                    path={`posts.${i}.text`}
                    as="p"
                    multiline
                    className="t-body max-w-[389px]"
                    style={{ color: "var(--muted)" }}
                  />
                </div>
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
    { type: "link", key: "cta", label: "Button" },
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
        textField(),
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

export type LetsTalkProps = { image?: Image; title?: string; cta?: Link };

function LetsTalkView(_: LetsTalkProps) {
  return (
    <Block
      className="relative overflow-hidden text-white"
      style={{ background: "var(--deep)" }}
    >
      <EImage
        path="image"
        reveal="zoom"
        style={{ position: "absolute", inset: 0 }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-35"
        style={{
          background: "linear-gradient(rgba(0, 28, 33, 0) 0%, #001c21 41.27%)",
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background: "linear-gradient(rgba(0, 28, 33, 0) 45%, #001c21 100%)",
        }}
      />
      <div className="relative flex h-svh min-h-[420px] flex-col items-center justify-center gap-8 overflow-hidden px-5 @max-[1280px]/page:h-[80svh] @max-[810px]/page:h-[70svh]">
        <Reveal y={0} className="home-zoom-out">
          <EText
            path="title"
            as="h2"
            className="t-display whitespace-nowrap text-center"
          />
        </Reveal>
        <ELink path="cta" variant="light" className="home-btn" />
      </div>
    </Block>
  );
}

export const LetsTalk = defineBlock(LetsTalkView, {
  label: "Let's talk",
  fields: [
    { type: "image", key: "image", label: "Background" },
    { type: "text", key: "title", label: "Heading" },
    { type: "link", key: "cta", label: "Button" },
  ],
});
