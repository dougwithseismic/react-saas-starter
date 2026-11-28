import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { analytics } from "../../lib/analytics";
import { authClient, unwrap } from "../../lib/auth-client";
import { publishAuthChange } from "../../lib/auth-events";

/** Forget everything cached for the previous user and tell other tabs. */
export function useResetAuthState() {
  const client = useQueryClient();
  return async () => {
    await client.cancelQueries();
    client.clear();
    publishAuthChange();
  };
}

export function useSignOut() {
  const navigate = useNavigate();
  const reset = useResetAuthState();
  return useMutation({
    mutationFn: async () => unwrap(await authClient.signOut()),
    onSuccess: async () => {
      analytics.track("signed_out");
      analytics.reset();
      await reset();
      await navigate({ to: "/sign-in" });
    },
  });
}

/** Make another signed-in account on this browser the current one. */
export function useSwitchAccount() {
  const reset = useResetAuthState();
  return useMutation({
    mutationFn: async (sessionToken: string) =>
      unwrap(await authClient.multiSession.setActive({ sessionToken })),
    onSuccess: async () => {
      await reset();
      window.location.assign("/dashboard");
    },
  });
}

/** Make an organisation the active one for this session. */
export function useSetActiveOrganisation() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (organizationId: string) =>
      unwrap(await authClient.organization.setActive({ organizationId })),
    onSuccess: async () => {
      analytics.track("organisation_switched");
      await client.invalidateQueries();
    },
  });
}
