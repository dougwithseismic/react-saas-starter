/*
 * "Add to home screen" (PRD 102, part D): in a phone's browser, once a
 * member has come back a few times, never on a first visit. Chrome and
 * Edge get an Install button (the browser's own offer, held in device.ts);
 * iPhone and iPad get Safari's two steps. "Not now" waits two months.
 */
import { Share, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useConsent } from "../../lib/consent";
import { useFootRoom } from "../../lib/foot-room";
import { visitFacts, visitStartedEvent } from "../../lib/visit";
import {
  acceptInstallOffer,
  installOffer,
  installOfferEvent,
  isIos,
} from "./device";
import "./install.css";

/** The visit it first shows on: they've come back twice. */
export const installPromptVisit = 3;
const dismissedKey = "install-prompt-dismissed";
const quietMs = 60 * 24 * 60 * 60_000;

/** Whether "Not now" was said within the last two months. */
function quiet(now = Date.now()) {
  try {
    const at = Number(localStorage.getItem(dismissedKey));
    return Number.isFinite(at) && at > 0 && now - at < quietMs;
  } catch {
    return false;
  }
}

function dismiss() {
  try {
    localStorage.setItem(dismissedKey, String(Date.now()));
  } catch {
    // Storage refused: it asks again next time.
  }
}

export default function InstallPrompt() {
  const [offered, setOffered] = useState(() => !!installOffer());
  const [closed, setClosed] = useState(quiet);
  // The site page counts the visit, maybe after this first draws.
  const [visit, setVisit] = useState(() => visitFacts().visit);
  useEffect(() => {
    const offer = () => setOffered(true);
    const counted = () => setVisit(visitFacts().visit);
    window.addEventListener(installOfferEvent, offer);
    window.addEventListener(visitStartedEvent, counted);
    return () => {
      window.removeEventListener(installOfferEvent, offer);
      window.removeEventListener(visitStartedEvent, counted);
    };
  }, []);
  // The cookie banner goes first: both sit at the bottom.
  const consent = useConsent();
  const ios = isIos();
  const shown = !(
    closed ||
    visit < installPromptVisit ||
    consent.showing ||
    (!offered && !ios)
  );
  // While it shows, the support bubble rises above it.
  const root = useRef<HTMLElement>(null);
  useFootRoom(root, shown, "--site-install-room");
  if (!shown) return null;
  const close = () => {
    dismiss();
    setClosed(true);
  };
  return (
    <aside
      ref={root}
      className="site install-prompt"
      aria-labelledby="install-prompt-title"
    >
      <div className="install-prompt-text">
        <p id="install-prompt-title" className="install-prompt-title">
          Add this site to your home screen
        </p>
        {ios && !offered ? (
          <p className="install-prompt-steps">
            Tap{" "}
            <Share
              size={16}
              aria-label="Share"
              className="install-prompt-share"
            />{" "}
            in Safari, then <b>Add to Home Screen</b>. It opens like an app, and
            can show your notifications.
          </p>
        ) : (
          <p className="install-prompt-steps">
            It opens like an app, straight to your home, and can show your
            notifications.
          </p>
        )}
      </div>
      <div className="install-prompt-actions">
        {offered && (
          <button
            type="button"
            className="install-prompt-install"
            onClick={() =>
              void acceptInstallOffer()
                .catch(() => false)
                .then((installed) => {
                  // Turned down in the browser's dialog: not again for a while.
                  if (!installed) dismiss();
                  setClosed(true);
                })
            }
          >
            Install
          </button>
        )}
        <button
          type="button"
          className="install-prompt-close"
          aria-label="Not now"
          onClick={close}
        >
          <X size={18} aria-hidden="true" />
        </button>
      </div>
    </aside>
  );
}
