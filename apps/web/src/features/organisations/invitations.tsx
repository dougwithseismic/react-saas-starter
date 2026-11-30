import { isOrganizationRole, organizationRoleCopy } from "@repo/contracts";
import { Avatar, Button, Card, CardHeader, ListRow } from "@repo/ui";
import { MailOpen } from "lucide-react";
import { relativeTime } from "../account/shared";
import {
  type IncomingInvitation,
  useIncomingInvitations,
  useInvitationActions,
} from "./queries";

export const roleLabel = (role: string) =>
  isOrganizationRole(role) ? organizationRoleCopy[role].label : role;

/** Invitations to you, each with Join and Decline. */
export function InvitationRows({
  invitations,
}: {
  invitations: IncomingInvitation[];
}) {
  const { join, decline } = useInvitationActions();
  const busy = join.isPending || decline.isPending;
  return (
    <div>
      {invitations.map((invitation) => (
        <ListRow
          key={invitation.id}
          leading={
            <Avatar
              name={invitation.organizationName}
              shape="square"
              size="lg"
            />
          }
          title={invitation.organizationName}
          description={`As ${roleLabel(invitation.role).toLowerCase()} · expires ${relativeTime(invitation.expiresAt)}`}
          trailing={
            <>
              <Button
                size="sm"
                variant="ghost"
                disabled={busy}
                loading={
                  decline.isPending && decline.variables?.id === invitation.id
                }
                onClick={() => decline.mutate(invitation)}
                aria-label={`Decline the invitation to ${invitation.organizationName}`}
              >
                Decline
              </Button>
              <Button
                size="sm"
                disabled={busy}
                loading={join.isPending && join.variables?.id === invitation.id}
                onClick={() => join.mutate(invitation)}
                aria-label={`Join ${invitation.organizationName}`}
              >
                Join
              </Button>
            </>
          }
        />
      ))}
    </div>
  );
}

/** On the dashboard and the empty organisation page, until acted on. */
export function InvitationsCard() {
  const invitations = useIncomingInvitations();
  const open = invitations.data ?? [];
  if (!open.length) return null;
  return (
    <Card>
      <CardHeader
        icon={<MailOpen />}
        title={
          open.length === 1
            ? "You're invited to an organisation"
            : `You're invited to ${open.length} organisations`
        }
        description="Join to work with the team there. You can switch between organisations any time."
      />
      <div className="px-1 pt-2 pb-1">
        <InvitationRows invitations={open} />
      </div>
    </Card>
  );
}
