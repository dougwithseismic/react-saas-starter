/*
 * A password-protected page (PRD 80, part C), as a visitor without the
 * password sees it: the site's header and footer around one question, in the
 * site's own type and form styles. The right password sets a cookie for a
 * week and the page loads in place.
 */
import { type PublicPage, pagePasswordLimits } from "@repo/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { Eye, EyeOff, LockKeyhole } from "lucide-react";
import { type FormEvent, useId, useRef, useState } from "react";
import { z } from "zod";
import { post } from "../../lib/api";
import { problem } from "../audience/api";
import "../forms/forms.css";
import { useSite } from "./kit/editable";
import "./kit/site.css";
import { pageRoot } from "./primitives";
import { siteOptions } from "./queries";

/** The password was right but the page still came back locked. */
class NotKept extends Error {}

export function PasswordGate({
  path,
  page,
}: {
  path: string;
  /** The locked page: no content, only its root's colours. */
  page: PublicPage;
}) {
  const ids = { input: useId(), error: useId(), help: useId() };
  const queryClient = useQueryClient();
  const router = useRouter();
  const { nav } = useSite();
  const root = page.content.ROOT?.props as
    | { background?: string; color?: string }
    | undefined;
  const input = useRef<HTMLInputElement>(null);
  const [password, setPassword] = useState("");
  const [visible, setVisible] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const unlock = useMutation({
    mutationFn: async () => {
      await post("/api/pages/unlock", z.null(), { path, password });
      // The page, fetched again with the new cookie, replaces this form.
      const page = await queryClient.fetchQuery({
        ...siteOptions(path),
        staleTime: 0,
      });
      if (page?.locked) throw new NotKept();
      // Then the route loads again for the page's title, tests and forms.
      await router.invalidate();
    },
    onError: (failure) => {
      setError(
        failure instanceof NotKept
          ? "The password was right, but your browser didn't keep it. Allow cookies for this site, then try again."
          : problem(failure),
      );
      input.current?.select();
    },
  });
  const busy = unlock.isPending || unlock.isSuccess;
  function submit(event: FormEvent) {
    event.preventDefault();
    if (!password) {
      setError("Enter the password.");
      input.current?.focus();
      return;
    }
    setError(null);
    unlock.mutate();
  }
  return (
    // The page's own root, so its colours and the site's type and buttons
    // apply as they do on any page.
    <div
      {...pageRoot({
        background: root?.background,
        color: root?.color,
        nav,
        part: false,
      })}
    >
      <section className="pg-gate">
        <div className="site-wrap">
          <form className="pg-gate-card fm" onSubmit={submit} noValidate>
            <span className="pg-gate-icon" aria-hidden="true">
              <LockKeyhole />
            </span>
            <h1 className="t-h3 pg-gate-title">This page is private</h1>
            <p id={ids.help} className="t-body pg-gate-text">
              Enter the password you were given to see it.
            </p>
            <label htmlFor={ids.input} className="fm-label t-sm">
              Password
            </label>
            <span className="pg-gate-field">
              <input
                ref={input}
                id={ids.input}
                className="fm-input t-body"
                type={visible ? "text" : "password"}
                autoComplete="current-password"
                // A visitor opens the page to type this, so it's where they start.
                // biome-ignore lint/a11y/noAutofocus: the page's only question
                autoFocus
                maxLength={pagePasswordLimits.max}
                value={password}
                disabled={busy}
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? `${ids.error} ${ids.help}` : ids.help}
                onChange={(event) => {
                  setPassword(event.target.value);
                  if (error) setError(null);
                }}
              />
              <button
                type="button"
                className="pg-gate-reveal"
                aria-label={visible ? "Hide the password" : "Show the password"}
                aria-pressed={visible}
                onClick={() => {
                  setVisible((on) => !on);
                  input.current?.focus();
                }}
              >
                {visible ? (
                  <EyeOff aria-hidden="true" />
                ) : (
                  <Eye aria-hidden="true" />
                )}
              </button>
            </span>
            {error && (
              <span
                id={ids.error}
                role="alert"
                className="fm-error t-sm aud-in"
              >
                {error}
              </span>
            )}
            <button
              type="submit"
              aria-busy={busy || undefined}
              disabled={busy}
              className="site-btn t-btn pg-gate-submit justify-center rounded-[32px]"
              data-variant="dark"
            >
              {busy ? "Opening…" : "Open the page"}
            </button>
          </form>
        </div>
      </section>
    </div>
  );
}
