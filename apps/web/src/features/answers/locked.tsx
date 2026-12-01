/*
 * A locked answer's explanation (PRD 94, part B) for a visitor its rule
 * doesn't pass: the server sent no body, only what the lock asks for and
 * the paywall it shows. The question and short answer above it always
 * show. Above the paywall, where the visitor stands with free reads and
 * when early access ends; on an answer opened with a free read, a note
 * saying so. Asked for once more when it was sealed without counting free
 * reads (the server's shared render).
 */
import {
  type AnswerPage,
  answerPath,
  meterResetWords,
  meterWords,
  opensAtWords,
} from "@repo/contracts";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { useHydrated } from "../../lib/ssr";
import {
  type PagePaywalls,
  PagePaywallsContext,
} from "../site/paywall/context";
import { type PaywallOpened, paywallOpenedEvent } from "../site/paywall/email";
import { FallbackPaywall, PaywallView } from "../site/paywall/view";
import { resolver } from "../site/resolver";
import { answerOptions } from "./queries";
import "../site/paywall/paywall.css";

/** In place of the explanation: the paywall, with its notes. */
export function AnswerLock({
  page,
  language,
}: {
  page: AnswerPage;
  language: string | null;
}) {
  const sealed = page.sealed;
  const client = useQueryClient();
  const hydrated = useHydrated();
  const path = page.path ?? answerPath(page.answer.slug);
  const [notice, setNotice] = useState("");
  const asked = useRef(false);
  const reopen = () =>
    client.refetchQueries({
      queryKey: answerOptions(page.answer.slug, language).queryKey,
    });
  // Sealed without asking the meter: once more, so a free read left opens
  // it. After the commit, so React's dev remount doesn't cancel the fetch.
  // biome-ignore lint/correctness/useExhaustiveDependencies: once per answer
  useEffect(() => {
    if (!hydrated || asked.current || !sealed?.meter || page.meter) return;
    const timer = setTimeout(() => {
      if (asked.current) return;
      asked.current = true;
      void reopen().catch(() => undefined);
    });
    return () => clearTimeout(timer);
  }, [hydrated]);
  // "Free with your email" opened it.
  useEffect(() => {
    const onOpened = (event: Event) =>
      setNotice((event as CustomEvent<PaywallOpened>).detail.text);
    window.addEventListener(paywallOpenedEvent, onOpened);
    return () => window.removeEventListener(paywallOpenedEvent, onOpened);
  }, []);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 6000);
    return () => clearTimeout(timer);
  }, [notice]);
  const context: PagePaywalls = {
    paywalls: page.paywalls ?? [],
    pageTitle: page.answer.question,
    path,
    dialog: null,
    home: null,
    ...(page.meter ? { meter: page.meter } : {}),
    ...(page.timeZone ? { timeZone: page.timeZone } : {}),
    reopen,
  };
  const status = notice ? (
    <div role="status" className="site-paywall-notice">
      {notice}
    </div>
  ) : null;
  if (!sealed) {
    // Opened with a free read: a note where the paywall would be.
    if (!page.meter?.opened || !page.paywalled) return status;
    return (
      <PagePaywallsContext.Provider value={context}>
        <aside className="site-meter-note" data-metered="">
          <p>
            <strong>You're reading this with a free read.</strong>{" "}
            {meterWords(page.meter)}
          </p>
        </aside>
        {status}
      </PagePaywallsContext.Provider>
    );
  }
  const shown = page.paywalls?.find((item) => item.id === sealed.paywall);
  const lock = {
    rule: sealed.rule,
    paywall: sealed.paywall ?? "",
    lock: "page" as const,
    pageTitle: page.answer.question,
    path,
  };
  const meter = page.meter;
  return (
    <PagePaywallsContext.Provider value={context}>
      <div className="answers-locked" data-sealed="">
        {(meter || sealed.opensAt) && (
          <div className="site-lock-notes">
            {meter && (
              <p data-meter="">
                {meterWords(meter)}{" "}
                {meter.left <= 0 && (
                  <span className="site-lock-notes-reset">
                    Free reads start again on{" "}
                    {meterResetWords(meter.resets, page.timeZone)}.
                  </span>
                )}
              </p>
            )}
            {sealed.opensAt && (
              <p data-opens="">
                Members first. {opensAtWords(sealed.opensAt, page.timeZone)}
              </p>
            )}
          </div>
        )}
        {shown ? (
          <PaywallView
            paywall={{
              ...shown,
              // In the answer's flow: never over the page.
              settings: {
                ...shown.settings,
                paywall: { ...shown.settings.paywall, display: "inline" },
              },
            }}
            lock={lock}
            resolver={resolver}
            fadeTo="var(--card, #fff)"
          />
        ) : (
          <FallbackPaywall lock={lock} />
        )}
      </div>
      {status}
    </PagePaywallsContext.Provider>
  );
}
