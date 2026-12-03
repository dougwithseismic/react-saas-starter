/*
 * Members' home (PRD 101, part A): the signed-in member's own home, read
 * fresh on every visit (it carries download links that expire), and the
 * landing choice the sign-in form reads. A signed-out visitor's home is
 * null: the page's blocks show the sign-in prompt.
 */
import {
  type MemberEmail,
  type MembersHome,
  type MyProfile,
  membersHomePageSlug,
  membersHomeSchema,
  membersHomeSiteSchema,
  myProfileSchema,
  type ProfileView,
  profileViewSchema,
  siteBlockNames,
} from "@repo/contracts";
import { queryOptions } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { ApiError } from "../../lib/auth-client";
import { queryClient } from "../../lib/query-client";

export const membersHomeKey = ["members-home"] as const;

export const membersHomeOptions = queryOptions({
  queryKey: membersHomeKey,
  queryFn: async ({ signal }): Promise<MembersHome | null> => {
    try {
      return await api("/api/members/home", membersHomeSchema, signal);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) return null;
      throw error;
    }
  },
  staleTime: 0,
  retry: false,
});

/**
 * Members' home's address, where a sign-in from the site lands, and whether
 * members' home is ready (until then, sign-ins land in the app).
 */
export const membersLandingOptions = queryOptions({
  queryKey: ["members-landing"],
  queryFn: ({ signal }) =>
    api("/api/site/members-home", membersHomeSiteSchema, signal),
  staleTime: 60_000,
  retry: false,
});

/*
 * Member profiles (PRD 101, part A2): the member's own (null when signed
 * out), and anyone's at a handle as this visitor may see it (null when
 * there's none they may see). Both read fresh: who's looking decides.
 */
export const myProfileKey = ["member-profile"] as const;
export const myProfileOptions = queryOptions({
  queryKey: myProfileKey,
  queryFn: async ({ signal }): Promise<MyProfile | null> => {
    try {
      return await api("/api/members/profile", myProfileSchema, signal);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) return null;
      throw error;
    }
  },
  staleTime: 0,
  retry: false,
});

export const profileViewOptions = (handle: string) =>
  queryOptions({
    queryKey: ["member-profile-view", handle],
    queryFn: async ({ signal }): Promise<ProfileView | null> => {
      try {
        return await api(
          `/api/members/profiles/${encodeURIComponent(handle)}`,
          profileViewSchema,
          signal,
        );
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) return null;
        throw error;
      }
    },
    staleTime: 0,
    retry: false,
  });

/** After a save: the form and every profile page show what was saved. */
export function setMyProfile(profile: MyProfile) {
  queryClient.setQueryData(myProfileKey, profile);
  void queryClient.invalidateQueries({ queryKey: ["member-profile-view"] });
}

/** After a newsletter change: the home shows the subscription it returned. */
export function setMemberEmail(email: MemberEmail) {
  queryClient.setQueryData(membersHomeKey, (home: MembersHome | null) =>
    home ? { ...home, email } : home,
  );
}

const memberBlocks = new Set<string>(
  siteBlockNames.filter((name) => name.startsWith("Members")),
);

type Node = { type?: { resolvedName?: string } } | null;

/** Whether a page draws the member's home: the system page, or its blocks. */
export function showsMembersHome(slug: string | undefined, content: unknown) {
  if (slug === membersHomePageSlug) return true;
  if (!content || typeof content !== "object") return false;
  return Object.values(content as Record<string, Node>).some((node) =>
    memberBlocks.has(node?.type?.resolvedName ?? ""),
  );
}

/**
 * Loads the member's home with the page, so a server render draws it for
 * them (with their cookie) and a navigation shows it whole. A failure
 * leaves the blocks to ask again.
 */
export function prefetchMembersHome(
  slug: string | undefined,
  content: unknown,
  preload: boolean,
) {
  if (preload || !showsMembersHome(slug, content)) return [];
  return [
    queryClient
      .fetchQuery({ ...membersHomeOptions, staleTime: 0 })
      .catch(() => undefined),
  ];
}
