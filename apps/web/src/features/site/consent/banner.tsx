import {
  type ConsentChoice,
  type ConsentMode,
  defaultConsentText,
  type SiteConsentInput,
} from "@repo/contracts";
import { type Ref, useEffect, useRef } from "react";
import { choose, dismiss, reopen, useConsent } from "../../../lib/consent";
import { useFootRoom } from "../../../lib/foot-room";
import "../kit/site.css";
import "./banner.css";

/** A link to this address anywhere on the site opens the banner again. */
export const cookieSettingsHref = "#cookie-settings";

/** What a reopened banner says the visitor answered last time. */
function keptAnswer(mode: ConsentMode, choice: ConsentChoice | null) {
  if (choice === "yes" && mode === "opt-in")
    return "You accepted cookies on this site.";
  if (choice === "no") return "You declined cookies on this site.";
  if (choice && mode === "notice") return "You've seen this before.";
  return null;
}

/**
 * The cookie banner (PRD 80, part D), in the site's own type and buttons.
 * It never covers the page: visitors can read on and answer later, and
 * nothing is tracked meanwhile. Declining is one click, like accepting.
 * The mode comes from the page's meta tag or the server; the page's data
 * brings the words and the policy link.
 */
export function ConsentBanner({ consent }: { consent?: SiteConsentInput }) {
  const state = useConsent();
  const first = useRef<HTMLButtonElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const shown = state.showing && !!state.mode && state.mode !== "off";
  // While it shows, the room it takes at the foot of the window.
  useFootRoom(root, shown, "--site-consent-room");
  useEffect(() => {
    const open = (event: MouseEvent) => {
      const link = (event.target as Element | null)?.closest?.("a[href]");
      if (link?.getAttribute("href") !== cookieSettingsHref) return;
      event.preventDefault();
      reopen();
    };
    document.addEventListener("click", open);
    return () => document.removeEventListener("click", open);
  }, []);
  // Opened from a link: the answer buttons take focus, as a menu would.
  useEffect(() => {
    if (state.reopened) first.current?.focus();
  }, [state.reopened]);
  useEffect(() => {
    if (!state.reopened) return;
    const close = (event: KeyboardEvent) => {
      if (event.key === "Escape") dismiss();
    };
    document.addEventListener("keydown", close);
    return () => document.removeEventListener("keydown", close);
  }, [state.reopened]);
  if (!shown || !state.mode || state.mode === "off") return null;
  return (
    <div ref={root} className="site site-consent-root">
      <ConsentCard
        mode={state.mode}
        text={consent?.text}
        policyUrl={consent?.policyUrl}
        firstRef={first}
        onChoose={choose}
        kept={state.reopened ? keptAnswer(state.mode, state.choice) : null}
      />
    </div>
  );
}

/** The banner's card, also shown as the preview in Site settings. */
export function ConsentCard({
  mode,
  text,
  policyUrl,
  onChoose,
  firstRef,
  kept,
}: {
  mode: Exclude<ConsentMode, "off">;
  text?: string;
  policyUrl?: string;
  onChoose?: (choice: ConsentChoice) => void;
  firstRef?: Ref<HTMLButtonElement>;
  kept?: string | null;
}) {
  const optIn = mode === "opt-in";
  return (
    <section
      className="site-consent"
      aria-label="Cookies"
      data-spot="cookie-banner"
    >
      <p className="site-consent-text">
        {text || defaultConsentText[mode]}
        {policyUrl && (
          <>
            {" "}
            <a href={policyUrl} className="site-consent-policy">
              Cookie policy
            </a>
          </>
        )}
      </p>
      <div className="site-consent-actions">
        <button
          ref={firstRef}
          type="button"
          className="site-btn site-consent-button"
          data-variant="light"
          // Dismissing a notice is kept as "seen", never as a yes.
          onClick={() => onChoose?.(optIn ? "yes" : "seen")}
        >
          {optIn ? "Accept" : "OK"}
        </button>
        {optIn && (
          <button
            type="button"
            className="site-btn site-consent-button"
            data-variant="outline-light"
            onClick={() => onChoose?.("no")}
          >
            Decline
          </button>
        )}
      </div>
      {kept && <p className="site-consent-kept">{kept}</p>}
    </section>
  );
}
