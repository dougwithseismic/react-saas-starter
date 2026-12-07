/**
 * The command bar's records (PRD 139): pages, posts, products, people and the
 * rest, from `GET /api/admin/search`. Asked 150 ms after the last key, and
 * the next key cancels a question still on its way. Loaded only when someone
 * who opens the admin types, so the bar itself opens at once.
 */
import {
  type AdminSearchHit,
  type AdminSearchKind,
  adminSearchKindInfo,
  adminSearchLimits,
  adminSearchResultSchema,
} from "@repo/contracts";
import { CommandGroup, CommandItem } from "@repo/ui";
import {
  keepPreviousData,
  queryOptions,
  useQuery,
} from "@tanstack/react-query";
import {
  ArrowRight,
  ClipboardList,
  FileText,
  FlaskConical,
  GraduationCap,
  Handshake,
  type LucideIcon,
  MessagesSquare,
  Newspaper,
  Receipt,
  ShoppingBag,
  UserRound,
} from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "../../lib/api";

/** How long typing must pause before the server is asked. */
export const recordsDelay = 150;

export const adminSearchOptions = (q: string) =>
  queryOptions({
    queryKey: ["admin", "search", q],
    queryFn: ({ signal }) =>
      api(
        `/api/admin/search?q=${encodeURIComponent(q)}`,
        adminSearchResultSchema,
        signal,
      ),
    staleTime: 30_000,
  });

export const kindIcons: Record<AdminSearchKind, LucideIcon> = {
  pages: FileText,
  posts: Newspaper,
  products: ShoppingBag,
  courses: GraduationCap,
  community: MessagesSquare,
  people: UserRound,
  affiliates: Handshake,
  orders: Receipt,
  forms: ClipboardList,
  experiments: FlaskConical,
};

/** What's typed, once typing pauses. */
function useSettled(value: string, delay: number) {
  // Empty at first, so the first question waits for a pause too.
  const [settled, setSettled] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return settled;
}

export type RecordsState = "idle" | "searching" | "found" | "none" | "failed";

export default function Records({
  query,
  onPick,
  onState,
}: {
  query: string;
  /** A record, or a kind's whole list (`seeAll`). */
  onPick: (pick: { hit?: AdminSearchHit; href: string }) => void;
  /** Whether anything came back, for the bar's own "nothing matches". */
  onState: (state: RecordsState) => void;
}) {
  const q = useSettled(query.trim(), recordsDelay);
  const enabled = q.length >= adminSearchLimits.min;
  const result = useQuery({
    ...adminSearchOptions(q),
    enabled,
    placeholderData: keepPreviousData,
  });
  // Still typing, or the answer is for an older question.
  const waiting =
    query.trim() !== q || result.isFetching || result.isPlaceholderData;
  const groups = enabled ? (result.data?.groups ?? []) : [];
  const state: RecordsState = !enabled
    ? query.trim().length >= adminSearchLimits.min
      ? "searching"
      : "idle"
    : groups.length
      ? "found"
      : waiting
        ? "searching"
        : result.isError
          ? "failed"
          : "none";
  useEffect(() => onState(state), [state, onState]);
  useEffect(() => () => onState("idle"), [onState]);
  return groups.map((group) => {
    const info = adminSearchKindInfo[group.kind];
    const Icon = kindIcons[group.kind];
    return (
      <CommandGroup key={group.kind} heading={info.label}>
        {group.hits.map((hit) => (
          <CommandItem
            key={hit.id}
            value={`record:${hit.kind}:${hit.id}`}
            onSelect={() => onPick({ hit, href: hit.href })}
          >
            <Icon />
            <span className="min-w-0 truncate">{hit.title}</span>
            {hit.detail && (
              <span className="min-w-0 flex-1 truncate text-(--fr-text-muted) text-[12px]">
                {hit.detail}
              </span>
            )}
          </CommandItem>
        ))}
        {group.more && (
          <CommandItem
            value={`all:${group.kind}`}
            onSelect={() => onPick({ href: group.seeAll })}
            className="text-(--fr-text-muted)"
          >
            <ArrowRight />
            See all in {info.list}
          </CommandItem>
        )}
      </CommandGroup>
    );
  });
}
