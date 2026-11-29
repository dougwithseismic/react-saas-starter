/*
 * Where the audience emails' links land (PRD 35): /email/confirm,
 * /email/unsubscribe and /email/download. Each posts its token once, from an
 * effect (these pages are also rendered on the server), and shows one calm
 * card in the site's look. Unsubscribing happens on arrival, and the same
 * card offers to undo it.
 */
import "@fontsource-variable/dm-sans";
import "@fontsource-variable/rethink-sans";
import "../site/kit/site.css";
import "./audience.css";
import { useMutation } from "@tanstack/react-query";
import { getRouteApi, Link } from "@tanstack/react-router";
import { ArrowDownToLine, ArrowRight, Link2Off, MailX } from "lucide-react";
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
import { SentMark, Spinner } from "./fields";

const confirmRoute = getRouteApi("/email/confirm");
const unsubscribeRoute = getRouteApi("/email/unsubscribe");
const downloadRoute = getRouteApi("/email/download");

/** Posts the token once, after the first render. */
function usePostOnce<T>(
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

function Shell({ children }: { children: ReactNode }) {
  return (
    <div
      className="site @container/page flex min-h-dvh flex-col"
      style={{ background: "var(--paper)", color: "var(--ink)" }}
    >
      <header className="site-wrap flex h-20 items-center">
        <Link
          to="/"
          className="t-btn inline-flex items-center gap-2 transition-opacity hover:opacity-70"
          style={{ color: "var(--ink-2)" }}
        >
          <span
            aria-hidden="true"
            className="size-2.5 rounded-[1px]"
            style={{ background: "var(--ink-2)" }}
          />
          Back to the site
        </Link>
      </header>
      <main
        id="main-content"
        className="flex flex-1 items-start justify-center px-5 pt-[8vh] pb-20"
      >
        <div
          className="aud-in w-full max-w-[520px] rounded-[4px] px-[2px] pt-[2px] pb-3"
          style={{ background: "var(--line)" }}
        >
          <div
            className="flex flex-col items-start gap-5 rounded-[2px] bg-white p-10 @max-[810px]/page:p-7"
            aria-live="polite"
          >
            {children}
          </div>
        </div>
      </main>
    </div>
  );
}

function Mark({ icon }: { icon: ReactNode }) {
  return (
    <span
      aria-hidden="true"
      className="grid size-10 flex-none place-items-center rounded-full"
      style={{ background: "var(--paper)", color: "var(--ink-2)" }}
    >
      {icon}
    </span>
  );
}

function Title({ children }: { children: ReactNode }) {
  return (
    <h1 className="t-h4" style={{ color: "var(--ink-2)" }}>
      {children}
    </h1>
  );
}

function Text({ children }: { children: ReactNode }) {
  return (
    <p className="t-body" style={{ color: "var(--muted)" }}>
      {children}
    </p>
  );
}

function Address({ children }: { children: ReactNode }) {
  return (
    <strong
      className="aud-address font-medium"
      style={{ color: "var(--ink-2)" }}
    >
      {children}
    </strong>
  );
}

function Working({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-center gap-3" style={{ color: "var(--muted)" }}>
      <Spinner size={18} />
      <p className="t-body">{children}</p>
    </div>
  );
}

function HomeButton({
  variant = "dark",
}: {
  variant?: "dark" | "outline-dark";
}) {
  return (
    <Link
      to="/"
      className="site-btn t-btn mt-2 rounded-[32px]"
      data-variant={variant}
    >
      Go to the site
    </Link>
  );
}

/** Back to the free tool's result the confirm link was sent with. */
function ResultButton({ href }: { href: string }) {
  return (
    <a
      href={href}
      className="site-btn t-btn mt-2 rounded-[32px]"
      data-variant="dark"
    >
      Open your result
      <ArrowRight size={16} aria-hidden="true" />
    </a>
  );
}

/** A link that doesn't work: mistyped, cut short, or the post failed. */
function Broken({ error, what }: { error: unknown; what: string }) {
  const missing =
    !error ||
    (error instanceof ApiError &&
      (error.status === 404 || error.status === 400));
  return (
    <>
      <Mark icon={<Link2Off size={18} />} />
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
  const { token, next } = confirmRoute.useSearch();
  const confirm = usePostOnce(token, confirmSubscription);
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
  const { email, status } = confirm.data;
  return (
    <Shell>
      {status === "unsubscribed" ? (
        <>
          <Mark icon={<MailX size={18} />} />
          <Title>This address is unsubscribed</Title>
          <Text>
            <Address>{email}</Address> unsubscribed after this link was sent, so
            we left it that way. To hear from us again, sign up from any form on
            the site.
          </Text>
        </>
      ) : (
        <>
          <SentMark tone="light" />
          <Title>You're subscribed</Title>
          <Text>
            Thanks for confirming. We'll write to <Address>{email}</Address>,
            and every email has a link to unsubscribe in one click.
          </Text>
        </>
      )}
      {next ? <ResultButton href={next} /> : <HomeButton />}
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
        <SentMark tone="light" />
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
      <Mark icon={<MailX size={18} />} />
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
          className="site-btn t-btn rounded-[32px]"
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
          className="t-btn underline decoration-1 underline-offset-4 transition-opacity hover:opacity-70"
          style={{ color: "var(--ink-2)" }}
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
      <Mark icon={<ArrowDownToLine size={18} />} />
      <p className="site-kicker t-body" style={{ color: "var(--muted)" }}>
        Your download
      </p>
      <Title>{title}</Title>
      {description && <Text>{description}</Text>}
      <a
        href={url}
        {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
        className="site-btn t-btn mt-2 rounded-[32px]"
        data-variant="dark"
      >
        <ArrowDownToLine size={16} aria-hidden="true" />
        Open {title}
      </a>
      <p className="t-sm" style={{ color: "rgba(77, 96, 100, 0.75)" }}>
        {confirmed
          ? "You're also subscribed, as you asked. Every email has a one-click unsubscribe link. "
          : ""}
        This link keeps working, so you can come back to it from the email.
      </p>
    </Shell>
  );
}
