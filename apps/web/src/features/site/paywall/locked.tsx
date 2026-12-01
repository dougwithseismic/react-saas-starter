/*
 * The Locked block (PRD 94): a container whose blocks only visitors who
 * pass its rule see. The server decides before the page leaves it: for
 * anyone who doesn't pass, the block arrives sealed, with no children,
 * and draws its paywall in their place (or nothing, set to hide). A page
 * locked as a whole arrives the same way, with a sealed Locked node after
 * the sections it shows. For anyone who passes it's a plain wrapper.
 *
 * In the page editor it's badged, and Viewing as shows it either way
 * without changing anything. It's a plain Craft node: copied, pasted and
 * undone like any other.
 *
 * Part B: above a sealed lock, where the visitor stands with free reads
 * and when early access ends; and on a page opened with a free read, a
 * note where its paywall would be (a `metered` node, from the server).
 */
import { type UserComponent, useEditor, useNode } from "@craftjs/core";
import {
  type AccessRule,
  accessRuleKind,
  type LockedOtherwise,
  lockedPageNode,
  meterResetWords,
  meterWords,
  opensAtWords,
  type PageMeter,
  passes,
  plans,
  plansFor,
  readAccessRule,
  viewerFor,
} from "@repo/contracts";
import { Lock } from "lucide-react";
import type { ReactNode } from "react";
import { SealedLesson } from "../../courses/sealed";
import { useBlockRoot, useEditing, useSite } from "../kit/editable";
import { EmptyHint, useEmptyInEditor } from "../primitives/layer";
import { useEditorViewing, usePagePaywalls } from "./context";
import { FallbackPaywall, LockOffer, PaywallView } from "./view";

export type LockedProps = {
  rule?: AccessRule;
  /** The paywall's id; empty for the site's default. */
  paywall?: string | null;
  otherwise?: LockedOtherwise;
  /** Set by the server for a visitor who doesn't pass: no children. */
  sealed?: boolean;
  /** The page's own lock, standing in for the sections it hides. */
  page?: boolean;
  /** A course lesson's lock (PRD 99): the course's offer shows instead. */
  course?: string;
  /** Early access (part B): open to everyone from then. */
  opensAt?: string | null;
  /** Free reads apply to this lock (part B). */
  meter?: boolean;
  /** Set by the server on a page opened with a free read: the note. */
  metered?: boolean;
  children?: ReactNode;
};

/** A new Locked block's rule: any account. */
export const newLockedRule: AccessRule = { signedIn: true };

/** The rule in a few words, for the badge: "Pro", "Any paid plan". */
export function ruleBadge(rule: AccessRule) {
  const kind = accessRuleKind(rule);
  if (kind === "email") return "Email";
  if (kind === "signedIn") return "Signed in";
  if (kind === "paid") return "Any paid plan";
  const names = plansFor(rule).map((id) => plans[id].name);
  return names.length ? names.join(" or ") : "Members";
}

/** The page's fill, which a paywall's fade runs into. */
function usePageFill() {
  return useEditor((state) => ({
    fill: (state.nodes.ROOT?.data.props as { background?: string } | undefined)
      ?.background,
  })).fill;
}

/** "1 January", when free reads start again. */
const resetWords = (meter: PageMeter, zone?: string) =>
  `Free reads start again on ${meterResetWords(meter.resets, zone)}.`;

/**
 * Above a sealed lock: where the visitor stands with free reads (only when
 * the lock allows them and the server counted), and when it opens to
 * everyone. Real numbers, nothing to hurry them.
 */
function LockNotes({
  meter,
  opensAt,
  zone,
}: {
  meter?: PageMeter;
  opensAt?: string | null;
  zone?: string;
}) {
  if (!meter && !opensAt) return null;
  return (
    <div className="site-lock-notes">
      {meter && (
        <p data-meter="">
          {meterWords(meter)}{" "}
          {meter.left <= 0 && (
            <span className="site-lock-notes-reset">
              {resetWords(meter, zone)}
            </span>
          )}
        </p>
      )}
      {opensAt && (
        <p data-opens="">Members first. {opensAtWords(opensAt, zone)}</p>
      )}
    </div>
  );
}

/**
 * On a page opened with a free read: says so where its paywall would be,
 * with the month's real count, and offers what opens it for good.
 */
function MeterNote({ rule, paywall }: LockedProps) {
  const found = usePagePaywalls();
  const { id } = useNode();
  const { preview } = useSite();
  const meter = found?.meter;
  const readable = readAccessRule(rule) ?? { paid: true };
  return (
    <aside className="site-meter-note" data-block="locked" data-metered="">
      <p>
        <strong>You're reading this with a free read.</strong>{" "}
        {meter && meterWords(meter)}
      </p>
      <details>
        <summary>
          {"email" in readable ? "Keep reading free" : "Read everything"}
        </summary>
        <LockOffer
          lock={{
            node: id,
            rule: readable,
            paywall: paywall ?? "",
            lock: "page",
            pageTitle: found?.pageTitle ?? "",
            path: found?.path ?? "/",
            preview: !!preview,
          }}
          why
        />
      </details>
    </aside>
  );
}

/** For a visitor who doesn't pass: the paywall the server chose for it. */
function Sealed({ rule, paywall, page, course, opensAt, meter }: LockedProps) {
  const found = usePagePaywalls();
  const { id } = useNode();
  const { query } = useEditor();
  const fill = usePageFill();
  // A preview link shows the paywall without sending or counting anything.
  const { preview } = useSite();
  const readable = readAccessRule(rule) ?? { paid: true };
  const lock = {
    node: id,
    rule: readable,
    paywall: paywall ?? "",
    lock: page ? ("page" as const) : ("block" as const),
    pageTitle: found?.pageTitle ?? "",
    path: found?.path ?? "/",
    preview: !!preview,
  };
  const shown = found?.paywalls.find((item) => item.id === paywall);
  if (course) return <SealedLesson path={found?.path} />;
  return (
    <div data-block="locked" data-sealed="">
      <LockNotes
        meter={meter && page ? found?.meter : undefined}
        opensAt={opensAt}
        zone={found?.timeZone}
      />
      {shown ? (
        <PaywallView
          paywall={shown}
          lock={lock}
          resolver={query.getOptions().resolver}
          fadeTo={fill}
          // One lock on the page draws its paywall over it (page.tsx).
          overPage={!found || found.dialog === id}
          home={found?.home}
        />
      ) : (
        <FallbackPaywall lock={lock} />
      )}
    </div>
  );
}

/** In the page editor: badged, and shown as Viewing as says. */
function InEditor({ rule, paywall, otherwise, children }: LockedProps) {
  const connect = useBlockRoot<HTMLDivElement>();
  const empty = useEmptyInEditor();
  const viewing = useEditorViewing();
  const readable = readAccessRule(rule) ?? { paid: true };
  const shows = !viewing || passes(readable, viewerFor(viewing.viewing));
  return (
    <div
      ref={connect}
      data-block="locked"
      data-locked-view={shows ? "open" : "locked"}
      className="site-locked-edit"
    >
      <span className="site-locked-badge" contentEditable={false}>
        <Lock aria-hidden="true" />
        {ruleBadge(readable)}
      </span>
      {shows ? (
        <>
          {children}
          {empty && (
            <EmptyHint>
              Drag blocks here. Only visitors with access see them.
            </EmptyHint>
          )}
        </>
      ) : otherwise === "hide" ? (
        <p className="site-locked-hidden" contentEditable={false}>
          Hidden from these visitors
        </p>
      ) : (
        viewing?.paywall({ rule: readable, paywall: paywall || null })
      )}
    </div>
  );
}

export const Locked: UserComponent<LockedProps> = (props) => {
  const enabled = useEditing();
  if (props.sealed) return <Sealed {...props} />;
  if (props.metered) return <MeterNote {...props} />;
  if (enabled) return <InEditor {...props} />;
  // Open to this visitor: its blocks, as if it weren't there.
  return <div className="site-locked-open">{props.children}</div>;
};
Locked.craft = {
  displayName: "Locked",
  props: { rule: newLockedRule, paywall: null, otherwise: "paywall" },
  rules: {
    // The page's own lock is the server's, never moved.
    canDrag: (node) => node.id !== lockedPageNode,
  },
};
