import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useRouter } from "@tanstack/react-router";
import { analytics } from "../../lib/analytics";
import { authClient, unwrap } from "../../lib/auth-client";
import { publishAuthChange } from "../../lib/auth-events";
import { noteSignedIn } from "../../lib/signed-in-hint";
import { forgetThisDevice } from "../install/device";
import { tabOf } from "../organisations/tabs";

/**
 * Forget everything cached for the previous user and tell other tabs. What
 * this browser kept for them as an app goes too: their last lesson and the
 * pages it kept, and push to it unless they're the one signed in now (PRD
 * 102, part D).
 */
export function useResetAuthState() {
  const client = useQueryClient();
  return async () => {
    await client.cancelQueries();
    client.clear();
    publishAuthChange();
    void forgetThisDevice(async (owner) => {
      const now = unwrap(await authClient.getSession());
      return now?.user.id === owner;
    }).catch(() => undefined);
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
      // The site's header goes back to the visitor's button at once.
      noteSignedIn(false);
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

/**
 * Make an organisation the active one for this session. On organisation
 * settings the tab stays, without the last organisation's filters or
 * checkout state in its address.
 */
export function useSetActiveOrganisation() {
  const client = useQueryClient();
  const router = useRouter();
  return useMutation({
    mutationFn: async (organizationId: string) =>
      unwrap(await authClient.organization.setActive({ organizationId })),
    onSuccess: async () => {
      analytics.track("organisation_switched");
      await client.invalidateQueries();
      const { pathname, searchStr } = router.state.location;
      if (tabOf(pathname) && searchStr)
        await router.navigate({ href: pathname, replace: true });
    },
  });
}
