/*
 * Members-only content on the site (PRD 94). The server has already cut
 * out what this visitor may not see: a sealed Locked node stands where it
 * was, with its rule and the paywall to show. These contexts hand the
 * Locked node its paywall, and the paywall's own blocks (Plans, Sign in,
 * Why) the lock they stand for. Nothing here decides access: the page's
 * tree already did.
 */
import {
  type AccessRule,
  type PageContent,
  type PageMeter,
  type PaywallLockKind,
  paywallWords,
  rulePlanWords,
  type SitePaywall,
  type ViewingAs,
} from "@repo/contracts";
import { createContext, type ReactNode, useContext } from "react";

/** The page's paywalls, for its sealed Locked nodes. */
export type PagePaywalls = {
  paywalls: readonly SitePaywall[];
  /** The page's title, for `{page title}`. */
  pageTitle: string;
  /** Its address, which checkout and sign-in come back to. */
  path: string;
  /**
   * The one sealed lock whose over-the-page paywall shows as a dialog: the
   * page's own lock, else the first in the header, page or footer. Any
   * other over the page shows only its place, so two never fight over
   * focus.
   */
  dialog: string | null;
  /**
   * The dialog's way out ("Back to {name}"): the home page in the page's
   * language, or null on the home page itself.
   */
  home: { name: string; path: string } | null;
  /**
   * Free reads (part B): where this visitor stands, when a lock on the
   * page allows them. Real counts only.
   */
  meter?: PageMeter;
  /** The site's time zone, which the meter's month and early access use. */
  timeZone?: string;
  /**
   * Fetches what's on the page again, as it is for the visitor now: after
   * "Free with your email" opens it.
   */
  reopen?: () => Promise<unknown>;
};
export const PagePaywallsContext = createContext<PagePaywalls | null>(null);
export const usePagePaywalls = () => useContext(PagePaywallsContext);

/** The lock a paywall is shown for, for its Plans, Sign in and Why blocks. */
export type LockInfo = {
  /** The sealed Locked node, or a coded `<Locked>`'s own id. */
  node?: string;
  rule: AccessRule;
  /** The paywall's id, sent with its events and checkout. */
  paywall: string;
  lock: PaywallLockKind;
  pageTitle: string;
  path: string;
  /**
   * Drawn in an editor (the paywall's own canvas, or Viewing as on a page):
   * its buttons show what they'd do and do nothing.
   */
  preview?: boolean;
};
export const LockContext = createContext<LockInfo | null>(null);
export const useLock = () => useContext(LockContext);

/**
 * The page editor's Viewing as (PRD 94): who the canvas shows the page
 * to, and how to draw a paywall there (the editor fetches it). Null on
 * the site, where the server has decided.
 */
export type EditorViewing = {
  viewing: ViewingAs;
  paywall: (lock: { rule: AccessRule; paywall: string | null }) => ReactNode;
};
export const EditorViewingContext = createContext<EditorViewing | null>(null);
export const useEditorViewing = () => useContext(EditorViewingContext);

const wordProps = ["text", "label", "title", "alt", "freeLabel"];

/**
 * A paywall's content with `{page title}` and `{plan}` filled in, in every
 * layer's words (Plans fills in each plan's own). The paywall's own canvas
 * keeps them as typed.
 */
export function withPaywallWords(
  content: PageContent,
  facts: { pageTitle: string; rule: AccessRule },
): PageContent {
  const words = { pageTitle: facts.pageTitle, plan: rulePlanWords(facts.rule) };
  const out: PageContent = {};
  for (const [id, node] of Object.entries(content)) {
    // Plans fills in `{plan}` with each plan's own name.
    if (node.type.resolvedName === "PaywallPlans") {
      out[id] = node;
      continue;
    }
    const props = { ...(node.props as Record<string, unknown>) };
    for (const key of wordProps) {
      const value = props[key];
      if (typeof value === "string" && value.includes("{"))
        props[key] = paywallWords(value, words);
    }
    out[id] = { ...node, props };
  }
  return out;
}
