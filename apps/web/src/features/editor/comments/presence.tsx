import {
  isContentEditor,
  type PagePresence,
  type PresencePerson,
  presenceLimits,
} from "@repo/contracts";
import { Avatar, Banner, Button, cn, Tooltip } from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { sessionOptions } from "../../auth/queries";
import { draftHeld, type SaveState } from "../autosave";
import {
  pagesPresenceOptions,
  presenceBeat,
  presenceLeave,
  presenceOptions,
} from "./queries";

const beatMs = presenceLimits.beatSeconds * 1000;
const editingMs = presenceLimits.editingSeconds * 1000;

const newTab = () => crypto.randomUUID().replaceAll("-", "");

/**
 * Who else has the page open (PRD 83, part A). An admin's tab beats every
 * 20 seconds while it's visible, at once when its first edit starts, and
 * says goodbye as it closes; the beat answers who else is there. Viewers
 * don't beat: they ask on the same clock. After a goodbye the tab never
 * beats as itself again (the server ignores a beat that lands after one);
 * a page brought back from the back-forward cache starts as a new tab.
 */
export function usePagePresence(
  pageId: string,
  enabled: boolean,
  saveState: SaveState,
  /** Another presence to beat at: a component's main (PRD 78). */
  path?: string,
) {
  const session = useQuery(sessionOptions);
  const role = session.data?.user.role;
  // Who can save beats: an admin, or a content editor (PRD 83, part B).
  const writes = role === "admin" || isContentEditor(role);
  const beats = enabled && writes;
  const tab = useRef("");
  if (!tab.current) tab.current = newTab();
  const [answer, setAnswer] = useState<PagePresence | null>(null);
  const viewed = useQuery({
    ...presenceOptions(pageId, path),
    enabled: enabled && !!role && !writes,
  });

  // Editing: an unsaved change, or a change in the last minute. A save
  // that failed counts only within that minute, so a tab left showing an
  // error doesn't hold others off for ever.
  const lastEdit = useRef(0);
  const state = useRef(saveState);
  state.current = saveState;
  if (saveState === "pending" || saveState === "saving")
    lastEdit.current = Date.now();
  const editing = () =>
    state.current === "pending" ||
    state.current === "saving" ||
    Date.now() - lastEdit.current < editingMs;

  const send = useRef<() => void>(() => undefined);
  const said = useRef(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: editing() reads refs
  useEffect(() => {
    if (!beats) return;
    let live = true;
    // Set by the goodbye: no beat goes after it.
    let gone = false;
    send.current = () => {
      if (gone || document.visibilityState !== "visible") return;
      const now = editing();
      said.current = now;
      presenceBeat(pageId, tab.current, now, path).then(
        (result) => live && !gone && setAnswer(result),
        () => undefined,
      );
    };
    send.current();
    const timer = setInterval(() => send.current(), beatMs);
    const visible = () => {
      if (document.visibilityState === "visible") send.current();
    };
    // The goodbye goes at once (keepalive outlives the page; waiting for a
    // beat in flight could mean it never goes); the server ignores that
    // beat if it lands after.
    const leave = () => {
      if (gone) return;
      gone = true;
      presenceLeave(pageId, tab.current, path);
    };
    // Back from the back-forward cache: here again, as a new tab.
    const back = (event: PageTransitionEvent) => {
      if (!event.persisted || !gone) return;
      tab.current = newTab();
      gone = false;
      send.current();
    };
    document.addEventListener("visibilitychange", visible);
    window.addEventListener("pagehide", leave);
    window.addEventListener("pageshow", back);
    return () => {
      live = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", visible);
      window.removeEventListener("pagehide", leave);
      window.removeEventListener("pageshow", back);
      send.current = () => undefined;
      leave();
      // Opened again (another page, or Strict Mode), it's a new tab.
      tab.current = newTab();
    };
  }, [beats, pageId, path]);

  // The first edit is told at once, so others see it without waiting.
  useEffect(() => {
    if (saveState === "pending" && !said.current) send.current();
  }, [saveState]);

  const data = beats ? answer : (viewed.data ?? null);
  return {
    people: data?.people ?? [],
    updatedAt: data?.updatedAt ?? null,
    /** Whether the first answer is in, for the soft lock's first decision. */
    known: data !== null,
    lastEdit,
  };
}
export type Presence = ReturnType<typeof usePagePresence>;

/** Avatars of who else is here, in the top bar. */
export function PresenceAvatars({
  people,
  max = 3,
}: {
  people: PresencePerson[];
  max?: number;
}) {
  if (people.length === 0) return null;
  const shown = people.slice(0, max);
  const rest = people.slice(max);
  const status = (person: PresencePerson) =>
    person.status === "editing" ? "editing" : "viewing";
  return (
    <ul
      aria-label={`Also here: ${people.map((person) => `${person.name} (${status(person)})`).join(", ")}`}
      className="mr-1 flex items-center -space-x-1.5"
    >
      {shown.map((person) => (
        <li key={person.id} className="relative flex animate-in-pop">
          <Tooltip content={`${person.name} · ${status(person)}`}>
            <button
              type="button"
              aria-label={`${person.name}, ${status(person)}`}
              className="rounded-full outline-none focus-visible:ring-2 focus-visible:ring-tint"
            >
              <Avatar
                name={person.name}
                src={person.image}
                size="sm"
                ring
                className={cn(person.status === "viewing" && "opacity-70")}
              />
              {person.status === "editing" && (
                <span
                  aria-hidden
                  className="absolute -right-px -bottom-px size-2 rounded-full bg-[#2fbf71] ring-2 ring-panel"
                />
              )}
            </button>
          </Tooltip>
        </li>
      ))}
      {rest.length > 0 && (
        <li className="relative flex">
          <Tooltip
            content={rest
              .map((person) => `${person.name} · ${status(person)}`)
              .join(", ")}
          >
            <button
              type="button"
              aria-label={`${rest.length} more`}
              className="inline-flex size-5 items-center justify-center rounded-full bg-muted font-[550] text-[9px] text-muted-foreground ring-2 ring-panel"
            >
              +{rest.length}
            </button>
          </Tooltip>
        </li>
      )}
    </ul>
  );
}

function names(people: PresencePerson[]) {
  const [first, second] = people;
  if (!first) return "";
  if (people.length === 1) return first.name;
  if (people.length === 2) return `${first.name} and ${second?.name}`;
  return `${first.name} and ${people.length - 1} others`;
}

/**
 * The soft lock: when someone else is editing as the editor opens and this
 * person hasn't edited in the last minute, the editor opens in view mode
 * under a banner, with Edit anyway. View mode follows their saves and ends
 * when they stop. Someone who starts while this person is editing gets the
 * same banner with a dismiss instead. The save's baseUpdatedAt check stays
 * the hard guard.
 */
export function useSoftLock({
  pageId,
  enabled,
  presence,
  saveState,
  reload,
}: {
  pageId: string;
  enabled: boolean;
  presence: Presence;
  saveState: SaveState;
  /** Loads the draft as it is on the server onto the canvas. */
  reload: () => Promise<void>;
}) {
  const session = useQuery(sessionOptions);
  const role = session.data?.user.role;
  const admin = role === "admin" || isContentEditor(role);
  const editors = presence.people.filter(
    (person) => person.status === "editing",
  );
  const key = editors.map((person) => person.id).join();
  const [locked, setLocked] = useState(false);
  const [dismissed, setDismissed] = useState<string[]>([]);
  const decided = useRef(false);

  useEffect(() => {
    if (!enabled || !admin || !presence.known) return;
    if (!decided.current) {
      decided.current = true;
      const recent = Date.now() - presence.lastEdit.current < editingMs;
      if (key && !recent) setLocked(true);
      return;
    }
    if (!key) setLocked(false);
  }, [enabled, admin, presence.known, key, presence.lastEdit]);

  // View mode shows their draft as they save it.
  const updatedAt = presence.updatedAt;
  const held = draftHeld(pageId);
  const reloading = useRef(false);
  useEffect(() => {
    if (!locked || !updatedAt || !held || saveState !== "saved") return;
    if (reloading.current || Date.parse(updatedAt) <= Date.parse(held)) return;
    reloading.current = true;
    void reload()
      .catch(() => undefined)
      .finally(() => {
        reloading.current = false;
      });
  }, [locked, updatedAt, held, saveState, reload]);

  const [loading, setLoading] = useState(false);
  async function editAnyway() {
    setLoading(true);
    try {
      // The latest draft first, so this person edits on top of theirs.
      await reload();
    } catch {
      // Editing anyway still works; the save's check guards the draft.
    } finally {
      setLoading(false);
      setDismissed(editors.map((person) => person.id));
      setLocked(false);
    }
  }

  const warn = editors.filter((person) => !dismissed.includes(person.id));
  return {
    locked: enabled && locked,
    editors,
    warn: enabled && admin && !locked && warn.length > 0 ? warn : [],
    dismiss: () =>
      setDismissed((before) => [
        ...before,
        ...editors.map((person) => person.id),
      ]),
    editAnyway,
    loading,
  };
}
export type SoftLock = ReturnType<typeof useSoftLock>;

/** The calm banner under the top bar while someone else is editing. */
export function SoftLockBanner({
  lock,
  noun = "page",
}: {
  lock: SoftLock;
  /** What's being edited: "page", or "component" (PRD 78). */
  noun?: string;
}) {
  if (lock.locked)
    return (
      <Banner
        tone="warning"
        className="border-border border-b"
        action={
          <Button
            size="sm"
            variant="secondary"
            loading={lock.loading}
            onClick={() => void lock.editAnyway()}
          >
            Edit anyway
          </Button>
        }
      >
        {names(lock.editors)} {lock.editors.length === 1 ? "is" : "are"} editing
        this {noun} — your changes may clash. You're viewing it until they stop.
      </Banner>
    );
  if (lock.warn.length === 0) return null;
  return (
    <Banner
      tone="warning"
      className="border-border border-b"
      onDismiss={lock.dismiss}
    >
      {names(lock.warn)} {lock.warn.length === 1 ? "is" : "are"} editing this{" "}
      {noun} too — your changes may clash.
    </Banner>
  );
}

/** Who has a page open in the editor, on its row in Admin → Pages. */
export function PageOpenBy({ pageId }: { pageId: string }) {
  const all = useQuery(pagesPresenceOptions);
  const people =
    all.data?.pages.find((entry) => entry.pageId === pageId)?.people ?? [];
  if (people.length === 0) return null;
  const said = people
    .map(
      (person) =>
        `${person.name} is ${person.status === "editing" ? "editing" : "viewing"}`,
    )
    .join(", ");
  // A native title: the pages list has no tooltip provider.
  return (
    <span
      role="img"
      aria-label={said}
      title={said}
      className="flex shrink-0 items-center -space-x-1"
    >
      {people.slice(0, 3).map((person) => (
        <Avatar
          key={person.id}
          name={person.name}
          src={person.image}
          size="xs"
          ring
        />
      ))}
    </span>
  );
}
