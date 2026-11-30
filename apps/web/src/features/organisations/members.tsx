import {
  managesOrganization,
  type OrganizationRole,
  organizationRoleCopy,
  seatLimitCode,
} from "@repo/contracts";
import {
  Alert,
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  Avatar,
  Badge,
  Button,
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  ConfirmAction,
  Field,
  InputGroup,
  ListRow,
  RadioCards,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
  toast,
} from "@repo/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link, useRouterState } from "@tanstack/react-router";
import {
  Link2,
  MailPlus,
  RotateCw,
  Search,
  UserPlus,
  Users,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { analytics } from "../../lib/analytics";
import { ApiError, authClient, unwrap } from "../../lib/auth-client";
import { publishAuthChange } from "../../lib/auth-events";
import { relativeTime } from "../account/shared";
import { friendlyAuthError } from "../auth/errors";
import { useOrganisation, useOrganisationAction } from "./context";
import { roleLabel } from "./invitations";
import { listOf, parseInviteEmails, people } from "./invite";
import type { FullOrganisation } from "./queries";

type Member = FullOrganisation["members"][number];
type Invitation = FullOrganisation["invitations"][number];

const joined = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });
const roleOrder: Record<string, number> = { owner: 0, admin: 1, member: 2 };
const inviteFieldId = "invite-emails";

/** Owners, admins and members can manage what? Only owners touch owners. */
function rolesFor(isOwner: boolean): OrganizationRole[] {
  return isOwner ? ["owner", "admin", "member"] : ["admin", "member"];
}

function SoloNudge() {
  return (
    <div className="flex items-start gap-3 rounded-xl border border-(--fr-card-border) border-dashed px-4 py-4">
      <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-tint-dimmed text-tint [&_svg]:size-4">
        <Users />
      </span>
      <div className="grid gap-0.5">
        <p className="font-[550] text-foreground">
          Projects move faster with your team here
        </p>
        <p className="text-(--fr-text-muted) leading-[1.5]">
          Invite the people you work with. Each gets an email with a link to
          join, and you choose what they can change.
        </p>
      </div>
    </div>
  );
}

type Outcome = {
  sent: string[];
  failed: { email: string; message: string; seats: boolean }[];
};

function InviteCard() {
  const { organisation, isOwner, readOnly, billing } = useOrganisation();
  const client = useQueryClient();
  const [text, setText] = useState("");
  const [role, setRole] = useState<OrganizationRole>("member");
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const parsed = useMemo(() => parseInviteEmails(text), [text]);
  const memberEmails = new Set(
    organisation.members.map((member) => member.user.email.toLowerCase()),
  );
  const pendingEmails = new Set(
    organisation.invitations
      .filter((invitation) => invitation.status === "pending")
      .map((invitation) => invitation.email.toLowerCase()),
  );
  const already = parsed.emails.filter((email) => memberEmails.has(email));
  const invited = parsed.emails.filter((email) => pendingEmails.has(email));
  const toSend = parsed.emails.filter(
    (email) => !memberEmails.has(email) && !pendingEmails.has(email),
  );
  const seats = billing?.seats;
  const left =
    seats?.enforced && seats.limit !== null
      ? Math.max(0, seats.limit - seats.used - seats.invited)
      : null;
  const overSeats = left !== null && toSend.length > left;
  const send = useMutation({
    mutationFn: async (): Promise<Outcome> => {
      const result: Outcome = { sent: [], failed: [] };
      // One at a time, so each address gets its own answer.
      for (const email of toSend) {
        try {
          unwrap(
            await authClient.organization.inviteMember({
              organizationId: organisation.id,
              email,
              role,
            }),
          );
          result.sent.push(email);
        } catch (error) {
          result.failed.push({
            email,
            message: friendlyAuthError(error),
            seats: error instanceof ApiError && error.code === seatLimitCode,
          });
        }
      }
      return result;
    },
    onSuccess: async (result) => {
      setOutcome(result);
      // The field keeps what didn't go, to fix and send again.
      setText(result.failed.map((each) => each.email).join("\n"));
      if (result.sent.length) {
        analytics.track("organisation_action_completed");
        publishAuthChange();
        toast.success(
          `Invited ${result.sent.length === 1 ? result.sent[0] : people(result.sent.length)}`,
        );
      }
      await client.invalidateQueries();
      field.current?.focus();
    },
    onError: (error) => toast.error(friendlyAuthError(error)),
  });
  const notes = [
    already.length > 0 &&
      `Already in the organisation, so skipped: ${listOf(already)}.`,
    invited.length > 0 &&
      `Already invited, so skipped: ${listOf(invited)}. Resend from Pending invitations.`,
    parsed.duplicates.length > 0 &&
      `Listed twice, invited once: ${listOf(parsed.duplicates)}.`,
  ].filter(Boolean) as string[];
  const invalid = parsed.invalid.length
    ? `${parsed.invalid.length === 1 ? "This isn't an email address" : "These aren't email addresses"}: ${listOf(parsed.invalid)}.`
    : null;
  const canSend =
    !readOnly && toSend.length > 0 && !invalid && !overSeats && !send.isPending;
  return (
    <Card id="invite" className="scroll-mt-24">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (canSend) {
            setOutcome(null);
            send.mutate();
          }
        }}
      >
        <CardHeader
          icon={<UserPlus />}
          title="Invite people"
          description="Paste one address or many. Each person gets an email with a link to join."
        />
        <CardContent className="grid gap-4">
          <Field
            label="Email addresses"
            htmlFor={inviteFieldId}
            hint={
              invalid
                ? undefined
                : "Separate addresses with commas, spaces or new lines."
            }
            error={invalid}
          >
            <Textarea
              ref={field}
              id={inviteFieldId}
              rows={3}
              value={text}
              disabled={readOnly}
              spellCheck={false}
              autoCapitalize="none"
              placeholder="ada@example.com, grace@example.com"
              aria-invalid={invalid ? true : undefined}
              onChange={(event) => {
                setText(event.target.value);
                setOutcome(null);
              }}
            />
          </Field>
          {notes.length > 0 && (
            <ul className="grid gap-1 text-(--fr-text-muted)">
              {notes.map((note) => (
                <li key={note}>{note}</li>
              ))}
            </ul>
          )}
          {outcome && outcome.failed.length > 0 && (
            <Alert
              tone="danger"
              title={
                outcome.failed.length === 1
                  ? "1 invitation wasn't sent"
                  : `${outcome.failed.length} invitations weren't sent`
              }
              action={
                outcome.failed.some((each) => each.seats) ? (
                  <Button asChild size="sm" variant="secondary">
                    <Link to="/organisation/billing">Add seats</Link>
                  </Button>
                ) : undefined
              }
            >
              <ul className="grid gap-0.5">
                {outcome.failed.map((each) => (
                  <li key={each.email}>
                    <b className="font-[550]">{each.email}</b>: {each.message}
                  </li>
                ))}
              </ul>
            </Alert>
          )}
          <fieldset className="grid gap-2">
            <legend className="mb-2 font-[550] text-foreground">Role</legend>
            <RadioCards
              aria-label="Role"
              columns={isOwner ? 3 : 2}
              value={role}
              disabled={readOnly}
              onValueChange={(value) => setRole(value as OrganizationRole)}
              options={rolesFor(isOwner)
                .slice()
                .reverse()
                .map((value) => ({
                  value,
                  label: organizationRoleCopy[value].label,
                  description: organizationRoleCopy[value].description,
                }))}
            />
          </fieldset>
          {overSeats && (
            <Alert
              tone="warning"
              title="Not enough seats"
              action={
                <Button asChild size="sm" variant="secondary">
                  <Link to="/organisation/billing">Add seats</Link>
                </Button>
              }
            >
              {left === 0
                ? "Every seat on your plan is taken. Add seats, or remove someone, before inviting more people."
                : `Your plan has ${left === 1 ? "1 seat" : `${left} seats`} left and this would invite ${people(toSend.length)}. Add seats, or invite fewer people.`}
            </Alert>
          )}
        </CardContent>
        <CardFooter
          hint={
            seats && seats.limit !== null && seats.enforced
              ? `${seats.used + seats.invited} of ${seats.limit} seats used, invitations included.`
              : "Invitations expire after 48 hours. You can resend them."
          }
        >
          <Button type="submit" disabled={!canSend} loading={send.isPending}>
            <MailPlus />
            {toSend.length > 1
              ? `Send ${toSend.length} invitations`
              : "Send invitation"}
          </Button>
        </CardFooter>
      </form>
    </Card>
  );
}

function PendingCard({ manager }: { manager: boolean }) {
  const { organisation, readOnly } = useOrganisation();
  const pending = organisation.invitations
    .filter((invitation) => invitation.status === "pending")
    .sort(
      (a, b) =>
        Date.parse(b.expiresAt.toString()) - Date.parse(a.expiresAt.toString()),
    );
  const inviter = (invitation: Invitation) =>
    organisation.members.find(
      (member) => member.userId === invitation.inviterId,
    )?.user.name;
  const resend = useOrganisationAction(
    async (invitation: Invitation) =>
      unwrap(
        await authClient.organization.inviteMember({
          organizationId: organisation.id,
          email: invitation.email,
          role: invitation.role as OrganizationRole,
          resend: true,
        }),
      ),
    {
      success: (_, invitation) =>
        `Invitation sent again to ${invitation.email}`,
    },
  );
  const revoke = useOrganisationAction(
    async (invitation: Invitation) =>
      unwrap(
        await authClient.organization.cancelInvitation({
          invitationId: invitation.id,
        }),
      ),
    { success: (_, invitation) => `Invitation to ${invitation.email} revoked` },
  );
  if (!pending.length) return null;
  const copy = (invitation: Invitation) => {
    const link = `${window.location.origin}/invitations/${invitation.id}`;
    void navigator.clipboard
      .writeText(link)
      .then(() => toast.success("Invitation link copied"))
      .catch(() => toast("Invitation link", { description: link }));
  };
  return (
    <Card>
      <CardHeader
        icon={<MailPlus />}
        title="Pending invitations"
        description="Each holds a seat until it's accepted, revoked or expires."
        action={<Badge>{pending.length}</Badge>}
      />
      <div className="px-1 pt-2 pb-1">
        {pending.map((invitation) => {
          const expired =
            Date.parse(invitation.expiresAt.toString()) < Date.now();
          const by = inviter(invitation);
          return (
            <ListRow
              key={invitation.id}
              leading={<Avatar name={invitation.email} size="lg" />}
              title={invitation.email}
              description={
                <span className="whitespace-normal">
                  {roleLabel(invitation.role)}
                  {by ? ` · invited by ${by}` : ""} ·{" "}
                  <span className={expired ? "text-(--fr-warning)" : undefined}>
                    {expired
                      ? `expired ${relativeTime(invitation.expiresAt)}`
                      : `expires ${relativeTime(invitation.expiresAt)}`}
                  </span>
                </span>
              }
              trailing={
                manager ? (
                  <>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={readOnly || resend.isPending}
                      loading={
                        resend.isPending &&
                        resend.variables?.id === invitation.id
                      }
                      onClick={() => resend.mutate(invitation)}
                      aria-label={`Resend the invitation to ${invitation.email}`}
                    >
                      <RotateCw /> Resend
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => copy(invitation)}
                      aria-label={`Copy the invitation link for ${invitation.email}`}
                    >
                      <Link2 /> Copy link
                    </Button>
                    <ConfirmAction
                      size="sm"
                      title={`Revoke the invitation to ${invitation.email}?`}
                      description="The link in their email stops working and the seat is freed. You can invite them again later."
                      confirmLabel="Revoke"
                      disabled={readOnly || revoke.isPending}
                      onConfirm={() => revoke.mutate(invitation)}
                    >
                      Revoke
                    </ConfirmAction>
                  </>
                ) : null
              }
              className="max-sm:[&>div:last-child]:w-full max-sm:[&>div:last-child]:justify-end"
            />
          );
        })}
      </div>
    </Card>
  );
}

type RoleChange = { member: Member; role: OrganizationRole };

function MembersCard({ manager }: { manager: boolean }) {
  const { organisation, userId, isOwner, readOnly } = useOrganisation();
  const [query, setQuery] = useState("");
  const [confirming, setConfirming] = useState<RoleChange | null>(null);
  const owners = organisation.members.filter(
    (member) => member.role === "owner",
  );
  const sorted = [...organisation.members].sort(
    (a, b) =>
      (roleOrder[a.role] ?? 3) - (roleOrder[b.role] ?? 3) ||
      a.user.name.localeCompare(b.user.name),
  );
  const needle = query.trim().toLowerCase();
  const shown = needle
    ? sorted.filter(
        (member) =>
          member.user.name.toLowerCase().includes(needle) ||
          member.user.email.toLowerCase().includes(needle),
      )
    : sorted;
  const change = useOrganisationAction(
    async ({ member, role }: RoleChange) =>
      unwrap(
        await authClient.organization.updateMemberRole({
          organizationId: organisation.id,
          memberId: member.id,
          role,
        }),
      ),
    {
      success: (_, { member, role }) =>
        `${member.userId === userId ? "You're" : `${member.user.name} is`} now ${role === "admin" ? "an admin" : `a ${role}`}`,
      onSuccess: () => setConfirming(null),
    },
  );
  const removeMember = useOrganisationAction(
    async (member: Member) =>
      unwrap(
        await authClient.organization.removeMember({
          organizationId: organisation.id,
          memberIdOrEmail: member.id,
        }),
      ),
    { success: (_, member) => `Removed ${member.user.name}` },
  );
  const pick = (member: Member, role: OrganizationRole) => {
    if (role === member.role) return;
    // Making an owner, or changing your own role, asks first.
    if (role === "owner" || member.userId === userId)
      setConfirming({ member, role });
    else change.mutate({ member, role });
  };
  return (
    <Card>
      <CardHeader
        icon={<Users />}
        title="Members"
        description={
          manager
            ? "Change what each person can do, or remove them."
            : "Everyone in the organisation. Owners and admins manage the team."
        }
        action={<Badge>{organisation.members.length}</Badge>}
      />
      {organisation.members.length > 10 && (
        <div className="px-4 pt-3">
          <InputGroup
            leading={<Search className="size-3.5" />}
            type="search"
            aria-label="Search members"
            placeholder="Search by name or email"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
      )}
      <div className="px-1 pt-2 pb-1">
        {shown.length === 0 && (
          <p className="px-3 py-4 text-(--fr-text-muted)">
            Nobody matches “{query.trim()}”.
          </p>
        )}
        {shown.map((member) => {
          const self = member.userId === userId;
          const ownerRow = member.role === "owner";
          const lastOwner = ownerRow && owners.length <= 1;
          // Only owners change owners; the last owner stays an owner.
          const canChange = manager && (isOwner || !ownerRow) && !lastOwner;
          const canRemove = manager && !self && (isOwner || !ownerRow);
          const options = rolesFor(isOwner);
          return (
            <ListRow
              key={member.id}
              leading={
                <Avatar
                  name={member.user.name}
                  src={member.user.image}
                  size="lg"
                />
              }
              title={
                <span className="flex min-w-0 items-center gap-1.5">
                  <span className="truncate">{member.user.name}</span>
                  {self && <Badge variant="neutral">You</Badge>}
                </span>
              }
              description={
                <span className="whitespace-normal">
                  <span className="wrap-anywhere">{member.user.email}</span> ·
                  joined {joined.format(new Date(member.createdAt))}
                </span>
              }
              // On a phone the role and Remove sit on their own line.
              className={
                canChange || canRemove
                  ? "max-sm:[&>div:last-child]:w-full max-sm:[&>div:last-child]:justify-end"
                  : undefined
              }
              trailing={
                <>
                  {canChange ? (
                    <Select
                      value={member.role}
                      disabled={readOnly || change.isPending}
                      onValueChange={(value) =>
                        pick(member, value as OrganizationRole)
                      }
                    >
                      <SelectTrigger
                        className="w-28"
                        aria-label={`Role for ${member.user.name}`}
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent align="end">
                        {(options.includes(member.role as OrganizationRole)
                          ? options
                          : [member.role as OrganizationRole, ...options]
                        ).map((value) => (
                          <SelectItem key={value} value={value}>
                            {roleLabel(value)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : (
                    <Badge
                      variant={ownerRow ? "tint" : "neutral"}
                      title={
                        lastOwner && manager
                          ? "The organisation needs an owner. Make someone else an owner first."
                          : undefined
                      }
                    >
                      {roleLabel(member.role)}
                    </Badge>
                  )}
                  {canRemove && (
                    <ConfirmAction
                      size="sm"
                      title={`Remove ${member.user.name}?`}
                      description={`They lose access to ${organisation.name} straight away. You can invite them again later.`}
                      confirmLabel="Remove"
                      disabled={readOnly || removeMember.isPending}
                      onConfirm={() => removeMember.mutate(member)}
                    >
                      Remove
                    </ConfirmAction>
                  )}
                </>
              }
            />
          );
        })}
      </div>
      <AlertDialog
        open={!!confirming}
        onOpenChange={(open) => !open && setConfirming(null)}
      >
        <AlertDialogContent>
          <AlertDialogTitle>
            {confirming?.role === "owner"
              ? `Make ${confirming.member.userId === userId ? "yourself" : confirming.member.user.name} an owner?`
              : "Change your own role?"}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {confirming?.role === "owner"
              ? "Owners can do everything, including changing billing and single sign-on, transferring ownership and deleting the organisation."
              : `You'll be ${confirming?.role === "admin" ? "an admin" : "a member"}${confirming?.role === "member" ? " and won't be able to change settings or the team" : ""}. Someone with a higher role would have to change it back.`}
          </AlertDialogDescription>
          <div className="flex justify-end gap-2.5">
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant={confirming?.role === "owner" ? "primary" : "danger"}
              onClick={() => confirming && change.mutate(confirming)}
            >
              {confirming?.role === "owner" ? "Make owner" : "Change my role"}
            </AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}

/** The Members tab: invite, pending invitations, and the team. */
export default function OrganisationMembers() {
  const { organisation, role } = useOrganisation();
  const manager = managesOrganization(role);
  const hash = useRouterState({ select: (state) => state.location.hash });
  // /organisation/members#invite (the switcher, the dashboard) puts the
  // cursor in the invite field.
  useEffect(() => {
    if (hash !== "invite") return;
    const element = document.getElementById(inviteFieldId);
    if (!element) return;
    element.focus({ preventScroll: true });
    document
      .getElementById("invite")
      ?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, [hash]);
  const solo = organisation.members.length <= 1;
  return (
    <div className="grid gap-5">
      {manager && solo && <SoloNudge />}
      {manager && <InviteCard />}
      <PendingCard manager={manager} />
      <MembersCard manager={manager} />
    </div>
  );
}
