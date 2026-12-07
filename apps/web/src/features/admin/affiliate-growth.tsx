/*
 * Admin → Affiliates growth views: the program overview (30-day trends, top
 * affiliates, what's waiting) and one affiliate in full (their rate, its
 * history, flags and campaign tags). Flags are dismissed or reversed here.
 */
import {
  type AdminAffiliateDetail,
  type AffiliateFlag,
  type AffiliateGroup,
  adminAffiliateDetailSchema,
  affiliateFlagSchema,
  type CommissionRate,
  capCurrency,
  commissionRateSchema,
  type FlagAction,
  type FlagKind,
  type GroupRef,
  type ProgramOverview,
} from "@repo/contracts";
import { Button, Feedback, Panel } from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { type FormEvent, useState } from "react";
import { Loading, QueryError } from "../../components/query-state";
import { post } from "../../lib/api";
import {
  capFact,
  capsCopy,
  formatDate,
  formatMoney,
  monthCopy,
  rateCopy,
  statusLabels,
} from "../affiliates/copy";
import { CouponsPanel } from "../affiliates/coupons";
import { TagTable, TrendTiles } from "../affiliates/dashboard";
import {
  type LinkHandlers,
  LinksPanel,
  useLinkMutations,
} from "../affiliates/links";
import {
  adminKey,
  adminPath,
  affiliateCouponsPath,
  affiliateDetailOptions,
  affiliateLinksPath,
  groupsOptions,
  programOverviewOptions,
  refreshAdminExcept,
} from "../affiliates/queries";
import { GroupSelect } from "./group-select";

export const flagKindLabels: Record<FlagKind, string> = {
  email_match: "Matching email",
  same_ip: "Same IP address",
  refund_rate: "High refund rate",
};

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
    flag.order && `a course sale, order #${flag.order.number}`,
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
          {(flag.organizationId || flag.order) && (
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => {
                if (
                  window.confirm(
                    flag.organizationId
                      ? "Reverse this referral? Its unpaid commissions are reversed and its later payments earn nothing."
                      : "Reverse this course sale? The buyer's unpaid course commissions for this affiliate are reversed and their later purchases earn nothing.",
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
        {rateSourceCopy[rate.source]}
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
              Drop their own rate
            </Button>
          )}
        </div>
      </form>
      <p className="helper">
        A new rate applies to commission earned from now on. Commission already
        earned keeps its rate. Without their own rate they earn their group's,
        or the program's terms if the group has none.
      </p>
    </Panel>
  );
}

const rateSourceCopy = {
  affiliate: " (their own)",
  group: " (their group's)",
  program: " (the program's terms)",
} as const;

// Which group an affiliate is in, and moving them to another. Moving
// changes the rate for commission earned from then on.
export function GroupPanel({
  group,
  groups,
  busy,
  onMove,
}: {
  group: GroupRef;
  groups: AffiliateGroup[];
  busy: boolean;
  onMove: (groupId: string) => void;
}) {
  const [chosen, setChosen] = useState(group.id);
  return (
    <Panel title="Group">
      <p>
        <Link
          to="/admin/affiliates"
          search={{ tab: "groups", group: group.id }}
        >
          <b>{group.name}</b>
        </Link>
      </p>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (chosen !== group.id) onMove(chosen);
        }}
      >
        <GroupSelect
          label="Move to"
          groups={groups}
          value={chosen}
          onChange={setChosen}
          disabled={groups.length === 0}
        />
        <Button
          type="submit"
          variant="secondary"
          disabled={busy || chosen === group.id}
        >
          Move
        </Button>
      </form>
      <p className="helper">
        The new group's rate applies to commission earned from now on, unless
        they have their own rate.
      </p>
    </Panel>
  );
}

// Their group's caps (PRD 138): the room left this month and on each
// referred customer, and the commissions a cap cut, with why.
export function CapsPanel({ detail }: { detail: AdminAffiliateDetail }) {
  const { caps, capRoom, capped = [] } = detail;
  if (!caps && capped.length === 0) return null;
  const money = (amount: number) =>
    formatMoney(amount, capRoom?.currency ?? caps?.currency ?? capCurrency);
  return (
    <Panel title="Caps">
      <p>
        {caps
          ? `${detail.affiliate.group.name}: ${capsCopy(caps)}.`
          : "Their group has no caps now."}
      </p>
      {capRoom?.perMonth && (
        <p>
          {monthCopy(capRoom.month)}: {money(capRoom.perMonth.earned)} earned of{" "}
          {money(capRoom.perMonth.limit)}, {money(capRoom.perMonth.left)} left.
        </p>
      )}
      {caps?.perCustomer != null &&
        (capRoom?.customers.length ? (
          <div>
            {capRoom.customers.map((room) => (
              <div className="row" key={room.customer.id}>
                <div>
                  <b>{room.customer.name}</b>
                  <p>
                    {money(room.earned)} earned of {money(room.limit)} ·{" "}
                    {money(room.left)} left
                  </p>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p>No referred customer has earned them anything yet.</p>
        ))}
      {capped.length > 0 && (
        <>
          <h3>Capped commissions</h3>
          <div>
            {capped.map((commission) => (
              <div className="row" key={commission.id}>
                <div>
                  <b>{formatMoney(commission.amount, commission.currency)}</b>
                  <p>
                    {[
                      formatDate(commission.earnedAt),
                      commission.cap &&
                        capFact(commission.cap, commission.currency),
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </>
      )}
      <p className="helper">
        Room this month counts commission earned since the 1st (UTC). A refund
        frees room for later payments; capped commissions stay as they were.
      </p>
    </Panel>
  );
}

export function AffiliateDetailView({
  detail,
  busy = false,
  onSaveRate,
  groups,
  onMove,
  links,
}: {
  detail: AdminAffiliateDetail;
  busy?: boolean;
  onSaveRate: (rate: CommissionRate | null) => void;
  // The groups to move them to.
  groups: AffiliateGroup[];
  onMove: (groupId: string) => void;
  links: LinkHandlers;
}) {
  const { affiliate } = detail;
  const origin = affiliate.link ? new URL(affiliate.link).origin : "";
  return (
    <div className="card-grid">
      <section className="wide">
        <Panel title={affiliate.name}>
          <p>
            {[
              affiliate.email,
              statusLabels[affiliate.status],
              affiliate.code && `code ${affiliate.code}`,
              affiliate.group.name,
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
      <GroupPanel
        key={affiliate.group.id}
        group={affiliate.group}
        groups={groups}
        busy={busy}
        onMove={onMove}
      />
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
      <CapsPanel detail={detail} />
      <section className="wide">
        <Panel title="Flags">
          <Flags flags={detail.flags} showAffiliate={false} />
        </Panel>
      </section>
      {affiliate.status === "approved" && (
        <LinksPanel
          links={detail.links}
          maxLinks={null}
          pages={[]}
          origin={origin}
          busy={busy}
          {...links}
        />
      )}
      <CouponsPanel
        basePath={affiliateCouponsPath(affiliate.id)}
        code={affiliate.code}
        admin
        frozen={affiliate.status !== "approved"}
      />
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
  const groups = useQuery(groupsOptions);
  const [notice, setNotice] = useState("");
  const path = `${adminPath}/${encodeURIComponent(affiliateId)}`;
  const detailKey = affiliateDetailOptions(affiliateId).queryKey;
  const saved = (message: string) => (data: AdminAffiliateDetail) => {
    client.setQueryData(detailKey, data);
    void refreshAdminExcept(client, detailKey);
    setNotice(message);
  };
  const saveRate = useMutation({
    mutationFn: (rate: CommissionRate | null) =>
      post(`${path}/rate`, adminAffiliateDetailSchema, { rate }, "PUT"),
    onSuccess: saved("Rate saved."),
  });
  const move = useMutation({
    mutationFn: (groupId: string) =>
      post(`${path}/group`, adminAffiliateDetailSchema, { groupId }, "PUT"),
    onSuccess: saved("Moved to the new group."),
  });
  const links = useLinkMutations(affiliateLinksPath(affiliateId), {
    onStart: () => setNotice(""),
    onDone: (list, message) => {
      client.setQueryData(detailKey, (old) =>
        old ? { ...old, links: list.links } : old,
      );
      setNotice(message);
    },
  });
  const mutations = [saveRate, move, ...links.mutations];
  if (detail.isPending) return <Loading />;
  if (detail.error)
    return (
      <QueryError error={detail.error} retry={() => void detail.refetch()} />
    );
  return (
    <>
      <Feedback
        error={mutations.find((item) => item.error)?.error?.message}
        notice={notice}
      />
      <AffiliateDetailView
        detail={detail.data}
        busy={mutations.some((item) => item.isPending)}
        onSaveRate={(rate) => {
          setNotice("");
          saveRate.mutate(rate);
        }}
        groups={groups.data ?? []}
        onMove={(groupId) => {
          setNotice("");
          move.mutate(groupId);
        }}
        links={links.handlers}
      />
    </>
  );
}
