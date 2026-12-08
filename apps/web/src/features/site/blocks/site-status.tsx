/*
 * The two pages shown instead of the site while it isn't live (PRD 92),
 * each one block filling the screen: the site's name, a heading, a line of
 * text, then coming soon's waitlist and countdown to the launch time, or
 * maintenance's back-by time and a way to get in touch. Both ask now and
 * then whether the site is back, and reload onto it when it is. The times
 * come with the page from the server; in the editor, from Site status.
 */
import { type ShownSiteStatus, siteTimeLabel } from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useHydrated } from "../../../lib/ssr";
import { EmailForm } from "../../audience/email-form";
import { siteBackOptions, siteStatusOptions } from "../../site-status/queries";
import {
  ELink,
  EText,
  type LinkValue,
  SiteLink,
  useSite,
} from "../kit/editable";
import type { Field } from "../kit/fields";
import { useEditing } from "../kit/motion";
import { isProfileLink, SocialMark, socialIconOptions } from "../kit/social";
import { Block, defineBlock } from "../kit/ui";
import { signup } from "./audience";
import "./site-status.css";

/** The launch or back-by time: the server's, or Site status's in the editor. */
function useTimes(): Pick<ShownSiteStatus, "launchAt" | "backBy" | "timeZone"> {
  const editing = useEditing();
  const shown = useSite().siteStatus;
  const admin = useQuery({ ...siteStatusOptions, enabled: editing });
  if (shown) return shown;
  if (editing && admin.data)
    return {
      launchAt: admin.data.mode === "coming-soon" ? admin.data.launchAt : null,
      backBy: admin.data.mode === "maintenance" ? admin.data.backBy : null,
      timeZone: admin.data.timeZone,
    };
  return { launchAt: null, backBy: null, timeZone: "UTC" };
}

/**
 * Reloads onto the site once it's back: every minute, or every 10 seconds
 * once the launch time has passed. Not in the editor, nor when the page is
 * an admin's own look at it.
 */
function useReloadWhenBack(soon: boolean) {
  const editing = useEditing();
  const shown = !!useSite().siteStatus;
  const hydrated = useHydrated();
  const check = useQuery({
    ...siteBackOptions(soon ? 10_000 : 60_000),
    enabled: hydrated && shown && !editing,
  });
  useEffect(() => {
    if (check.data && !check.data.closed) window.location.reload();
  }, [check.data]);
}

/** Ticks every second in the browser; the server's render is its moment. */
function useNow(on: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [on]);
  return now;
}

const units = [
  ["Days", 86_400_000],
  ["Hours", 3_600_000],
  ["Minutes", 60_000],
  ["Seconds", 1000],
] as const;

function Countdown({ at, zone }: { at: string; zone: string }) {
  const hydrated = useHydrated();
  const now = useNow(hydrated);
  const left = Math.max(0, new Date(at).getTime() - now);
  useReloadWhenBack(left === 0);
  const label = siteTimeLabel(at, zone);
  if (left === 0)
    return (
      <p className="ss-count-now t-h5" role="status">
        Opening now…
      </p>
    );
  let rest = left;
  const values = units.map(([name, size]) => {
    const value = Math.floor(rest / size);
    rest -= value * size;
    return [name, value] as const;
  });
  return (
    <div className="ss-count">
      <div
        className="ss-count-cells"
        role="timer"
        aria-label={`Opens at ${label}`}
      >
        {values.map(([name, value]) => (
          <span key={name} className="ss-count-cell">
            <span className="ss-count-value t-h3" suppressHydrationWarning>
              {String(value).padStart(2, "0")}
            </span>
            <span className="ss-count-unit t-sm">{name}</span>
          </span>
        ))}
      </div>
      <p className="ss-when t-sm">
        Opens at <time dateTime={at}>{label}</time>
      </p>
    </div>
  );
}

type Social = { label?: string; href?: string; icon?: string };

function Socials({ socials }: { socials: Social[] }) {
  const shown = socials.filter((social) => isProfileLink(social.href));
  if (!shown.length) return null;
  return (
    <ul className="ss-socials" aria-label="Follow us">
      {shown.map((social, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: links have no ids
        <li key={index}>
          <SiteLink
            href={social.href ?? ""}
            aria-label={social.label}
            className="ss-social"
          >
            <SocialMark icon={social.icon} size={20} />
          </SiteLink>
        </li>
      ))}
    </ul>
  );
}

/* ------------------------------------------------------------------ */

export type ComingSoonProps = {
  brand?: string;
  kicker?: string;
  title?: string;
  text?: string;
  placeholder?: string;
  button?: string;
  consent?: string;
  /** Tags sign-ups from the waitlist, as "source" in Admin → Audience. */
  source?: string;
  successTitle?: string;
  /** Counts down to the launch time, when one is set. */
  countdown?: boolean;
  socials?: Social[];
};

function ComingSoonView({
  placeholder,
  button = "Join the waitlist",
  consent = "",
  source = "waitlist",
  successTitle,
  countdown = true,
  socials = [],
}: ComingSoonProps) {
  const editing = useEditing();
  const { launchAt, timeZone } = useTimes();
  // Without a countdown, still check now and then whether it's live.
  const counting = countdown && !!launchAt;
  useReloadWhenBack(false);
  return (
    <Block className="ss-screen" data-mode="coming-soon">
      <div className="ss-glow" aria-hidden="true" />
      <header className="ss-top site-wrap">
        <EText
          path="brand"
          as="p"
          placeholder="Site name"
          className="ss-brand t-h6"
        />
      </header>
      <div className="ss-body site-wrap">
        <EText
          path="kicker"
          as="p"
          placeholder="Label"
          className="ss-kicker t-tag"
        />
        <EText
          path="title"
          as="h1"
          multiline
          placeholder="Heading"
          className="ss-title t-h1"
        />
        <EText
          path="text"
          as="p"
          multiline
          placeholder="A line on what's coming"
          className="ss-text t-lg"
        />
        {counting && launchAt ? (
          <Countdown at={launchAt} zone={timeZone} />
        ) : (
          editing &&
          countdown && (
            <p className="ss-hint t-sm">
              The countdown shows here once a launch time is set in Site
              settings → Site status.
            </p>
          )
        )}
        <EmailForm
          tone="dark"
          layout="pill"
          editing={editing}
          placeholder={placeholder || "you@example.com"}
          buttonText={button}
          button={<EText path="button" placeholder="Join the waitlist" />}
          send={signup(source, consent)}
          sentTitle={successTitle || undefined}
          className="ss-form"
          note={
            <EText
              path="consent"
              as="p"
              multiline
              placeholder="What they'll get, and that they can unsubscribe"
              className="ss-note t-sm"
            />
          }
        />
      </div>
      <footer className="ss-foot site-wrap">
        <Socials socials={socials} />
      </footer>
    </Block>
  );
}

const linkItem: Field[] = [
  { type: "text", key: "label", label: "Label" },
  { type: "href", key: "href", label: "Link to" },
];

export const ComingSoon = defineBlock(ComingSoonView, {
  label: "Coming soon",
  fields: [
    { type: "text", key: "brand", label: "Site name" },
    { type: "text", key: "kicker", label: "Label" },
    { type: "text", key: "title", label: "Heading", multiline: true },
    { type: "text", key: "text", label: "Text", multiline: true },
    {
      type: "toggle",
      key: "countdown",
      label: "Countdown to the launch time",
      fallback: true,
    },
    { type: "text", key: "placeholder", label: "Email hint" },
    { type: "text", key: "button", label: "Button" },
    { type: "text", key: "consent", label: "Consent line", multiline: true },
    { type: "text", key: "successTitle", label: "After joining" },
    { type: "text", key: "source", label: "Source tag" },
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
      make: () => ({ label: "X", href: "https://x.com", icon: "x" }),
      max: 6,
    },
  ],
});

/* ------------------------------------------------------------------ */

export type MaintenanceProps = {
  brand?: string;
  kicker?: string;
  title?: string;
  text?: string;
  /** Before the back-by time: "Back by". */
  backBy?: string;
  link?: LinkValue;
};

function MaintenanceView(_props: MaintenanceProps) {
  const editing = useEditing();
  const { backBy, timeZone } = useTimes();
  useReloadWhenBack(false);
  return (
    <Block className="ss-screen" data-mode="maintenance">
      <div className="ss-glow" aria-hidden="true" />
      <header className="ss-top site-wrap">
        <EText
          path="brand"
          as="p"
          placeholder="Site name"
          className="ss-brand t-h6"
        />
      </header>
      <div className="ss-body site-wrap">
        <EText
          path="kicker"
          as="p"
          placeholder="Label"
          className="ss-kicker t-tag"
        />
        <EText
          path="title"
          as="h1"
          multiline
          placeholder="Heading"
          className="ss-title t-h1"
        />
        <EText
          path="text"
          as="p"
          multiline
          placeholder="A line on what's happening"
          className="ss-text t-lg"
        />
        {backBy ? (
          <p className="ss-back t-h5">
            <EText path="backBy" placeholder="Back by" />{" "}
            <time dateTime={backBy}>{siteTimeLabel(backBy, timeZone)}</time>
          </p>
        ) : (
          editing && (
            <p className="ss-hint t-sm">
              The time you're back by shows here once it's set in Site settings
              → Site status.
            </p>
          )
        )}
        <div className="ss-actions">
          <ELink path="link" variant="light" />
        </div>
      </div>
      <footer className="ss-foot site-wrap" />
    </Block>
  );
}

export const Maintenance = defineBlock(MaintenanceView, {
  label: "Maintenance",
  fields: [
    { type: "text", key: "brand", label: "Site name" },
    { type: "text", key: "kicker", label: "Label" },
    { type: "text", key: "title", label: "Heading", multiline: true },
    { type: "text", key: "text", label: "Text", multiline: true },
    { type: "text", key: "backBy", label: "Before the time" },
    { type: "link", key: "link", label: "Link" },
  ],
});
