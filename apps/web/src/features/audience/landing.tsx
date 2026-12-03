/*
 * Where the audience emails' links land (PRD 35): /email/confirm,
 * /email/unsubscribe and /email/download. Each posts its token once, from an
 * effect (these pages are also rendered on the server), and shows one calm
 * card in the site's look: the pricing cards' whitesmoke on 8px corners, a
 * pastel icon tile, a Tanker title over Inter text and the orange button.
 * Unsubscribing happens on arrival, and the same card offers to undo it.
 */
import "../site/kit/site.css";
import "./audience.css";
import { isToolResultPath } from "@repo/contracts";
import { useMutation } from "@tanstack/react-query";
import { getRouteApi, Link } from "@tanstack/react-router";
import {
  ArrowDownToLine,
  ArrowRight,
  Check,
  Link2Off,
  MailX,
} from "lucide-react";
import { type ReactNode, useEffect, useRef } from "react";
import { analytics } from "../../lib/analytics";
import { ApiError } from "../../lib/auth-client";
import {
  confirmSubscription,
  openDownload,
  problem,
  resubscribe,
  unsubscribe,
} from "./api";
import { Spinner } from "./fields";

const confirmRoute = getRouteApi("/email/confirm");
const unsubscribeRoute = getRouteApi("/email/unsubscribe");
const downloadRoute = getRouteApi("/email/download");

/** Posts the token once, after the first render. */
export function usePostOnce<T>(
  token: string | undefined,
  post: (token: string) => Promise<T>,
) {
  const mutation = useMutation({ mutationFn: post });
  const sent = useRef(false);
  useEffect(() => {
    if (sent.current || !token) return;
    sent.current = true;
    mutation.mutate(token);
  }, [token, mutation]);
  return mutation;
}

/**
 * The email links' pages (here and the newsletter's preferences): one card
 * on white under a way back to the site. `live` announces what the card
 * says as it changes; a page with a form turns it off.
 */
export function Shell({
  children,
  live = true,
}: {
  children: ReactNode;
  live?: boolean;
}) {
  return (
    <div
      className="site @container/page flex min-h-dvh flex-col"
      style={{ background: "#fff", color: "var(--dark-text)" }}
    >
      <header className="site-wrap flex h-20 items-center">
        <Link
          to="/"
          className="t-h6 inline-flex items-center gap-2 transition-colors hover:text-(--primary)"
          style={{ color: "var(--neutral)" }}
        >
          <span
            aria-hidden="true"
            className="size-2.5 rounded-[2px]"
            style={{ background: "var(--primary)" }}
          />
          Back to the site
        </Link>
      </header>
      <main
        id="main-content"
        className="flex flex-1 items-start justify-center px-4 pt-[8vh] pb-20"
      >
        <div
          className="aud-in flex w-full max-w-[560px] flex-col items-start gap-5 rounded-(--radius) p-10 @max-[768px]/page:p-6 @max-[480px]/page:p-4"
          style={{ background: "var(--card)" }}
          aria-live={live ? "polite" : undefined}
        >
          {children}
        </div>
      </main>
    </div>
  );
}

/** A pastel icon tile (the reference's 40px, 4px corners). */
export function Mark({ icon, fill }: { icon: ReactNode; fill: string }) {
  return (
    <span
      aria-hidden="true"
      className="grid size-10 flex-none place-items-center rounded-[4px]"
      style={{ background: fill, color: "var(--neutral)" }}
    >
      {icon}
    </span>
  );
}

const Done = () => (
  <Mark icon={<Check size={18} strokeWidth={2.5} />} fill="var(--leaf)" />
);

export function Title({ children }: { children: ReactNode }) {
  return (
    <h1 className="t-h4" style={{ color: "var(--neutral)" }}>
      {children}
    </h1>
  );
}

export function Text({ children }: { children: ReactNode }) {
  return (
    <p className="t-body" style={{ color: "var(--dark-text)" }}>
      {children}
    </p>
  );
}

export function Address({ children }: { children: ReactNode }) {
  return (
    <strong
      className="aud-address font-medium"
      style={{ color: "var(--neutral)" }}
    >
      {children}
    </strong>
  );
}

export function Working({ children }: { children: ReactNode }) {
  return (
    <div
      className="flex items-center gap-3"
      style={{ color: "var(--dark-text)" }}
    >
      <Spinner size={18} />
      <p className="t-body">{children}</p>
    </div>
  );
}

function HomeButton({
  variant = "accent",
}: {
  variant?: "accent" | "outline-dark";
}) {
  return (
    <Link to="/" className="site-btn mt-2" data-variant={variant}>
      Go to the site
    </Link>
  );
}

/**
 * Back to where the confirm link was sent from: a free tool's result, or
 * the page a paywall stood on.
 */
function NextButton({ href }: { href: string }) {
  return (
    <a href={href} className="site-btn mt-2" data-variant="accent">
      {isToolResultPath(href) ? "Open your result" : "Keep reading"}
      <ArrowRight size={16} aria-hidden="true" />
    </a>
  );
}

/** A link that doesn't work: mistyped, cut short, or the post failed. */
export function Broken({ error, what }: { error: unknown; what: string }) {
  const missing =
    !error ||
    (error instanceof ApiError &&
      (error.status === 404 || error.status === 400));
  return (
    <>
      <Mark icon={<Link2Off size={18} />} fill="var(--pink)" />
      <Title>
        {missing ? "This link doesn't work" : "Something went wrong"}
      </Title>
      <Text>
        {missing
          ? `It may have been cut short when you copied it. Open the email again and use the whole link to ${what}.`
          : problem(error)}
      </Text>
      <HomeButton variant="outline-dark" />
    </>
  );
}

export function ConfirmPage() {
  const { token, next, open } = confirmRoute.useSearch();
  const confirm = usePostOnce(token, (value) =>
    confirmSubscription(value, open),
  );
  const tracked = useRef(false);
  useEffect(() => {
    // Only the visit that confirmed counts; reopening the link doesn't.
    if (!confirm.data?.confirmedNow || tracked.current) return;
    tracked.current = true;
    analytics.track("subscription_confirmed");
  }, [confirm.data]);
  if (!token || confirm.isError)
    return (
      <Shell>
        <Broken error={confirm.error} what="confirm your subscription" />
      </Shell>
    );
  if (!confirm.data)
    return (
      <Shell>
        <Working>Confirming your subscription…</Working>
      </Shell>
    );
  const { email, status, opened, confirmedNow } = confirm.data;
  return (
    <Shell>
      {status === "unsubscribed" ? (
        <>
          <Mark icon={<MailX size={18} />} fill="var(--rose)" />
          <Title>This address is unsubscribed</Title>
          <Text>
            <Address>{email}</Address> unsubscribed after this link was sent, so
            we left it that way. To hear from us again, sign up from any form on
            the site.
          </Text>
        </>
      ) : open && !confirmedNow ? (
        // A paywall's link to open another browser, for an address
        // confirmed before.
        opened ? (
          <>
            <Done />
            <Title>You can read on</Title>
            <Text>
              The browser you gave <Address>{email}</Address> in stays open for
              you now. Nothing else to do.
            </Text>
          </>
        ) : (
          <>
            <Mark icon={<Link2Off size={18} />} fill="var(--pink)" />
            <Title>This link has run out</Title>
            <Text>
              It may be more than two weeks old, that browser was given another
              address since, or <Address>{email}</Address> has opened as many
              browsers as it can today. Give it on the page again (tomorrow, if
              you've opened a few today) and we'll send a new one.
            </Text>
          </>
        )
      ) : (
        <>
          <Done />
          <Title>You're subscribed</Title>
          <Text>
            Thanks for confirming. We'll write to <Address>{email}</Address>,
            and every email has a link to unsubscribe in one click.
            {open &&
              (opened
                ? " The browser you gave it in stays open for you now."
                : " This link couldn't keep that browser open, so give your email on the page again to read on there.")}
          </Text>
        </>
      )}
      {next ? <NextButton href={next} /> : <HomeButton />}
    </Shell>
  );
}

export function UnsubscribePage() {
  const { token } = unsubscribeRoute.useSearch();
  const leave = usePostOnce(token, unsubscribe);
  const back = useMutation({ mutationFn: resubscribe });
  if (!token || leave.isError)
    return (
      <Shell>
        <Broken error={leave.error} what="unsubscribe" />
      </Shell>
    );
  if (!leave.data)
    return (
      <Shell>
        <Working>Unsubscribing you…</Working>
      </Shell>
    );
  if (back.data?.status === "confirmed")
    return (
      <Shell>
        <Done />
        <Title>Welcome back</Title>
        <Text>
          You're subscribed again, so <Address>{back.data.email}</Address> will
          hear from us as before.
        </Text>
        <HomeButton />
      </Shell>
    );
  return (
    <Shell>
      <Mark icon={<MailX size={18} />} fill="var(--rose)" />
      <Title>You're unsubscribed</Title>
      <Text>
        We won't email <Address>{leave.data.email}</Address> again. It's done,
        there's nothing else to click. Unsubscribed by mistake? You can undo it
        here.
      </Text>
      {back.isError && (
        <p role="alert" className="t-sm" style={{ color: "#b42318" }}>
          {problem(back.error)}
        </p>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => back.mutate(token)}
          disabled={back.isPending}
          aria-busy={back.isPending || undefined}
          className="site-btn"
          data-variant="outline-dark"
        >
          {back.isPending ? (
            <>
              <Spinner />
              <span>Resubscribing…</span>
            </>
          ) : (
            "Resubscribe"
          )}
        </button>
        <Link
          to="/"
          className="t-h6 underline decoration-1 underline-offset-4 transition-colors hover:text-(--primary)"
          style={{ color: "var(--neutral)" }}
        >
          Go to the site
        </Link>
      </div>
    </Shell>
  );
}

export function DownloadPage() {
  const { token } = downloadRoute.useSearch();
  const open = usePostOnce(token, openDownload);
  if (!token || open.isError)
    return (
      <Shell>
        <Broken error={open.error} what="get your download" />
      </Shell>
    );
  if (!open.data)
    return (
      <Shell>
        <Working>Getting your download…</Working>
      </Shell>
    );
  const { title, description, url, confirmed } = open.data;
  const external = /^https?:\/\//.test(url);
  return (
    <Shell>
      <Mark icon={<ArrowDownToLine size={18} />} fill="var(--sky)" />
      <p className="site-kicker t-body" style={{ color: "var(--dark-text)" }}>
        Your download
      </p>
      <Title>{title}</Title>
      {description && <Text>{description}</Text>}
      <a
        href={url}
        {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
        className="site-btn mt-2 max-w-full whitespace-normal text-left"
        data-variant="accent"
      >
        <ArrowDownToLine size={16} aria-hidden="true" />
        Open {title}
      </a>
      <p className="t-sm" style={{ color: "var(--dark-text)" }}>
        {confirmed
          ? "You're also subscribed, as you asked. Every email has a one-click unsubscribe link. "
          : ""}
        This link keeps working, so you can come back to it from the email.
      </p>
    </Shell>
  );
}
