/*
 * The header and footer every public page shares. Each lives in its own page
 * ("site-header", "site-footer") so it is edited once, in the same editor.
 * The header and its mega menu are in nav.tsx.
 */
import { footerColumnLinks, statusPagePath } from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import { EmailForm } from "../../audience/email-form";
import { statusSummaryOptions } from "../../status/queries";
import { Wordmark } from "../kit/brand";
import {
  ELink,
  EText,
  type LinkValue,
  SiteLink,
  useEditing,
} from "../kit/editable";
import type { Field } from "../kit/fields";
import { LanguageSwitcher } from "../kit/languages";
import { isProfileLink, SocialMark, socialIconOptions } from "../kit/social";
import { Block, defineBlock } from "../kit/ui";
import { SpotSwitch } from "../spotting/switch";

import { signup } from "./audience";
import "./footer.css";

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
  /** "What's built in?": Feature spotting's switch (PRD 106). */
  spotting?: boolean;
};

/**
 * The dot beside the footer's link to /status (PRD 72) while a component
 * is degraded or an incident is open; nothing while all is well.
 */
function StatusDot() {
  const { data } = useQuery(statusSummaryOptions);
  if (!data || data.state === "operational") return null;
  return (
    <span
      role="img"
      aria-label={data.text}
      title={data.text}
      className="site-footer-status"
      data-state={data.state}
    />
  );
}

function SiteFooterView({
  newsletterNote = "",
  newsletterButton = "Subscribe",
  newsletterSource = "footer",
  socials = [],
  columns = [],
  ticker = "",
  credit = "",
  spotting = false,
}: FooterProps) {
  const editing = useEditing();
  const shownSocials = editing
    ? socials
    : socials.filter((social) => isProfileLink(social.href));
  return (
    <Block as="footer" className="site-footer">
      <div className="site-wrap">
        <div className="site-footer-grid" data-columns={columns.length}>
          {columns.map((column, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: columns have no ids
            <div key={index} className="site-footer-card">
              <EText
                path={`columns.${index}.title`}
                as="h2"
                className="site-footer-name t-h5"
              />
              <ul className="site-footer-menu">
                {(column.links ?? []).map((link, l) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: links have no ids
                  <li key={l}>
                    <ELink
                      path={`columns.${index}.links.${l}`}
                      className="site-footer-link"
                    />
                    {link.href === statusPagePath && <StatusDot />}
                  </li>
                ))}
              </ul>
            </div>
          ))}
          <div className="site-footer-wrap">
            <div className="site-footer-card" data-spot="audience">
              <EText
                path="newsletterTitle"
                as="h2"
                className="site-footer-name t-h5"
              />
              <EmailForm
                tone="light"
                layout="underline"
                editing={editing}
                placeholder="Email"
                buttonText={newsletterButton}
                send={signup(newsletterSource, newsletterNote)}
                className="w-full"
                note={
                  <EText
                    path="newsletterNote"
                    as="p"
                    className="t-sm mt-4 text-(--dark-text)"
                  />
                }
              />
            </div>
            {shownSocials.length > 0 && (
              <ul className="site-footer-socials">
                {shownSocials.map((social, index) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: links have no ids
                  <li key={index}>
                    <SiteLink
                      href={social.href ?? ""}
                      aria-label={social.label}
                      className="site-footer-social"
                    >
                      <SocialMark icon={social.icon} size={18} />
                    </SiteLink>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
        <div className="site-footer-legal">
          <EText path="copyright" />
          {(credit || editing) && (
            <>
              <span aria-hidden="true" className="site-footer-dot" />
              <EText path="credit" />
            </>
          )}
          <LanguageSwitcher className="site-footer-languages" />
          {spotting && <SpotSwitch className="site-footer-spot" />}
        </div>
        <Wordmark text={ticker} className="site-footer-mark" />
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
    { type: "text", key: "ticker", label: "Wordmark" },
    { type: "text", key: "copyright", label: "Copyright" },
    { type: "text", key: "credit", label: "Credit" },
    {
      type: "toggle",
      key: "spotting",
      label: "Show the What's built in? switch",
    },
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
          // The Compare column lists every comparison (PRD 115).
          max: footerColumnLinks,
        },
      ],
      make: () => ({ title: "Column", links: [] }),
      max: 4,
    },
  ],
});
