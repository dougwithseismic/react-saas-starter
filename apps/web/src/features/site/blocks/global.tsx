/*
 * The header and footer every public page shares. Each lives in its own page
 * ("site-header", "site-footer") so it is edited once, in the same editor.
 * The header and its mega menu are in nav.tsx.
 */
import { type FormEvent, useState } from "react";
import {
  ELink,
  EText,
  type LinkValue,
  SiteLink,
  useEditing,
} from "../kit/editable";
import type { Field } from "../kit/fields";
import { Glyph } from "../kit/glyph";
import { Ticker } from "../kit/motion";
import { SocialMark, socialIconOptions } from "../kit/social";
import { Block, defineBlock } from "../kit/ui";

export { SiteNav } from "./nav";

const linkItem: Field[] = [
  { type: "text", key: "label", label: "Label" },
  { type: "href", key: "href", label: "Link to" },
];

type FooterProps = {
  newsletterTitle?: string;
  newsletterNote?: string;
  newsletterEmail?: string;
  socials?: (LinkValue & { icon?: string })[];
  columns?: { title?: string; links?: LinkValue[] }[];
  ticker?: string;
  copyright?: string;
  credit?: string;
};

function Newsletter({ to }: { to?: string }) {
  const editing = useEditing();
  const [email, setEmail] = useState("");
  function submit(event: FormEvent) {
    event.preventDefault();
    if (editing || !to) return;
    // No mailing list backend: open the visitor's mail app addressed to you.
    const body = encodeURIComponent(`Please send release notes to ${email}`);
    window.location.href = `mailto:${to}?subject=Release%20notes&body=${body}`;
  }
  return (
    <form
      onSubmit={submit}
      className="mt-9 flex items-center gap-3 border-(--line-soft) border-b pb-3"
    >
      <label htmlFor="footer-email" className="sr-only">
        Email
      </label>
      <input
        id="footer-email"
        type="email"
        required
        placeholder="Email"
        value={email}
        onChange={(event) => setEmail(event.target.value)}
        className="t-body min-w-0 flex-1 bg-transparent text-white outline-none placeholder:text-[#ffffff4d]"
      />
      <button
        type="submit"
        aria-label="Subscribe"
        className="grid size-8 shrink-0 place-items-center rounded-full bg-(--lime) text-(--ink-2) transition-transform duration-300 hover:scale-110"
      >
        <Glyph name="arrowUpRight" size={16} />
      </button>
    </form>
  );
}

function SiteFooterView({
  newsletterEmail,
  socials = [],
  columns = [],
  ticker = "",
}: FooterProps) {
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
              <Newsletter to={newsletterEmail} />
              <EText
                path="newsletterNote"
                as="p"
                className="t-sm mt-8 text-[#ffffffb3]"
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
    { type: "text", key: "newsletterEmail", label: "Send signups to" },
    { type: "text", key: "newsletterNote", label: "Signup note" },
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
