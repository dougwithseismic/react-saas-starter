import {
  type BillingInterval,
  type BillingSummary,
  billingIntervals,
  billingRedirectSchema,
  currencyWords,
  deferredBillingStart,
  entitlementsFor,
  type Invoice,
  isOpen,
  isReadOnly,
  type PaidPlanId,
  paidPlanIdSchema,
  planCurrency,
  planIds,
  plans,
  planYearlySaving,
  prepaidCovers,
  prepaidMessage,
  samplePlansNote,
  savingLabel,
  yearlySwitchSchema,
} from "@repo/contracts";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  AlertDialogTrigger,
  Button,
  Feedback,
  Panel,
  Progress,
  Segmented,
  SegmentedItem,
} from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { z } from "zod";
import { Loading, QueryError } from "../../components/query-state";
import { analytics } from "../../lib/analytics";
import { post } from "../../lib/api";
import { useUiStore } from "../../stores/ui-store";
import { sessionOptions } from "../auth/queries";
import { CreditsBillingCard } from "../credits/billing-card";
import { WorkspaceLicensePanel } from "../licenses/workspace-key";
import { useOrganisation } from "../organisations/context";
import { isSafeCheckoutUrl } from "../store/cart/stripe-form";
import { CancelSaveDialog } from "./cancel-save-dialog";
import {
  entitlementLines,
  formatDate,
  formatMoney,
  invoiceStatus,
  paymentProblem,
  seatStatus,
  subscriptionStatus,
  usageStatus,
  yearlyCopy,
} from "./copy";
import { checkoutBlocker, pickedPlan, takeCheckoutMark } from "./plan-checkout";
import {
  billingKey,
  billingOptions,
  billingPath,
  invoicesOptions,
  useBillingPlans,
} from "./queries";
import { type BillingSearch, billingSearch } from "./search";
import { TaxProfilePanel } from "./tax-profile-panel";

// How long to keep asking after Checkout or Switch to yearly, while
// Stripe's webhook arrives.
const confirmWindow = 60_000;

/** True for confirmWindow after it's started (or from the first render). */
function useConfirming(initially: boolean) {
  const [confirming, setConfirming] = useState(initially);
  useEffect(() => {
    if (!confirming) return;
    const timer = setTimeout(() => setConfirming(false), confirmWindow);
    return () => clearTimeout(timer);
  }, [confirming]);
  return [confirming, () => setConfirming(true)] as const;
}

/** The Billing tab of organisation settings, for the active organisation. */
export default function BillingPage() {
  const organisationId = useOrganisation().organisation.id;
  const search = billingSearch.parse(useSearch({ strict: false }));
  const { checkout } = search;
  const navigate = useNavigate();
  const setSearch = (next: Partial<BillingSearch>) =>
    void navigate({
      to: "/organisation/billing",
      search: { ...search, ...next },
      replace: true,
    });
  const [confirming] = useConfirming(checkout === "success");
  const [switching, startSwitching] = useConfirming(search.switch === "yearly");
  const summary = useQuery({
    ...billingOptions(organisationId),
    refetchInterval: (query) =>
      (confirming && query.state.data?.plan === "free") ||
      (switching && query.state.data?.subscription?.interval !== "year")
        ? 2_000
        : false,
  });
  const data = summary.data;
  const invoices = useQuery({
    ...invoicesOptions(organisationId),
    enabled: !!data?.enabled && data.canManage && data.hasBillingAccount,
  });
  const redirect = ({ url }: { url: string }) => {
    if (isSafeCheckoutUrl(url)) {
      window.location.assign(url);
    }
  };
  const siteLanguage = useUiStore((state) => state.siteLanguage);
  const startCheckout = useMutation({
    mutationFn: ({
      plan,
      interval,
    }: {
      plan: PaidPlanId;
      interval: BillingInterval;
    }) =>
      post(`${billingPath(organisationId)}/checkout`, billingRedirectSchema, {
        plan,
        interval,
        // Checkout opens in the language of the site the visitor read.
        ...(siteLanguage ? { language: siteLanguage } : {}),
      }),
    onSuccess: redirect,
  });
  const client = useQueryClient();
  const refresh = () =>
    client.invalidateQueries({ queryKey: billingKey(organisationId) });
  const switchToYearly = useMutation({
    mutationFn: () =>
      post(`${billingPath(organisationId)}/yearly`, yearlySwitchSchema),
    onSuccess: () => {
      startSwitching();
      setSearch({ switch: "yearly" });
      void refresh();
    },
  });
  const dismissOffer = useMutation({
    mutationFn: (offerId: string) =>
      post(
        `${billingPath(organisationId)}/yearly-offers/${encodeURIComponent(offerId)}/dismiss`,
        z.null(),
      ),
    onSuccess: refresh,
  });
  const openPortal = useMutation({
    mutationFn: (flow?: "manage" | "payment_method_update") =>
      post(
        `${billingPath(organisationId)}/portal`,
        billingRedirectSchema,
        flow ? { flow } : undefined,
      ),
    onSuccess: redirect,
  });
  const viewed = useRef(false);
  useEffect(() => {
    if (!data || viewed.current) return;
    viewed.current = true;
    analytics.track("billing_plans_viewed", { plan: data.plan });
  }, [data]);
  // A pricing card's plan (PRD 125), at the period the card showed. Where
  // this workspace can buy it, its checkout opens at once if this tab's own
  // flow marked it (the card's button, the workspace step); a link from
  // anywhere else gets a button naming the plan and the workspace. Where it
  // can't, the plans show at that period and a line says why. The plan
  // leaves the address first, so Back from Stripe doesn't open it again.
  const session = useQuery(sessionOptions);
  const readOnly = isReadOnly(session.data?.user.role);
  const { samples } = useBillingPlans();
  const [picked, setPicked] = useState<{
    plan: PaidPlanId;
    interval: BillingInterval;
    blocker: string | null;
    marked: boolean;
  } | null>(null);
  const arrived = useRef(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: once, on arrival with a plan
  useEffect(() => {
    if (!search.plan || !data || !session.data || arrived.current) return;
    arrived.current = true;
    const chosen = { plan: search.plan, interval: search.interval ?? "month" };
    setSearch({ plan: undefined });
    const blocker = checkoutBlocker(
      data,
      chosen.plan,
      chosen.interval,
      readOnly,
    );
    const marked = takeCheckoutMark(chosen.plan, chosen.interval);
    setPicked({ ...chosen, blocker, marked });
    if (blocker === null && marked) startCheckout.mutate(chosen);
  }, [search.plan, data, session.data]);
  const busy =
    startCheckout.isPending ||
    startCheckout.isSuccess ||
    openPortal.isPending ||
    openPortal.isSuccess ||
    switchToYearly.isPending ||
    dismissOffer.isPending;
  const paidYearly = data?.subscription?.interval === "year";
  // Prices show as the subscription is paid, unless the address says.
  const usualInterval: BillingInterval = paidYearly ? "year" : "month";
  return (
    <div className="grid gap-4">
      {picked &&
        (picked.blocker !== null ? (
          <p className="feedback" role="status">
            You picked {pickedPlan(picked.plan, picked.interval)}.{" "}
            {picked.blocker}
          </p>
        ) : picked.marked ||
          startCheckout.isPending ||
          startCheckout.isSuccess ? (
          !startCheckout.isError && (
            <p className="feedback" role="status">
              Opening checkout for {pickedPlan(picked.plan, picked.interval)}…
            </p>
          )
        ) : (
          data && (
            <div className="feedback grid justify-items-start gap-2">
              <p>
                You picked {pickedPlan(picked.plan, picked.interval)}. Checkout
                opens when you're ready.
              </p>
              <Button
                // A long workspace name wraps on a phone.
                className="h-auto min-h-8 max-w-full whitespace-normal py-1.5 text-left"
                disabled={busy}
                onClick={() =>
                  startCheckout.mutate({
                    plan: picked.plan,
                    interval: picked.interval,
                  })
                }
              >
                Continue to checkout: {pickedPlan(picked.plan, picked.interval)}
                , for {data.organization.name}
              </Button>
            </div>
          )
        ))}
      {checkout === "cancelled" && (
        <p className="feedback" role="status">
          Checkout was cancelled. Nothing was charged.
        </p>
      )}
      {search.topup === "cancelled" && (
        <p className="feedback" role="status">
          Credit top-up checkout was cancelled. Nothing was charged.
        </p>
      )}
      {search.topup === "success" && (
        <p className="feedback success" role="status">
          Thank you. Your prepaid credit top-up will appear in your balance
          within a few seconds.
        </p>
      )}
      {checkout === "success" && data && (
        <p className="feedback success" role="status">
          {data.plan !== "free"
            ? `Thank you. ${data.organization.name} is on ${plans[data.plan].name}.`
            : confirming
              ? "Thank you. Confirming the payment, which takes a few seconds."
              : "The payment hasn't been confirmed yet. Refresh this page in a minute."}
        </p>
      )}
      {search.switch === "yearly" && data && (
        <p
          className={paidYearly ? "feedback success" : "feedback"}
          role="status"
        >
          {paidYearly
            ? `${data.organization.name}'s ${plans[data.plan].name} is paid yearly now.`
            : switching
              ? `Switching to yearly. ${data.providerName ?? "Your payment provider"} is confirming it, which takes a few seconds.`
              : `${data.providerName ?? "Your payment provider"} hasn't confirmed the switch yet. Refresh this page in a minute.`}
        </p>
      )}
      <Feedback
        error={
          startCheckout.error?.message ??
          openPortal.error?.message ??
          switchToYearly.error?.message ??
          dismissOffer.error?.message
        }
      />
      {summary.isPending ? (
        <Loading />
      ) : summary.error ? (
        <QueryError
          error={summary.error}
          retry={() => void summary.refetch()}
        />
      ) : (
        data && (
          <BillingDetails
            summary={data}
            invoices={{
              data: invoices.data,
              error: invoices.error,
              retry: () => void invoices.refetch(),
            }}
            busy={busy}
            interval={search.interval ?? usualInterval}
            onInterval={(interval) =>
              setSearch({
                interval: interval === usualInterval ? undefined : interval,
              })
            }
            // Asked of Stripe and waiting for its webhook: not offered again
            // until the wait is over.
            switching={switching && !paidYearly}
            onCheckout={(plan, interval) =>
              startCheckout.mutate({ plan, interval })
            }
            onPortal={() => openPortal.mutate(undefined)}
            onUpdatePaymentMethod={() =>
              openPortal.mutate("payment_method_update")
            }
            onYearly={() => switchToYearly.mutate()}
            onDismissOffer={(offerId) => dismissOffer.mutate(offerId)}
            samples={samples}
            cancelAction={
              !readOnly &&
              data.subscription &&
              isOpen(data.subscription.status) &&
              !data.subscription.cancelAtPeriodEnd &&
              !data.subscription.cancelAt ? (
                <CancelSaveDialog
                  organizationId={organisationId}
                  planName={plans[data.plan].name}
                  disabled={busy}
                />
              ) : null
            }
            license={
              <WorkspaceLicensePanel
                organizationId={organisationId}
                readOnly={readOnly}
              />
            }
            taxProfile={
              data.canManage ? (
                <TaxProfilePanel
                  organizationId={organisationId}
                  readOnly={readOnly}
                  provider={data.provider}
                  providerName={data.providerName}
                />
              ) : null
            }
            creditsPanel={
              <CreditsBillingCard
                organizationId={organisationId}
                readOnly={readOnly}
              />
            }
          />
        )
      )}
    </div>
  );
}

export function BillingDetails({
  summary,
  invoices,
  busy = false,
  interval = "month",
  onInterval = () => {},
  switching = false,
  onCheckout,
  onPortal,
  onUpdatePaymentMethod,
  onYearly = () => {},
  onDismissOffer = () => {},
  samples = false,
  cancelAction = null,
  license = null,
  taxProfile = null,
  creditsPanel = null,
}: {
  summary: BillingSummary;
  invoices: { data?: Invoice[]; error?: Error | null; retry: () => void };
  busy?: boolean;
  /** The plans' prices shown (PRD 125). */
  interval?: BillingInterval;
  onInterval?: (interval: BillingInterval) => void;
  /** Switch to yearly was asked and Stripe hasn't confirmed it yet. */
  switching?: boolean;
  onCheckout: (plan: PaidPlanId, interval: BillingInterval) => void;
  onPortal: () => void;
  onUpdatePaymentMethod?: () => void;
  onYearly?: () => void;
  onDismissOffer?: (offerId: string) => void;
  /** The plans are the starter demo's samples (starter-demo.ts). */
  samples?: boolean;
  /** Optional cancel-or-pause retention dialog trigger (PRD 165). */
  cancelAction?: ReactNode;
  /** The workspace's plan key (PRD 150, part B), after the plan's panels. */
  license?: ReactNode;
  /** Organisation B2B tax & VAT/GST profile panel (PRD 168, Part B). */
  taxProfile?: ReactNode;
  /** Organisation prepaid credit wallet & top-up packs panel (PRD 169). */
  creditsPanel?: ReactNode;
}) {
  const { plan, subscription, canManage, enabled } = summary;
  const open = subscription !== null && isOpen(subscription.status);
  const portal = enabled && canManage && summary.hasBillingAccount;
  // Where checkout sells a plan monthly and yearly (PRD 125): the
  // Monthly and Yearly switch shows when it sells both somewhere.
  const sells = (id: PaidPlanId, period: BillingInterval) =>
    summary.checkoutPrices.some(
      (price) => price.plan === id && price.interval === period,
    );
  const bothPeriods =
    new Set(summary.checkoutPrices.map((price) => price.interval)).size > 1;
  return (
    <div className="card-grid">
      {!enabled && (
        <p className="feedback wide" role="status">
          Billing is switched off because the server has no{" "}
          {summary.providerName ?? "payment provider"} keys configured. Plans
          can't be bought or changed until they are set.
        </p>
      )}
      {canManage && summary.paymentFailed && (
        <div className="feedback error wide billing-alert" role="alert">
          <p>{paymentProblem(summary)}</p>
          {portal && (
            <div className="actions">
              <Button
                disabled={busy}
                onClick={onUpdatePaymentMethod ?? onPortal}
              >
                Update payment method
              </Button>
            </div>
          )}
        </div>
      )}
      <Panel title="Current plan">
        <div>
          <p className="plan-name">{plans[plan].name}</p>
          <p>{subscriptionStatus(summary)}</p>
        </div>
        <ul className="plan-features">
          {entitlementLines(summary.entitlements, summary.seats.pricing).map(
            (line) => (
              <li key={line}>{line}</li>
            ),
          )}
        </ul>
        {canManage && enabled && !switching && (
          <YearlySwitch
            summary={summary}
            busy={busy}
            onSwitch={onYearly}
            onDismiss={onDismissOffer}
          />
        )}
        {canManage && enabled && !open && summary.prepaid?.renewable && (
          // The last week of a prepaid term (a gift's, PRD 121): subscribe
          // now, first billed when the term ends. Monthly where it's sold.
          <div className="actions">
            <Button
              disabled={busy}
              onClick={() =>
                summary.prepaid &&
                onCheckout(
                  summary.prepaid.plan,
                  sells(summary.prepaid.plan, "month") ? "month" : "year",
                )
              }
            >
              Keep {plans[summary.prepaid.plan].name} after{" "}
              {formatDate(summary.prepaid.endsAt)}
            </Button>
            <p className="helper">
              Nothing is charged until{" "}
              {formatDate(
                deferredBillingStart(summary.prepaid.endsAt).toISOString(),
              )}
              , so there's no gap and nothing paid twice.
            </p>
          </div>
        )}
        {!canManage ? (
          <p className="helper">Only owners and admins can change the plan.</p>
        ) : (
          portal && (
            <div className="actions">
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="secondary" disabled={busy} onClick={onPortal}>
                  Manage billing
                </Button>
                {cancelAction}
              </div>
              <p className="helper">
                Change the card, plan or billing details, or pause/cancel.
              </p>
            </div>
          )
        )}
      </Panel>
      {canManage && <SeatsPanel summary={summary} />}
      {summary.usage && summary.usage.length > 0 && (
        <UsagePanel summary={summary} />
      )}
      {license}
      {taxProfile}
      {creditsPanel}
      {canManage && (
        <Panel title="Invoices">
          {!enabled ? (
            <p>Invoices show here while billing is switched on.</p>
          ) : !summary.hasBillingAccount ? (
            <p>No invoices yet.</p>
          ) : invoices.error ? (
            <QueryError error={invoices.error} retry={invoices.retry} />
          ) : !invoices.data ? (
            <Loading />
          ) : invoices.data.length === 0 ? (
            <p>No invoices yet.</p>
          ) : (
            <div>
              {invoices.data.map((invoice) => (
                <div className="row" key={invoice.id}>
                  <div>
                    <b>{formatMoney(invoice.total, invoice.currency)}</b>
                    <p>
                      {[
                        formatDate(invoice.createdAt),
                        invoice.number,
                        invoiceStatus(invoice.status),
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  </div>
                  {invoice.hostedInvoiceUrl && (
                    <a
                      className="button secondary"
                      href={invoice.hostedInvoiceUrl}
                      target="_blank"
                      rel="noreferrer"
                    >
                      View
                    </a>
                  )}
                </div>
              ))}
            </div>
          )}
        </Panel>
      )}
      <section className="wide">
        <Panel title="Plans">
          {samples && <p className="helper">{samplePlansNote}</p>}
          {canManage && enabled && open && (
            <p className="helper">
              To switch plans, use Manage billing. Changes are prorated.
            </p>
          )}
          {bothPeriods && (
            <Segmented
              type="single"
              aria-label="Prices"
              className="billing-period"
              value={interval}
              onValueChange={(value) =>
                value && onInterval(value as BillingInterval)
              }
            >
              <SegmentedItem value="month">Monthly</SegmentedItem>
              <SegmentedItem value="year">Yearly</SegmentedItem>
            </Segmented>
          )}
          <div className="plan-grid">
            {planIds.map((id) => {
              const item = plans[id];
              const paid = paidPlanIdSchema.safeParse(id).data;
              // The period this card sells at: the one chosen, or the only
              // one checkout has for the plan.
              const period: BillingInterval =
                !paid || sells(paid, interval)
                  ? interval
                  : (billingIntervals.find((other) => sells(paid, other)) ??
                    "month");
              const yearly = period === "year" && item.yearlyPrice !== null;
              const saving = yearly ? planYearlySaving(item) : null;
              // A plan a prepaid term from the store gives (PRD 93, part
              // D2) isn't sold again until it ends.
              const prepaid = summary.prepaid;
              const action =
                canManage && enabled && !open && paid && id !== plan ? (
                  prepaid && prepaidCovers(prepaid.plan, paid) ? (
                    <p className="helper">
                      {prepaidMessage(prepaid.plan, prepaid.endsAt)}
                    </p>
                  ) : summary.purchasable.includes(paid) ? (
                    <>
                      <Button
                        disabled={busy}
                        onClick={() => onCheckout(paid, period)}
                      >
                        {summary.trialAvailable && item.trialDays > 0
                          ? `Try ${item.name} free for ${item.trialDays} days`
                          : `Choose ${item.name}`}
                      </Button>
                      {period !== interval && (
                        <p className="helper">
                          {period === "month"
                            ? "Paid monthly only."
                            : "Paid yearly only."}
                        </p>
                      )}
                    </>
                  ) : (
                    <p className="helper">Not available yet.</p>
                  )
                ) : null;
              return (
                <article
                  key={id}
                  className="plan-card"
                  aria-label={item.name}
                  aria-current={id === plan || undefined}
                >
                  <h3>{item.name}</h3>
                  <p className="plan-price">
                    {yearly ? item.yearlyPrice : item.price}
                    {saving !== null && (
                      <span className="plan-saving">{savingLabel(saving)}</span>
                    )}
                  </p>
                  <p>{item.description}</p>
                  <ul className="plan-features">
                    {entitlementLines(entitlementsFor(id), item.pricing).map(
                      (line) => (
                        <li key={line}>{line}</li>
                      ),
                    )}
                  </ul>
                  {id === plan ? (
                    <p className="plan-badge">Current plan</p>
                  ) : (
                    action
                  )}
                </article>
              );
            })}
          </div>
          {enabled && (
            <p className="helper">
              Prices are in {currencyWords(planCurrency)}, as checkout charges
              them.
            </p>
          )}
        </Panel>
      </section>
    </div>
  );
}

// Switch to yearly (PRD 125), for owners and admins of a monthly
// subscription whose plan is sold yearly: what a year costs against twelve
// months, with the offer made before this renewal when there's one, and a
// confirm that says what Stripe charges. Billing shows the change once
// Stripe's webhook has written it.
function YearlySwitch({
  summary,
  busy,
  onSwitch,
  onDismiss,
}: {
  summary: BillingSummary;
  busy: boolean;
  onSwitch: () => void;
  onDismiss: (offerId: string) => void;
}) {
  const copy = yearlyCopy(summary);
  const offer = summary.yearly?.offer;
  if (!copy) return null;
  return (
    <div className="billing-yearly" data-offer={offer ? "" : undefined}>
      <div>
        <p className="billing-yearly-heading">{copy.heading}</p>
        <p>{copy.detail}</p>
      </div>
      <div className="actions">
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button disabled={busy}>Switch to yearly</Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogTitle>Switch to yearly?</AlertDialogTitle>
            <AlertDialogDescription>{copy.confirm}</AlertDialogDescription>
            <div className="flex justify-end gap-2.5">
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction variant="primary" onClick={onSwitch}>
                Switch to yearly
              </AlertDialogAction>
            </div>
          </AlertDialogContent>
        </AlertDialog>
        {offer && (
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() => onDismiss(offer.id)}
          >
            Not now
          </Button>
        )}
      </div>
    </div>
  );
}

// Seats used against what the plan allows and, on a per-seat plan, what
// Stripe bills for (PRD 63). Owners and admins see it.
function SeatsPanel({ summary }: { summary: BillingSummary }) {
  const status = seatStatus(summary);
  return (
    <Panel title="Seats">
      <div className="seats" data-testid="seats">
        <p className="seat-count">{status.headline}</p>
        {status.share !== null && (
          <Progress
            value={status.share}
            label={status.headline}
            tone={status.full ? "warning" : "tint"}
          />
        )}
        <ul className="plan-features">
          {status.lines.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
        {status.full && (
          <p className="helper">
            Every seat is taken. Choose a plan with more seats below to invite
            more people.
          </p>
        )}
      </div>
    </Panel>
  );
}

// Each meter this billing period (PRD 70): used against what the plan
// includes, any overage and where it's heading. Every member sees it.
function UsagePanel({ summary }: { summary: BillingSummary }) {
  return (
    <Panel title="Usage">
      {(summary.usage ?? []).map((usage) => {
        const status = usageStatus(usage, summary.plan);
        return (
          <div
            className="usage-meter"
            data-testid={`usage-${usage.meter}`}
            key={usage.meter}
          >
            <p className="usage-name">{usage.name}</p>
            <p className="seat-count">{status.headline}</p>
            {status.share !== null && (
              <Progress
                value={status.share}
                label={`${usage.name}: ${status.headline}`}
                tone={usage.level === "ok" ? "tint" : "warning"}
              />
            )}
            {status.warning && (
              <p
                className={
                  usage.capped && usage.level === "exhausted"
                    ? "feedback error"
                    : "feedback"
                }
                role="status"
              >
                {status.warning}
              </p>
            )}
            <ul className="plan-features">
              {status.lines.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </div>
        );
      })}
    </Panel>
  );
}
