/*
 * Admin → Support's team reads and writes (PRD 143): the saved replies
 * every admin shares, and how new conversations are shared out (Nobody or
 * Round robin, and who's available). The routes and shapes are in
 * packages/contracts/src/support-team.ts.
 */
import {
  type SupportSavedReplyInput,
  type SupportSavedReplyPatch,
  type SupportTeamInput,
  supportSavedRepliesSchema,
  supportSavedReplySchema,
  supportTeamSchema,
} from "@repo/contracts";
import { queryOptions } from "@tanstack/react-query";
import { api, post, remove } from "../../../lib/api";
import { supportKey } from "./queries";

const replies = "/api/admin/support/replies";
const reply = (id: string) => `${replies}/${encodeURIComponent(id)}`;

export const savedRepliesKey = [...supportKey, "replies"] as const;
export const teamKey = [...supportKey, "team"] as const;

export const savedRepliesOptions = queryOptions({
  queryKey: savedRepliesKey,
  queryFn: ({ signal }) => api(replies, supportSavedRepliesSchema, signal),
  select: (data) => data.replies,
  // The composer's `/` reads them often; edits here refresh them anyway.
  staleTime: 5 * 60_000,
});
export const createSavedReply = (input: SupportSavedReplyInput) =>
  post(replies, supportSavedReplySchema, input);
export const updateSavedReply = (id: string, input: SupportSavedReplyPatch) =>
  post(reply(id), supportSavedReplySchema, input, "PATCH");
export const deleteSavedReply = (id: string) => remove(reply(id));

export const supportTeamOptions = queryOptions({
  queryKey: teamKey,
  queryFn: ({ signal }) =>
    api("/api/admin/support/team", supportTeamSchema, signal),
});
export const saveSupportTeam = (input: SupportTeamInput) =>
  post("/api/admin/support/team", supportTeamSchema, input, "PUT");
