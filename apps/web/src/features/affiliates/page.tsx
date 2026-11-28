import {
  type AffiliateApplication,
  type AffiliateDashboard,
  type AffiliateOverview,
  affiliateApplicationSchema,
  affiliateOverviewSchema,
  type Commission,
  type CreateLink,
  linkListSchema,
  type NotificationSettings,
  notificationSettingsSchema,
  type PayoutMethod,
  type PublicProgram,
  payoutMethods,
  payoutSettingsSchema,
} from "@repo/contracts";
import { Button, Feedback, Panel } from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { type FormEvent, useState } from "react";
import { Loading, QueryError } from "../../components/query-state";
import { analytics } from "../../lib/analytics";
import { post, removeReturning } from "../../lib/api";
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
import { CopyButton, type LinkHandlers } from "./links";
import {
  dashboardOptions,
  overviewOptions,
  ownLinksPath,
  programOptions,
} from "./queries";
import { affiliateJoinSearch } from "./search";

// Approved and paused affiliates have numbers worth a dashboard.
const hasDashboard = (overview?: AffiliateOverview) =>
  overview?.affiliate?.status === "approved" ||
  overview?.affiliate?.status === "suspended";

// Whether someone can apply now: nobody yet, or turned down before.
const canApplyNow = (overview?: AffiliateOverview) =>
  Boolean(
    overview &&
      (!overview.affiliate || overview.affiliate.status === "rejected"),
  );

export default function AffiliatePage() {
  const client = useQueryClient();
  const navigate = useNavigate();
  const join = affiliateJoinSearch.parse(useSearch({ strict: false }));
  const overview = useQuery(overviewOptions);
  const dashboard = useQuery({
    ...dashboardOptions,
    enabled: hasDashboard(overview.data),
  });
  // A join link or an invite shows that group's terms on the form.
  const joining = Boolean(join.group || join.invite);
  const program = useQuery({
    ...programOptions(join),
    enabled: joining && canApplyNow(overview.data),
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
      saved(
        data.affiliate?.status === "approved"
          ? "You're in. Your links are below."
          : "Thanks for applying. We'll look at it soon.",
      )(data);
      // The join link has done its job.
      if (joining) void navigate({ to: "/affiliates", search: {} });
    },
  });
  // Link changes answer with the links; the dashboard is fetched again so
  // its numbers and count stay in step.
  const linksChanged = (message: string) => () => {
    void client.invalidateQueries({ queryKey: dashboardOptions.queryKey });
    setNotice(message);
  };
  const createLink = useMutation({
    mutationFn: (input: CreateLink) =>
      post(ownLinksPath, linkListSchema, input),
    onSuccess: linksChanged("Link made."),
  });
  const updateLink = useMutation({
    mutationFn: ({ id, destination }: { id: string; destination: string }) =>
      post(
        `${ownLinksPath}/${encodeURIComponent(id)}`,
        linkListSchema,
        { destination },
        "PATCH",
      ),
    onSuccess: linksChanged("Link saved."),
  });
  const deleteLink = useMutation({
    mutationFn: (id: string) =>
      removeReturning(
        `${ownLinksPath}/${encodeURIComponent(id)}`,
        linkListSchema,
      ),
    onSuccess: linksChanged("Link deleted."),
  });
  const linkMutations = [createLink, updateLink, deleteLink];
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
          linkMutations.find((item) => item.error)?.error?.message ??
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
          program={!joining ? undefined : program.error ? null : program.data}
          join={join}
          busy={
            apply.isPending ||
            savePayout.isPending ||
            saveNotifications.isPending ||
            linkMutations.some((item) => item.isPending)
          }
          links={{
            onCreate: (input) => {
              setNotice("");
              createLink.mutate(input);
            },
            onUpdate: (id, destination) => {
              setNotice("");
              updateLink.mutate({ id, destination });
            },
            onDelete: (id) => {
              setNotice("");
              deleteLink.mutate(id);
            },
          }}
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
  links?: LinkHandlers;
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
  program,
  join = {},
  links,
  onApply,
  onSavePayout,
  onNotifications = () => {},
}: {
  overview: AffiliateOverview;
  dashboard?: AffiliateDashboard;
  dashboardPending?: boolean;
  // The group or invite from the join link, once looked up; null when the
  // link points at nothing.
  program?: PublicProgram | null;
  join?: { group?: string; invite?: string };
  links?: LinkHandlers;
} & Handlers) {
  const { affiliate, stats, commissions } = overview;
  const canApply = canApplyNow(overview);
  // Before applying through a join link, that group's terms are the ones
  // that will apply.
  const terms = canApply && program ? program.terms : overview.terms;
  // Only a link that still works is sent with the application; otherwise
  // they apply to the program as anyone would.
  const via =
    program?.invite?.status === "pending" && join.invite
      ? { invite: join.invite }
      : program?.group && !program.invite && join.group
        ? { group: join.group }
        : {};
  const growth = dashboard && hasDashboard(overview) ? dashboard : undefined;
  // While the dashboard loads, a placeholder keeps the old panels from
  // flashing up first.
  const waiting = dashboardPending && hasDashboard(overview) && !growth;
  return (
    <div className="card-grid">
      {affiliate && (
        <Panel title="Your status">
          <p className="plan-name">{statusLabels[affiliate.status]}</p>
          {affiliate.status !== "rejected" && (
            <p className="helper">Group: {affiliate.group.name}</p>
          )}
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
          shortLink={
            affiliate.status === "approved" ? affiliate.shortLink : null
          }
          code={affiliate.code}
          busy={busy}
          links={affiliate.status === "approved" ? links : undefined}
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
        affiliate.link && (
          <LinkPanel link={affiliate.shortLink ?? affiliate.link} />
        )}
      {canApply && (
        <ApplyPanel
          busy={busy}
          onApply={(input) => onApply({ ...input, ...via })}
          initial={affiliate ?? undefined}
          program={program}
          joining={Boolean(join.group || join.invite)}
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
        <CopyButton text={link} />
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

// What the join link or invite says before the form, or why there is no
// form: a used or expired invite, or an invite-only group without one.
function joinNotice(
  program: PublicProgram | null | undefined,
  joining: boolean,
) {
  if (!joining || program === undefined)
    return { blocked: false, lines: [] as string[] };
  if (program === null)
    return {
      blocked: false,
      lines: [
        "That link doesn't work any more. You can still apply to the program.",
      ],
    };
  const { invite } = program;
  const group = program.group ?? {
    name: "the program",
    description: "",
    applications: "review" as const,
  };
  if (invite && invite.status !== "pending")
    return {
      blocked: false,
      lines: [
        invite.status === "accepted"
          ? "That invite was already used. You can still apply to the program."
          : invite.status === "expired"
            ? "That invite has expired. Ask for a new one, or apply to the program."
            : "That invite was withdrawn. You can still apply to the program.",
      ],
    };
  if (invite)
    return {
      blocked: false,
      lines: [
        `You're invited to join ${group.name}. Sign in with the address the invite was sent to, and you're in as soon as you apply.`,
        group.description,
      ].filter(Boolean),
    };
  if (group.applications === "invite")
    return {
      blocked: true,
      lines: [
        `${group.name} is invite only. Ask the team for an invite.`,
        group.description,
      ].filter(Boolean),
    };
  return {
    blocked: false,
    lines: [
      group.applications === "auto"
        ? `You're joining ${group.name}. You're approved as soon as you apply.`
        : `You're applying to ${group.name}.`,
      group.description,
    ].filter(Boolean),
  };
}

function ApplyPanel({
  busy,
  onApply,
  initial,
  program,
  joining = false,
}: {
  busy: boolean;
  onApply: Handlers["onApply"];
  initial?: {
    website: string | null;
    pitch: string;
    payoutMethod: PayoutMethod;
    payoutDetails: string;
  };
  program?: PublicProgram | null;
  joining?: boolean;
}) {
  const [error, setError] = useState("");
  const notice = joinNotice(program, joining);
  if (joining && program === undefined) return <Loading />;
  return (
    <Panel title={program?.group ? `Join ${program.group.name}` : "Apply"}>
      {notice.lines.map((line) => (
        <p key={line}>{line}</p>
      ))}
      {!notice.blocked && (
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
      )}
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
