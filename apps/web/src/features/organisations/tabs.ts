import { managesOrganization } from "@repo/contracts";

/**
 * Organisation settings' tabs (PRD 90), each its own address, always about
 * the active organisation. Billing and the audit log are for owners and
 * admins, single sign-on for owners only, as the server decides, so nobody
 * sees a tab they can't use.
 */
export const organisationTabs = [
  { id: "general", label: "General", path: "/organisation" },
  { id: "members", label: "Members", path: "/organisation/members" },
  {
    id: "billing",
    label: "Billing",
    path: "/organisation/billing",
    managers: true,
  },
  {
    id: "sso",
    label: "Single sign-on",
    path: "/organisation/sso",
    owners: true,
  },
  {
    id: "audit",
    label: "Audit log",
    path: "/organisation/audit",
    managers: true,
  },
  {
    id: "api",
    label: "API & Webhooks",
    path: "/organisation/api",
    managers: true,
  },
] as const;
export type OrganisationTab = (typeof organisationTabs)[number];
export type OrganisationTabId = OrganisationTab["id"];

const trimmed = (pathname: string) => pathname.replace(/\/+$/, "") || "/";

/** The tab an address shows, or null outside organisation settings. */
export function tabOf(pathname: string): OrganisationTabId | null {
  const path = trimmed(pathname);
  return organisationTabs.find((tab) => tab.path === path)?.id ?? null;
}

/**
 * The tabs someone with this role sees. The one they're on always shows, so
 * a member who followed a link to Billing still sees where they are.
 */
export function visibleTabs(
  role: string | null | undefined,
  current: OrganisationTabId | null = null,
) {
  return organisationTabs.filter((tab) => {
    if (tab.id === current) return true;
    if ("owners" in tab) return role === "owner";
    if ("managers" in tab) return managesOrganization(role);
    return true;
  });
}

const legacyTabs = new Set(["billing", "sso", "audit", "api"]);

/**
 * Where an address of the old Organisations page now lives:
 * `/organisations?organisationId=X#invite` is the Members tab of X,
 * `/organisations/X/billing?checkout=success` its Billing tab, and so on.
 * The organisation goes along as `organisationId`, which makes it the
 * active one on arrival; every other parameter and the hash are kept.
 */
export function legacyOrganisationHref(
  pathname: string,
  search: string,
  hash = "",
) {
  const params = new URLSearchParams(search);
  const fragment = hash.replace(/^#/, "");
  const parts = trimmed(pathname).split("/").filter(Boolean);
  // ["organisations", id?, tab?]
  const fromPath = parts[1] ? safeDecode(parts[1]) : null;
  const id = fromPath ?? params.get("organisationId");
  const tab = parts[2] && legacyTabs.has(parts[2]) ? parts[2] : null;
  const target = tab
    ? `/organisation/${tab}`
    : fragment === "invite"
      ? "/organisation/members"
      : "/organisation";
  const next = new URLSearchParams();
  if (id) next.set("organisationId", id);
  for (const [key, value] of params)
    if (key !== "organisationId") next.append(key, value);
  return withQuery(target, next, fragment);
}

/** The same address without `organisationId`, once it has been acted on. */
export function withoutOrganisationParam(
  pathname: string,
  search: string,
  hash = "",
) {
  const params = new URLSearchParams(search);
  params.delete("organisationId");
  return withQuery(pathname, params, hash.replace(/^#/, ""));
}

function withQuery(path: string, params: URLSearchParams, hash: string) {
  const query = params.toString();
  return `${path}${query ? `?${query}` : ""}${hash ? `#${hash}` : ""}`;
}

function safeDecode(value: string) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}
