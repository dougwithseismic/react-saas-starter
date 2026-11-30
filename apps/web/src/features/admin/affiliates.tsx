import {
  type AdminAffiliate,
  type AffiliateDecision,
  adminAffiliateSchema,
  type CommissionStatus,
  commissionStatuses,
  isSampleData,
  type PayoutMethod,
  payoutDetailsSchema,
  payoutMethods,
  payoutSchema,
  type StatementRow,
} from "@repo/contracts";
import { Button, Feedback, Panel } from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { useState } from "react";
import { Loading, QueryError } from "../../components/query-state";
import { SampleDataBadge } from "../../components/sample-data";
import { api, post } from "../../lib/api";
import {
  commissionLabels,
  currentMonth,
  formatDate,
  formatMoney,
  payoutMethodLabels,
  previousMonth,
  statusLabels,
  termsLines,
} from "../affiliates/copy";
import { CommissionRow } from "../affiliates/page";
import {
  adminKey,
  adminPath,
  affiliatesOptions,
  applicationsOptions,
  commissionsOptions,
  payoutsOptions,
  statementOptions,
  statementPath,
} from "../affiliates/queries";
import { GroupsTab, InvitesTab } from "./affiliate-groups";
import { AffiliateDetailTab, ProgramOverviewTab } from "./affiliate-growth";
import { LoadedGroupSelect } from "./group-select";
import { type AdminTab, adminTabs, affiliateAdminSearch } from "./search";

const tabNames: Record<AdminTab, string> = {
  overview: "Overview",
  applications: "Applications",
  affiliates: "Affiliates",
  groups: "Groups",
  invites: "Invites",
  commissions: "Commissions",
  statement: "Month statement",
  payouts: "Payouts",
};

export default function AffiliateAdminPage() {
  const search = affiliateAdminSearch.parse(useSearch({ strict: false }));
  const tab = search.tab ?? "overview";
  // Last month by default: that is the one to pay.
  const month = search.month ?? previousMonth(currentMonth());
  return (
    <div className="page">
      <div className="page-title">
        <h1>Affiliate admin</h1>
        <p>
          See how the program is doing, set up groups with their own rates,
          invite and decide on affiliates, check flags, follow commissions and
          record the payouts you make.
        </p>
      </div>
      <nav className="tabs" aria-label="Affiliate admin">
        {adminTabs.map((item) => (
          <Link
            key={item}
            className="tab"
            to="/admin/affiliates"
            search={{ tab: item, month: search.month }}
            aria-current={item === tab ? "page" : undefined}
          >
            {tabNames[item]}
          </Link>
        ))}
      </nav>
      {tab === "overview" && <ProgramOverviewTab />}
      {tab === "applications" && <Applications groupId={search.group} />}
      {tab === "affiliates" &&
        (search.selected ? (
          <AffiliateDetailTab affiliateId={search.selected} />
        ) : (
          <Affiliates groupId={search.group} />
        ))}
      {tab === "groups" && <GroupsTab groupId={search.group} />}
      {tab === "invites" && <InvitesTab />}
      {tab === "commissions" && <Commissions />}
      {tab === "statement" && <Statement month={month} />}
      {tab === "payouts" && <Payouts />}
    </div>
  );
}

function useDecision() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      decision,
      groupId,
    }: {
      id: string;
      decision: AffiliateDecision;
      groupId?: string;
    }) =>
      post(
        `${adminPath}/${encodeURIComponent(id)}/decision`,
        adminAffiliateSchema,
        { decision, groupId },
      ),
    onSuccess: () => client.invalidateQueries({ queryKey: adminKey }),
  });
}

function AffiliateFacts({ affiliate }: { affiliate: AdminAffiliate }) {
  return (
    <div>
      <b>{affiliate.name}</b>
      <p>
        {[
          affiliate.email,
          statusLabels[affiliate.status],
          payoutMethodLabels[affiliate.payoutMethod],
          `applied to ${affiliate.group.name}`,
          formatDate(affiliate.appliedAt),
        ]
          .filter(Boolean)
          .join(" · ")}
      </p>
      {affiliate.website && (
        <p>
          <a href={affiliate.website} target="_blank" rel="noreferrer nofollow">
            {affiliate.website}
          </a>
        </p>
      )}
      <p>{affiliate.pitch}</p>
    </div>
  );
}

// Narrows a list to one group, from ?group= in the URL, with a way back.
function GroupFilter({
  tab,
  groupId,
}: {
  tab: "applications" | "affiliates";
  groupId?: string;
}) {
  const navigate = useNavigate();
  return (
    <LoadedGroupSelect
      value={groupId ?? ""}
      emptyLabel="All groups"
      onChange={(group) =>
        void navigate({
          to: "/admin/affiliates",
          search: { tab, ...(group ? { group } : {}) },
        })
      }
    />
  );
}

function ApplicationRow({
  affiliate,
  busy,
  onDecide,
}: {
  affiliate: AdminAffiliate;
  busy: boolean;
  onDecide: (decision: AffiliateDecision, groupId?: string) => void;
}) {
  const [groupId, setGroupId] = useState(affiliate.group.id);
  return (
    <div className="row">
      <AffiliateFacts affiliate={affiliate} />
      <div className="actions">
        <LoadedGroupSelect
          label="Approve into"
          value={groupId}
          onChange={setGroupId}
        />
        <Button
          disabled={busy}
          onClick={() =>
            onDecide(
              "approve",
              groupId !== affiliate.group.id ? groupId : undefined,
            )
          }
          aria-label={`Approve ${affiliate.name}`}
        >
          Approve
        </Button>
        <Button
          variant="secondary"
          disabled={busy}
          onClick={() => onDecide("reject")}
          aria-label={`Reject ${affiliate.name}`}
        >
          Reject
        </Button>
      </div>
    </div>
  );
}

function Applications({ groupId }: { groupId?: string }) {
  const applications = useQuery(applicationsOptions(groupId));
  const decide = useDecision();
  if (applications.isPending) return <Loading />;
  if (applications.error)
    return (
      <QueryError
        error={applications.error}
        retry={() => void applications.refetch()}
      />
    );
  const shown = applications.data;
  return (
    <Panel title="Applications">
      <GroupFilter tab="applications" groupId={groupId} />
      <Feedback error={decide.error?.message} />
      {shown.length === 0 ? (
        <p>No applications waiting.</p>
      ) : (
        <div>
          {shown.map((affiliate) => (
            <ApplicationRow
              key={affiliate.id}
              affiliate={affiliate}
              busy={decide.isPending}
              onDecide={(decision, group) =>
                decide.mutate({ id: affiliate.id, decision, groupId: group })
              }
            />
          ))}
        </div>
      )}
    </Panel>
  );
}

function Affiliates({ groupId }: { groupId?: string }) {
  const affiliates = useQuery(affiliatesOptions(groupId));
  const decide = useDecision();
  if (affiliates.isPending) return <Loading />;
  if (affiliates.error)
    return (
      <QueryError
        error={affiliates.error}
        retry={() => void affiliates.refetch()}
      />
    );
  const next: Partial<Record<string, [AffiliateDecision, string]>> = {
    approved: ["suspend", "Pause"],
    suspended: ["reinstate", "Reinstate"],
    rejected: ["approve", "Approve"],
  };
  const shown = affiliates.data;
  return (
    <Panel title="Affiliates">
      <GroupFilter tab="affiliates" groupId={groupId} />
      <Feedback error={decide.error?.message} />
      {shown.length === 0 ? (
        <p>
          {groupId
            ? "Nobody in this group."
            : "No affiliates yet. Approve an application or send an invite."}
        </p>
      ) : (
        <div>
          {shown.map((affiliate) => {
            const action = next[affiliate.status];
            const { stats } = affiliate;
            return (
              <div className="row" key={affiliate.id}>
                <div>
                  <Link
                    to="/admin/affiliates"
                    search={{ tab: "affiliates", selected: affiliate.id }}
                  >
                    <b>{affiliate.name}</b>
                  </Link>
                  {isSampleData(affiliate.id) && (
                    <SampleDataBadge className="ml-2" />
                  )}
                  <p>
                    {[
                      affiliate.email,
                      statusLabels[affiliate.status],
                      affiliate.group.name,
                      affiliate.code && `code ${affiliate.code}`,
                      affiliate.customRate
                        ? `own rate ${affiliate.commissionPercent}%`
                        : `${affiliate.commissionPercent}%`,
                      affiliate.openFlags > 0 &&
                        `${affiliate.openFlags} open flag${affiliate.openFlags === 1 ? "" : "s"}`,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                  <p>
                    {[
                      `${stats.visits} visits`,
                      `${stats.signups} sign-ups`,
                      `${stats.customers} paying customers`,
                      ...stats.earnings.map(
                        (money) =>
                          `${formatMoney(money.pending, money.currency)} pending, ${formatMoney(money.approved, money.currency)} approved, ${formatMoney(money.paid, money.currency)} paid`,
                      ),
                    ].join(" · ")}
                  </p>
                </div>
                {action && (
                  <div className="actions">
                    <Button
                      variant="secondary"
                      disabled={decide.isPending}
                      onClick={() =>
                        decide.mutate({ id: affiliate.id, decision: action[0] })
                      }
                      aria-label={`${action[1]} ${affiliate.name}`}
                    >
                      {action[1]}
                    </Button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </Panel>
  );
}

function Commissions() {
  const [status, setStatus] = useState<CommissionStatus | "">("");
  const commissions = useQuery(commissionsOptions(status || undefined));
  return (
    <Panel title="Commissions">
      <label>
        Show
        <select
          value={status}
          onChange={(event) =>
            setStatus(event.target.value as CommissionStatus | "")
          }
        >
          <option value="">All</option>
          {commissionStatuses.map((item) => (
            <option key={item} value={item}>
              {commissionLabels[item]}
            </option>
          ))}
        </select>
      </label>
      {commissions.isPending ? (
        <Loading />
      ) : commissions.error ? (
        <QueryError
          error={commissions.error}
          retry={() => void commissions.refetch()}
        />
      ) : commissions.data.length === 0 ? (
        <p>No commissions.</p>
      ) : (
        <div>
          {commissions.data.map((commission) => (
            <CommissionRow
              key={commission.id}
              commission={commission}
              affiliateName={commission.affiliate.name}
            />
          ))}
        </div>
      )}
    </Panel>
  );
}

function Statement({ month }: { month: string }) {
  const navigate = useNavigate();
  const statement = useQuery(statementOptions(month));
  return (
    <div className="card-grid">
      <section className="wide">
        <Panel title={`Statement for ${month}`}>
          <div className="actions">
            <label>
              Month
              <input
                type="month"
                value={month}
                max={currentMonth()}
                onChange={(event) => {
                  if (event.target.value)
                    void navigate({
                      to: "/admin/affiliates",
                      search: { tab: "statement", month: event.target.value },
                    });
                }}
              />
            </label>
            <a
              className="button secondary"
              href={`${statementPath(month)}/export`}
              download
            >
              Download CSV
            </a>
          </div>
          <p className="helper">
            Owed is commission approved by the end of the month and not yet
            paid, including earlier months' balances. Pay it by bank transfer,
            PayPal or Wise, then record the payout here.
          </p>
          {statement.isPending ? (
            <Loading />
          ) : statement.error ? (
            <QueryError
              error={statement.error}
              retry={() => void statement.refetch()}
            />
          ) : statement.data.rows.length === 0 ? (
            <p>Nothing earned, owed or paid by the end of {month}.</p>
          ) : (
            <>
              <p>
                {statement.data.totals
                  .map(
                    (total) =>
                      `${formatMoney(total.owed, total.currency)} owed, ${formatMoney(total.paid, total.currency)} paid, ${formatMoney(total.pending, total.currency)} pending`,
                  )
                  .join(" · ")}
              </p>
              <div>
                {statement.data.rows.map((row) => (
                  <StatementLine
                    key={`${row.affiliate.id}:${row.currency}`}
                    row={row}
                    month={month}
                  />
                ))}
              </div>
            </>
          )}
        </Panel>
      </section>
      {statement.data && (
        <Panel title="Terms">
          <ul className="plan-features">
            {termsLines(statement.data.terms).map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </Panel>
      )}
    </div>
  );
}

function StatementLine({ row, month }: { row: StatementRow; month: string }) {
  const client = useQueryClient();
  const [method, setMethod] = useState<PayoutMethod>(
    row.affiliate.payoutMethod,
  );
  const [reference, setReference] = useState("");
  const details = useMutation({
    mutationFn: () =>
      api(
        `${adminPath}/${encodeURIComponent(row.affiliate.id)}/payout-details`,
        payoutDetailsSchema,
      ),
  });
  const record = useMutation({
    mutationFn: () =>
      post(`${adminPath}/payouts`, payoutSchema, {
        affiliateId: row.affiliate.id,
        month,
        currency: row.currency,
        amount: row.owed,
        method,
        ...(reference.trim() ? { reference: reference.trim() } : {}),
      }),
    onSuccess: () => client.invalidateQueries({ queryKey: adminKey }),
  });
  const owed = formatMoney(row.owed, row.currency);
  return (
    <div className="row statement-row">
      <div>
        <b>{row.affiliate.name}</b>
        {isSampleData(row.affiliate.id) && <SampleDataBadge className="ml-2" />}
        <p>
          {[
            row.affiliate.email,
            payoutMethodLabels[row.affiliate.payoutMethod],
            `${owed} owed`,
            `${formatMoney(row.paid, row.currency)} paid`,
            `${formatMoney(row.pending, row.currency)} pending`,
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
        {row.owed > 0 && !row.payable && (
          <p>
            Below the {formatMoney(row.minimum, row.currency)} minimum, so it
            usually carries over to a later month.
          </p>
        )}
        {details.data && (
          <p className="payout-details">
            {payoutMethodLabels[details.data.payoutMethod]}:{" "}
            {details.data.payoutDetails}
          </p>
        )}
        <Feedback
          error={details.error?.message ?? record.error?.message}
          notice={
            record.data
              ? `Recorded ${formatMoney(record.data.amount, record.data.currency)} paid.`
              : null
          }
        />
      </div>
      {row.owed > 0 && (
        <form
          className="actions payout-form"
          onSubmit={(event) => {
            event.preventDefault();
            record.mutate();
          }}
        >
          <Button
            variant="secondary"
            disabled={details.isPending}
            onClick={() => details.mutate()}
          >
            Show payout details
          </Button>
          <label>
            Paid by
            <select
              value={method}
              onChange={(event) =>
                setMethod(event.target.value as PayoutMethod)
              }
            >
              {payoutMethods.map((item) => (
                <option key={item} value={item}>
                  {payoutMethodLabels[item]}
                </option>
              ))}
            </select>
          </label>
          <label>
            Reference (optional)
            <input
              value={reference}
              maxLength={200}
              onChange={(event) => setReference(event.target.value)}
            />
          </label>
          <Button type="submit" disabled={record.isPending}>
            Record {owed} paid
          </Button>
        </form>
      )}
    </div>
  );
}

function Payouts() {
  const payouts = useQuery(payoutsOptions);
  if (payouts.isPending) return <Loading />;
  if (payouts.error)
    return (
      <QueryError error={payouts.error} retry={() => void payouts.refetch()} />
    );
  return (
    <Panel title="Payouts">
      {payouts.data.length === 0 ? (
        <p>No payouts recorded yet.</p>
      ) : (
        <div>
          {payouts.data.map((payout) => (
            <div className="row" key={payout.id}>
              <div>
                <b>{formatMoney(payout.amount, payout.currency)}</b>
                <p>
                  {[
                    payout.affiliate.name,
                    `for ${payout.month}`,
                    payoutMethodLabels[payout.method],
                    payout.reference,
                    `recorded ${formatDate(payout.paidAt)}${payout.recordedBy ? ` by ${payout.recordedBy.name}` : ""}`,
                    `${payout.commissionIds.length} commissions`,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              </div>
            </div>
          ))}
        </div>
      )}
    </Panel>
  );
}
