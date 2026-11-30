/*
 * Page folders (PRD 80, part G): a folder is the start its pages'
 * addresses share, "blog" for /blog/launch, so it exists while it has
 * pages. Moving pages or renaming a folder changes their addresses in one
 * go; published pages keep redirects from where they were.
 */
import {
  homeSlug,
  type PageMove,
  type PageSummary,
  pageHasAddress,
  pageListSchema,
  pageMoveSchema,
  pageName,
  pagePath,
  slugFrom,
  slugInFolder,
  slugInRenamedFolder,
} from "@repo/contracts";
import {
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
import { type FormEvent, useState } from "react";
import { post } from "../../lib/api";
import { count, plural } from "../experiments/queries";
import { adminKey } from "./queries";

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

/** Every folder in use, shortest first: "blog", "blog/2026", "docs". */
export function pageFolders(pages: PageSummary[]) {
  const folders = new Set<string>();
  for (const page of pages) {
    if (!pageHasAddress(page.slug)) continue;
    const parts = page.slug.split("/");
    for (let end = 1; end < parts.length; end++)
      folders.add(parts.slice(0, end).join("/"));
  }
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
 * Moves pages to the addresses `slugFor` gives them, after checking them:
 * the moves, and the error to show, if any.
 */
function useMovePages(pages: PageSummary[], slugFor: (slug: string) => string) {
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
      const parsed = pageMoveSchema.safeParse({ moves });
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
  onClose,
  onMoved,
}: {
  pages: PageSummary[];
  folders: string[];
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
  onClose,
}: {
  folder: string;
  pages: PageSummary[];
  onClose: () => void;
}) {
  const [name, setName] = useState(folder);
  const target = folderName(name);
  const move = useMovePages(pages, (slug) =>
    slugInRenamedFolder(slug, folder, target),
  );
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
