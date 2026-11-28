/*
 * The header and footer every public page shares. Each lives in its own page
 * ("site-header", "site-footer") so it is edited once, in the same editor.
 * Measured from the reference: a 98px bar (80px on phones) with the logo in a
 * 340px block, centred links and the call to action on the right; it hides
 * while scrolling down and comes back, on white, while scrolling up.
 */
import { sitemap } from "@repo/contracts";
import { useRouterState } from "@tanstack/react-router";
import { Menu, X } from "lucide-react";
import { type FormEvent, useEffect, useState } from "react";
import { useChangelogNews } from "../../changelog/queries";
import {
  ELink,
  EText,
  type LinkValue,
  SiteLink,
  useEditing,
  useSite,
} from "../kit/editable";
import type { Field } from "../kit/fields";
import { Glyph } from "../kit/glyph";
import { Ticker } from "../kit/motion";
import { SocialMark, socialIconOptions } from "../kit/social";
import { Block, defineBlock } from "../kit/ui";

type NavProps = {
  brand?: string;
  links?: LinkValue[];
  cta?: LinkValue;
};

function isActive(pathname: string, href = "") {
  const path = href.split("#")[0] ?? "";
  if (!path.startsWith("/")) return false;
  return path === "/" ? pathname === "/" : pathname.startsWith(path);
}

// Links to the changelog carry a "New" marker until it's been read.
const isChangelog = (href = "") => href.split("#")[0] === sitemap.changelog;

function Brand({ light }: { light: boolean }) {
  return (
    <span className="flex items-center gap-2.5">
      <span
        aria-hidden="true"
        className="grid size-8 place-items-center rounded-full"
        style={{ background: light ? "#fff" : "var(--ink-2)" }}
      >
        <span
          className="size-2.5"
          style={{ background: light ? "var(--ink-2)" : "var(--lime)" }}
        />
      </span>
      <EText
        path="brand"
        className="whitespace-nowrap font-medium text-[20px] tracking-[-0.04em]"
        style={{ fontFamily: "var(--font-display)" }}
      />
    </span>
  );
}

function SiteNavView({ links = [] }: NavProps) {
  const editing = useEditing();
  const { nav, live } = useSite();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const [hidden, setHidden] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
  const news = useChangelogNews();

  useEffect(() => {
    if (editing) return;
    let last = window.scrollY;
    const onScroll = () => {
      const y = window.scrollY;
      setScrolled(y > 10);
      if (Math.abs(y - last) < 4) return;
      setHidden(y > last && y > 120);
      last = y;
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [editing]);
  // A new page closes the menu.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs on navigation
  useEffect(() => setOpen(false), [pathname]);

  // White text over a dark hero at the top; dark on white everywhere else.
  const light = nav === "transparent" && !scrolled && !open;
  const fixed = !editing || !!live;
  return (
    <>
      <Block
        as="header"
        className="z-50 w-full"
        style={{
          position: fixed ? "fixed" : "relative",
          top: 0,
          left: 0,
          transform: hidden && !open ? "translateY(-100%)" : "none",
          transition:
            "transform 0.45s var(--ease-tween), background-color 0.3s var(--ease-tween), color 0.3s var(--ease-tween)",
          background: light ? "transparent" : "#fff",
          color: light ? "#fff" : "var(--ink-2)",
        }}
      >
        <nav
          aria-label="Main"
          className="site-wrap grid h-[98px] grid-cols-[340px_1fr_340px] items-center @max-[1280px]/page:flex @max-[1280px]/page:justify-between @max-[810px]/page:h-20"
          style={{
            boxShadow: light
              ? "inset 0 -1px 0 var(--line-soft)"
              : "inset 0 -1px 0 var(--line)",
          }}
        >
          <SiteLink href="/" aria-label="Home" className="justify-self-start">
            <Brand light={light} />
          </SiteLink>
          <ul className="flex items-center justify-center gap-6 @max-[1280px]/page:hidden">
            {links.map((link, index) => {
              const active = isActive(pathname, link.href);
              return (
                // biome-ignore lint/suspicious/noArrayIndexKey: links have no ids
                <li key={index}>
                  <SiteLink
                    href={link.href ?? ""}
                    aria-current={active ? "page" : undefined}
                    className="group flex items-center gap-1 font-medium text-[16px] leading-[1.1]"
                  >
                    <span
                      aria-hidden="true"
                      className="size-1 bg-(--lime) transition-opacity duration-300"
                      style={{ opacity: active ? 1 : 0 }}
                    />
                    <span className="relative">
                      <EText path={`links.${index}.label`} />
                      {news && isChangelog(link.href) && (
                        <span
                          className="-top-1 -right-2.5 absolute size-1.5 rounded-full bg-(--lime)"
                          style={{ boxShadow: "0 0 0 1.5px var(--ink-2)" }}
                        >
                          <span className="sr-only">(new)</span>
                        </span>
                      )}
                    </span>
                  </SiteLink>
                </li>
              );
            })}
          </ul>
          <div className="flex items-center justify-end gap-3.5">
            <span className="@max-[810px]/page:hidden">
              <ELink path="cta" variant={light ? "light" : "dark"} />
            </span>
            <button
              type="button"
              aria-label={open ? "Close menu" : "Open menu"}
              aria-expanded={open}
              onClick={() => setOpen(!open)}
              className="hidden size-[30px] place-items-center @max-[1280px]/page:grid"
            >
              {open ? <X size={24} /> : <Menu size={24} />}
            </button>
          </div>
        </nav>
        {open && (
          <div className="site-wrap hidden border-(--line) border-b bg-white pt-6 pb-8 text-(--ink-2) @max-[1280px]/page:block">
            <ul className="grid gap-1">
              {links.map((link, index) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: links have no ids
                <li key={index}>
                  <SiteLink
                    href={link.href ?? ""}
                    className="t-h3 flex items-center gap-3 py-2"
                  >
                    <span
                      aria-hidden="true"
                      className="size-1.5 bg-(--lime)"
                      style={{
                        opacity: isActive(pathname, link.href) ? 1 : 0,
                      }}
                    />
                    {link.label}
                    {news && isChangelog(link.href) && (
                      <span
                        className="t-tag rounded-[1px] px-1.5 py-1 leading-[1.2]"
                        style={{
                          background: "var(--lime)",
                          color: "var(--ink)",
                        }}
                      >
                        New
                      </span>
                    )}
                  </SiteLink>
                </li>
              ))}
            </ul>
            <div className="mt-6">
              <ELink path="cta" variant="dark" />
            </div>
          </div>
        )}
      </Block>
      {/* On pages without a dark hero the content starts below the bar. */}
      {fixed && nav === "light" && (
        <div aria-hidden="true" className="h-[98px] @max-[810px]/page:h-20" />
      )}
    </>
  );
}

const linkItem: Field[] = [
  { type: "text", key: "label", label: "Label" },
  { type: "href", key: "href", label: "Link to" },
];

export const SiteNav = defineBlock(SiteNavView, {
  label: "Navigation",
  fields: [
    { type: "text", key: "brand", label: "Brand" },
    { type: "link", key: "cta", label: "Button" },
    {
      type: "list",
      key: "links",
      label: "Links",
      title: "label",
      fields: linkItem,
      make: () => ({ label: "New link", href: "/" }),
      max: 8,
    },
  ],
});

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
