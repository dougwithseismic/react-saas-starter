/*
 * The header and footer every public page shares. Each lives in its own page
 * ("site-header", "site-footer") so it is edited once, in the same editor.
 * The header and its mega menu are in nav.tsx.
 */
import { EmailForm } from "../../audience/email-form";
import {
  ELink,
  EText,
  type LinkValue,
  SiteLink,
  useEditing,
} from "../kit/editable";
import type { Field } from "../kit/fields";
import { LanguageSwitcher } from "../kit/languages";
import { Ticker } from "../kit/motion";
import { SocialMark, socialIconOptions } from "../kit/social";
import { Block, defineBlock } from "../kit/ui";

import { signup } from "./audience";

export { SiteNav } from "./nav";

const linkItem: Field[] = [
  { type: "text", key: "label", label: "Label" },
  { type: "href", key: "href", label: "Link to" },
];

type FooterProps = {
  newsletterTitle?: string;
  newsletterNote?: string;
  newsletterButton?: string;
  /** Tags the footer's signups in Admin → Audience. */
  newsletterSource?: string;
  socials?: (LinkValue & { icon?: string })[];
  columns?: { title?: string; links?: LinkValue[] }[];
  ticker?: string;
  copyright?: string;
  credit?: string;
};

function SiteFooterView({
  newsletterNote = "",
  newsletterButton = "Subscribe",
  newsletterSource = "footer",
  socials = [],
  columns = [],
  ticker = "",
}: FooterProps) {
  const editing = useEditing();
  const cell = "border-(--line-soft) p-[34px] @max-[810px]/page:p-5";
  return (
    <Block
      as="footer"
      className="bg-(--deep) pt-20 pb-10 text-white @max-[810px]/page:pt-10"
    >
      <div className="site-wrap">
        <div className="border border-(--line-soft)">
          <div className="grid grid-cols-[minmax(0,1.73fr)_repeat(3,minmax(0,1fr))] @max-[1280px]/page:grid-cols-3 @max-[810px]/page:grid-cols-1">
            <div
              className={`${cell} flex flex-col @max-[1280px]/page:col-span-3 @max-[1280px]/page:border-b @max-[810px]/page:col-span-1`}
            >
              <EText
                path="newsletterTitle"
                as="h2"
                className="t-lg text-(--lime)"
              />
              <EmailForm
                tone="dark"
                layout="underline"
                editing={editing}
                placeholder="Email"
                buttonText={newsletterButton}
                send={signup(newsletterSource, newsletterNote)}
                className="mt-9"
                note={
                  <EText
                    path="newsletterNote"
                    as="p"
                    className="t-sm mt-8 text-[#ffffffb3]"
                  />
                }
              />
              <ul className="mt-auto flex gap-6 pt-14 @max-[1280px]/page:pt-8">
                {socials.map((social, index) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: links have no ids
                  <li key={index}>
                    <SiteLink
                      href={social.href ?? ""}
                      aria-label={social.label}
                      className="block opacity-90 transition-opacity hover:opacity-100"
                    >
                      <SocialMark icon={social.icon} />
                    </SiteLink>
                  </li>
                ))}
              </ul>
            </div>
            {columns.map((column, index) => (
              <div
                // biome-ignore lint/suspicious/noArrayIndexKey: columns have no ids
                key={index}
                className={`${cell} border-l @max-[810px]/page:border-t @max-[810px]/page:border-l-0 ${index === 0 ? "@max-[1280px]/page:border-l-0" : ""}`}
              >
                <EText
                  path={`columns.${index}.title`}
                  as="h2"
                  className="t-lg text-(--lime)"
                />
                <ul className="mt-6 grid gap-[14px]">
                  {(column.links ?? []).map((_, l) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: links have no ids
                    <li key={l}>
                      <ELink
                        path={`columns.${index}.links.${l}`}
                        className="t-body inline-block transition-colors hover:text-(--lime)"
                      />
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          <div className={`${cell} border-t`}>
            <Ticker className="select-none">
              <span
                className="t-display whitespace-nowrap pr-[0.3em]"
                style={{ color: "var(--deep-2)" }}
              >
                {ticker}
              </span>
            </Ticker>
          </div>
          <div
            className={`${cell} t-body flex items-center justify-between gap-4 border-t py-[30px] @max-[810px]/page:flex-col @max-[810px]/page:items-start`}
          >
            <EText path="copyright" as="p" />
            <LanguageSwitcher />
            <EText path="credit" as="p" className="text-[#ffffffb3]" />
          </div>
        </div>
      </div>
    </Block>
  );
}

export const SiteFooter = defineBlock(SiteFooterView, {
  label: "Footer",
  fields: [
    { type: "text", key: "newsletterTitle", label: "Signup title" },
    {
      type: "text",
      key: "newsletterNote",
      label: "Signup note (the consent line)",
    },
    {
      type: "text",
      key: "newsletterButton",
      label: "Signup button (for screen readers)",
    },
    { type: "text", key: "newsletterSource", label: "Signup source tag" },
    { type: "text", key: "ticker", label: "Ticker" },
    { type: "text", key: "copyright", label: "Copyright" },
    { type: "text", key: "credit", label: "Credit" },
    {
      type: "list",
      key: "socials",
      label: "Social links",
      title: "label",
      fields: [
        ...linkItem,
        {
          type: "choice",
          key: "icon",
          label: "Icon",
          options: socialIconOptions,
        },
      ],
      make: () => ({
        label: "GitHub",
        href: "https://github.com",
        icon: "github",
      }),
      max: 6,
    },
    {
      type: "list",
      key: "columns",
      label: "Columns",
      title: "title",
      fields: [
        { type: "text", key: "title", label: "Title" },
        {
          type: "list",
          key: "links",
          label: "Links",
          title: "label",
          fields: linkItem,
          make: () => ({ label: "New link", href: "/" }),
          max: 10,
        },
      ],
      make: () => ({ title: "Column", links: [] }),
      max: 3,
    },
  ],
});
