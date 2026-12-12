import {
  type RoadmapAdminCreateInput,
  type RoadmapAdminUpdateInput,
  type RoadmapCommentInput,
  type RoadmapPublicQuery,
  type RoadmapSubmitInput,
  roadmapAdminBoardSchema,
  roadmapAdminItemSchema,
  roadmapAdminUpdateResultSchema,
  roadmapCommentSchema,
  roadmapItemDetailSchema,
  roadmapItemSchema,
  roadmapPublicListSchema,
  roadmapVoteResultSchema,
} from "@repo/contracts";
import { queryOptions } from "@tanstack/react-query";
import { api, post, remove } from "../../lib/api";

export const roadmapPublicKey = ["roadmap", "public"] as const;
export const roadmapDetailKey = (id: string) =>
  ["roadmap", "item", id] as const;
export const roadmapAdminKey = ["admin", "roadmap"] as const;

export function publicRoadmapOptions(query: RoadmapPublicQuery = {}) {
  const params = new URLSearchParams();
  if (query.status) params.set("status", query.status);
  if (query.category) params.set("category", query.category);
  if (query.q?.trim()) params.set("q", query.q.trim());
  if (query.sort) params.set("sort", query.sort);
  const qs = params.toString();
  return queryOptions({
    queryKey: [...roadmapPublicKey, query] as const,
    queryFn: ({ signal }) =>
      api(`/api/roadmap${qs ? `?${qs}` : ""}`, roadmapPublicListSchema, signal),
  });
}

export function roadmapItemDetailOptions(id: string) {
  return queryOptions({
    queryKey: roadmapDetailKey(id),
    queryFn: ({ signal }) =>
      api(
        `/api/roadmap/${encodeURIComponent(id)}`,
        roadmapItemDetailSchema,
        signal,
      ),
  });
}

export const adminRoadmapOptions = queryOptions({
  queryKey: roadmapAdminKey,
  queryFn: ({ signal }) =>
    api("/api/admin/roadmap", roadmapAdminBoardSchema, signal),
});

export function submitRoadmapItem(input: RoadmapSubmitInput) {
  return post("/api/roadmap", roadmapItemSchema, input, "POST");
}

export function toggleRoadmapVote(id: string) {
  return post(
    `/api/roadmap/${encodeURIComponent(id)}/vote`,
    roadmapVoteResultSchema,
    {},
    "POST",
  );
}

export function addRoadmapComment(id: string, input: RoadmapCommentInput) {
  return post(
    `/api/roadmap/${encodeURIComponent(id)}/comments`,
    roadmapCommentSchema,
    input,
    "POST",
  );
}

export function adminCreateRoadmapItem(input: RoadmapAdminCreateInput) {
  return post("/api/admin/roadmap", roadmapAdminItemSchema, input, "POST");
}

export function adminUpdateRoadmapItem(
  id: string,
  input: RoadmapAdminUpdateInput,
) {
  return post(
    `/api/admin/roadmap/${encodeURIComponent(id)}`,
    roadmapAdminUpdateResultSchema,
    input,
    "PATCH",
  );
}

export function adminDeleteRoadmapItem(id: string) {
  return remove(`/api/admin/roadmap/${encodeURIComponent(id)}`);
}
