import { isOpen } from "@repo/contracts";
import {
  Alert,
  Button,
  Card,
  CardHeader,
  ConfirmAction,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  Field,
  Input,
  PrefixedInput,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Spinner,
  toast,
} from "@repo/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  Building2,
  Check,
  CircleAlert,
  Crown,
  LogOut,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import { type FormEvent, type ReactNode, useId, useState } from "react";
import { authClient, unwrap } from "../../lib/auth-client";
import { friendlyAuthError } from "../auth/errors";
import { organisationsOptions } from "../auth/queries";
import { DataExportCard } from "../data-export/card";
import { dataExportPath } from "../data-export/queries";
import { useOrganisation, useOrganisationAction } from "./context";
import { slugPattern, useDebounced } from "./create";
import { listOf } from "./invite";
import { LogoField } from "./logo";

/** One setting: its label and hint on the left, the control on the right. */
function SettingRow({
  label,
  hint,
  children,
}: {
  label: ReactNode;
  hint?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="grid gap-3 border-(--fr-card-border) border-t px-4 py-4 first:border-t-0 sm:grid-cols-[minmax(0,13rem)_minmax(0,1fr)] sm:gap-6">
      <div className="grid content-start gap-1">
        <span className="font-[550] text-foreground">{label}</span>
        {hint && (
          <span className="text-(--fr-text-muted) leading-[1.5]">{hint}</span>
        )}
      </div>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

function NameField() {
  const { organisation, canManage } = useOrganisation();
  const id = useId();
  const [name, setName] = useState(organisation.name);
  const trimmed = name.trim();
  const changed = trimmed.length > 0 && trimmed !== organisation.name;
  const save = useOrganisationAction(
    async () =>
      unwrap(
        await authClient.organization.update({
          organizationId: organisation.id,
          data: { name: trimmed },
        }),
      ),
    { success: "Name saved" },
  );
  return (
    <form
      className="flex flex-wrap items-start gap-2"
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        if (changed) save.mutate();
      }}
    >
      <Input
        id={id}
        aria-label="Organisation name"
        className="min-w-0 flex-1 basis-56"
        value={name}
        maxLength={100}
        required
        autoComplete="organization"
        disabled={!canManage}
        onChange={(event) => setName(event.target.value)}
      />
      {canManage && (
        <Button type="submit" disabled={!changed} loading={save.isPending}>
          Save
        </Button>
      )}
    </form>
  );
}

function SlugField() {
  const { organisation, canManage } = useOrganisation();
  const id = useId();
  const [slug, setSlug] = useState(organisation.slug);
  const checked = useDebounced(slug);
  const valid = slugPattern.test(slug);
  const changed = slug !== organisation.slug;
  const availability = useQuery({
    queryKey: ["organisation-slug", checked],
    queryFn: async () =>
      !(await authClient.organization.checkSlug({ slug: checked })).error,
    enabled:
      changed && slugPattern.test(checked) && checked !== organisation.slug,
    staleTime: 30_000,
    retry: false,
  });
  const taken = changed && checked === slug && availability.data === false;
  const checking =
    changed && valid && (checked !== slug || availability.isFetching);
  const free = changed && valid && checked === slug && availability.data;
  const save = useOrganisationAction(
    async () =>
      unwrap(
        await authClient.organization.update({
          organizationId: organisation.id,
          data: { slug },
        }),
      ),
    { success: "Address saved" },
  );
  return (
    <form
      className="grid gap-2"
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        if (changed && valid && !taken) save.mutate();
      }}
    >
      <div className="flex flex-wrap items-start gap-2">
        <PrefixedInput
          id={id}
          aria-label="Organisation address"
          className="min-w-0 flex-1 basis-56"
          value={slug}
          required
          spellCheck={false}
          autoCapitalize="none"
          disabled={!canManage}
          aria-invalid={(changed && !valid) || taken || undefined}
          aria-describedby={`${id}-note`}
          prefix={`${window.location.host}/`}
          trailing={
            !changed ? null : checking ? (
              <Spinner />
            ) : taken || !valid ? (
              <CircleAlert className="size-3.5 text-destructive" />
            ) : free ? (
              <Check className="size-3.5 text-success" />
            ) : null
          }
          onChange={(event) =>
            setSlug(event.target.value.toLowerCase().replace(/\s+/g, "-"))
          }
        />
        {canManage && (
          <Button
            type="submit"
            disabled={!changed || !valid || taken || checking}
            loading={save.isPending}
          >
            Save
          </Button>
        )}
      </div>
      <p
        id={`${id}-note`}
        hidden={!canManage}
        className={
          (changed && !valid) || taken
            ? "text-destructive"
            : "text-(--fr-text-muted)"
        }
        role={(changed && !valid) || taken ? "alert" : undefined}
      >
        {changed && !valid
          ? "Use lowercase letters, numbers and single dashes."
          : taken
            ? "That address is taken. Try another."
            : changed
              ? `Links with the old address (${organisation.slug}) stop working once you save.`
              : "Lowercase letters, numbers and dashes."}
      </p>
    </form>
  );
}

/** An owner's copy of the organisation's records (PRD 71). */
function ExportCard() {
  const { organisation, isOwner, readOnly } = useOrganisation();
  if (!isOwner) return null;
  return (
    <DataExportCard
      path={dataExportPath(organisation.id)}
      title="Export"
      description="A zip of the organisation's records: members, invitations, subscription and invoices, and its audit log, as JSON and CSV. Secrets are left out."
      askLabel="Export the organisation"
      disabled={readOnly}
    />
  );
}

function DetailsCard() {
  const { canManage } = useOrganisation();
  return (
    <Card>
      <CardHeader
        icon={<Building2 />}
        title="Details"
        description={
          canManage
            ? "How the organisation shows to its members, in invitations and the switcher."
            : "Only owners and admins can change these."
        }
      />
      <div className="pt-2">
        <SettingRow label="Logo">
          <LogoField />
        </SettingRow>
        <SettingRow label="Name">
          <NameField />
        </SettingRow>
        <SettingRow
          label="Address"
          hint={
            canManage
              ? "Its short name in links. Changing it breaks links that use the old one."
              : undefined
          }
        >
          <SlugField />
        </SettingRow>
      </div>
    </Card>
  );
}

const sentence = (text: string) =>
  `${text.charAt(0).toUpperCase()}${text.slice(1)}.`;

/** After leaving or deleting, open another organisation, or none. */
function useMoveOn() {
  const navigate = useNavigate();
  const { organisation } = useOrganisation();
  const organisations = useQuery(organisationsOptions);
  return async () => {
    const next = organisations.data?.find((org) => org.id !== organisation.id);
    await authClient.organization
      .setActive({ organizationId: next?.id ?? null })
      .catch(() => {});
    await navigate({ to: "/dashboard" });
  };
}

function LeaveRow() {
  const { organisation, readOnly, isOwner } = useOrganisation();
  const moveOn = useMoveOn();
  const owners = organisation.members.filter(
    (member) => member.role === "owner",
  );
  // An owner leaves only with another owner in place.
  const lastOwner = isOwner && owners.length <= 1;
  const leave = useOrganisationAction(
    async () =>
      unwrap(
        await authClient.organization.leave({
          organizationId: organisation.id,
        }),
      ),
    {
      success: `You left ${organisation.name}`,
      onSuccess: moveOn,
    },
  );
  return (
    <SettingRow
      label="Leave the organisation"
      hint={
        lastOwner
          ? "You're its only owner. Transfer ownership first, or delete it."
          : "You lose access to its team, plan and settings until someone invites you again."
      }
    >
      <ConfirmAction
        title={`Leave ${organisation.name}?`}
        description="You lose access to its team, plan and settings. To come back, someone there has to invite you again."
        confirmLabel="Leave"
        disabled={readOnly || lastOwner || leave.isPending}
        onConfirm={() => leave.mutate()}
      >
        <LogOut /> Leave
      </ConfirmAction>
    </SettingRow>
  );
}

/**
 * The new owner was made, but stepping yourself down to admin failed, so
 * the organisation has two owners. Said plainly rather than as an error.
 */
class HalfTransfer extends Error {}

function TransferRow() {
  const client = useQueryClient();
  const navigate = useNavigate();
  const { organisation, userId, readOnly } = useOrganisation();
  const [open, setOpen] = useState(false);
  const [to, setTo] = useState("");
  const me = organisation.members.find((member) => member.userId === userId);
  const admins = organisation.members.filter(
    (member) => member.role === "admin" && member.userId !== userId,
  );
  const chosen = admins.find((member) => member.id === to);
  const transfer = useOrganisationAction(
    async () => {
      if (!chosen || !me) return;
      // The new owner first, so the organisation always has one.
      unwrap(
        await authClient.organization.updateMemberRole({
          organizationId: organisation.id,
          memberId: chosen.id,
          role: "owner",
        }),
      );
      // Better Auth has no single call for this; if the second step fails
      // the organisation has two owners, which is safe, and we say so.
      try {
        unwrap(
          await authClient.organization.updateMemberRole({
            organizationId: organisation.id,
            memberId: me.id,
            role: "admin",
          }),
        );
      } catch {
        throw new HalfTransfer(
          `${chosen.user.name} is now an owner; you're still one too. Change your own role on Members.`,
        );
      }
    },
    {
      success: () =>
        `${chosen?.user.name ?? "They"} now owns ${organisation.name}`,
      onSuccess: () => setOpen(false),
      onError: (error) => {
        if (!(error instanceof HalfTransfer)) {
          toast.error(friendlyAuthError(error));
          return;
        }
        setOpen(false);
        void client.invalidateQueries();
        toast.warning(error.message, {
          action: {
            label: "Open Members",
            onClick: () => void navigate({ to: "/organisation/members" }),
          },
        });
      },
    },
  );
  return (
    <SettingRow
      label="Transfer ownership"
      hint={
        admins.length
          ? "Make an admin the owner. You stay on as an admin."
          : "Make someone an admin on the Members tab first."
      }
    >
      <Button
        variant="danger"
        disabled={readOnly || admins.length === 0}
        onClick={() => {
          setTo(admins[0]?.id ?? "");
          setOpen(true);
        }}
      >
        <Crown /> Transfer ownership
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="w-[min(440px,calc(100%-32px))]">
          <div className="grid gap-1">
            <DialogTitle>Transfer ownership</DialogTitle>
            <DialogDescription>
              The new owner can change billing and single sign-on, and delete
              the organisation. You become an admin.
            </DialogDescription>
          </div>
          <Field label="New owner">
            <Select value={to} onValueChange={setTo}>
              <SelectTrigger aria-label="New owner">
                <SelectValue placeholder="Choose an admin" />
              </SelectTrigger>
              <SelectContent>
                {admins.map((member) => (
                  <SelectItem key={member.id} value={member.id}>
                    {member.user.name} ({member.user.email})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="danger-solid"
              disabled={!chosen}
              loading={transfer.isPending}
              onClick={() => transfer.mutate()}
            >
              Make {chosen?.user.name ?? "them"} the owner
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </SettingRow>
  );
}

function DeleteRow() {
  const { organisation, readOnly, billing } = useOrganisation();
  const moveOn = useMoveOn();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const id = useId();
  const live =
    !!billing?.enabled &&
    !!billing.subscription &&
    isOpen(billing.subscription.status);
  const pending = organisation.invitations.filter(
    (invitation) => invitation.status === "pending",
  ).length;
  const others = organisation.members.length - 1;
  const remove = useOrganisationAction(
    async () =>
      unwrap(
        await authClient.organization.delete({
          organizationId: organisation.id,
        }),
      ),
    {
      success: `${organisation.name} was deleted`,
      onSuccess: async () => {
        setOpen(false);
        await moveOn();
      },
    },
  );
  const matches = typed.trim() === organisation.name.trim();
  const removed = [
    others > 0 &&
      `${others === 1 ? "1 other member loses" : `${others} other members lose`} access`,
    pending > 0 &&
      `${pending === 1 ? "1 pending invitation is" : `${pending} pending invitations are`} cancelled`,
    "its settings, logo, single sign-on and audit log are deleted",
  ].filter(Boolean) as string[];
  return (
    <SettingRow
      label="Delete the organisation"
      hint="Removes it for everyone. This can't be undone."
    >
      <div className="grid gap-3">
        {live && (
          <Alert tone="warning" icon={<TriangleAlert />}>
            {organisation.name} has a live subscription. Cancel it in{" "}
            <Link to="/organisation/billing" className="text-tint underline">
              Billing
            </Link>{" "}
            first, so nothing more is charged.
          </Alert>
        )}
        <div>
          <Button
            variant="danger"
            disabled={readOnly || live}
            onClick={() => {
              setTyped("");
              setOpen(true);
            }}
          >
            <Trash2 /> Delete organisation
          </Button>
        </div>
      </div>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="w-[min(460px,calc(100%-32px))]">
          <form
            className="grid gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              if (matches) remove.mutate();
            }}
          >
            <div className="grid gap-1">
              <DialogTitle>Delete {organisation.name}?</DialogTitle>
              <DialogDescription>
                {sentence(listOf(removed))} This can't be undone.
              </DialogDescription>
            </div>
            <Field
              label={
                <>
                  Type <b className="font-[600]">{organisation.name}</b> to
                  confirm
                </>
              }
              htmlFor={id}
            >
              <Input
                id={id}
                value={typed}
                autoComplete="off"
                spellCheck={false}
                onChange={(event) => setTyped(event.target.value)}
              />
            </Field>
            <DialogFooter>
              <Button variant="secondary" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button
                type="submit"
                variant="danger-solid"
                disabled={!matches}
                loading={remove.isPending}
              >
                Delete organisation
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </SettingRow>
  );
}

function DangerCard() {
  const { isOwner } = useOrganisation();
  return (
    <Card className="border-destructive/30">
      <CardHeader
        icon={<TriangleAlert />}
        title="Danger zone"
        description="Changes here are hard to take back."
      />
      <div className="pt-2">
        <LeaveRow />
        {isOwner && <TransferRow />}
        {isOwner && <DeleteRow />}
      </div>
    </Card>
  );
}

/** The General tab: the organisation's details, then leaving and deleting. */
export default function OrganisationGeneral() {
  const { organisation } = useOrganisation();
  return (
    <div className="grid gap-5" key={organisation.id}>
      <DetailsCard />
      <ExportCard />
      <DangerCard />
    </div>
  );
}
