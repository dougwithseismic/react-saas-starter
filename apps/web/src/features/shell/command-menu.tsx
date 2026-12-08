import {
  type AdminSearchHit,
  adminSearchLimits,
  entersAdmin,
  isContentEditor,
  isReadOnly,
} from "@repo/contracts";
import {
  Avatar,
  Button,
  CommandDialog,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  Kbd,
  toast,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import {
  Building2,
  CircleUser,
  Clock,
  CreditCard,
  Gift,
  LayoutDashboard,
  LifeBuoy,
  LogOut,
  Monitor,
  Moon,
  Palette,
  Plus,
  Shield,
  ShieldCheck,
  Sparkles,
  Sun,
  UserPlus,
  Users,
} from "lucide-react";
import {
  lazy,
  type ReactNode,
  Suspense,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { isMac } from "../../lib/platform";
import { useUiStore } from "../../stores/ui-store";
import { matches, type Searchable, searchable } from "../admin-search/fuzzy";
import { findParam, landAgain } from "../admin-search/land";
import {
  type Recent,
  recentsFor,
  recordId,
  useRecentStore,
} from "../admin-search/recent";
import type { RecordsState } from "../admin-search/records";
import type { Place } from "../admin-search/registry";
import { friendlyAuthError } from "../auth/errors";
import { useSetActiveOrganisation, useSignOut } from "../auth/hooks";
import { organisationsOptions, sessionOptions } from "../auth/queries";
import { useAppChat } from "../support/queries";

// The admin's places and its records search load apart from the app, the
// places as soon as someone who opens the admin is signed in, the records
// when they first type.
const loadPlaces = () => import("../admin-search/places");
type Places = Awaited<ReturnType<typeof loadPlaces>>;
const Records = lazy(() => import("../admin-search/records"));

/** How many of each the bar shows while typing. */
const shown = { places: 10, actions: 5, organisations: 5 } as const;

const placeKinds = new Set<Recent["kind"]>([
  "screen",
  "tab",
  "setting",
  "action",
]);

type Row = {
  /** cmdk's id for it, unique in the list. */
  value: string;
  label: string;
  /** Where it is: "Site settings › Cookie banner". */
  detail?: string;
  icon: ReactNode;
  match: Searchable;
  /** Where it goes; ⌘↵ opens it in a new tab. */
  href?: string;
  /** What it does instead of going somewhere. */
  run?: () => void;
  recent?: Recent;
};

/**
 * ⌘K on a Mac, Ctrl+K elsewhere, and nothing else held: ⇧⌘K and Ctrl+Alt+K
 * are other shortcuts', and a Mac's Ctrl+K deletes to the end of the line.
 */
export function opensBar(
  event: Pick<
    KeyboardEvent,
    "key" | "metaKey" | "ctrlKey" | "shiftKey" | "altKey"
  >,
  mac = isMac(),
) {
  if (event.key.toLowerCase() !== "k" || event.shiftKey || event.altKey)
    return false;
  // Elsewhere the system key, if it gets this far, counts as Ctrl.
  return mac
    ? event.metaKey && !event.ctrlKey
    : event.metaKey !== event.ctrlKey;
}

function usePlaces(wanted: boolean) {
  const [places, setPlaces] = useState<Places | null>(null);
  useEffect(() => {
    if (!wanted || places) return;
    let live = true;
    loadPlaces()
      .then((loaded) => live && setPlaces(loaded))
      // A chunk that fails to load leaves the app's own places.
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [wanted, places]);
  return places;
}

/** The rows that match, best first, with the best one's score. */
function ranked(query: string, rows: readonly Row[], limit: number) {
  const matched = matches(query, rows, (row) => row.match);
  return {
    rows: matched.slice(0, limit).map((item) => item.row),
    best: matched[0]?.value ?? 0,
  };
}

function placeRow(place: Place, places: Places, index: Searchable): Row {
  const Icon =
    place.kind === "action" ? Plus : places.sectionIcon(place.section);
  const detail = place.trail.join(" › ");
  return {
    value: place.id,
    label: place.label,
    detail,
    icon: <Icon />,
    match: index,
    href: place.href,
    recent: {
      id: place.id,
      kind: place.kind,
      label: place.label,
      detail,
      href: place.href,
      section: place.section,
      writes: place.writes,
    },
  };
}

/**
 * ⌘K / Ctrl+K anywhere in the app and the admin: go somewhere, switch, or
 * act. Someone who opens the admin also finds its screens, tabs and
 * settings (PRD 139), landing on the field itself, and its records.
 */
export function CommandMenu() {
  const open = useUiStore((state) => state.commandOpen);
  const setOpen = useUiStore((state) => state.setCommandOpen);
  const setTheme = useUiStore((state) => state.setTheme);
  const setCreateOrganisationOpen = useUiStore(
    (state) => state.setCreateOrganisationOpen,
  );
  const navigate = useNavigate();
  const inAdmin = useRouterState({
    select: (state) =>
      state.location.pathname === "/admin" ||
      state.location.pathname.startsWith("/admin/"),
  });
  const session = useQuery(sessionOptions);
  const organisations = useQuery({ ...organisationsOptions, enabled: open });
  // Their functions are stable between renders; the mutation objects aren't.
  const { mutateAsync: switchTo } = useSetActiveOrganisation();
  const { mutate: signOut } = useSignOut();
  const activeId = session.data?.session.activeOrganizationId;
  const userId = session.data?.user.id;
  const role = session.data?.user.role;
  // A content editor's bar has the admin in it too, cut to what they open.
  const admin = entersAdmin(role);
  const readOnly = isReadOnly(role);
  const appChat = useAppChat(userId);
  const places = usePlaces(admin);
  const remember = useRecentStore((state) => state.remember);
  const recentState = useRecentStore();
  const [query, setQuery] = useState("");
  const typed = useDeferredValue(query).trim();
  const [records, setRecords] = useState<RecordsState>("idle");
  // The highlighted row. cmdk picks the first row as the query changes, but
  // the rows follow a beat later (they're deferred), so the bar moves it to
  // the new top row itself once they've caught up.
  const [selected, setSelected] = useState("");
  // With no place matching, the first record is highlighted when it comes.
  const onFresh = useCallback(
    (first: string) => setSelected((current) => current || first),
    [],
  );
  // ⌘↵ or ⌘-click: the next pick opens in a new tab.
  const newTab = useRef(false);
  // A pick moved on: focus stays where it landed, not on what opened the bar.
  const moved = useRef(false);

  useEffect(() => {
    // Another view's own ⌘K comes first: the bar hears the keys last, as they
    // reach the window, and leaves them to an editor's link box or anything
    // else that took them on the way. A view listening on the window too (a
    // design canvas's find) may hear them after the bar, so they're kept
    // from the browser at once and the bar waits to see if it takes them.
    function onKey(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing || !opensBar(event))
        return;
      let taken = false;
      const prevent = event.preventDefault.bind(event);
      event.preventDefault = () => {
        taken = true;
        prevent();
      };
      prevent();
      setTimeout(() => {
        if (!taken) setOpen(!useUiStore.getState().commandOpen);
      });
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setOpen]);

  useEffect(() => {
    if (open) setQuery("");
  }, [open]);

  const index = useMemo(
    () => (places && admin ? places.adminIndex(role) : null),
    [places, admin, role],
  );
  const adminRows = useMemo(() => {
    const byId = new Map<string, Row>();
    const rows: Row[] = [];
    const actions: Row[] = [];
    if (!index || !places) return { places: rows, actions, sections: [], byId };
    for (const place of index.places) {
      const row = placeRow(place, places, index.searchable(place));
      byId.set(row.value, row);
      (place.kind === "action" ? actions : rows).push(row);
    }
    return {
      places: rows,
      actions,
      sections: index.sections.flatMap((place) => byId.get(place.id) ?? []),
      byId,
    };
  }, [index, places]);

  const appRows = useMemo(() => {
    const go = (
      value: string,
      label: string,
      href: string,
      icon: ReactNode,
      words: string[] = [],
    ): Row => ({
      value,
      label,
      icon,
      href,
      match: searchable({ label, words }),
    });
    const goTo: Row[] = [
      go("app:dashboard", "Dashboard", "/dashboard", <LayoutDashboard />, [
        "home",
      ]),
      go(
        "app:organisation",
        "Organisation settings",
        "/organisation",
        <Building2 />,
        ["settings", "logo", "name", "team"],
      ),
      go(
        "app:members",
        "Team and members",
        "/organisation/members",
        <Users />,
        ["people", "invite", "seats"],
      ),
      ...(activeId
        ? [
            go(
              "app:billing",
              "Billing and plans",
              "/organisation/billing",
              <CreditCard />,
              ["subscription", "invoices", "upgrade", "card"],
            ),
          ]
        : []),
      go("app:account", "Account settings", "/account", <CircleUser />, [
        "profile",
        "email",
        "avatar",
      ]),
      go("app:security", "Security", "/account?tab=security", <ShieldCheck />, [
        "2fa",
        "passkey",
        "password",
        "two-factor",
        "sessions",
      ]),
      ...(appChat
        ? [
            go("app:support", "Support", "/account/support", <LifeBuoy />, [
              "help",
              "contact us",
              "chat",
              "conversations",
              "ask a question",
            ]),
          ]
        : []),
      go("app:refer", "Refer and earn", "/affiliates", <Gift />, [
        "affiliate",
        "referral",
      ]),
      go("app:changelog", "What's new", "/changelog", <Sparkles />, [
        "changelog",
        "updates",
        "releases",
      ]),
      go("app:design", "Design system", "/design-system", <Palette />, [
        "components",
        "tokens",
      ]),
      ...(admin
        ? [
            go("app:admin", "Admin panel", "/admin", <Shield />, [
              "admin",
              "back office",
            ]),
          ]
        : []),
    ];
    const act = (
      value: string,
      label: string,
      icon: ReactNode,
      words: string[],
      run: () => void,
    ): Row => ({
      value,
      label,
      icon,
      run,
      match: searchable({ label, words }),
    });
    // A read-only account changes nothing: it sees the theme and signing out.
    const writes: Row[] = readOnly
      ? []
      : [
          go(
            "app:invite",
            "Invite someone",
            "/organisation/members#invite",
            <UserPlus />,
            ["invite people", "add member", "teammate"],
          ),
          act(
            "app:create-organisation",
            "Create organisation",
            <Building2 />,
            ["new organisation", "organization", "team"],
            () => setCreateOrganisationOpen(true),
          ),
        ];
    const actions: Row[] = [
      ...writes,
      act("app:theme-light", "Light theme", <Sun />, ["theme", "mode"], () =>
        setTheme("light"),
      ),
      act("app:theme-dark", "Dark theme", <Moon />, ["theme", "mode"], () =>
        setTheme("dark"),
      ),
      act(
        "app:theme-system",
        "System theme",
        <Monitor />,
        ["theme", "mode", "auto"],
        () => setTheme("system"),
      ),
      act("app:sign-out", "Sign out", <LogOut />, ["log out", "logout"], () =>
        signOut(),
      ),
    ];
    const switching: Row[] = (organisations.data ?? [])
      .filter((org) => org.id !== activeId)
      .map((org) => ({
        value: `switch:${org.id}`,
        label: org.name,
        icon: (
          <Avatar name={org.name} src={org.logo} shape="square" size="xs" />
        ),
        match: searchable({
          label: org.name,
          words: [org.slug, "switch organisation"],
        }),
        run: () =>
          void switchTo(org.id).catch((error) =>
            toast.error(friendlyAuthError(error)),
          ),
      }));
    return { goTo, actions, switching };
  }, [
    activeId,
    admin,
    appChat,
    readOnly,
    organisations.data,
    setCreateOrganisationOpen,
    setTheme,
    signOut,
    switchTo,
  ]);

  const recents = useMemo(() => {
    if (!index) return [];
    return recentsFor(
      recentState,
      userId,
      (recent) =>
        index.opens(recent.section) && (index.starts || !recent.writes),
    ).flatMap((recent): Row[] => {
      // A place comes from the index, as it's called now; a record as kept.
      if (placeKinds.has(recent.kind)) {
        const row = adminRows.byId.get(recent.id);
        return row ? [{ ...row, value: `recent:${row.value}` }] : [];
      }
      const Icon = places?.sectionIcon(recent.section) ?? Clock;
      return [
        {
          value: `recent:${recent.id}`,
          label: recent.label,
          detail: recent.detail,
          icon: <Icon />,
          href: recent.href,
          match: searchable({ label: recent.label }),
          recent,
        },
      ];
    });
  }, [index, adminRows, recentState, userId, places]);

  function pick(row: Pick<Row, "href" | "run" | "recent">) {
    const inNewTab = newTab.current;
    newTab.current = false;
    if (row.recent && userId) remember(userId, row.recent);
    if (row.href && inNewTab) {
      window.open(row.href, "_blank", "noopener");
      setOpen(false);
      return;
    }
    moved.current = true;
    setOpen(false);
    if (row.href) {
      const url = new URL(row.href, window.location.origin);
      const find = url.searchParams.get(findParam);
      // The same page and key: the landing doesn't see a change (a filter
      // beside the key may come or go), so it's asked to land again.
      const here =
        url.pathname === window.location.pathname &&
        find === new URLSearchParams(window.location.search).get(findParam);
      void navigate({ href: row.href });
      if (find && here) landAgain(find);
      return;
    }
    void row.run?.();
  }

  function pickRecord({ hit, href }: { hit?: AdminSearchHit; href: string }) {
    pick({
      href,
      recent:
        hit && places
          ? {
              id: recordId(hit),
              kind: hit.kind,
              label: hit.title,
              detail: hit.detail,
              href: hit.href,
              section: places.sectionOf(hit.href),
            }
          : undefined,
    });
  }

  const item = (row: Row) => (
    <CommandItem key={row.value} value={row.value} onSelect={() => pick(row)}>
      {row.icon}
      <span className="min-w-0 shrink-0 truncate">{row.label}</span>
      {row.detail && (
        <span className="min-w-0 flex-1 truncate text-(--fr-text-muted) text-[12px]">
          {row.detail}
        </span>
      )}
    </CommandItem>
  );

  const typing = typed.length > 0;
  // Ranked again only as what's typed or the rows change, not as the
  // highlight moves.
  const visible = useMemo(() => {
    const groups: { heading: string; rows: Row[]; best: number }[] = [];
    if (typed) {
      const goTo = ranked(
        typed,
        [...appRows.goTo, ...adminRows.places],
        shown.places,
      );
      const actions = ranked(
        typed,
        [...adminRows.actions, ...appRows.actions],
        shown.actions,
      );
      const switching = ranked(typed, appRows.switching, shown.organisations);
      groups.push(
        { heading: "Go to", ...goTo },
        { heading: "Actions", ...actions },
        { heading: "Switch organisation", ...switching },
      );
      // The group with the best match leads.
      groups.sort((a, b) => b.best - a.best);
    } else {
      // In the admin, its own screens, as the sidebar lists them; the app's
      // pages are still found by typing.
      const goTo =
        inAdmin && adminRows.sections.length
          ? adminRows.sections
          : appRows.goTo;
      groups.push(
        { heading: "Recent", rows: recents, best: 0 },
        { heading: "Go to", rows: goTo, best: 0 },
        ...(appRows.switching.length
          ? [
              {
                heading: "Switch organisation",
                rows: appRows.switching,
                best: 0,
              },
            ]
          : []),
        {
          heading: "Actions",
          rows: [...adminRows.actions, ...appRows.actions],
          best: 0,
        },
      );
    }
    return groups.filter((group) => group.rows.length);
  }, [typed, appRows, adminRows, recents, inAdmin]);
  // With no place matching, "" lets cmdk pick the first record as it arrives.
  const top = visible[0]?.rows[0]?.value ?? "";
  // biome-ignore lint/correctness/useExhaustiveDependencies: only a new query (or opening) moves the highlight back to the top.
  useEffect(() => {
    setSelected(top);
  }, [typed, open]);
  const searchesRecords =
    admin && typing && typed.length >= adminSearchLimits.min;
  // Until the records first answer (or their code loads), they're searching.
  const recordsNow = !searchesRecords
    ? "idle"
    : records === "idle"
      ? "searching"
      : records;
  const mac = isMac();

  return (
    <CommandDialog
      open={open}
      onOpenChange={setOpen}
      label="Search"
      className="sm:w-[min(620px,calc(100%-32px))] max-sm:inset-0 max-sm:top-0 max-sm:left-0 max-sm:flex max-sm:h-dvh max-sm:w-full max-sm:translate-x-0 max-sm:flex-col max-sm:rounded-none max-sm:data-[state=open]:animate-in-fade"
      command={{
        shouldFilter: false,
        value: selected,
        onValueChange: setSelected,
        className: "max-sm:min-h-0 max-sm:flex-1",
        onKeyDown: (event) => {
          if (event.key === "Enter")
            newTab.current = event.metaKey || event.ctrlKey;
        },
      }}
      onCloseAutoFocus={(event) => {
        if (moved.current) event.preventDefault();
        moved.current = false;
      }}
    >
      <CommandInput
        value={query}
        onValueChange={setQuery}
        placeholder={
          isContentEditor(role)
            ? "Search pages…"
            : admin
              ? "Search settings, pages and people…"
              : "Search pages, organisations and actions…"
        }
        className="text-ellipsis max-sm:pr-20!"
      />
      <Button
        variant="ghost"
        size="lg"
        className="absolute top-1 right-1 sm:hidden"
        onClick={() => setOpen(false)}
      >
        Cancel
      </Button>
      <CommandList
        className="sm:max-h-[min(440px,62vh)] max-sm:max-h-none max-sm:flex-1"
        onClickCapture={(event) => {
          newTab.current = event.metaKey || event.ctrlKey;
        }}
      >
        {visible.map((group, at) => (
          <div key={group.heading}>
            {at > 0 && <CommandSeparator />}
            <CommandGroup heading={group.heading}>
              {group.rows.map(item)}
            </CommandGroup>
          </div>
        ))}
        {searchesRecords && (
          <Suspense fallback={null}>
            <Records
              query={typed}
              onPick={pickRecord}
              onState={setRecords}
              onFresh={onFresh}
            />
          </Suspense>
        )}
        {typing && !visible.length && recordsNow !== "found" && (
          <p className="py-8 text-center text-muted-foreground" role="status">
            {recordsNow === "searching"
              ? "Searching…"
              : recordsNow === "failed"
                ? "Records couldn't be searched just now."
                : `Nothing matches “${typed}”.`}
          </p>
        )}
        {visible.length > 0 && recordsNow === "failed" && (
          <p
            className="px-2.5 py-2 text-(--fr-text-muted) text-[12px]"
            role="status"
          >
            Records couldn't be searched just now.
          </p>
        )}
      </CommandList>
      <div className="flex items-center gap-3 border-(--fr-menu-separator) border-t px-4 py-2 text-(--fr-text-muted) text-[11px] max-sm:hidden">
        <span className="flex items-center gap-1">
          <Kbd>↑</Kbd>
          <Kbd>↓</Kbd> to move
        </span>
        <span className="flex items-center gap-1">
          <Kbd>↵</Kbd> to open
        </span>
        <span className="flex items-center gap-1">
          <Kbd>{mac ? "⌘" : "Ctrl"}</Kbd>
          <Kbd>↵</Kbd> in a new tab
        </span>
        <span className="ml-auto flex items-center gap-1">
          <Kbd>esc</Kbd> to close
        </span>
      </div>
    </CommandDialog>
  );
}
