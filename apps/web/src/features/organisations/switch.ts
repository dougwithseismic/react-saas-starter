import { toast } from "@repo/ui";
import { redirect } from "@tanstack/react-router";
import { analytics } from "../../lib/analytics";
import { authClient, unwrap } from "../../lib/auth-client";
import { queryClient } from "../../lib/query-client";
import { friendlyAuthError } from "../auth/errors";
import { organisationsOptions, sessionOptions } from "../auth/queries";
import { withoutOrganisationParam } from "./tabs";

type Location = { pathname: string; searchStr: string; hash: string };

/** A switch that didn't happen, for the page to say so and offer a retry. */
export type SwitchFailure = { organisationId: string; message: string };

/**
 * The organisations you're in, fresh from the server when the cached list
 * doesn't have the one asked for (it may predate joining it).
 */
async function organisationsIncluding(id: string | null) {
  const cached = await queryClient
    .ensureQueryData(organisationsOptions)
    .catch(() => null);
  if (cached && (!id || cached.some((org) => org.id === id))) return cached;
  return queryClient
    .fetchQuery({ ...organisationsOptions, staleTime: 0 })
    .catch(() => cached);
}

/**
 * Before organisation settings open (PRD 90): a link naming an organisation
 * (`?organisationId=`) makes it the active one when you're in it, then
 * drops the parameter; without one, someone with no active organisation (or
 * one they've left) gets their first. A link to an organisation you're not
 * in opens the page, which says so; a switch the server refused comes back
 * as a failure, which the page shows with a retry.
 */
export async function settleActiveOrganisation(
  location: Location,
  wanted: string | undefined,
): Promise<SwitchFailure | null> {
  const session = await queryClient.ensureQueryData(sessionOptions);
  if (!session) return null;
  const activeId = session.session.activeOrganizationId ?? null;
  const tidy = () =>
    redirect({
      href: withoutOrganisationParam(
        location.pathname,
        location.searchStr,
        location.hash,
      ),
      replace: true,
    });
  if (wanted && wanted === activeId) throw tidy();
  const organisations = await organisationsIncluding(wanted ?? activeId);
  // The page shows the error, or that you're not in that organisation.
  if (!organisations) return null;
  const target = wanted
    ? organisations.find((org) => org.id === wanted)
    : organisations.some((org) => org.id === activeId)
      ? undefined
      : organisations[0];
  if (!target) return null;
  try {
    unwrap(
      await authClient.organization.setActive({ organizationId: target.id }),
    );
  } catch (error) {
    return { organisationId: target.id, message: friendlyAuthError(error) };
  }
  analytics.track("organisation_switched");
  await queryClient.invalidateQueries();
  if (!wanted) return null;
  toast(`Switched to ${target.name}`);
  throw tidy();
}
