/*
 * The blocks only a paywall offers (PRD 94): Plans (the plans that open
 * the lock, each with its price and a button; for "Free with your email",
 * part B, the email form instead; for "Bought a product", part C, the
 * products on sale with Buy), Sign in ("Already a member? Sign in",
 * back to the page; "Already bought it?" on a products lock) and Why it's
 * locked (which plan opens it, in words).
 * They read the lock from LockContext; on the paywall's own canvas there's
 * none, so they show any paid plan.
 *
 * A plan's button signs a visitor up first, or for someone signed in goes
 * straight to checkout for the workspace it bills ("Billed to …" when
 * they have more than one). Someone with no workspace of their own names
 * one first; one whose workspace already pays goes to its billing. When a
 * plan it offers is sold yearly too (PRD 125), Monthly and Yearly sit above
 * the plans, and the yearly choice carries through sign-up to checkout.
 */
import {
  type AccessRule,
  type BillingInterval,
  featureLabels,
  type PaidPlanId,
  type PlanId,
  paywallPayerCodes,
  paywallWords,
  plans,
  plansFor,
  planYearlySaving,
  savingLabel,
  whyLockedText,
} from "@repo/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ApiError } from "../../../lib/auth-client";
import { useUiStore } from "../../../stores/ui-store";
import { sessionOptions } from "../../auth/queries";
import { billingPlansOptions } from "../../billing/queries";
import { useBlockRoot, useEditing } from "../kit/editable";
import { PeriodSwitch } from "../kit/period";
import { defineBlock } from "../kit/ui";
import {
  paywallPayerOptions,
  signInHref,
  signUpHref,
  startPaywallCheckout,
  trackClicked,
  useSignedIn,
  workspaceHref,
} from "./actions";
import { type LockInfo, useLock } from "./context";
import { PaywallEmailForm } from "./email";
import { ProductOffers } from "./offers";

/** What a paywall's canvas shows its blocks for: any paid plan. */
const designRule: AccessRule = { paid: true };

/** The lock, or the paywall canvas's stand-in, and whether it's a preview. */
function useShownLock() {
  const lock = useLock();
  const enabled = useEditing();
  return {
    rule: lock?.rule ?? designRule,
    lock,
    preview: enabled || !lock || !!lock.preview,
  };
}

/** What a plan gives, in a few short lines. */
export function planPoints(id: PlanId): string[] {
  const plan = plans[id];
  const { seats, projects, features } = plan.entitlements;
  const points = [
    seats === null
      ? "Unlimited people"
      : seats === 1
        ? "Just you"
        : `Up to ${seats} people`,
    projects === null ? "Unlimited projects" : `${projects} projects`,
    ...features.map((feature) => featureLabels[feature]),
  ];
  if (plan.trialDays > 0) points.push(`${plan.trialDays}-day free trial`);
  return points;
}

/**
 * Where a plan's button goes for this visitor: nowhere in a preview; a
 * page (sign up, name a workspace, billing); checkout; or, while the
 * browser doesn't know who's signed in yet, sign up unless they turn out
 * to be when it's clicked.
 */
type PlanRoute =
  | { to: "preview" }
  | { to: "link"; href: string }
  | { to: "undecided"; href: string }
  | { to: "checkout" };

/** A plan's button: sign up first when signed out, else straight to checkout. */
function PlanButton({
  plan,
  label,
  primary,
  lock,
  route,
  busy,
  onCheckout,
}: {
  plan: PaidPlanId;
  label: string;
  primary: boolean;
  lock: LockInfo | null;
  route: PlanRoute;
  busy: boolean;
  onCheckout: (plan: PaidPlanId) => void;
}) {
  const client = useQueryClient();
  const variant = primary ? undefined : "outline-dark";
  if (route.to === "preview" || !lock)
    return (
      <button type="button" className="site-btn" data-variant={variant}>
        {label}
      </button>
    );
  if (route.to === "link" || route.to === "undecided")
    return (
      // A link, so it works before the page's code has loaded. Undecided,
      // it asks who's signed in first: someone who is goes to checkout,
      // not to sign up.
      <a
        href={route.href}
        className="site-btn"
        data-variant={variant}
        onClick={(event) => {
          trackClicked(lock, "plan", { plan, from: event.currentTarget });
          if (route.to !== "undecided") return;
          event.preventDefault();
          void client
            .ensureQueryData(sessionOptions)
            .catch(() => null)
            .then((session) =>
              session?.user
                ? onCheckout(plan)
                : window.location.assign(route.href),
            );
        }}
      >
        {label}
      </a>
    );
  return (
    <button
      type="button"
      className="site-btn"
      data-variant={variant}
      aria-busy={busy || undefined}
      disabled={busy}
      onClick={(event) => {
        trackClicked(lock, "plan", { plan, from: event.currentTarget });
        onCheckout(plan);
      }}
    >
      {busy ? "Opening checkout…" : label}
    </button>
  );
}

type PlansProps = {
  label?: string;
  freeLabel?: string;
  emailLabel?: string;
  features?: boolean;
};

function PaywallPlansView(props: PlansProps) {
  const { rule, lock, preview } = useShownLock();
  const connect = useBlockRoot<HTMLDivElement>();
  // Free with your email (part B): the address opens it, not a plan.
  if ("email" in rule)
    return (
      <div ref={connect} className="site-paywall-plans" data-free="">
        <PaywallEmailForm
          lock={lock}
          preview={preview}
          label={props.emailLabel || "Read on free"}
        />
      </div>
    );
  // Bought a product (part C): buying one opens it, not a plan.
  if ("products" in rule)
    return (
      <ProductOffers
        ids={rule.products}
        lock={lock}
        preview={preview}
        connect={connect}
      />
    );
  return <PlanList {...props} connect={connect} />;
}

function PlanList({
  label = "Choose {plan}",
  freeLabel = "Create a free account",
  features = true,
  connect,
}: PlansProps & { connect: (element: HTMLDivElement | null) => void }) {
  const { rule, lock, preview } = useShownLock();
  const { signedIn, pending } = useSignedIn(preview);
  // The workspace checkout would bill, or why there's none.
  const payer = useQuery({
    ...paywallPayerOptions,
    enabled: signedIn && !preview && !!lock,
  });
  const language = useUiStore((state) => state.siteLanguage);
  const [busy, setBusy] = useState<PaidPlanId | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [period, setPeriod] = useState<BillingInterval>("month");
  const opens = plansFor(rule);
  const paid = opens.filter((id): id is PaidPlanId => id !== "free");
  // Sold yearly: a yearly label, and a yearly price checkout can charge.
  const sold = useQuery(billingPlansOptions).data?.yearly ?? [];
  const yearlyOf = (plan: PaidPlanId) =>
    plans[plan].yearlyPrice !== null && sold.includes(plan);
  const yearly = paid.some(yearlyOf);
  // The period a plan's button buys: yearly where it's sold yearly.
  const periodOf = (plan: PaidPlanId): BillingInterval =>
    period === "year" && yearlyOf(plan) ? "year" : "month";
  async function checkout(plan: PaidPlanId) {
    if (!lock) return;
    setBusy(plan);
    setProblem(null);
    try {
      await startPaywallCheckout(lock, plan, language, periodOf(plan));
    } catch (error) {
      setBusy(null);
      const code = error instanceof ApiError ? error.code : undefined;
      if (code === paywallPayerCodes["no-workspace"]) {
        window.location.assign(workspaceHref(lock.path, plan, periodOf(plan)));
        return;
      }
      // Its buttons go to billing once it knows.
      if (code === paywallPayerCodes["already-subscribed"])
        void payer.refetch();
      setProblem(
        error instanceof ApiError
          ? error.message
          : "Checkout didn't open. Check your connection and try again.",
      );
    }
  }
  const routeFor = (plan: PaidPlanId): PlanRoute => {
    if (preview || !lock) return { to: "preview" };
    const signUp = signUpHref(lock.path, plan, periodOf(plan));
    if (pending) return { to: "undecided", href: signUp };
    if (!signedIn) return { to: "link", href: signUp };
    const reason = payer.data?.reason;
    if (reason === "no-workspace")
      return {
        to: "link",
        href: workspaceHref(lock.path, plan, periodOf(plan)),
      };
    if (reason === "already-subscribed" && payer.data?.billing)
      return { to: "link", href: payer.data.billing };
    return { to: "checkout" };
  };
  const paying = !preview && signedIn ? payer.data : undefined;
  // Free with an account: one button to sign up.
  if (opens.length === 1 && opens[0] === "free")
    return (
      <div ref={connect} className="site-paywall-plans" data-free="">
        {preview || !lock ? (
          <button type="button" className="site-btn">
            {freeLabel}
          </button>
        ) : (
          <a
            href={signUpHref(lock.path)}
            className="site-btn"
            onClick={(event) =>
              trackClicked(lock, "plan", {
                plan: "free",
                from: event.currentTarget,
              })
            }
          >
            {freeLabel}
          </a>
        )}
      </div>
    );
  return (
    <div ref={connect} className="site-paywall-plans" data-count={paid.length}>
      {yearly && (
        <PeriodSwitch
          value={period}
          onChange={setPeriod}
          className="site-paywall-period"
        />
      )}
      {paid.map((id, index) => {
        const plan = plans[id];
        const year = periodOf(id) === "year";
        const saving = year ? planYearlySaving(plan) : null;
        return (
          <div key={id} className="site-paywall-plan">
            <div className="site-paywall-plan-head">
              <span className="site-paywall-plan-name">{plan.name}</span>
              <span className="site-paywall-plan-price">
                {year ? plan.yearlyPrice : plan.price}
                {saving !== null && (
                  <span className="site-paywall-plan-saving">
                    {" · "}
                    {savingLabel(saving)}
                  </span>
                )}
              </span>
            </div>
            {features && (
              <ul className="site-paywall-plan-points">
                {planPoints(id).map((point) => (
                  <li key={point}>{point}</li>
                ))}
              </ul>
            )}
            <PlanButton
              plan={id}
              label={paywallWords(label, {
                // The paywall's own canvas keeps it as typed.
                pageTitle: lock?.pageTitle ?? "{page title}",
                plan: plan.name,
              })}
              primary={index === 0}
              lock={lock}
              route={routeFor(id)}
              busy={busy === id}
              onCheckout={checkout}
            />
          </div>
        );
      })}
      {paying?.reason === "already-subscribed" && paying.workspace ? (
        <p className="site-paywall-billed">
          {paying.workspace.name} already has a subscription. Its plan changes
          in billing.
        </p>
      ) : paying?.reason === "no-workspace" ? (
        <p className="site-paywall-billed">
          Plans are billed to a workspace. You'll name yours first.
        </p>
      ) : paying?.workspace && paying.workspaces > 1 ? (
        <p className="site-paywall-billed">Billed to {paying.workspace.name}</p>
      ) : null}
      {problem && (
        <p role="alert" className="site-paywall-problem">
          {problem}
        </p>
      )}
    </div>
  );
}
export const PaywallPlans = defineBlock(PaywallPlansView, {
  label: "Plans",
  fields: [
    { type: "text", key: "label", label: "Button" },
    { type: "text", key: "freeLabel", label: "Free button" },
    { type: "text", key: "emailLabel", label: "Email button" },
    {
      type: "toggle",
      key: "features",
      label: "What's included",
      fallback: true,
    },
  ],
});
PaywallPlans.craft = {
  ...PaywallPlans.craft,
  props: {
    label: "Choose {plan}",
    freeLabel: "Create a free account",
    emailLabel: "Read on free",
    features: true,
  },
};

/** The Sign in block's words until someone changes them. */
const signInText = "Already a member?";

function PaywallSignInView({
  text = signInText,
  label = "Sign in",
}: {
  text?: string;
  label?: string;
}) {
  const connect = useBlockRoot<HTMLParagraphElement>();
  const { lock, rule, preview } = useShownLock();
  const { signedIn } = useSignedIn(preview);
  // Someone signed in already is in: there's nothing to sign in to.
  if (!preview && signedIn) return null;
  // A products lock sells to buyers, who aren't members: unless the
  // paywall says something of its own, ask whether they bought it.
  const words =
    text === signInText && "products" in rule ? "Already bought it?" : text;
  return (
    <p ref={connect} className="site-paywall-sign-in">
      {words}{" "}
      {preview || !lock ? (
        <span className="site-paywall-link">{label}</span>
      ) : (
        <a
          href={signInHref(lock.path)}
          className="site-paywall-link"
          onClick={(event) =>
            trackClicked(lock, "signIn", { from: event.currentTarget })
          }
        >
          {label}
        </a>
      )}
    </p>
  );
}
export const PaywallSignIn = defineBlock(PaywallSignInView, {
  label: "Sign in",
  fields: [
    { type: "text", key: "text", label: "Text" },
    { type: "text", key: "label", label: "Link" },
  ],
});
PaywallSignIn.craft = {
  ...PaywallSignIn.craft,
  props: { text: signInText, label: "Sign in" },
};

function PaywallWhyView({ text = "" }: { text?: string }) {
  const connect = useBlockRoot<HTMLParagraphElement>();
  const { rule } = useShownLock();
  return (
    <p ref={connect} className="site-paywall-why">
      {text.trim() || whyLockedText(rule)}
    </p>
  );
}
export const PaywallWhy = defineBlock(PaywallWhyView, {
  label: "Why it's locked",
  fields: [
    {
      type: "text",
      key: "text",
      label: "Text",
      multiline: true,
      placeholder: "Leave empty to say which plan opens it",
    },
  ],
});
PaywallWhy.craft = { ...PaywallWhy.craft, props: { text: "" } };
