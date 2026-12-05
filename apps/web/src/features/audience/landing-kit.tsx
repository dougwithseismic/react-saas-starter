/*
 * The card every /email/ link's page shows (PRD 35): the pricing cards'
 * whitesmoke on 8px corners under a way back to the site, a pastel icon
 * tile, a Tanker title over Inter text and the orange button. The audience
 * emails' pages (landing.tsx) and the newsletter's, community's and courses'
 * fill it. It lives apart from landing.tsx so Admin -> Design can draw it
 * without pulling that route module into the entry chunk.
 */
import "../site/kit/site.css";
import "./audience.css";
import { useMutation } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Link2Off } from "lucide-react";
import { type ReactNode, useEffect, useRef } from "react";
import { ApiError } from "../../lib/auth-client";
import { problem } from "./api";
import { Spinner } from "./fields";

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
 * One card on white under a way back to the site. `live` announces what
 * the card says as it changes; a page with a form turns it off.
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

/** The way home when a page has nowhere better to send the reader. */
export function HomeButton({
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
