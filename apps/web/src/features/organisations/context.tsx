import type { BillingSummary } from "@repo/contracts";
import { toast } from "@repo/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { createContext, useContext } from "react";
import { analytics } from "../../lib/analytics";
import { publishAuthChange } from "../../lib/auth-events";
import { friendlyAuthError } from "../auth/errors";
import type { FullOrganisation } from "./queries";

/** The active organisation, as every settings tab sees it. */
export type OrganisationSettings = {
  organisation: FullOrganisation;
  userId: string;
  /** This person's role here ("owner", "admin", "member"). */
  role: string | undefined;
  /** Owners and admins, unless the account is read-only. */
  canManage: boolean;
  isOwner: boolean;
  /** The read-only demo account: sees everything, changes nothing. */
  readOnly: boolean;
  /** The plan and seats, once loaded; undefined when billing can't say. */
  billing: BillingSummary | undefined;
};

const Context = createContext<OrganisationSettings | null>(null);
export const OrganisationProvider = Context.Provider;

export function useOrganisation() {
  const value = useContext(Context);
  if (!value)
    throw new Error("useOrganisation is used inside organisation settings");
  return value;
}

/**
 * A change on organisation settings: a toast when it lands, a friendly one
 * when it doesn't, and fresh data everywhere (other tabs included).
 */
export function useOrganisationAction<TInput = void, TResult = unknown>(
  run: (input: TInput) => Promise<TResult>,
  {
    success,
    onSuccess,
    onError,
  }: {
    success?: string | ((result: TResult, input: TInput) => string);
    onSuccess?: (result: TResult, input: TInput) => void | Promise<void>;
    /** Instead of the error toast, for errors shown in place. */
    onError?: (error: Error) => void;
  } = {},
) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: run,
    onSuccess: async (result, input) => {
      analytics.track("organisation_action_completed");
      publishAuthChange();
      await client.invalidateQueries();
      if (success)
        toast.success(
          typeof success === "function" ? success(result, input) : success,
        );
      await onSuccess?.(result, input);
    },
    onError: (error) =>
      onError ? onError(error) : toast.error(friendlyAuthError(error)),
  });
}
