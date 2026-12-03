/*
 * A paywall on the page (PRD 94), as the visitor meets it: in place of
 * what's locked, in the page's flow, with the text above fading into it;
 * or over the page, a dialog with no close button, the visible part faded
 * behind it (a bottom sheet on phones), and a way back to the home page.
 * Only one paywall on a page goes over it; any other lock over the page
 * shows just its place, so two dialogs never fight over focus. Drawn with
 * the overlay's own box (OverlayShell), so it looks as it does in Admin →
 * Overlays.
 */
import { Editor, Frame, type Resolver } from "@craftjs/core";
import {
  defaultOverlaySettings,
  overlayBehaviour,
  type SitePaywall,
  whyLockedText,
  withoutSitePartBlocks,
} from "@repo/contracts";
import { Lock } from "lucide-react";
import {
  type CSSProperties,
  type RefObject,
  useEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
} from "react";
import { SiteContext, useSite } from "../kit/editable";
import { wrapTab } from "../kit/focus";
import { isPhoneScreen, phoneQuery } from "../overlays/facts";
import { type OverlayFrameProps, OverlayShell } from "../overlays/shell";
import { upgradeContent } from "../primitives";
import { useScrollLock } from "../scroll-lock";
import { trackShown } from "./actions";
import { PaywallPlans, PaywallSignIn, PaywallWhy } from "./blocks";
import {
  LockContext,
  type LockInfo,
  type PagePaywalls,
  withPaywallWords,
} from "./context";
import "../overlays/overlays.css";
import "./paywall.css";

function subscribePhone(change: () => void) {
  const query = window.matchMedia(phoneQuery);
  query.addEventListener("change", change);
  return () => query.removeEventListener("change", change);
}
const usePhone = () =>
  useSyncExternalStore(subscribePhone, isPhoneScreen, () => false);

// Every control a visitor can Tab to inside it.
const focusable = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled]):not([type=hidden])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "[tabindex]",
]
  .map((selector) => `${selector}:not([tabindex="-1"])`)
  .join(", ");

/** Over the page: focus moves in, goes round its controls, and stays. */
function useHeldFocus(on: boolean, box: React.RefObject<HTMLElement | null>) {
  useScrollLock(on);
  useEffect(() => {
    if (!on) return;
    box.current?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      const element = box.current;
      if (!element || event.key !== "Tab") return;
      wrapTab(event, element, focusable);
    };
    // Focus that lands behind it (a click on the faded page) comes back.
    const onFocus = (event: FocusEvent) => {
      const element = box.current;
      if (element && !element.contains(event.target as Node))
        element.focus({ preventScroll: true });
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("focusin", onFocus);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("focusin", onFocus);
    };
  }, [on, box]);
}

/**
 * Its events: shown once it's in view, and once per paywall and page view
 * however many locks show it or however often it's drawn (trackShown).
 */
function useShown(
  lock: LockInfo,
  element: RefObject<HTMLElement | null>,
  on = true,
) {
  const latest = useRef(lock);
  latest.current = lock;
  useEffect(() => {
    if (!on) return;
    const target = element.current;
    if (!target || typeof IntersectionObserver === "undefined") {
      trackShown(latest.current);
      return;
    }
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      trackShown(latest.current);
    });
    observer.observe(target);
    return () => observer.disconnect();
  }, [element, on]);
}

/**
 * A lock over the page whose paywall another lock already shows over it:
 * only its place, saying what it is.
 */
function PaywallPlace({ lock }: { lock: LockInfo }) {
  return (
    <div className="site-locked" data-display="page" data-placeholder="">
      <div className="site site-locked-place">
        <Lock aria-hidden="true" />
        <p>
          <strong>Members only.</strong> {whyLockedText(lock.rule)}
        </p>
      </div>
    </div>
  );
}

export function PaywallView({
  paywall,
  lock,
  resolver,
  fadeTo,
  overPage = true,
  home = null,
}: {
  paywall: SitePaywall;
  lock: LockInfo;
  resolver: Resolver;
  /** The page's fill, which the text above fades into. */
  fadeTo?: string;
  /**
   * Whether this lock may draw its paywall over the page: false while
   * another lock on the page already does, and it shows only its place.
   */
  overPage?: boolean;
  /** The dialog's way out, "Back to {name}"; none on the home page. */
  home?: PagePaywalls["home"];
}) {
  const display = paywall.settings.paywall.display;
  const placeOnly = display === "page" && !lock.preview && !overPage;
  // In the editor's Viewing as it's part of the canvas: over the page or
  // not, it's drawn in the Locked block's place.
  const settings = lock.preview
    ? {
        ...paywall.settings,
        paywall: { ...paywall.settings.paywall, display: "inline" as const },
      }
    : paywall.settings;
  const phone = usePhone();
  const { dialog } = overlayBehaviour(settings, phone);
  const box = useRef<HTMLDivElement>(null);
  const wrapper = useRef<HTMLDivElement>(null);
  useHeldFocus(dialog && !placeOnly, box);
  // Over the page it's in view as it opens, wherever its place is.
  useShown(lock, dialog ? box : wrapper, !placeOnly);
  const site = useSite();
  const data = useMemo(
    () =>
      JSON.stringify(
        upgradeContent(
          withPaywallWords(withoutSitePartBlocks(paywall.content), {
            pageTitle: lock.pageTitle,
            rule: lock.rule,
          }),
        ),
      ),
    [paywall.content, lock.pageTitle, lock.rule],
  );
  const root = paywall.content.ROOT?.props as OverlayFrameProps | undefined;
  const fade = display === "inline" && settings.paywall.fade;
  if (placeOnly) return <PaywallPlace lock={lock} />;
  return (
    <div
      ref={wrapper}
      className="site-locked"
      data-display={display}
      data-preview={lock.preview || undefined}
      style={
        fadeTo ? ({ "--paywall-fade-to": fadeTo } as CSSProperties) : undefined
      }
    >
      {fade && <div className="site-paywall-fade" aria-hidden="true" />}
      <LockContext.Provider value={lock}>
        <OverlayShell
          settings={settings}
          title={paywall.title}
          phone={phone}
          frame={{
            background: root?.background,
            color: root?.color,
            style: root?.style,
          }}
          boxRef={box}
        >
          <SiteContext.Provider value={{ ...site, part: true, overlay: true }}>
            <Editor key={data} resolver={resolver} enabled={false}>
              <Frame data={data} />
            </Editor>
            {dialog && home && (
              <p className="site-paywall-back">
                <a href={home.path}>Back to {home.name}</a>
              </p>
            )}
          </SiteContext.Provider>
        </OverlayShell>
      </LockContext.Provider>
    </div>
  );
}

const fallbackSettings = defaultOverlaySettings("paywall");

/**
 * When no paywall is published yet, or for "Free with your email" without
 * a paywall of its own (the site's default speaks to paying members): the
 * lock still says what it's for and offers its plans, in the site's look.
 */
export function FallbackPaywall({ lock }: { lock: LockInfo }) {
  const wrapper = useRef<HTMLDivElement>(null);
  useShown(lock, wrapper);
  const words =
    "email" in lock.rule
      ? {
          title: "Free with your email",
          heading: "Keep reading free with your email",
        }
      : "products" in lock.rule
        ? { title: "For buyers", heading: "Buy it to keep reading" }
        : { title: "Members only", heading: "Keep reading with a membership" };
  return (
    <div ref={wrapper} className="site-locked" data-display="inline">
      <div className="site-paywall-fade" aria-hidden="true" />
      <LockContext.Provider value={lock}>
        <OverlayShell
          settings={fallbackSettings}
          title={words.title}
          phone={false}
          frame={{}}
        >
          <div className="site site-paywall-fallback">
            <h2 className="t-h4">{words.heading}</h2>
            <FallbackBlocks />
          </div>
        </OverlayShell>
      </LockContext.Provider>
    </div>
  );
}

/**
 * A lock's plans and sign-in on their own, outside any paywall: a course's
 * offer (PRD 99) uses the same checkout, and so does a page opened with a
 * free read (part B), with why it's locked.
 */
export function LockOffer({
  lock,
  why = false,
}: {
  lock: LockInfo;
  why?: boolean;
}) {
  return (
    <LockContext.Provider value={lock}>
      <FallbackBlocks shown={why ? fallbackBlocks : offerBlocks} />
    </LockContext.Provider>
  );
}
const fallbackBlocks = ["why", "plans", "sign-in"];
const offerBlocks = ["plans", "sign-in"];

/** The paywall blocks drawn outside a canvas, for the fallback. */
function FallbackBlocks({ shown = fallbackBlocks }: { shown?: string[] }) {
  // The blocks connect to a canvas node when there is one; here there's
  // none, so they're drawn inside a tiny read-only editor of their own.
  const data = useMemo(
    () =>
      JSON.stringify({
        ROOT: {
          type: { resolvedName: "Fallback" },
          isCanvas: true,
          props: {},
          displayName: "Fallback",
          custom: {},
          hidden: false,
          nodes: shown,
          linkedNodes: {},
        },
        why: leaf("PaywallWhy", { text: "" }),
        plans: leaf("PaywallPlans", {
          label: "Choose {plan}",
          freeLabel: "Create a free account",
          features: false,
        }),
        "sign-in": leaf("PaywallSignIn", {
          text: "Already a member?",
          label: "Sign in",
        }),
      }),
    [shown],
  );
  return (
    <Editor
      resolver={{ Fallback, PaywallPlans, PaywallSignIn, PaywallWhy }}
      enabled={false}
    >
      <Frame data={data} />
    </Editor>
  );
}
const leaf = (name: string, props: Record<string, unknown>) => ({
  type: { resolvedName: name },
  isCanvas: false,
  props,
  displayName: name,
  custom: {},
  hidden: false,
  nodes: [],
  linkedNodes: {},
  parent: "ROOT",
});
function Fallback({ children }: { children?: React.ReactNode }) {
  return <div className="site-paywall-fallback-blocks">{children}</div>;
}
