/**
 * Community service coordinator and public facade (PRD 102, 118, 120, 124).
 *
 * Composes the domain sub-modules (scope, helpers, preferences, join, polls,
 * chat, notifications, queue, feeds, posts, moderation, digests, admin) and
 * re-exports every public type and helper so external callers depend only on
 * `modules/community/service.js`.
 */
import type { Database } from "@repo/db";
import type { AnalyticsSink } from "../analytics/analytics.js";
import type { Profiles } from "../members/profiles.js";
import { createPolls, type Polls } from "../polls/service.js";
import type { Realtime } from "../realtime/hub.js";
import { createCommunityAdmin } from "./admin.js";
import { createCommunityChat } from "./chat.js";
import { createCommunityDigests } from "./digests.js";
import { createCommunityFeeds } from "./feeds.js";
import { createCommunityHelpers } from "./helpers.js";
import { createCommunityJoin } from "./join.js";
import { createLinkPreviewer, type LinkPreviewer } from "./link-preview.js";
import { createCommunityModeration } from "./moderation.js";
import { createCommunityNotifications } from "./notifications.js";
import { createCommunityPolls } from "./polls.js";
import { createCommunityPosts } from "./posts.js";
import { createCommunityPreferences } from "./preferences.js";
import { createCommunityQueue } from "./queue.js";
import { createCommunityScope } from "./scope.js";
import {
  type CommunityRuntime,
  moderatesAll,
  moderatesSomewhere,
} from "./shared.js";

export {
  bannedText,
  type CommunityModerationAction,
  type CommunityPerson,
  CommunityRefusal,
  type CommunityScope,
  type CommunitySearchFound,
  isLive,
  joinGate,
  joinStateOf,
  letIn,
  letIntoCommunity,
  lockOf,
  titleOf,
} from "./shared.js";

export function createCommunity(
  db: Database,
  {
    preview = createLinkPreviewer(),
    now = () => new Date(),
    profiles,
    mailReady: givenMailReady,
    membersHomePath,
    polls: givenPolls,
    analytics,
  }: {
    preview?: LinkPreviewer;
    now?: () => Date;
    // Member profiles (PRD 101, part A2): how each author shows.
    profiles?: Pick<Profiles, "cards">;
    /** Whether the site can send email now (PRD 100's provider, unblocked). */
    mailReady?: () => Promise<boolean>;
    /** Members' home's address, which the community's can't sit above. */
    membersHomePath?: () => Promise<string>;
    /** Polls' votes (PRD 120). */
    polls?: Polls;
    analytics?: AnalyticsSink;
  } = {},
) {
  const polls = givenPolls ?? createPolls(db, { now });
  // The newsletter is made after the community: it says later (`connect`).
  let mailReady = givenMailReady ?? (async () => false);
  // The real-time channel (PRD 118), made after it too: chat spaces' live
  // events go out on it once it's connected.
  let liveChannel: Pick<Realtime, "publish"> | null = null;

  const runtime: CommunityRuntime = {
    db,
    now,
    preview,
    profiles,
    polls,
    membersHomePath,
    getMailReady: () => mailReady,
    getLiveChannel: () => liveChannel,
    analytics,
  };

  const scope = createCommunityScope(runtime);
  const helpers = createCommunityHelpers(runtime, scope);
  const prefs = createCommunityPreferences(runtime, scope);
  const join = createCommunityJoin(runtime, scope);
  const pollsService = createCommunityPolls(runtime, helpers);
  const chatService = createCommunityChat(runtime, scope, helpers);
  const notifs = createCommunityNotifications(runtime, scope, helpers, prefs);
  const queueService = createCommunityQueue(runtime, scope, helpers, join);
  const feeds = createCommunityFeeds(
    runtime,
    scope,
    helpers,
    pollsService,
    queueService,
  );
  const posts = createCommunityPosts(
    runtime,
    scope,
    helpers,
    prefs,
    notifs,
    pollsService,
    chatService,
  );
  const moderation = createCommunityModeration(
    runtime,
    helpers,
    notifs,
    chatService,
  );
  const digests = createCommunityDigests(runtime, scope, helpers, queueService);
  const admin = createCommunityAdmin(
    runtime,
    scope,
    join,
    pollsService,
    queueService,
  );

  return {
    settings: scope.settings,
    scopeFor: scope.scopeFor,
    /**
     * Someone's scope for a real-time check, built at most every two
     * seconds per person (an event's live room, PRD 118 part C).
     */
    hearingScope: chatService.hearingScope,
    authors: helpers.authors,
    /**
     * Whether someone's next words in a space wait for a moderator: "Hold
     * new members' first post" is on and none of theirs has gone live. An
     * event's live room refuses them until one has.
     */
    firstPostWaits: helpers.holds,

    /**
     * Whether the site can send email, once the newsletter is made; the
     * real-time channel, once it's made, for chat spaces' live events and
     * who may hear them.
     */
    connect(more: {
      mailReady?: () => Promise<boolean>;
      realtime?: Pick<Realtime, "publish" | "authorise">;
    }) {
      if (more.mailReady) mailReady = more.mailReady;
      if (more.realtime) {
        liveChannel = more.realtime;
        more.realtime.authorise("space", chatService.hearsChat);
      }
    },

    pageAt: scope.pageAt,

    /* Reading */
    overview: feeds.overview,
    feed: feeds.feed,
    thread: feeds.thread,
    search: feeds.search,
    reactors: feeds.reactors,
    history: feeds.history,
    mentionable: feeds.mentionable,
    chat: chatService.chat,
    readChat: chatService.readChat,

    /* Writing */
    createPost: posts.createPost,
    edit: posts.edit,
    reply: posts.reply,

    /* PRD 120: polls */
    votePoll: pollsService.votePoll,
    closePoll: pollsService.closePoll,
    pollTally: pollsService.pollTally,

    react: posts.react,
    setAnswer: posts.setAnswer,
    read: feeds.read,
    visit: feeds.visit,

    /* Moderation */
    moderate: moderation.moderate,
    move: moderation.move,
    moderatesAnywhere: moderatesSomewhere,
    /** Admins and moderators of every space: who sees reported messages. */
    moderatesAll,
    approve: moderation.approve,
    decline: moderation.decline,

    /* PRD 124, part A: asking to join */
    askToJoin: join.askToJoin,
    decideJoin: join.decideJoin,

    /* Part A2: a member's settings */
    preferences: prefs.preferences,
    savePreferences: prefs.savePreferences,
    turnOff: prefs.turnOff,

    /* Part A2: reports and queue */
    report: moderation.report,
    dismissReports: moderation.dismissReports,
    queue: queueService.queue,

    /* Part A2: mutes and bans */
    mute: moderation.mute,
    unmute: moderation.unmute,
    ban: moderation.ban,
    unban: moderation.unban,

    /* Part A2: agents' drafts */
    createDraft: admin.createDraft,
    discardDraft: admin.discardDraft,
    takeDraft: admin.takeDraft,
    hasOpenReports: moderation.hasOpenReports,

    /* Part A2: the week and the digest */
    week: digests.week,
    analytics: digests.analytics,
    digestFor: digests.digestFor,

    /* The bell */
    notifications: notifs.notifications,
    unreadCount: notifs.unreadCount,
    readNotifications: notifs.readNotifications,

    /* Admin → Community */
    admin: admin.admin,
    saveSpace: admin.saveSpace,
    deleteSpace: admin.deleteSpace,
    saveGroup: admin.saveGroup,
    deleteGroup: admin.deleteGroup,
    saveLayout: admin.saveLayout,
    addModerator: admin.addModerator,
    removeModerator: admin.removeModerator,
    saveSettings: admin.saveSettings,
  };
}

export type Community = ReturnType<typeof createCommunity>;

/**
 * Whether someone can read a space now: a members' event ticket for a
 * space's members (PRD 147, part B2b) asks this.
 */
export const readsSpaceNow =
  (community: Pick<Community, "hearingScope">) =>
  async (userId: string, spaceId: string) =>
    !!(await community.hearingScope(userId))?.byId.get(spaceId)?.open;
