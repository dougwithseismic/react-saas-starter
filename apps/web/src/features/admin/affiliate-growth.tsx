/*
 * Admin → Affiliates growth views: the program overview (30-day trends, top
 * affiliates, what's waiting) and one affiliate in full (their rate, its
 * history, flags and campaign tags). Flags are dismissed or reversed here.
 */
import {
  type AdminAffiliateDetail,
  type AffiliateFlag,
  adminAffiliateDetailSchema,
  affiliateFlagSchema,
  type CommissionRate,
  commissionRateSchema,
  type FlagAction,
  type FlagKind,
  type ProgramOverview,
} from "@repo/contracts";
import { Button, Feedback, Panel } from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { type FormEvent, useState } from "react";
import { Loading, QueryError } from "../../components/query-state";
import { post } from "../../lib/api";
import { formatDate, formatMoney, statusLabels } from "../affiliates/copy";
import { TagTable, TrendTiles } from "../affiliates/dashboard";
import {
  adminKey,
  adminPath,
  affiliateDetailOptions,
  programOverviewOptions,
} from "../affiliates/queries";

export const flagKindLabels: Record<FlagKind, string> = {
  email_match: "Matching email",
  same_ip: "Same IP address",
  refund_rate: "High refund rate",
};

export function rateCopy(rate: CommissionRate) {
  return `${rate.commissionPercent}% ${
    rate.commissionMonths === null
      ? "for as long as the customer pays"
      : `for ${rate.commissionMonths} month${rate.commissionMonths === 1 ? "" : "s"}`
  }`;
}

function useResolveFlag() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, action }: { id: string; action: FlagAction }) =>
      post(
        `${adminPath}/flags/${encodeURIComponent(id)}`,
        affiliateFlagSchema,
        { action },
      ),
    onSuccess: () => client.invalidateQueries({ queryKey: adminKey }),
  });
}

export function FlagRow({
  flag,
  busy,
  onResolve,
  showAffiliate = true,
}: {
  flag: AffiliateFlag;
  busy: boolean;
  onResolve: (action: FlagAction) => void;
  showAffiliate?: boolean;
}) {
  const facts = [
    flagKindLabels[flag.kind],
    showAffiliate && flag.affiliate.name,
    flag.organizationName && `referred ${flag.organizationName}`,
    `raised ${formatDate(flag.raisedAt)}`,
    flag.status !== "open" &&
      `${flag.status === "dismissed" ? "dismissed" : "reversed"}${
        flag.resolvedAt ? ` ${formatDate(flag.resolvedAt)}` : ""
      }${flag.resolvedBy ? ` by ${flag.resolvedBy.name}` : ""}`,
  ].filter(Boolean);
  const name = `${flagKindLabels[flag.kind]} flag on ${flag.affiliate.name}`;
  return (
    <div className="row">
      <div>
        <b>{flag.reason}</b>
        <p>{facts.join(" · ")}</p>
      </div>
      {flag.status === "open" && (
        <div className="actions">
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() => onResolve("dismiss")}
            aria-label={`Dismiss ${name}`}
          >
            Dismiss
          </Button>
          {flag.organizationId && (
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => {
                if (
                  window.confirm(
                    "Reverse this referral? Its unpaid commissions are reversed and its later payments earn nothing.",
                  )
                )
                  onResolve("reverse");
              }}
              aria-label={`Reverse the commission for ${name}`}
            >
              Reverse commission
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

function Flags({
  flags,
  showAffiliate = true,
}: {
  flags: AffiliateFlag[];
  showAffiliate?: boolean;
}) {
  const resolve = useResolveFlag();
  return (
    <>
      <Feedback error={resolve.error?.message} />
      {flags.length === 0 ? (
        <p>No flags.</p>
      ) : (
        <div>
          {flags.map((flag) => (
            <FlagRow
              key={flag.id}
              flag={flag}
              busy={resolve.isPending}
              showAffiliate={showAffiliate}
              onResolve={(action) => resolve.mutate({ id: flag.id, action })}
            />
          ))}
        </div>
      )}
    </>
  );
}

export function ProgramOverviewView({ data }: { data: ProgramOverview }) {
  return (
    <div className="card-grid">
      <section className="wide">
        <Panel title={`Last ${data.days.length} days`}>
          <TrendTiles
            days={data.days}
            counts={[
              { label: "Visits", series: data.visits },
              { label: "Referred sign-ups", series: data.signups },
            ]}
            money={[
              { label: "Referred revenue", series: data.revenue },
              { label: "Commissions", series: data.commissions },
            ]}
          />
        </Panel>
      </section>
      <Panel title="Top affiliates">
        {data.top.length === 0 ? (
          <p>No referred revenue in the last {data.days.length} days.</p>
        ) : (
          <ol className="grid gap-2">
            {data.top.map((row) => (
              <li key={row.affiliate.id}>
                <Link
                  to="/admin/affiliates"
                  search={{ tab: "affiliates", selected: row.affiliate.id }}
                >
                  <b>{row.affiliate.name}</b>
                </Link>
                <p>
                  {row.revenue
                    .map((money) => formatMoney(money.amount, money.currency))
                    .join(" · ")}{" "}
                  from {row.customers} customer{row.customers === 1 ? "" : "s"}
                </p>
              </li>
            ))}
          </ol>
        )}
      </Panel>
      <Panel title="Waiting for you">
        <p>
          <Link to="/admin/affiliates" search={{ tab: "applications" }}>
            {data.applications === 1
              ? "1 application"
              : `${data.applications} applications`}
          </Link>{" "}
          to decide, {data.openFlags} open flag
          {data.openFlags === 1 ? "" : "s"}.
        </p>
        <p className="helper">
          Program rate: {rateCopy(data.terms)}. Set a different rate on an
          affiliate's page.
        </p>
      </Panel>
      <section className="wide">
        <Panel title="Flags">
          {data.openFlags > data.flags.length && (
            <p className="helper">
              The newest {data.flags.length} of {data.openFlags} open flags.
            </p>
          )}
          <Flags flags={data.flags} />
        </Panel>
      </section>
    </div>
  );
}

export function ProgramOverviewTab() {
  const overview = useQuery(programOverviewOptions);
  if (overview.isPending) return <Loading />;
  if (overview.error)
    return (
      <QueryError
        error={overview.error}
        retry={() => void overview.refetch()}
      />
    );
  return <ProgramOverviewView data={overview.data} />;
}

function formRate(event: FormEvent<HTMLFormElement>) {
  event.preventDefault();
  const form = new FormData(event.currentTarget);
  const months = String(form.get("commissionMonths") ?? "").trim();
  return commissionRateSchema.safeParse({
    commissionPercent: Number(form.get("commissionPercent")),
    commissionMonths: months === "" ? null : Number(months),
  });
}

export function RateEditor({
  detail,
  busy,
  onSave,
}: {
  detail: AdminAffiliateDetail;
  busy: boolean;
  onSave: (rate: CommissionRate | null) => void;
}) {
  const { rate } = detail;
  const [error, setError] = useState("");
  return (
    <Panel title="Commission rate">
      <p>
        <b>{rateCopy(rate)}</b>
        {rate.custom ? " (custom)" : " (the program's terms)"}
      </p>
      {rate.changedAt && (
        <p className="helper">
          Set {formatDate(rate.changedAt)}
          {rate.changedBy ? ` by ${rate.changedBy.name}` : ""}.
        </p>
      )}
      <form
        noValidate
        key={`${rate.commissionPercent}-${rate.commissionMonths}`}
        onSubmit={(event) => {
          const parsed = formRate(event);
          if (!parsed.success) {
            setError(
              "Enter a percentage up to 100, and a whole number of months or leave it blank.",
            );
            return;
          }
          setError("");
          onSave(parsed.data);
        }}
      >
        <label>
          Percent of each payment
          <input
            name="commissionPercent"
            type="number"
            min={0.01}
            max={100}
            step={0.01}
            defaultValue={rate.commissionPercent}
            required
          />
        </label>
        <label>
          Months per customer (blank for as long as they pay)
          <input
            name="commissionMonths"
            type="number"
            min={1}
            max={1200}
            step={1}
            defaultValue={rate.commissionMonths ?? ""}
          />
        </label>
        {error && (
          <p className="field-error" role="alert">
            {error}
          </p>
        )}
        <div className="actions">
          <Button type="submit" disabled={busy}>
            Save rate
          </Button>
          {rate.custom && (
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => onSave(null)}
            >
              Use the program's terms
            </Button>
          )}
        </div>
      </form>
      <p className="helper">
        A new rate applies to commission earned from now on. Commission already
        earned keeps its rate.
      </p>
    </Panel>
  );
}

export function AffiliateDetailView({
  detail,
  busy = false,
  onSaveRate,
}: {
  detail: AdminAffiliateDetail;
  busy?: boolean;
  onSaveRate: (rate: CommissionRate | null) => void;
}) {
  const { affiliate } = detail;
  return (
    <div className="card-grid">
      <section className="wide">
        <Panel title={affiliate.name}>
          <p>
            {[
              affiliate.email,
              statusLabels[affiliate.status],
              affiliate.code && `code ${affiliate.code}`,
              `applied ${formatDate(affiliate.appliedAt)}`,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
          <p>
            <Link to="/admin/affiliates" search={{ tab: "affiliates" }}>
              Back to all affiliates
            </Link>
          </p>
        </Panel>
      </section>
      <RateEditor detail={detail} busy={busy} onSave={onSaveRate} />
      <Panel title="Rate history">
        {detail.rateHistory.length === 0 ? (
          <p>Always on the program's terms.</p>
        ) : (
          <div>
            {detail.rateHistory.map((change) => (
              <div className="row" key={change.id}>
                <div>
                  <b>
                    {change.rate
                      ? rateCopy(change.rate)
                      : "Back to the program's terms"}
                  </b>
                  <p>
                    {formatDate(change.changedAt)}
                    {change.changedBy ? ` by ${change.changedBy.name}` : ""}
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}
      </Panel>
      <section className="wide">
        <Panel title="Flags">
          <Flags flags={detail.flags} showAffiliate={false} />
        </Panel>
      </section>
      <section className="wide">
        <Panel title="Campaign tags">
          <TagTable tags={detail.tags} />
        </Panel>
      </section>
    </div>
  );
}

export function AffiliateDetailTab({ affiliateId }: { affiliateId: string }) {
  const client = useQueryClient();
  const detail = useQuery(affiliateDetailOptions(affiliateId));
  const [notice, setNotice] = useState("");
  const saveRate = useMutation({
    mutationFn: (rate: CommissionRate | null) =>
      post(
        `${adminPath}/${encodeURIComponent(affiliateId)}/rate`,
        adminAffiliateDetailSchema,
        { rate },
        "PUT",
      ),
    onSuccess: (data) => {
      client.setQueryData(affiliateDetailOptions(affiliateId).queryKey, data);
      void client.invalidateQueries({ queryKey: adminKey });
      setNotice("Rate saved.");
    },
  });
  if (detail.isPending) return <Loading />;
  if (detail.error)
    return (
      <QueryError error={detail.error} retry={() => void detail.refetch()} />
    );
  return (
    <>
      <Feedback error={saveRate.error?.message} notice={notice} />
      <AffiliateDetailView
        detail={detail.data}
        busy={saveRate.isPending}
        onSaveRate={(rate) => {
          setNotice("");
          saveRate.mutate(rate);
        }}
      />
    </>
  );
}
