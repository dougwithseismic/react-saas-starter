/*
 * Admin → Affiliates → Groups and Invites. A group is a plan for affiliates:
 * its own rate, cookie length, how people join, where its links land and
 * how many short links each member may make. Every view is a URL
 * (?tab=groups&group=<id>), so a group can be linked to directly.
 */
import {
  type AffiliateGroup,
  affiliateInviteSchema,
  type CapsInput,
  type CommissionCaps,
  type CreateGroup,
  capCurrency,
  createGroupSchema,
  createInviteSchema,
  describeDiscount,
  type GroupApplicationMode,
  type GroupDetail,
  groupApplicationModes,
  groupDetailSchema,
  inviteDays,
  moneyInput,
  moneyProblem,
  parseMoney,
  type UpdateGroup,
  updateGroupSchema,
} from "@repo/contracts";
import {
  Button,
  ConfirmAction,
  Feedback,
  Panel,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { type FormEvent, useId, useState } from "react";
import { Loading, QueryError } from "../../components/query-state";
import { post, remove } from "../../lib/api";
import {
  applicationModeLabels,
  capsCopy,
  formatDate,
  inviteStatusLabels,
  plural,
  rateCopy,
  statusLabels,
} from "../affiliates/copy";
import { CopyButton } from "../affiliates/links";
import {
  adminPath,
  groupDetailOptions,
  groupPath,
  groupsOptions,
  invitesOptions,
  refreshAdminExcept,
} from "../affiliates/queries";
import { LoadedGroupSelect } from "./group-select";

function groupSummary(group: AffiliateGroup) {
  const { effective } = group;
  const caps = capsCopy(group.caps);
  return [
    `${rateCopy(effective)}${group.rate ? "" : " (program terms)"}`,
    ...(caps ? [caps] : []),
    `${plural(effective.cookieDays, "day")} cookie${group.cookieDays === null ? " (program terms)" : ""}`,
    applicationModeLabels[group.applications],
    `lands on ${group.landingPath}`,
    `${plural(group.maxLinks, "short link")} each`,
    group.couponDiscount
      ? `codes give ${describeDiscount(group.couponDiscount)}`
      : "no coupon codes",
  ].join(" · ");
}

/**
 * The caps as typed (PRD 138), in the program's currency: blank is no cap.
 * Left out of the request when there were none and none are typed, so a
 * group without caps saves as it always did; both blank on a group that had
 * caps sends null, which removes them. A typed amount that isn't one, or is
 * 0, comes back as the problem to show.
 */
export function capsFromForm(
  perCustomerText: string,
  perMonthText: string,
  current: CommissionCaps | null | undefined,
): { caps?: CapsInput | null } | { problem: string } {
  // The amount in minor units, null for blank, or what's wrong with it.
  const read = (text: string, label: string): number | null | string => {
    const amount = parseMoney(text, capCurrency);
    if (amount === undefined)
      return `${label}: ${moneyProblem(text, capCurrency)}`;
    if (amount === 0) return `${label}: leave it blank for no cap, or above 0`;
    return amount;
  };
  const perCustomer = read(perCustomerText, "Cap per referred customer");
  if (typeof perCustomer === "string") return { problem: perCustomer };
  const perMonth = read(perMonthText, "Cap per month");
  if (typeof perMonth === "string") return { problem: perMonth };
  if (perCustomer === null && perMonth === null)
    return current ? { caps: null } : {};
  return { caps: { perCustomer, perMonth } };
}

// The caps a rate history row set, or "No caps" when it took away the ones
// before it; null when it had none and none came before.
export function historyCaps(
  caps: CommissionCaps | null | undefined,
  before: CommissionCaps | null | undefined,
) {
  const text = capsCopy(caps);
  if (text) return `${text[0]?.toUpperCase()}${text.slice(1)}`;
  return capsCopy(before) ? "No caps" : null;
}

// The settings form, for a new group and for editing one. Unticking "own
// rate" or "own cookie" puts the group back on the program's terms.
export function GroupForm({
  group,
  busy,
  submitLabel,
  onSubmit,
}: {
  group?: AffiliateGroup;
  busy: boolean;
  submitLabel: string;
  onSubmit: (input: CreateGroup | UpdateGroup) => void;
}) {
  const applicationsId = useId();
  const [ownRate, setOwnRate] = useState(Boolean(group?.rate));
  const [ownCookie, setOwnCookie] = useState(group?.cookieDays != null);
  const [codes, setCodes] = useState(Boolean(group?.couponDiscount));
  const [applications, setApplications] = useState<GroupApplicationMode>(
    group?.applications ?? "review",
  );
  const [error, setError] = useState("");
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (key: string) => String(form.get(key) ?? "");
    const months = text("commissionMonths").trim();
    const couponMonths = text("couponMonths").trim();
    const caps = capsFromForm(
      text("capPerCustomer"),
      text("capPerMonth"),
      group?.caps,
    );
    if ("problem" in caps) {
      setError(caps.problem);
      return;
    }
    const input = {
      name: text("name"),
      ...(group ? {} : { slug: text("slug") }),
      description: text("description"),
      rate: ownRate
        ? {
            commissionPercent: Number(text("commissionPercent")),
            commissionMonths: months === "" ? null : Number(months),
          }
        : null,
      cookieDays: ownCookie ? Number(text("cookieDays")) : null,
      applications,
      landingPath: text("landingPath"),
      maxLinks: Number(text("maxLinks")),
      couponDiscount: codes
        ? {
            percentOff: Number(text("couponPercent")),
            months: couponMonths === "" ? null : Number(couponMonths),
          }
        : null,
      ...caps,
    };
    const parsed = (group ? updateGroupSchema : createGroupSchema).safeParse(
      input,
    );
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      setError(
        issue
          ? `${issue.path.join(" ") || "Form"}: ${issue.message}`
          : "Check the form",
      );
      return;
    }
    setError("");
    onSubmit(parsed.data);
  };
  return (
    <form noValidate onSubmit={submit}>
      <div className="grid grid-cols-2 gap-3 max-sm:grid-cols-1">
        <label>
          Name
          <input
            name="name"
            defaultValue={group?.name}
            maxLength={80}
            required
          />
        </label>
        {group ? (
          <label>
            Join link
            <input value={group.joinLink} readOnly />
          </label>
        ) : (
          <label>
            Slug (in the join link)
            <input name="slug" maxLength={40} placeholder="creators" required />
          </label>
        )}
      </div>
      <label>
        Description (shown to people applying)
        <textarea
          name="description"
          defaultValue={group?.description}
          rows={2}
          maxLength={500}
        />
      </label>
      <fieldset className="grid gap-2">
        <legend>Commission</legend>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            className="size-4 flex-none"
            checked={ownRate}
            onChange={(event) => setOwnRate(event.target.checked)}
          />
          Its own rate (otherwise the program's terms)
        </label>
        {ownRate && (
          <div className="grid grid-cols-2 gap-3 max-sm:grid-cols-1">
            <label>
              Percent of each payment
              <input
                name="commissionPercent"
                type="number"
                min={0.01}
                max={100}
                step={0.01}
                defaultValue={group?.effective.commissionPercent}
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
                defaultValue={group?.effective.commissionMonths ?? ""}
              />
            </label>
          </div>
        )}
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            className="size-4 flex-none"
            checked={ownCookie}
            onChange={(event) => setOwnCookie(event.target.checked)}
          />
          Its own cookie length
        </label>
        {ownCookie && (
          <label>
            Days a visit counts
            <input
              name="cookieDays"
              type="number"
              min={1}
              max={3650}
              step={1}
              defaultValue={group?.effective.cookieDays}
              required
            />
          </label>
        )}
      </fieldset>
      <fieldset className="grid gap-2">
        <legend>Commission caps</legend>
        <div className="grid grid-cols-2 gap-3 max-sm:grid-cols-1">
          <label>
            Cap per referred customer, {capCurrency.toUpperCase()} (blank for
            none)
            <input
              name="capPerCustomer"
              inputMode="decimal"
              autoComplete="off"
              placeholder="No cap"
              defaultValue={moneyInput(
                group?.caps?.perCustomer ?? null,
                capCurrency,
              )}
            />
          </label>
          <label>
            Cap per month, {capCurrency.toUpperCase()} (blank for none)
            <input
              name="capPerMonth"
              inputMode="decimal"
              autoComplete="off"
              placeholder="No cap"
              defaultValue={moneyInput(
                group?.caps?.perMonth ?? null,
                capCurrency,
              )}
            />
          </label>
        </div>
        <p className="helper">
          The most one member earns from one customer they refer, all time, and
          in one calendar month (UTC). A commission past either is cut to what's
          left, down to nothing; the affiliate sees why. Only commission in{" "}
          {capCurrency.toUpperCase()} counts and is capped.
        </p>
      </fieldset>
      <fieldset className="grid gap-2">
        <legend>Coupon codes</legend>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            className="size-4 flex-none"
            checked={codes}
            onChange={(event) => setCodes(event.target.checked)}
          />
          Members can make coupon codes for podcasts and video
        </label>
        {codes && (
          <div className="grid grid-cols-2 gap-3 max-sm:grid-cols-1">
            <label>
              Percent off for the customer
              <input
                name="couponPercent"
                type="number"
                min={1}
                max={100}
                step={1}
                defaultValue={group?.couponDiscount?.percentOff ?? 10}
                required
              />
            </label>
            <label>
              Months it lasts (blank for every payment)
              <input
                name="couponMonths"
                type="number"
                min={1}
                max={36}
                step={1}
                defaultValue={group?.couponDiscount?.months ?? ""}
              />
            </label>
          </div>
        )}
      </fieldset>
      <div className="grid grid-cols-3 gap-3 max-md:grid-cols-1">
        <div className="grid gap-1">
          <label htmlFor={applicationsId}>How people join</label>
          <Select
            name="applications"
            value={applications}
            onValueChange={(value) =>
              setApplications(value as GroupApplicationMode)
            }
          >
            <SelectTrigger id={applicationsId} className="w-full min-w-0">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {groupApplicationModes.map((mode) => (
                <SelectItem key={mode} value={mode}>
                  {applicationModeLabels[mode]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <label>
          Main link lands on
          <input
            name="landingPath"
            defaultValue={group?.landingPath ?? "/"}
            maxLength={500}
            required
          />
        </label>
        <label>
          Short links each member may make
          <input
            name="maxLinks"
            type="number"
            min={0}
            max={100}
            step={1}
            defaultValue={group?.maxLinks ?? 10}
            required
          />
        </label>
      </div>
      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
      <Button type="submit" disabled={busy}>
        {submitLabel}
      </Button>
      <p className="helper">
        A new rate or cap applies to commission earned from now on. Commission
        already earned keeps its amount. An affiliate's own rate beats the
        group's, but the group's caps still apply. A new discount applies to
        codes made from now on; existing codes keep theirs.
      </p>
    </form>
  );
}

function GroupList() {
  const client = useQueryClient();
  const navigate = useNavigate();
  const groups = useQuery(groupsOptions);
  const create = useMutation({
    mutationFn: (input: CreateGroup) =>
      post(`${adminPath}/groups`, groupDetailSchema, input),
    onSuccess: (data) => {
      const key = groupDetailOptions(data.group.id).queryKey;
      client.setQueryData(key, data);
      void refreshAdminExcept(client, key);
      void navigate({
        to: "/admin/affiliates",
        search: { tab: "groups", group: data.group.id },
      });
    },
  });
  if (groups.isPending) return <Loading />;
  if (groups.error)
    return (
      <QueryError error={groups.error} retry={() => void groups.refetch()} />
    );
  return (
    <div className="card-grid">
      <section className="wide">
        <Panel title="Groups">
          <p className="helper">
            Each affiliate is in one group. People who join without a group link
            or an invite go to the default group.
          </p>
          <div>
            {groups.data.map((group) => (
              <div className="row" key={group.id}>
                <div>
                  <Link
                    to="/admin/affiliates"
                    search={{ tab: "groups", group: group.id }}
                  >
                    <b>{group.name}</b>
                  </Link>
                  {group.isDefault && " · default"}
                  {group.archivedAt && " · archived"}
                  <p>{groupSummary(group)}</p>
                  <p>
                    <Link
                      to="/admin/affiliates"
                      search={{ tab: "affiliates", group: group.id }}
                    >
                      {plural(group.members, "member")}
                    </Link>
                  </p>
                </div>
                {!group.archivedAt && (
                  <div className="actions">
                    <CopyButton text={group.joinLink} label="Copy join link" />
                  </div>
                )}
              </div>
            ))}
          </div>
        </Panel>
      </section>
      <section className="wide">
        <Panel title="New group">
          <Feedback error={create.error?.message} />
          <GroupForm
            busy={create.isPending}
            submitLabel="Make group"
            onSubmit={(input) => create.mutate(input as CreateGroup)}
          />
        </Panel>
      </section>
    </div>
  );
}

function GroupView({ groupId }: { groupId: string }) {
  const client = useQueryClient();
  const detail = useQuery(groupDetailOptions(groupId));
  const [notice, setNotice] = useState("");
  const done = (message: string) => (data: GroupDetail) => {
    const key = groupDetailOptions(groupId).queryKey;
    client.setQueryData(key, data);
    void refreshAdminExcept(client, key);
    setNotice(message);
  };
  const save = useMutation({
    mutationFn: (input: UpdateGroup) =>
      post(groupPath(groupId), groupDetailSchema, input, "PATCH"),
    onSuccess: done("Group saved."),
  });
  const makeDefault = useMutation({
    mutationFn: () => post(`${groupPath(groupId)}/default`, groupDetailSchema),
    onSuccess: done("This is now the default group."),
  });
  const archive = useMutation({
    mutationFn: (archived: boolean) =>
      post(`${groupPath(groupId)}/archive`, groupDetailSchema, { archived }),
    onSuccess: (data, archived) =>
      done(archived ? "Group archived." : "Group restored.")(data),
  });
  if (detail.isPending) return <Loading />;
  if (detail.error)
    return (
      <QueryError error={detail.error} retry={() => void detail.refetch()} />
    );
  const { group, rateHistory, members } = detail.data;
  const busy = save.isPending || makeDefault.isPending || archive.isPending;
  return (
    <div className="card-grid">
      <section className="wide">
        <Feedback
          error={
            save.error?.message ??
            makeDefault.error?.message ??
            archive.error?.message
          }
          notice={notice}
        />
        <Panel title={group.name}>
          <p>{groupSummary(group)}</p>
          <p>
            {[
              group.isDefault && "The default group",
              group.archivedAt && `Archived ${formatDate(group.archivedAt)}`,
              plural(group.members, "member"),
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
          <div className="actions">
            {!group.archivedAt && (
              <CopyButton text={group.joinLink} label="Copy join link" />
            )}
            {!group.isDefault && !group.archivedAt && (
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() => makeDefault.mutate()}
              >
                Make default
              </Button>
            )}
            {!group.isDefault &&
              (group.archivedAt ? (
                <Button
                  variant="secondary"
                  disabled={busy}
                  onClick={() => archive.mutate(false)}
                >
                  Restore
                </Button>
              ) : (
                <ConfirmAction
                  title={`Archive ${group.name}?`}
                  description="Its join link stops working and it can't take new members. Move its members to another group first."
                  confirmLabel="Archive group"
                  disabled={busy}
                  onConfirm={() => archive.mutate(true)}
                >
                  Archive
                </ConfirmAction>
              ))}
          </div>
          <p>
            <Link to="/admin/affiliates" search={{ tab: "groups" }}>
              Back to all groups
            </Link>
          </p>
        </Panel>
      </section>
      <section className="wide">
        <Panel title="Settings">
          <GroupForm
            key={`${group.id}:${JSON.stringify(group)}`}
            group={group}
            busy={busy}
            submitLabel="Save group"
            onSubmit={(input) => {
              setNotice("");
              save.mutate(input as UpdateGroup);
            }}
          />
        </Panel>
      </section>
      <Panel title="Members">
        {members.length === 0 ? (
          <p>Nobody yet. Share the join link or send invites.</p>
        ) : (
          <div>
            {members.map((member) => (
              <div className="row" key={member.id}>
                <div>
                  <Link
                    to="/admin/affiliates"
                    search={{ tab: "affiliates", selected: member.id }}
                  >
                    <b>{member.name}</b>
                  </Link>
                  <p>
                    {[
                      statusLabels[member.status],
                      member.customRate &&
                        `own rate ${member.commissionPercent}%`,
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
      <Panel title="Rate history">
        {rateHistory.length === 0 ? (
          <p>Always on the program's terms.</p>
        ) : (
          <div>
            {rateHistory.map((change, index) => {
              const before = rateHistory[index + 1];
              const caps = historyCaps(change.caps, before?.caps);
              return (
                <div className="row" key={change.id}>
                  <div>
                    <b>
                      {change.rate
                        ? rateCopy(change.rate)
                        : before?.rate
                          ? "Back to the program's terms"
                          : "The program's rate"}
                    </b>
                    {caps && <p>{caps}</p>}
                    <p>
                      {formatDate(change.changedAt)}
                      {change.changedBy ? ` by ${change.changedBy.name}` : ""}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Panel>
    </div>
  );
}

export function GroupsTab({ groupId }: { groupId?: string }) {
  return groupId ? <GroupView groupId={groupId} /> : <GroupList />;
}

export function InvitesTab() {
  const client = useQueryClient();
  const invites = useQuery(invitesOptions);
  const [groupId, setGroupId] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const send = useMutation({
    mutationFn: (input: { email: string; groupId?: string }) =>
      post(`${adminPath}/invites`, affiliateInviteSchema, input),
    onSuccess: (invite) => {
      void client.invalidateQueries({ queryKey: invitesOptions.queryKey });
      setNotice(`Invite sent to ${invite.email}.`);
    },
  });
  const revoke = useMutation({
    mutationFn: (inviteId: string) =>
      remove(
        `${adminPath}/invites/${encodeURIComponent(inviteId)}`,
        affiliateInviteSchema,
      ),
    onSuccess: (invite) => {
      void client.invalidateQueries({ queryKey: invitesOptions.queryKey });
      setNotice(`Withdrew the invite to ${invite.email}.`);
    },
  });
  return (
    <div className="card-grid">
      <section className="wide">
        <Feedback
          error={send.error?.message ?? revoke.error?.message}
          notice={notice}
        />
        <Panel title="Invite an affiliate">
          <form
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              const form = event.currentTarget;
              const parsed = createInviteSchema.safeParse({
                email: new FormData(form).get("email"),
                ...(groupId ? { groupId } : {}),
              });
              if (!parsed.success) {
                setError(parsed.error.issues[0]?.message ?? "Check the form");
                return;
              }
              setError("");
              setNotice("");
              send.mutate(parsed.data, { onSuccess: () => form.reset() });
            }}
          >
            <div className="grid grid-cols-2 gap-3 max-sm:grid-cols-1">
              <label>
                Email
                <input name="email" type="email" maxLength={200} required />
              </label>
              <LoadedGroupSelect
                value={groupId}
                onChange={setGroupId}
                emptyLabel="The default group"
                hideDefault
              />
            </div>
            {error && (
              <p className="field-error" role="alert">
                {error}
              </p>
            )}
            <Button type="submit" disabled={send.isPending}>
              Send invite
            </Button>
          </form>
          <p className="helper">
            The invite works for {inviteDays} days, only for someone signed in
            with that address, and joins them to the group without review, even
            an invite-only group.
          </p>
        </Panel>
      </section>
      <section className="wide">
        <Panel title="Invites">
          {invites.isPending ? (
            <Loading />
          ) : invites.error ? (
            <QueryError
              error={invites.error}
              retry={() => void invites.refetch()}
            />
          ) : invites.data.length === 0 ? (
            <p>No invites yet.</p>
          ) : (
            <div>
              {invites.data.map((invite) => (
                <div className="row" key={invite.id}>
                  <div>
                    <b>{invite.email}</b>
                    <p>
                      {[
                        inviteStatusLabels[invite.status],
                        <Link
                          key="group"
                          to="/admin/affiliates"
                          search={{ tab: "groups", group: invite.group.id }}
                        >
                          {invite.group.name}
                        </Link>,
                        `sent ${formatDate(invite.createdAt)}${invite.invitedBy ? ` by ${invite.invitedBy.name}` : ""}`,
                        invite.status === "pending" &&
                          `expires ${formatDate(invite.expiresAt)}`,
                        invite.acceptedAt &&
                          `joined ${formatDate(invite.acceptedAt)}`,
                      ]
                        .filter(Boolean)
                        .flatMap((part, index) =>
                          index === 0 ? [part] : [" · ", part],
                        )}
                    </p>
                  </div>
                  {invite.status === "pending" && (
                    <div className="actions">
                      <CopyButton text={invite.link} />
                      <Button
                        variant="secondary"
                        disabled={revoke.isPending}
                        onClick={() => {
                          setNotice("");
                          revoke.mutate(invite.id);
                        }}
                        aria-label={`Withdraw the invite to ${invite.email}`}
                      >
                        Withdraw
                      </Button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </Panel>
      </section>
    </div>
  );
}
