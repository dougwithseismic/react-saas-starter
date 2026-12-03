import {
  type Annotation,
  type AnnotationCreate,
  type AnnotationList,
  annotationClearResultSchema,
  annotationFixResultSchema,
  annotationListSchema,
  annotationSchema,
  inboxSchema,
} from "@repo/contracts";
import {
  type QueryClient,
  queryOptions,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import { z } from "zod";
import { api, post } from "../../../lib/api";
import { adminKey } from "../../admin/queries";

/*
 * Notes on components (PRD 111) and the inbox, through the admin API. An
 * agent's work moves a note along, so an open list looks again now and
 * then; what the admin does here updates it at once.
 */

const base = "/api/admin/design/annotations";
const notesKey = [...adminKey, "design", "annotations"] as const;
const inboxKey = [...adminKey, "design", "inbox"] as const;

/** One component's notes: open ones first, with the open and resolved counts. */
export const annotationsOptions = (component: string) =>
  queryOptions({
    queryKey: [...notesKey, component],
    queryFn: ({ signal }) =>
      api(
        `${base}?${new URLSearchParams({ component }).toString()}`,
        annotationListSchema,
        signal,
      ),
    refetchInterval: 30_000,
  });

const mapNotesKey = [...notesKey, { view: "map" }] as const;
/** The notes pinned on the Map, every node's (part B). */
export const mapNotesOptions = queryOptions({
  queryKey: mapNotesKey,
  queryFn: ({ signal }) =>
    api(`${base}?view=map`, annotationListSchema, signal),
  refetchInterval: 30_000,
});

/** Tasks waiting for an agent, notes ready to review, unread mentions. */
export const inboxOptions = queryOptions({
  queryKey: inboxKey,
  queryFn: ({ signal }) => api("/api/admin/design/inbox", inboxSchema, signal),
  refetchInterval: 60_000,
  staleTime: 15_000,
  retry: false,
});

/** A note as the server now has it, put in its component's list. */
function keep(client: QueryClient, note: Annotation) {
  // The Map's list is read again rather than patched.
  if (note.pin.view === "map")
    void client.invalidateQueries({ queryKey: mapNotesKey, exact: true });
  client.setQueryData<AnnotationList>([...notesKey, note.component], (list) => {
    if (!list) return list;
    const had = list.annotations.find((each) => each.id === note.id);
    const annotations = had
      ? list.annotations.map((each) => (each.id === note.id ? note : each))
      : [note, ...list.annotations];
    const counts = { ...list.counts };
    const was = had ? (had.resolvedAt ? "resolved" : "open") : null;
    const now = note.resolvedAt ? "resolved" : "open";
    if (was !== now) {
      counts[now] += 1;
      if (was) counts[was] -= 1;
    }
    return { annotations, counts };
  });
}

export function useAnnotationActions() {
  const client = useQueryClient();
  // A saved note goes in its list as the server answered it; the inbox
  // counts notes across components, so it's read again. A refusal means
  // the list was behind: it's read again too.
  const lists = {
    onError: () => void client.invalidateQueries({ queryKey: notesKey }),
    onSettled: () => void client.invalidateQueries({ queryKey: inboxKey }),
  };
  const kept = {
    ...lists,
    onSuccess: (saved: Annotation) => keep(client, saved),
  };
  return {
    create: useMutation({
      mutationFn: (given: AnnotationCreate) =>
        post(base, annotationSchema, given),
      ...kept,
    }),
    reply: useMutation({
      mutationFn: ({ id, body }: { id: string; body: string }) =>
        post(`${base}/${encodeURIComponent(id)}/replies`, annotationSchema, {
          body,
        }),
      ...kept,
    }),
    resolve: useMutation({
      mutationFn: ({ id, resolved }: { id: string; resolved: boolean }) =>
        post(
          `${base}/${encodeURIComponent(id)}/${resolved ? "resolve" : "reopen"}`,
          annotationSchema,
        ),
      ...kept,
    }),
    fix: useMutation({
      mutationFn: (ids: string[]) =>
        post(`${base}/fix`, annotationFixResultSchema, { ids }),
      ...lists,
      onSuccess: (result) => {
        for (const saved of result.annotations) keep(client, saved);
      },
    }),
    // Clear resolved: archived, so the lists are read again.
    clear: useMutation({
      mutationFn: (component?: string) =>
        post(
          `${base}/clear-resolved`,
          annotationClearResultSchema,
          component ? { component } : {},
        ),
      onSettled: () => {
        void client.invalidateQueries({ queryKey: notesKey });
        void client.invalidateQueries({ queryKey: inboxKey });
      },
    }),
    read: useMutation({
      mutationFn: (threads: { id: string; seen: string }[]) =>
        post(`${base}/read`, z.null(), { threads }),
      onSettled: () => void client.invalidateQueries({ queryKey: inboxKey }),
    }),
  };
}
export type AnnotationActions = ReturnType<typeof useAnnotationActions>;
