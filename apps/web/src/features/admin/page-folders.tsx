/*
 * Page folders (PRD 80, part G): a folder is the start its pages'
 * addresses share, "blog" for /blog/launch, so it exists while it has
 * pages. Moving pages or renaming a folder changes their addresses in one
 * go; published pages keep redirects from where they were. A folder can
 * ask for a password (part H), which goes with it when it's renamed.
 */
import {
  folderPasswordsAfter,
  foldersOver,
  homeSlug,
  inFolder,
  type PageList,
  type PageMove,
  type PageSummary,
  pageFolderPasswordSchema,
  pageHasAddress,
  pageListSchema,
  pageMoveSchema,
  pageName,
  pagePasswordLimits,
  pagePath,
  pageProtection,
  passwordFolderOf,
  slugFrom,
  slugInFolder,
  slugInRenamedFolder,
} from "@repo/contracts";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  Feedback,
  Field,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  toast,
} from "@repo/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { LockKeyhole, LockKeyholeOpen } from "lucide-react";
import { type FormEvent, useId, useState } from "react";
import { z } from "zod";
import { post } from "../../lib/api";
import { count, plural } from "../experiments/queries";
import { adminKey, pagesKey } from "./queries";

/** A row of the pages list: a folder, or a page inside one. */
export type PageRow =
  | {
      kind: "folder";
      path: string;
      depth: number;
      /** Every page under it, in folders inside it too. */
      pages: PageSummary[];
      open: boolean;
    }
  | { kind: "page"; page: PageSummary; depth: number };

type Node = { folders: Map<string, Node>; pages: PageSummary[] };

/**
 * The list as a tree: the home page first, then pages and folders by name,
 * a page beside the folder of the same name, and the header, footer and
 * not-found page last. A closed folder hides what's in it.
 */
export function pageRows(
  pages: PageSummary[],
  closed: ReadonlySet<string>,
): PageRow[] {
  const root: Node = { folders: new Map(), pages: [] };
  const shared: PageSummary[] = [];
  for (const page of pages) {
    if (!pageHasAddress(page.slug)) {
      shared.push(page);
      continue;
    }
    let node = root;
    for (const part of page.slug.split("/").slice(0, -1)) {
      let next = node.folders.get(part);
      if (!next) {
        next = { folders: new Map(), pages: [] };
        node.folders.set(part, next);
      }
      node = next;
    }
    node.pages.push(page);
  }
  const all = (node: Node): PageSummary[] => [
    ...node.pages,
    ...[...node.folders.values()].flatMap(all),
  ];
  const rows: PageRow[] = [];
  const walk = (node: Node, prefix: string, depth: number) => {
    type Item = { name: string; page?: PageSummary; folder?: Node };
    const items: Item[] = [
      ...node.pages.map((page) => ({ name: pageName(page.slug), page })),
      ...[...node.folders].map(([name, folder]) => ({ name, folder })),
    ];
    items.sort(
      (a, b) =>
        Number(b.page?.slug === homeSlug) - Number(a.page?.slug === homeSlug) ||
        a.name.localeCompare(b.name) ||
        Number(Boolean(a.folder)) - Number(Boolean(b.folder)),
    );
    for (const { name, page, folder } of items) {
      if (page) rows.push({ kind: "page", page, depth });
      if (!folder) continue;
      const path = prefix + name;
      const open = !closed.has(path);
      rows.push({ kind: "folder", path, depth, pages: all(folder), open });
      if (open) walk(folder, `${path}/`, depth + 1);
    }
  };
  walk(root, "", 0);
  for (const page of shared) rows.push({ kind: "page", page, depth: 0 });
  return rows;
}

/** A group of the pages grid (PRD 107, part B): the pages right inside a folder. */
export type PageGroup = {
  /** "" for the pages in no folder, sharedGroup for those with no address. */
  folder: string;
  pages: PageSummary[];
};
export const sharedGroup = "~shared";

/**
 * The pages grid's groups, in the list's order: the pages in no folder
 * (the home page first), then each folder's own pages by its path, then
 * the header, footer and other pages without an address. A folder only
 * holding folders has no group of its own.
 */
export function pageGroups(pages: readonly PageSummary[]): PageGroup[] {
  const byFolder = new Map<string, PageSummary[]>();
  const shared: PageSummary[] = [];
  for (const page of pages) {
    if (!pageHasAddress(page.slug)) {
      shared.push(page);
      continue;
    }
    const folder = page.slug.split("/").slice(0, -1).join("/");
    const group = byFolder.get(folder);
    if (group) group.push(page);
    else byFolder.set(folder, [page]);
  }
  const order = (list: PageSummary[]) =>
    list.sort(
      (a, b) =>
        Number(b.slug === homeSlug) - Number(a.slug === homeSlug) ||
        pageName(a.slug).localeCompare(pageName(b.slug)),
    );
  const groups = [...byFolder]
    .sort(([a], [b]) => (a === "" ? -1 : b === "" ? 1 : a.localeCompare(b)))
    .map(([folder, list]) => ({ folder, pages: order(list) }));
  if (shared.length) groups.push({ folder: sharedGroup, pages: shared });
  return groups;
}

/** The pages in a folder, its own page and those in folders inside it too. */
export function pagesInFolder<T extends { slug: string }>(
  pages: readonly T[],
  folder: string | undefined,
): T[] {
  if (!folder) return [...pages];
  return pages.filter(
    (page) => page.slug === folder || page.slug.startsWith(`${folder}/`),
  );
}

/** Every folder in use, shortest first: "blog", "blog/2026", "docs". */
export function pageFolders(pages: PageSummary[]) {
  const folders = new Set<string>();
  // The folders over it, not its own address.
  for (const page of pages)
    for (const folder of foldersOver(page.slug).slice(0, -1))
      folders.add(folder);
  return [...folders].sort((a, b) => a.localeCompare(b));
}

/** What someone typed as a folder, as an address: "Case Studies/" is "case-studies". */
function folderName(value: string) {
  return value
    .split("/")
    .map((part) => slugFrom(part))
    .filter(Boolean)
    .join("/");
}

/**
 * The folder whose password a page would ask for at `slug` while `folders`
 * have one; null when it asks for its own, or for none.
 */
function folderAsked(
  page: PageSummary,
  folders: ReadonlySet<string>,
  slug = page.slug,
) {
  return page.passwordProtected ? null : passwordFolderOf(slug, folders);
}

/**
 * What moving pages does to the passwords they ask for (PRD 80, part H): a
 * page that leaves a folder with a password stops asking for it, and one
 * that lands in such a folder starts. A page with its own keeps asking for
 * that. A folder's password goes with the last page inside it, so a page
 * that stays put can stop asking too: the folder's own page (/blog).
 * `opened` are the stops that end up asking for no password at all.
 */
export function passwordChanges(
  moves: { id: string; from: string; slug: string }[],
  site: PageList,
  rename?: { from: string; to: string },
) {
  const moved = new Map(moves.map((item) => [item.id, item.slug]));
  const after = new Set(
    folderPasswordsAfter(
      site.folderPasswords,
      site.pages.map((page) => moved.get(page.id) ?? page.slug),
      rename,
    ),
  );
  type Change = { page: PageSummary; folder: string };
  const stops: Change[] = [];
  const starts: Change[] = [];
  const opened: Change[] = [];
  for (const page of site.pages) {
    const slug = moved.get(page.id);
    // What it asks for now, as the server says; its own goes with it.
    const before = page.passwordProtected ? null : page.passwordFolder;
    const now = folderAsked(page, after, slug);
    // A renamed folder's password went with it: the same one, still asked.
    const carried =
      slug !== undefined && rename && before !== null
        ? slugInRenamedFolder(before, rename.from, rename.to)
        : before;
    if (now === carried) continue;
    if (before !== null) {
      stops.push({ page, folder: before });
      if (now === null) opened.push({ page, folder: before });
    }
    if (now !== null) starts.push({ page, folder: now });
  }
  return { stops, starts, opened };
}

/**
 * A delete confirmation's warning, or "": the published pages that stop
 * asking for any password when these are deleted (PRD 80, part H). A
 * folder's password goes with the last page inside it, so the folder's own
 * page (/blog) opens to anyone.
 */
export function deleteWarning(ids: string[], site: PageList) {
  const gone = new Set(ids);
  const left = site.pages.filter((page) => !gone.has(page.id));
  const after = new Set(
    folderPasswordsAfter(
      site.folderPasswords,
      left.map((page) => page.slug),
    ),
  );
  const opened = left.filter(
    (page) =>
      page.status === "published" &&
      pageProtection(page)?.scope === "folder" &&
      folderAsked(page, after) === null,
  );
  const [first] = opened;
  if (!first) return "";
  return opened.length === 1
    ? ` ${pagePath(first.slug)} stops asking for a password, since its folder's password goes with the last page in it. Anyone can see it.`
    : ` ${plural(opened.length, "published page")} stop asking for a password, since a folder's password goes with the last page in it. Anyone can see them.`;
}

/** Says which moved pages stop or start asking for a folder's password. */
function PasswordChanges({
  changes,
}: {
  changes: ReturnType<typeof passwordChanges>;
}) {
  const line = (
    items: { page: PageSummary; folder: string }[],
    verb: string,
  ) => {
    const [first] = items;
    if (!first) return null;
    const folders = new Set(items.map((item) => item.folder));
    const whose =
      folders.size === 1
        ? `${pagePath(first.folder)}/'s password`
        : "a folder's password";
    return items.length === 1
      ? `${pagePath(first.page.slug)} ${verb} ${whose}.`
      : `${plural(items.length, "page")} ${verb} ${whose}.`;
  };
  const stops = line(changes.stops, "won't ask for");
  const starts = line(changes.starts, "will ask for");
  if (!stops && !starts) return null;
  // Drafts aren't on the site either way, and a page that lands in
  // another folder with a password still asks for one.
  const live = changes.opened.filter(
    (item) => item.page.status === "published",
  ).length;
  const opened =
    live === 0
      ? ""
      : changes.stops.length === 1
        ? " Anyone can see it after the move."
        : live === changes.stops.length
          ? " Anyone can see them after the move."
          : ` Anyone can see ${live} of them after the move.`;
  return (
    <div role="note" className="grid gap-1.5 rounded-md bg-(--fr-input) p-2.5">
      {stops && (
        <span className="flex items-start gap-1.5">
          <LockKeyholeOpen
            aria-hidden="true"
            className="mt-0.5 size-3.5 shrink-0 text-(--fr-text-muted)"
          />
          <span>
            {stops}
            {opened}
          </span>
        </span>
      )}
      {starts && (
        <span className="flex items-start gap-1.5">
          <LockKeyhole
            aria-hidden="true"
            className="mt-0.5 size-3.5 shrink-0 text-(--fr-text-muted)"
          />
          <span>{starts}</span>
        </span>
      )}
    </div>
  );
}

/**
 * Moves pages to the addresses `slugFor` gives them, after checking them:
 * the moves, and the error to show, if any. `folder` is the folder renamed,
 * when that's what the move is, so its password goes with it.
 */
function useMovePages(
  pages: PageSummary[],
  slugFor: (slug: string) => string,
  folder?: { from: string; to: string },
) {
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const moves = pages
    .map((page) => ({ id: page.id, from: page.slug, slug: slugFor(page.slug) }))
    .filter((item) => item.slug !== item.from);
  const move = useMutation({
    mutationFn: (body: PageMove) =>
      post("/api/admin/pages/move", pageListSchema, body),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: adminKey }),
  });
  return {
    moves,
    pending: move.isPending,
    error: error ?? move.error?.message ?? null,
    /** `unchanged` is what to say when no page would move. */
    submit(unchanged: string, onMoved: () => void) {
      const parsed = pageMoveSchema.safeParse({
        moves,
        ...(folder && folder.from !== folder.to && { folder }),
      });
      if (!moves.length) setError(unchanged);
      else if (!parsed.success)
        setError(parsed.error.issues[0]?.message ?? "Check the folder name");
      else {
        setError(null);
        move.mutate(parsed.data, { onSuccess: onMoved });
      }
    },
  };
}

const topLevel = "top";
const newFolder = "new";

/** Moves the chosen pages into one folder, each keeping its own last part. */
export function MovePagesDialog({
  pages,
  folders,
  site,
  onClose,
  onMoved,
}: {
  pages: PageSummary[];
  folders: string[];
  /** Every page, and the folders with a password, to say what changes. */
  site: PageList;
  onClose: () => void;
  onMoved: () => void;
}) {
  const [choice, setChoice] = useState(folders.length ? "" : newFolder);
  const [name, setName] = useState("");
  const target =
    choice === newFolder ? folderName(name) : choice === topLevel ? "" : choice;
  const ready = Boolean(choice) && (choice !== newFolder || Boolean(target));
  const move = useMovePages(pages, (slug) => slugInFolder(slug, target));
  const { moves } = move;
  const changes = passwordChanges(moves, site);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!ready) return;
    move.submit(
      pages.length === 1
        ? "It's already in that folder."
        : "They're already in that folder.",
      () => {
        toast.success(
          `${plural(moves.length, "page")} moved to ${target ? `${pagePath(target)}/` : "the top level"}`,
        );
        onMoved();
        onClose();
      },
    );
  };
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <form className="grid gap-4" onSubmit={submit}>
          <div className="grid gap-1">
            <DialogTitle>Move {plural(pages.length, "page")}</DialogTitle>
            <DialogDescription>
              Each page keeps its name and moves into the folder. Published
              pages redirect from their old addresses.
            </DialogDescription>
          </div>
          <Field label="Folder">
            <Select value={choice} onValueChange={setChoice}>
              <SelectTrigger aria-label="Folder">
                <SelectValue placeholder="Choose a folder" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={topLevel}>Top level (/)</SelectItem>
                {folders.map((folder) => (
                  <SelectItem key={folder} value={folder}>
                    {pagePath(folder)}/
                  </SelectItem>
                ))}
                <SelectItem value={newFolder}>New folder…</SelectItem>
              </SelectContent>
            </Select>
          </Field>
          {choice === newFolder && (
            <Field
              label="New folder"
              hint={`${pagePath(target || "folder")}/page. A slash puts it inside another folder.`}
            >
              <Input
                autoFocus
                value={name}
                placeholder="blog"
                onChange={(event) => setName(event.target.value)}
              />
            </Field>
          )}
          {ready && moves.length > 0 && (
            <ul className="grid gap-1 text-(--fr-text-muted)">
              {moves.slice(0, 3).map((item) => (
                <li key={item.id} className="truncate font-mono text-[12px]">
                  {pagePath(item.from)} → {pagePath(item.slug)}
                </li>
              ))}
              {moves.length > 3 && <li>And {count(moves.length - 3)} more.</li>}
            </ul>
          )}
          {ready && <PasswordChanges changes={changes} />}
          <Feedback error={move.error} />
          <DialogFooter>
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={move.pending || !ready}>
              Move
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Renames a folder: its own page and everything in it, `pages`, move with
 * it.
 */
export function RenameFolderDialog({
  folder,
  pages,
  site,
  onClose,
}: {
  folder: string;
  pages: PageSummary[];
  /** Every page, and the folders with a password, to say what changes. */
  site: PageList;
  onClose: () => void;
}) {
  const [name, setName] = useState(folder);
  const target = folderName(name);
  const rename = { from: folder, to: target };
  const move = useMovePages(
    pages,
    (slug) => slugInRenamedFolder(slug, folder, target),
    target ? rename : undefined,
  );
  // Its own password and those of folders inside it.
  const carried = site.folderPasswords.filter((each) => inFolder(each, folder));
  const changes = target
    ? passwordChanges(move.moves, site, rename)
    : { stops: [], starts: [], opened: [] };
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (!target) return;
            move.submit("That's its name already.", () => {
              toast.success(`Folder renamed to ${pagePath(target)}/`);
              onClose();
            });
          }}
        >
          <div className="grid gap-1">
            <DialogTitle>Rename {pagePath(folder)}/</DialogTitle>
            <DialogDescription>
              Its {plural(pages.length, "page")} move with it. Published pages
              redirect from their old addresses.
              {carried.includes(folder)
                ? " Its password goes with it."
                : carried.length > 0
                  ? " The passwords of folders inside it go with them."
                  : ""}
            </DialogDescription>
          </div>
          <Field
            label="Folder"
            hint={`${pagePath(target || "folder")}/page. A slash puts it inside another folder.`}
          >
            <Input
              autoFocus
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </Field>
          <PasswordChanges changes={changes} />
          <Feedback error={move.error} />
          <DialogFooter>
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={move.pending || !target}>
              Rename
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * A page's or a folder's password as it's typed (PRD 80, parts C and H),
 * shown as typed: it's a shared password you'll hand out.
 */
export function PagePasswordInput({
  id,
  value,
  invalid,
  onChange,
}: {
  id: string;
  value: string;
  invalid: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <Input
      id={id}
      value={value}
      autoComplete="off"
      spellCheck={false}
      maxLength={pagePasswordLimits.max}
      placeholder={`At least ${pagePasswordLimits.min} characters`}
      aria-invalid={invalid ? true : undefined}
      autoFocus
      onChange={(event) => onChange(event.target.value)}
    />
  );
}

/**
 * The pages a folder's password covers, and saving it (PRD 80, part H).
 * Every page in the folder asks for it, unless the page has its own or is
 * in a folder inside with one.
 */
function useFolderPassword(
  folder: string,
  site: PageList,
  onClose: () => void,
) {
  const queryClient = useQueryClient();
  const [problem, setProblem] = useState<string | null>(null);
  const locked = site.folderPasswords.includes(folder);
  const withIt = new Set([...site.folderPasswords, folder]);
  // The pages in it, and those that ask for its password once it has one.
  const inside = site.pages.filter((page) =>
    foldersOver(page.slug).includes(folder),
  );
  const asking = inside.filter((page) => folderAsked(page, withIt) === folder);
  const where = `${pagePath(folder)}/`;
  const save = useMutation({
    mutationFn: (next: string | null) =>
      post(
        "/api/admin/page-folders/password",
        z.null(),
        { folder, password: next },
        "PUT",
      ),
    onSuccess: (_, next) => {
      // The list and each page's details say what it asks for.
      void queryClient.invalidateQueries({ queryKey: pagesKey });
      toast.success(
        next === null
          ? `${where} is open to anyone again`
          : locked
            ? `Changed ${where}'s password`
            : `${where} now asks for a password`,
        {
          description:
            next === null
              ? undefined
              : locked
                ? "Visitors who had the old one need the new one."
                : `${plural(asking.length, "page")} ${asking.length === 1 ? "asks" : "ask"} for it. One entry opens them all.`,
        },
      );
      onClose();
    },
    onError: (error) => setProblem(error.message),
  });
  return {
    save,
    problem,
    setProblem,
    locked,
    asking,
    others: inside.length - asking.length,
    where,
  };
}

/**
 * Sets or changes a folder's password (PRD 80, part H). Only its hash is
 * kept, so it can be replaced, not shown.
 */
export function FolderPasswordDialog({
  folder,
  site,
  onClose,
}: {
  folder: string;
  site: PageList;
  onClose: () => void;
}) {
  const fieldId = useId();
  const [password, setPassword] = useState("");
  const { save, problem, setProblem, locked, asking, others, where } =
    useFolderPassword(folder, site, onClose);
  const instead =
    others > 0
      ? ` ${plural(others, "page")} with ${others === 1 ? "its" : "their"} own password, or in a folder inside with one, ${others === 1 ? "asks" : "ask"} for that instead.`
      : "";
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            const parsed = pageFolderPasswordSchema.safeParse({
              folder,
              password,
            });
            if (parsed.success) save.mutate(parsed.data.password);
            else
              setProblem(
                parsed.error.issues[0]?.message ?? "Check the password.",
              );
          }}
        >
          <div className="grid gap-1">
            <DialogTitle>
              {locked
                ? `Change ${where}'s password`
                : `Ask for a password for ${where}`}
            </DialogTitle>
            <DialogDescription>
              {asking.length === 0
                ? "No page in it would ask for it."
                : `${asking.length === 1 ? "Its page asks" : `Its ${count(asking.length)} pages ask`} for it, and pages added later too.`}
              {instead} One entry opens every page that asks for it.
            </DialogDescription>
          </div>
          <Field
            label={locked ? "New password" : "Password"}
            htmlFor={fieldId}
            error={problem}
            hint={`Takes effect at once, without publishing. Visitors enter it once per device and stay in for ${pagePasswordLimits.days} days; the pages are kept out of search engines and site search while they ask.`}
          >
            <PagePasswordInput
              id={fieldId}
              value={password}
              invalid={problem !== null}
              onChange={(next) => {
                setPassword(next);
                setProblem(null);
              }}
            />
          </Field>
          <DialogFooter>
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={save.isPending}>
              {locked ? "Change password" : "Ask for it"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Confirms removing a folder's password, which opens its pages at once. */
export function RemoveFolderPasswordDialog({
  folder,
  site,
  onClose,
}: {
  folder: string;
  site: PageList;
  onClose: () => void;
}) {
  const { save, problem, asking, where } = useFolderPassword(
    folder,
    site,
    onClose,
  );
  const live = asking.filter((page) => page.status === "published").length;
  return (
    <AlertDialog open onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent>
        <AlertDialogTitle>Remove {where}'s password?</AlertDialogTitle>
        <AlertDialogDescription>
          {live === 0
            ? "No published page asks for it now."
            : `Anyone can see ${live === 1 ? "the published page that asks for it" : `the ${count(live)} published pages that ask for it`} at once, without publishing.`}{" "}
          Pages with their own password keep asking for it.
        </AlertDialogDescription>
        <Feedback error={problem} />
        <div className="flex justify-end gap-2.5">
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            disabled={save.isPending}
            onClick={(event) => {
              // Stays open until it's saved, to show why if it isn't.
              event.preventDefault();
              save.mutate(null);
            }}
          >
            Remove password
          </AlertDialogAction>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  );
}
