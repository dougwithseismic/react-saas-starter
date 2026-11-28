import {
  type AffiliateApplication,
  type AffiliateDashboard,
  type AffiliateOverview,
  affiliateApplicationSchema,
  affiliateOverviewSchema,
  type Commission,
  type NotificationSettings,
  notificationSettingsSchema,
  type PayoutMethod,
  payoutMethods,
  payoutSettingsSchema,
} from "@repo/contracts";
import { Button, Feedback, Panel } from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { Loading, QueryError } from "../../components/query-state";
import { analytics } from "../../lib/analytics";
import { post } from "../../lib/api";
import {
  commissionLabels,
  formatDate,
  formatMoney,
  payoutDetailsHint,
  payoutMethodLabels,
  statusLabels,
  termsLines,
} from "./copy";
import { GrowthDashboard } from "./dashboard";
import { dashboardOptions, overviewOptions } from "./queries";

// Approved and paused affiliates have numbers worth a dashboard.
const hasDashboard = (overview?: AffiliateOverview) =>
  overview?.affiliate?.status === "approved" ||
  overview?.affiliate?.status === "suspended";

export default function AffiliatePage() {
  const client = useQueryClient();
  const overview = useQuery(overviewOptions);
  const dashboard = useQuery({
    ...dashboardOptions,
    enabled: hasDashboard(overview.data),
  });
  const [notice, setNotice] = useState("");
  const saved = (message: string) => (data: AffiliateOverview) => {
    client.setQueryData(overviewOptions.queryKey, data);
    setNotice(message);
  };
  const apply = useMutation({
    mutationFn: (input: AffiliateApplication) =>
      post("/api/affiliates/me", affiliateOverviewSchema, input),
    onSuccess: (data) => {
      analytics.track("affiliate_applied");
      saved("Thanks for applying. We'll look at it soon.")(data);
    },
  });
  const savePayout = useMutation({
    mutationFn: (
      input: Pick<AffiliateApplication, "payoutMethod" | "payoutDetails">,
    ) =>
      post(
        "/api/affiliates/me/payout",
        affiliateOverviewSchema,
        input,
        "PATCH",
      ),
    onSuccess: saved("Payout details saved."),
  });
  const saveNotifications = useMutation({
    mutationFn: (input: NotificationSettings) =>
      post(
        "/api/affiliates/me/notifications",
        notificationSettingsSchema,
        input,
        "PATCH",
      ),
    // The box flips at once; a failed save puts it back.
    onMutate: (notifications) => {
      const before = client.getQueryData(dashboardOptions.queryKey);
      client.setQueryData(dashboardOptions.queryKey, (old) =>
        old ? { ...old, notifications } : old,
      );
      return { before };
    },
    onError: (_error, _input, context) => {
      if (context?.before)
        client.setQueryData(dashboardOptions.queryKey, context.before);
    },
    onSuccess: (notifications) => {
      client.setQueryData(dashboardOptions.queryKey, (old) =>
        old ? { ...old, notifications } : old,
      );
      setNotice("Email settings saved.");
    },
  });
  return (
    <main id="main-content" className="page">
      <div className="page-title">
        <h1>Affiliate program</h1>
        <p>
          Share a link to this app and earn a commission on what the customers
          you bring pay.
        </p>
      </div>
      <Feedback
        error={
          apply.error?.message ??
          savePayout.error?.message ??
          saveNotifications.error?.message ??
          dashboard.error?.message
        }
        notice={notice}
      />
      {overview.isPending ? (
        <Loading />
      ) : overview.error ? (
        <QueryError
          error={overview.error}
          retry={() => void overview.refetch()}
        />
      ) : (
        <AffiliateDetails
          overview={overview.data}
          dashboard={dashboard.data}
          dashboardPending={dashboard.isPending}
          busy={
            apply.isPending ||
            savePayout.isPending ||
            saveNotifications.isPending
          }
          onNotifications={(input) => {
            setNotice("");
            saveNotifications.mutate(input);
          }}
          onApply={(input) => {
            setNotice("");
            apply.mutate(input);
          }}
          onSavePayout={(input) => {
            setNotice("");
            savePayout.mutate(input);
          }}
        />
      )}
    </main>
  );
}

type Handlers = {
  busy?: boolean;
  onNotifications?: (input: NotificationSettings) => void;
  onApply: (input: AffiliateApplication) => void;
  onSavePayout: (
    input: Pick<AffiliateApplication, "payoutMethod" | "payoutDetails">,
  ) => void;
};

export function AffiliateDetails({
  overview,
  dashboard,
  dashboardPending = false,
  busy = false,
  onApply,
  onSavePayout,
  onNotifications = () => {},
}: {
  overview: AffiliateOverview;
  dashboard?: AffiliateDashboard;
  dashboardPending?: boolean;
} & Handlers) {
  const { affiliate, stats, terms, commissions } = overview;
  const canApply = !affiliate || affiliate.status === "rejected";
  const growth = dashboard && hasDashboard(overview) ? dashboard : undefined;
  // While the dashboard loads, a placeholder keeps the old panels from
  // flashing up first.
  const waiting = dashboardPending && hasDashboard(overview) && !growth;
  return (
    <div className="card-grid">
      {affiliate && (
        <Panel title="Your status">
          <p className="plan-name">{statusLabels[affiliate.status]}</p>
          <p>
            {affiliate.status === "applied"
              ? `You applied on ${formatDate(affiliate.appliedAt)}. An admin will decide soon.`
              : affiliate.status === "approved"
                ? "Share your link. Customers who sign up through it earn you a commission."
                : affiliate.status === "suspended"
                  ? "Your link is paused, so it doesn't count new visits or earn. Commission you earned before still gets paid."
                  : "Your application wasn't approved. You can apply again below."}
          </p>
        </Panel>
      )}
      {growth && affiliate && (
        <GrowthDashboard
          dashboard={growth}
          link={affiliate.status === "approved" ? affiliate.link : null}
          code={affiliate.code}
          busy={busy}
          onNotifications={onNotifications}
        />
      )}
      {waiting && (
        <section className="wide">
          <Loading />
        </section>
      )}
      {!growth &&
        !waiting &&
        affiliate?.status === "approved" &&
        affiliate.link && <LinkPanel link={affiliate.link} />}
      {canApply && (
        <ApplyPanel
          busy={busy}
          onApply={onApply}
          initial={affiliate ?? undefined}
        />
      )}
      {!growth &&
        !waiting &&
        stats &&
        affiliate &&
        affiliate.status !== "applied" && (
          <Panel title="Your numbers">
            <div className="stat-grid">
              <Stat label="Visits" value={stats.visits} />
              <Stat label="Sign-ups" value={stats.signups} />
              <Stat label="Paying customers" value={stats.customers} />
            </div>
            {stats.earnings.length === 0 ? (
              <p>No commission yet.</p>
            ) : (
              stats.earnings.map((money) => (
                <div className="stat-grid" key={money.currency}>
                  <Stat
                    label="Pending"
                    value={formatMoney(money.pending, money.currency)}
                  />
                  <Stat
                    label="Approved"
                    value={formatMoney(money.approved, money.currency)}
                  />
                  <Stat
                    label="Paid"
                    value={formatMoney(money.paid, money.currency)}
                  />
                </div>
              ))
            )}
          </Panel>
        )}
      <Panel title="Terms">
        <ul className="plan-features">
          {termsLines(terms).map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </Panel>
      {affiliate && !canApply && (
        <PayoutPanel
          busy={busy}
          method={affiliate.payoutMethod}
          details={affiliate.payoutDetails}
          onSave={onSavePayout}
        />
      )}
      {commissions.length > 0 && (
        <section className="wide">
          <Panel title="Commissions">
            <div>
              {commissions.map((commission) => (
                <CommissionRow key={commission.id} commission={commission} />
              ))}
            </div>
          </Panel>
        </section>
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="stat">
      <span>{label}</span>
      <b>{value}</b>
    </div>
  );
}

function LinkPanel({ link }: { link: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Panel title="Your link">
      <label>
        Link to share
        <input
          value={link}
          readOnly
          onFocus={(event) => event.target.select()}
        />
      </label>
      <div className="actions">
        <Button
          variant="secondary"
          onClick={() => {
            void navigator.clipboard
              ?.writeText(link)
              .then(() => setCopied(true))
              .catch(() => setCopied(false));
          }}
        >
          {copied ? "Copied" : "Copy link"}
        </Button>
        <p className="helper">
          Any page of the app works with ?ref= on the end.
        </p>
      </div>
    </Panel>
  );
}

function values(event: FormEvent<HTMLFormElement>) {
  event.preventDefault();
  return Object.fromEntries(new FormData(event.currentTarget));
}

function PayoutFields({
  method,
  details,
}: {
  method?: PayoutMethod;
  details?: string;
}) {
  const [chosen, setChosen] = useState<PayoutMethod>(method ?? "paypal");
  return (
    <>
      <label>
        Payout method
        <select
          name="payoutMethod"
          value={chosen}
          onChange={(event) => setChosen(event.target.value as PayoutMethod)}
        >
          {payoutMethods.map((item) => (
            <option key={item} value={item}>
              {payoutMethodLabels[item]}
            </option>
          ))}
        </select>
      </label>
      <label>
        Payout details
        <textarea
          name="payoutDetails"
          defaultValue={details}
          rows={2}
          maxLength={500}
          required
          placeholder={payoutDetailsHint[chosen]}
        />
      </label>
    </>
  );
}

function ApplyPanel({
  busy,
  onApply,
  initial,
}: {
  busy: boolean;
  onApply: Handlers["onApply"];
  initial?: {
    website: string | null;
    pitch: string;
    payoutMethod: PayoutMethod;
    payoutDetails: string;
  };
}) {
  const [error, setError] = useState("");
  return (
    <Panel title="Apply">
      <form
        noValidate
        onSubmit={(event) => {
          const parsed = affiliateApplicationSchema.safeParse(values(event));
          if (!parsed.success) {
            setError(parsed.error.issues[0]?.message ?? "Check the form");
            return;
          }
          setError("");
          onApply(parsed.data);
        }}
      >
        <label>
          Website or profile (optional)
          <input
            name="website"
            type="url"
            defaultValue={initial?.website ?? ""}
            placeholder="https://"
          />
        </label>
        <label>
          How will you share it?
          <textarea
            name="pitch"
            defaultValue={initial?.pitch}
            rows={3}
            maxLength={1000}
            required
          />
        </label>
        <PayoutFields
          method={initial?.payoutMethod}
          details={initial?.payoutDetails}
        />
        {error && (
          <p className="field-error" role="alert">
            {error}
          </p>
        )}
        <Button type="submit" disabled={busy}>
          Apply to the program
        </Button>
      </form>
    </Panel>
  );
}

function PayoutPanel({
  busy,
  method,
  details,
  onSave,
}: {
  busy: boolean;
  method: PayoutMethod;
  details: string;
  onSave: Handlers["onSavePayout"];
}) {
  const [error, setError] = useState("");
  return (
    <Panel title="Payouts">
      <form
        noValidate
        onSubmit={(event) => {
          const parsed = payoutSettingsSchema.safeParse(values(event));
          if (!parsed.success) {
            setError(parsed.error.issues[0]?.message ?? "Check the form");
            return;
          }
          setError("");
          onSave(parsed.data);
        }}
      >
        <PayoutFields method={method} details={details} />
        {error && (
          <p className="field-error" role="alert">
            {error}
          </p>
        )}
        <Button type="submit" variant="secondary" disabled={busy}>
          Save payout details
        </Button>
      </form>
      <p className="helper">
        Only you and the program's admins see these details.
      </p>
    </Panel>
  );
}

export function CommissionRow({
  commission,
  affiliateName,
}: {
  commission: Commission;
  affiliateName?: string;
}) {
  const facts = [
    affiliateName,
    commissionLabels[commission.status],
    `earned ${formatDate(commission.earnedAt)}`,
    commission.tag && `via ${commission.tag}`,
    `on ${formatMoney(commission.base, commission.currency)} after tax`,
    commission.status === "pending" &&
      `approved ${formatDate(commission.approvesAt)} unless refunded`,
    commission.paidAt &&
      `paid ${formatDate(commission.paidAt)}${commission.paidBy ? ` by ${commission.paidBy.name}` : ""}`,
    commission.refunded > 0 &&
      `${formatMoney(commission.refunded, commission.currency)} refunded`,
  ].filter(Boolean);
  return (
    <div className="row">
      <div>
        <b>{formatMoney(commission.amount, commission.currency)}</b>
        <p>{facts.join(" · ")}</p>
      </div>
    </div>
  );
}
