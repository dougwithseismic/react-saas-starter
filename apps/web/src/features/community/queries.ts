/*
 * The community's remote data (PRD 102, part A1): what a member can read,
 * the feeds, a thread, search and the bell, and the writes that change
 * them. Everything is read with the member's own session, so nothing here
 * is rendered on the server: the block waits for the browser.
 */
import {
  adminCommunityEventSchema,
  adminCommunityEventsSchema,
  adminCommunitySchema,
  adminMemberPointsSchema,
  adminPointsSearchSchema,
  type CommunityAnalytics,
  type CommunityDirectoryQuery,
  type CommunityEventEdit,
  type CommunityEventInput,
  type CommunityLayout,
  type CommunityLevels,
  type CommunityMuteInput,
  type CommunityPostEdit,
  type CommunityPostInput,
  type CommunityPreferencesInput,
  type CommunityPushSubscription,
  type CommunityReplyInput,
  type CommunityReportInput,
  type CommunityResolution,
  type CommunitySettingsInput,
  communityAnalyticsSchema,
  communityCalendarFeedSchema,
  communityChatSchema,
  communityDirectorySchema,
  communityEventAttendeesSchema,
  communityEventSchema,
  communityEventsSchema,
  communityFeedSchema,
  communityHistorySchema,
  communityImageSchema,
  communityLevelsSchema,
  communityLevelsViewSchema,
  communityMentionCandidatesSchema,
  communityNotificationCountSchema,
  communityNotificationsSchema,
  communityOverviewSchema,
  communityPreferencesSchema,
  communityPushKeySchema,
  communityQueueSchema,
  communityReactorsSchema,
  communitySearchSchema,
  communitySettingsSchema,
  communityThreadSchema,
  communityUnsubscribeSchema,
  type EventChangeScope,
  type EventRoomAction,
  type EventRoomMessageInput,
  eventRoomSchema,
  type JoinDecision,
  type JoinRequestInput,
  joinDecisionResultSchema,
  joinStateSchema,
  type LeaderboardWindow,
  type PointAdjustmentInput,
  type ProfileFieldInput,
  pointFlagsSchema,
  pollTallySchema,
  pollViewSchema,
  profileFieldListSchema,
  profileFieldSchema,
  type ReactionKey,
  type RsvpChoice,
  reactionCountSchema,
  type SpaceInput,
} from "@repo/contracts";
import {
  infiniteQueryOptions,
  type QueryClient,
  queryOptions,
} from "@tanstack/react-query";
import { z } from "zod";
import { api, post, remove } from "../../lib/api";
import { ApiError } from "../../lib/auth-client";
import { adminKey } from "../admin/queries";
import { queryString } from "../store/queries";

export const communityKey = ["community"] as const;
const base = "/api/community";
/** Try again after a server's error, twice; never after a refusal. */
export const retryServerErrors = (count: number, error: Error) =>
  !(error instanceof ApiError && error.status < 500) && count < 2;
const postApi = (id: string) => `${base}/posts/${encodeURIComponent(id)}`;
const ok = z.object({ ok: z.literal(true) });

export const overviewOptions = queryOptions({
  queryKey: [...communityKey, "overview"],
  queryFn: ({ signal }) => api(base, communityOverviewSchema, signal),
  staleTime: 15_000,
});

export const feedOptions = (space: string | null) =>
  infiniteQueryOptions({
    queryKey: [...communityKey, "feed", space],
    queryFn: ({ signal, pageParam }) =>
      api(
        `${base}/feed${queryString({ space, cursor: pageParam })}`,
        communityFeedSchema,
        signal,
      ),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.next ?? undefined,
    staleTime: 15_000,
    retry: retryServerErrors,
  });

/** A chat space's messages (PRD 118, part B): pages back from the newest. */
export const chatKey = (space: string) =>
  [...communityKey, "chat", space] as const;
export const chatOptions = (space: string) =>
  infiniteQueryOptions({
    queryKey: chatKey(space),
    queryFn: ({ signal, pageParam }) =>
      api(
        `${base}/spaces/${encodeURIComponent(space)}/chat${queryString({ before: pageParam })}`,
        communityChatSchema,
        signal,
      ),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.older ?? undefined,
    retry: retryServerErrors,
  });

/** A thread, read again every 15 seconds while it's open (part A2). */
export const threadOptions = (postId: string) =>
  queryOptions({
    queryKey: [...communityKey, "thread", postId],
    queryFn: ({ signal }) =>
      api(postApi(postId), communityThreadSchema, signal),
    refetchInterval: 15_000,
    retry: retryServerErrors,
  });

/**
 * A feed's newest posts, polled every 30 seconds (part A2), so the page can
 * offer "New activity" without moving what the member is reading.
 */
export const feedHeadOptions = (space: string | null) =>
  queryOptions({
    queryKey: [...communityKey, "feed-head", space],
    queryFn: ({ signal }) =>
      api(`${base}/feed${queryString({ space })}`, communityFeedSchema, signal),
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
    retry: false,
  });

/** The member's notification settings (part A2). */
export const preferencesOptions = queryOptions({
  queryKey: [...communityKey, "preferences"],
  queryFn: ({ signal }) =>
    api(`${base}/preferences`, communityPreferencesSchema, signal),
});

/** Reports, held posts and mutes in the spaces the viewer moderates. */
export const moderationOptions = queryOptions({
  queryKey: [...communityKey, "moderation"],
  queryFn: ({ signal }) =>
    api(`${base}/moderation`, communityQueueSchema, signal),
  refetchInterval: 60_000,
});

export const searchOptions = (q: string) =>
  queryOptions({
    queryKey: [...communityKey, "search", q],
    queryFn: ({ signal }) =>
      api(`${base}/search${queryString({ q })}`, communitySearchSchema, signal),
    enabled: q.trim().length > 0,
  });

export const reactorsOptions = (postId: string) =>
  queryOptions({
    queryKey: [...communityKey, "reactors", postId],
    queryFn: ({ signal }) =>
      api(`${postApi(postId)}/reactions`, communityReactorsSchema, signal),
  });

export const historyOptions = (postId: string) =>
  queryOptions({
    queryKey: [...communityKey, "history", postId],
    queryFn: ({ signal }) =>
      api(`${postApi(postId)}/history`, communityHistorySchema, signal),
  });

/** The bell's number: polled, and again whenever the tab comes back. */
export const notificationCountOptions = queryOptions({
  queryKey: [...communityKey, "notifications", "count"],
  queryFn: ({ signal }) =>
    api(
      `${base}/notifications/count`,
      communityNotificationCountSchema,
      signal,
    ),
  refetchInterval: 60_000,
  refetchOnWindowFocus: true,
  retry: false,
});

export const notificationsOptions = queryOptions({
  queryKey: [...communityKey, "notifications", "list"],
  queryFn: ({ signal }) =>
    api(`${base}/notifications`, communityNotificationsSchema, signal),
  retry: false,
});

export const adminCommunityOptions = queryOptions({
  queryKey: [...adminKey, "community"],
  queryFn: ({ signal }) =>
    api("/api/admin/community", adminCommunitySchema, signal),
});

export const communityAnalyticsOptions = queryOptions({
  queryKey: [...adminKey, "community", "analytics"],
  queryFn: ({ signal }): Promise<CommunityAnalytics> =>
    api("/api/admin/community/analytics", communityAnalyticsSchema, signal),
});

/** Everything the community shows, read again after a change. */
export function refreshCommunity(client: QueryClient) {
  return client.invalidateQueries({ queryKey: communityKey });
}

/* Writes --------------------------------------------------------------- */

export const visitCommunity = () => post(`${base}/visit`, ok);
export const markThreadRead = (postId: string) =>
  post(`${postApi(postId)}/read`, ok);
export const markChatRead = (space: string) =>
  post(`${base}/spaces/${encodeURIComponent(space)}/chat/read`, ok);

export const createPost = (
  space: string,
  input: Required<Omit<CommunityPostInput, "link" | "poll">> & {
    link: string | null;
    poll: CommunityPostInput["poll"];
  },
) =>
  post(
    `${base}/spaces/${encodeURIComponent(space)}/posts`,
    z.object({ id: z.string(), space: z.string(), held: z.boolean() }),
    input,
  );

export const editPost = (postId: string, input: CommunityPostEdit) =>
  post(
    postApi(postId),
    z.object({ id: z.string(), editedAt: z.string().nullable() }),
    input,
    "PATCH",
  );

export const replyTo = (postId: string, input: Required<CommunityReplyInput>) =>
  post(
    `${postApi(postId)}/replies`,
    z.object({ id: z.string(), postId: z.string(), held: z.boolean() }),
    input,
  );

export const react = (postId: string, key: ReactionKey, on: boolean) => {
  const path = `${postApi(postId)}/reactions/${key}`;
  const counts = z.array(reactionCountSchema);
  return on ? post(path, counts, {}, "PUT") : remove(path, counts);
};

export type ModerationAction =
  | "hide"
  | "unhide"
  | "delete"
  | "restore"
  | "pin"
  | "unpin"
  | "close"
  | "reopen";

export function moderate(postId: string, action: ModerationAction) {
  const path = postApi(postId);
  switch (action) {
    case "delete":
      return remove(path, ok);
    case "restore":
      return post(`${path}/restore`, ok);
    case "hide":
      return post(`${path}/hide`, ok);
    case "unhide":
      return remove(`${path}/hide`, ok);
    case "pin":
      return post(`${path}/pin`, ok);
    case "unpin":
      return remove(`${path}/pin`, ok);
    case "close":
      return post(`${path}/close`, ok);
    case "reopen":
      return remove(`${path}/close`, ok);
  }
}

export const movePost = (postId: string, spaceId: string) =>
  post(`${postApi(postId)}/move`, z.object({ space: z.string() }), {
    spaceId,
  });

/* PRD 120: polls ----------------------------------------------------------- */

/** A vote in a post's poll, in place of the member's last; none takes it back. */
export const votePoll = (postId: string, choices: string[]) =>
  post(`${postApi(postId)}/poll`, pollViewSchema, { choices }, "PUT");

/** Closes a post's poll now: its author or a moderator. */
export const closePoll = (postId: string) =>
  post(`${postApi(postId)}/poll/close`, pollViewSchema);

/** Who voted for what, for the space's moderators. */
export const pollResultsOptions = (postId: string) =>
  queryOptions({
    queryKey: [...communityKey, "poll-results", postId],
    queryFn: ({ signal }) =>
      api(`${postApi(postId)}/poll/results`, pollTallySchema, signal),
    staleTime: 0,
  });

export const setAnswer = (postId: string, replyId: string | null) => {
  const answer = z.object({ answerId: z.string().nullable() });
  return replyId
    ? post(`${postApi(postId)}/answer`, answer, { replyId }, "PUT")
    : remove(`${postApi(postId)}/answer`, answer);
};

/* Part A2: settings, reports and moderation ------------------------------- */

export const savePreferences = (input: CommunityPreferencesInput) =>
  post(`${base}/preferences`, communityPreferencesSchema, input, "PUT");

/** An email's "turn these off" link, with no sign-in (the token proves it). */
export const unsubscribeCommunity = (token: string) =>
  post(`${base}/email/unsubscribe`, communityUnsubscribeSchema, { token });

export const reportPost = (postId: string, input: CommunityReportInput) =>
  post(`${postApi(postId)}/report`, z.object({ already: z.boolean() }), input);

export const approvePost = (postId: string) =>
  post(`${postApi(postId)}/approve`, ok);
export const declinePost = (postId: string) =>
  post(`${postApi(postId)}/decline`, ok);

export const resolveReports = (postId: string, action: CommunityResolution) =>
  post(`${base}/moderation/${encodeURIComponent(postId)}`, ok, { action });

export const muteMember = (input: CommunityMuteInput) =>
  post(
    `${base}/mutes`,
    z.object({ id: z.string(), userId: z.string() }),
    input,
  );
export const unmuteMember = (muteId: string) =>
  remove(`${base}/mutes/${encodeURIComponent(muteId)}`, ok);

/* Asking to join (PRD 124, part A) ------------------------------------ */

/** Asks to join the community, or the space at this address. */
export const askToJoin = (space: string | null, input: JoinRequestInput) =>
  post(
    space ? `${base}/spaces/${encodeURIComponent(space)}/join` : `${base}/join`,
    joinStateSchema,
    input,
  );

/** A moderator's or admin's decision on a request in the queue. */
export const decideJoin = (id: string, action: JoinDecision) =>
  post(
    `${base}/join-requests/${encodeURIComponent(id)}/${action}`,
    joinDecisionResultSchema,
  );

export const readNotifications = (ids?: string[]) =>
  post(`${base}/notifications/read`, ok, ids ? { ids } : {});

/* Notifications on this device (part D) ------------------------------- */

/** Whether the site sends web push, and the key a browser subscribes with. */
export const pushKeyOptions = queryOptions({
  queryKey: [...communityKey, "push"],
  queryFn: ({ signal }) => api(`${base}/push`, communityPushKeySchema, signal),
  staleTime: 5 * 60_000,
});

export const subscribePush = (subscription: CommunityPushSubscription) =>
  post(`${base}/push/subscriptions`, ok, subscription);

export const unsubscribePush = (endpoint: string) =>
  post(`${base}/push/subscriptions`, ok, { endpoint }, "DELETE");

export const searchMembers = (space: string, q: string, signal: AbortSignal) =>
  api(
    `${base}/members${queryString({ space, q })}`,
    communityMentionCandidatesSchema,
    signal,
  );

/* Admin → Community ------------------------------------------------------- */

const adminBase = "/api/admin/community";
const made = z.object({ id: z.string() });
const one = (kind: string, id: string) =>
  `${adminBase}/${kind}/${encodeURIComponent(id)}`;

export const adminCommunity = {
  saveSpace: (id: string | null, input: SpaceInput) =>
    id
      ? post(one("spaces", id), made, input, "PATCH")
      : post(`${adminBase}/spaces`, made, input),
  deleteSpace: (id: string) => remove(one("spaces", id), ok),
  saveGroup: (id: string | null, name: string) =>
    id
      ? post(one("groups", id), made, { name }, "PATCH")
      : post(`${adminBase}/groups`, made, { name }),
  deleteGroup: (id: string) => remove(one("groups", id), ok),
  saveLayout: (layout: CommunityLayout) =>
    post(`${adminBase}/layout`, ok, layout, "PUT"),
  addModerator: (email: string, spaceId: string | null) =>
    post(`${adminBase}/moderators`, made, { email, spaceId }),
  removeModerator: (id: string) => remove(one("moderators", id), ok),
  saveSettings: (settings: CommunitySettingsInput) =>
    post(`${adminBase}/settings`, communitySettingsSchema, settings, "PUT"),
  ban: (input: { userId?: string; email?: string; reason?: string }) =>
    post(`${adminBase}/bans`, z.object({ userId: z.string() }), input),
  unban: (userId: string) => remove(one("bans", userId), ok),
  publishDraft: (id: string) =>
    post(
      `${one("drafts", id)}/publish`,
      z.object({ id: z.string(), space: z.string() }),
    ),
  discardDraft: (id: string) => remove(one("drafts", id), ok),
  addPage: () =>
    post(`${adminBase}/page`, z.object({ added: z.array(z.string()) })),
};

/* Profile fields (PRD 124, part A), in Admin → Community ------------------ */

const fieldsBase = "/api/admin/members/profile-fields";

export const profileFieldsOptions = queryOptions({
  queryKey: [...adminKey, "profile-fields"],
  queryFn: ({ signal }) => api(fieldsBase, profileFieldListSchema, signal),
});

export const adminProfileFields = {
  save: (id: string | null, input: ProfileFieldInput) =>
    id
      ? post(
          `${fieldsBase}/${encodeURIComponent(id)}`,
          profileFieldSchema,
          input,
          "PATCH",
        )
      : post(fieldsBase, profileFieldSchema, input),
  remove: (id: string) => remove(`${fieldsBase}/${encodeURIComponent(id)}`, ok),
  reorder: (ids: string[]) =>
    post(`${fieldsBase}/order`, profileFieldListSchema, { ids }, "PUT"),
};

/** Uploads an image for a post, with progress (fetch can't report it). */
export function uploadCommunityImage(
  file: File,
  {
    onProgress,
    signal,
  }: { onProgress?: (fraction: number) => void; signal?: AbortSignal } = {},
) {
  return new Promise<z.infer<typeof communityImageSchema>>(
    (resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open("POST", `${base}/images${queryString({ filename: file.name })}`);
      xhr.withCredentials = true;
      xhr.setRequestHeader("Accept", "application/json");
      xhr.setRequestHeader("Content-Type", "application/octet-stream");
      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable) onProgress?.(event.loaded / event.total);
      };
      xhr.onload = () => {
        let body: unknown = null;
        try {
          body = JSON.parse(xhr.responseText);
        } catch {}
        if (xhr.status >= 200 && xhr.status < 300) {
          const parsed = communityImageSchema.safeParse(body);
          if (parsed.success) return resolve(parsed.data);
        }
        const message = (body as { error?: { message?: string } } | null)?.error
          ?.message;
        reject(
          new ApiError(
            message ?? `${file.name} couldn't be uploaded. Try again.`,
            xhr.status,
          ),
        );
      };
      xhr.onerror = () =>
        reject(
          new ApiError(
            "The image didn't reach the server. Check your connection and try again.",
            0,
          ),
        );
      xhr.onabort = () =>
        reject(new DOMException("The upload was cancelled", "AbortError"));
      signal?.addEventListener("abort", () => xhr.abort(), { once: true });
      xhr.send(file);
    },
  );
}

/* Part B: events ----------------------------------------------------------- */

const eventApi = (id: string) => `${base}/events/${encodeURIComponent(id)}`;
const adminEventApi = (id: string) =>
  `/api/admin/community/events/${encodeURIComponent(id)}`;

/** What's on and coming up, and the last past events. */
export const eventsOptions = queryOptions({
  queryKey: [...communityKey, "events"],
  queryFn: ({ signal }) => api(`${base}/events`, communityEventsSchema, signal),
  staleTime: 30_000,
});

/**
 * One event, read again each minute while it's open so its meeting link
 * shows when the doors open.
 */
/** Every event's page, to refresh after an admin's change. */
export const eventKey = [...communityKey, "event"] as const;
export const eventOptions = (id: string) =>
  queryOptions({
    queryKey: [...eventKey, id],
    queryFn: ({ signal }) => api(eventApi(id), communityEventSchema, signal),
    refetchInterval: (query) =>
      query.state.data &&
      (query.state.data.status === "upcoming" ||
        query.state.data.status === "live")
        ? 60_000
        : false,
    retry: retryServerErrors,
  });

/** `forSeries`: the answer for every date of its series, now and to come. */
export const rsvpEvent = (id: string, choice: RsvpChoice, forSeries = false) =>
  post(
    `${eventApi(id)}/rsvp`,
    communityEventSchema,
    { choice, forSeries },
    "PUT",
  );

/**
 * An online event's live room (PRD 118, part C). Signed-in members say
 * they're there every 30 seconds, which answers with the room; signed out,
 * the stream isn't open to them, so the room is read again on a timer.
 */
export const roomOptions = (id: string) =>
  queryOptions({
    queryKey: [...eventKey, id, "room"],
    queryFn: ({ signal }) =>
      api(`${eventApi(id)}/room`, eventRoomSchema, signal),
    refetchInterval: (query) =>
      query.state.data?.open && !query.state.data.can.attend ? 20_000 : false,
    retry: retryServerErrors,
  });

const roomMessageApi = (id: string, messageId: string) =>
  `${eventApi(id)}/room/messages/${encodeURIComponent(messageId)}`;
export const room = {
  send: (id: string, input: EventRoomMessageInput) =>
    post(`${eventApi(id)}/room/messages`, eventRoomSchema, input),
  remove: (id: string, messageId: string) =>
    remove(roomMessageApi(id, messageId), eventRoomSchema),
  moderate: (id: string, messageId: string, action: EventRoomAction) =>
    post(`${roomMessageApi(id, messageId)}/moderate`, eventRoomSchema, {
      action,
    }),
  vote: (id: string, messageId: string, on: boolean) =>
    on
      ? post(
          `${roomMessageApi(id, messageId)}/vote`,
          eventRoomSchema,
          {},
          "PUT",
        )
      : remove(`${roomMessageApi(id, messageId)}/vote`, eventRoomSchema),
  here: (id: string) => post(`${eventApi(id)}/room/presence`, eventRoomSchema),
};

/** The event's calendar file, to download. */
export const eventIcsHref = (id: string) => `${eventApi(id)}/ics`;

/** The member's private calendar feed address; `reset` makes a new one. */
export const calendarFeed = (reset = false) =>
  post(`${base}/calendar`, communityCalendarFeedSchema, { reset });

export const adminEventsOptions = queryOptions({
  queryKey: [...adminKey, "community", "events"],
  queryFn: ({ signal }) =>
    api("/api/admin/community/events", adminCommunityEventsSchema, signal),
});

export const attendeesOptions = (id: string) =>
  queryOptions({
    queryKey: [...adminKey, "community", "events", id, "attendees"],
    queryFn: ({ signal }) =>
      api(
        `${adminEventApi(id)}/attendees`,
        communityEventAttendeesSchema,
        signal,
      ),
  });

export const adminEvents = {
  create: (input: CommunityEventInput) =>
    post("/api/admin/community/events", adminCommunityEventSchema, input),
  update: (id: string, edit: CommunityEventEdit) =>
    post(adminEventApi(id), adminCommunityEventSchema, edit, "PATCH"),
  /** `following`: this date of a series and the ones after it. */
  /** `refundTickets` refunds every paid ticket order (PRD 147, part B2b). */
  cancel: (id: string, applyTo: EventChangeScope, refundTickets = false) =>
    post(
      `${adminEventApi(id)}/cancel?applyTo=${applyTo}${refundTickets ? "&refundTickets=true" : ""}`,
      adminCommunityEventSchema,
    ),
  remove: (id: string, applyTo: EventChangeScope) =>
    remove(`${adminEventApi(id)}?applyTo=${applyTo}`, ok),
  replay: (id: string, target: { courseId: string; moduleId: string }) =>
    post(`${adminEventApi(id)}/replay`, adminCommunityEventSchema, target),
};

/* Part C: belonging --------------------------------------------------------- */

/** A page of the member directory, filtered as the address says. */
export const directoryOptions = (query: Partial<CommunityDirectoryQuery>) =>
  queryOptions({
    queryKey: [...communityKey, "directory", query],
    queryFn: ({ signal }) =>
      api(
        `${base}/directory${queryString(query)}`,
        communityDirectorySchema,
        signal,
      ),
    staleTime: 30_000,
    placeholderData: (previous) => previous,
    retry: retryServerErrors,
  });

/** The levels page and the leaderboard over a window. */
export const levelsOptions = (window: LeaderboardWindow) =>
  queryOptions({
    queryKey: [...communityKey, "levels", window],
    queryFn: ({ signal }) =>
      api(
        `${base}/levels${queryString({ window })}`,
        communityLevelsViewSchema,
        signal,
      ),
    staleTime: 30_000,
    placeholderData: (previous) => previous,
    retry: retryServerErrors,
  });

const pointsApi = `${adminBase}/points`;
export const adminLevelsOptions = queryOptions({
  queryKey: [...adminKey, "community", "levels"],
  queryFn: ({ signal }) =>
    api(`${adminBase}/levels`, communityLevelsSchema, signal),
});
/** Every member's points in admin, read again after a correction. */
export const pointsKey = [...adminKey, "community", "points"] as const;
export const pointsSearchOptions = (q: string) =>
  queryOptions({
    queryKey: [...pointsKey, "search", q],
    queryFn: ({ signal }) =>
      api(`${pointsApi}${queryString({ q })}`, adminPointsSearchSchema, signal),
    placeholderData: (previous) => previous,
  });
export const memberPointsOptions = (userId: string) =>
  queryOptions({
    queryKey: [...pointsKey, userId],
    queryFn: ({ signal }) =>
      api(one("points", userId), adminMemberPointsSchema, signal),
  });
export const pointFlagsOptions = queryOptions({
  queryKey: [...adminKey, "community", "point-flags"],
  queryFn: ({ signal }) =>
    api(`${adminBase}/point-flags`, pointFlagsSchema, signal),
});

export const adminPoints = {
  saveLevels: (levels: CommunityLevels) =>
    post(`${adminBase}/levels`, communityLevelsSchema, levels, "PUT"),
  adjust: (userId: string, input: PointAdjustmentInput) =>
    post(one("points", userId), adminMemberPointsSchema, input),
  dismissFlag: (a: string, b: string) =>
    post(`${adminBase}/point-flags/dismiss`, ok, { a, b }),
};

export { problemOf } from "../../lib/api";
