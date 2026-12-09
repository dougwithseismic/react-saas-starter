/*
 * "Free with your email" on a paywall (PRD 94, part B): what the Plans
 * block offers for a lock whose rule is the email. The address joins the
 * audience through its double opt-in, with the consent line shown here
 * stored as proof (and the visit's newsletter referral code, as any signup
 * carries), and the page opens for this browser session at once.
 * Signed out, it stays open in this browser once a link emailed for it is
 * clicked (the confirmation, or for an address confirmed before, a link
 * that opens this browser), and the page says so only when one went.
 * Signed in, it's the account's own address, and only once that's
 * verified: until then it asks for that first and sends nothing. The
 * server decides what opens.
 */
import { type PaywallEmail, paywallEmailSchema } from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import { Mail } from "lucide-react";
import { useId, useRef, useState } from "react";
import { analytics } from "../../../lib/analytics";
import { post } from "../../../lib/api";
import { ApiError, authClient, unwrap } from "../../../lib/auth-client";
import { friendCode, visitContext } from "../../audience/api";
import { Honeypot } from "../../audience/fields";
import { sessionOptions } from "../../auth/queries";
import { trackClicked } from "./actions";
import { type LockInfo, usePagePaywalls } from "./context";

/** The line stored with the signup, as the visitor saw it. */
export const paywallConsent =
  "Send me email from this site. I can unsubscribe at any time.";

/** What the page says once an address opens it, for PaywallReturn. */
export const paywallOpenedEvent = "site:paywall-opened";
export type PaywallOpened = { text: string };

/**
 * What the page says once an address opens it: a link that keeps this
 * browser open is promised only when the server says one went.
 */
export function paywallOpenedWords(
  answer: Pick<PaywallEmail, "confirmed" | "result" | "link">,
  signedIn: boolean,
) {
  if (answer.confirmed) return "You're in. Enjoy the rest.";
  if (signedIn)
    return "You're in. Confirm your email from your inbox to keep it open.";
  if (answer.link === "open") return "You're in. This browser stays open.";
  if (answer.link === "sent-earlier")
    return "You're in. The link we emailed you today keeps this browser open.";
  if (answer.link === "none") return "You're in for this visit.";
  return answer.result === "already"
    ? "You're in. We've emailed you a link that keeps this browser open."
    : "You're in. Confirm your email from your inbox to keep this browser open.";
}

function announce(text: string) {
  window.dispatchEvent(
    new CustomEvent<PaywallOpened>(paywallOpenedEvent, { detail: { text } }),
  );
}

export function PaywallEmailForm({
  lock,
  preview,
  label,
}: {
  lock: LockInfo | null;
  preview: boolean;
  label: string;
}) {
  const ids = { email: useId(), consent: useId() };
  const session = useQuery({ ...sessionOptions, enabled: !preview });
  const user = session.data?.user;
  const page = usePagePaywalls();
  const shownAt = useRef(Date.now());
  const [email, setEmail] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [verify, setVerify] = useState(false);
  const [sent, setSent] = useState(false);

  async function send(nickname: string) {
    if (!lock || preview) return;
    setBusy(true);
    setProblem(null);
    try {
      const { page: _page, ...context } = visitContext();
      const answer = await post("/api/site/paywall-email", paywallEmailSchema, {
        ...(user ? {} : { email }),
        consent: paywallConsent,
        referral: friendCode(),
        path: lock.path,
        paywall: lock.paywall || null,
        nickname,
        elapsedMs: Date.now() - shownAt.current,
        ...context,
      });
      if (answer.state === "verify") {
        setVerify(true);
        return;
      }
      trackClicked(lock, "email");
      // Only an address the audience took in counts as a signup.
      if (answer.joined) analytics.track("subscribed", { source: "paywall" });
      announce(paywallOpenedWords(answer, !!user));
      await page?.reopen?.();
    } catch (error) {
      setProblem(
        error instanceof ApiError
          ? error.message
          : "That didn't send. Check your connection and try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function resend() {
    if (!user) return;
    setBusy(true);
    setProblem(null);
    try {
      unwrap(
        await authClient.sendVerificationEmail({
          email: user.email,
          callbackURL: `${window.location.origin}${lock?.path ?? "/"}`,
        }),
      );
      setSent(true);
    } catch (error) {
      setProblem(
        error instanceof Error && error.message
          ? error.message
          : "That didn't send. Check your connection and try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  if (verify)
    return (
      <div className="site-paywall-email" role="status">
        <p className="site-paywall-email-note">
          <Mail aria-hidden="true" />
          <span>
            {sent
              ? `Sent. Open the link in the email to ${user?.email ?? "you"}, then come back to read on.`
              : `Confirm your email address${user ? ` (${user.email})` : ""} first, then you can read on free.`}
          </span>
        </p>
        <button
          type="button"
          className="site-btn site-paywall-email-submit"
          data-variant="outline-dark"
          disabled={busy}
          onClick={() => void resend()}
        >
          {busy ? "Sending…" : sent ? "Send it again" : "Send the confirmation"}
        </button>
        {problem && (
          <p role="alert" className="site-paywall-problem">
            {problem}
          </p>
        )}
      </div>
    );

  return (
    <form
      className="site-paywall-email"
      noValidate={preview}
      onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        if (!preview && agreed) void send(String(form.get("nickname") ?? ""));
      }}
    >
      {!user && (
        <label htmlFor={ids.email} className="site-paywall-email-field">
          <span className="sr-only">Your email</span>
          <input
            id={ids.email}
            type="email"
            name="email"
            autoComplete="email"
            required
            placeholder="you@example.com"
            value={email}
            disabled={preview}
            onChange={(event) => setEmail(event.target.value)}
          />
        </label>
      )}
      {/* A field people never see: a bot that fills it opens nothing. */}
      <Honeypot />
      <label htmlFor={ids.consent} className="site-paywall-email-consent">
        <input
          id={ids.consent}
          type="checkbox"
          checked={agreed}
          required
          disabled={preview}
          onChange={(event) => setAgreed(event.target.checked)}
        />
        <span>{paywallConsent}</span>
      </label>
      <button
        type={preview ? "button" : "submit"}
        className="site-btn site-paywall-email-submit"
        disabled={!preview && (busy || !agreed)}
        aria-busy={busy || undefined}
      >
        {busy ? "Opening…" : label}
      </button>
      {user && !preview && (
        <p className="site-paywall-email-who">
          {user.emailVerified
            ? `With ${user.email}.`
            : `With ${user.email}. We'll ask you to confirm it first.`}
        </p>
      )}
      {problem && (
        <p role="alert" className="site-paywall-problem">
          {problem}
        </p>
      )}
    </form>
  );
}
