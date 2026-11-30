import { toast } from "@repo/ui";
import {
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { analytics } from "../../lib/analytics";
import { authClient, unwrap } from "../../lib/auth-client";
import { friendlyAuthError } from "../auth/errors";
import { sessionOptions } from "../auth/queries";

async function fullOrganisation(id: string, signal?: AbortSignal) {
  return unwrap(
    await authClient.organization.getFullOrganization({
      query: { organizationId: id },
      fetchOptions: { signal },
    }),
  );
}
export type FullOrganisation = NonNullable<
  Awaited<ReturnType<typeof fullOrganisation>>
>;

/** One organisation with its members and invitations. */
export const organisationOptions = (id: string | null | undefined) =>
  queryOptions({
    queryKey: ["organisation", id ?? ""],
    queryFn: ({ signal }) => fullOrganisation(id ?? "", signal),
    enabled: !!id,
    staleTime: 15_000,
  });

/** The signed-in person's role in the active organisation, once known. */
export function useActiveRole() {
  const session = useQuery(sessionOptions);
  const activeId = session.data?.session.activeOrganizationId ?? null;
  const organisation = useQuery(organisationOptions(activeId));
  const userId = session.data?.user.id;
  return organisation.data?.members.find((member) => member.userId === userId)
    ?.role;
}

/**
 * Invitations to the signed-in person that are still open. Better Auth
 * lists them once the email address is verified.
 */
export function useIncomingInvitations() {
  const session = useQuery(sessionOptions);
  const verified = !!session.data?.user.emailVerified;
  return useQuery({
    queryKey: ["invitations", "incoming"],
    queryFn: async ({ signal }) =>
      unwrap(
        await authClient.organization.listUserInvitations({
          fetchOptions: { signal },
        }),
      ),
    enabled: verified,
    staleTime: 30_000,
    select: (invitations) => {
      const now = Date.now();
      return (invitations ?? []).filter(
        (invitation) =>
          invitation.status === "pending" &&
          new Date(invitation.expiresAt).getTime() > now,
      );
    },
  });
}
export type IncomingInvitation = NonNullable<
  ReturnType<typeof useIncomingInvitations>["data"]
>[number];

/**
 * Joining makes the organisation the active one and opens it; declining
 * just clears the invitation.
 */
export function useInvitationActions() {
  const client = useQueryClient();
  const navigate = useNavigate();
  const join = useMutation({
    mutationFn: async (invitation: IncomingInvitation) => {
      unwrap(
        await authClient.organization.acceptInvitation({
          invitationId: invitation.id,
        }),
      );
      return invitation;
    },
    onSuccess: async (invitation) => {
      analytics.track("organisation_action_completed");
      await client.invalidateQueries();
      toast.success(`You joined ${invitation.organizationName}`);
      await navigate({ to: "/organisation" });
    },
    onError: (error) => toast.error(friendlyAuthError(error)),
  });
  const decline = useMutation({
    mutationFn: async (invitation: IncomingInvitation) => {
      unwrap(
        await authClient.organization.rejectInvitation({
          invitationId: invitation.id,
        }),
      );
      return invitation;
    },
    onSuccess: async (invitation) => {
      await client.invalidateQueries({ queryKey: ["invitations"] });
      toast(`Declined the invitation to ${invitation.organizationName}`);
    },
    onError: (error) => toast.error(friendlyAuthError(error)),
  });
  return { join, decline };
}
