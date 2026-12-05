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
import { useEffect, useRef } from "react";
import { analytics } from "../../lib/analytics";
import {
  confirmSubscription,
  openDownload,
  problem,
  resubscribe,
  unsubscribe,
} from "./api";
import { Spinner } from "./fields";
import {
  Address,
  Broken,
  HomeButton,
  Mark,
  Shell,
  Text,
  Title,
  usePostOnce,
  Working,
} from "./landing-kit";

const confirmRoute = getRouteApi("/email/confirm");
const unsubscribeRoute = getRouteApi("/email/unsubscribe");
const downloadRoute = getRouteApi("/email/download");

const Done = () => (
  <Mark icon={<Check size={18} strokeWidth={2.5} />} fill="var(--leaf)" />
);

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
