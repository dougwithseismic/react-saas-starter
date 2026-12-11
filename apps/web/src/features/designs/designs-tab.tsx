/*
 * A source's Designs tab (PRD 155, part C; PRD 156, part A2): Admin →
 * Events → Designs, Admin → Store → Designs. Each design is drawn live,
 * filled in with the next event, product or category (or a sample), with
 * how many items use it. A click opens it in the page editor; its menu sets
 * it as the default, duplicates, renames or deletes it. Deleting names the
 * items that move to the default. New design starts from the default or a
 * starting design (events' workshop and conference).
 */
import {
  type DesignSourceId,
  designSources,
  pageLimits,
} from "@repo/contracts";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Feedback,
  Field,
  Input,
  RadioCards,
  toast,
} from "@repo/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import {
  Copy,
  MoreHorizontal,
  Pencil,
  Plus,
  Star,
  TextCursorInput,
  Trash2,
} from "lucide-react";
import { useRef, useState } from "react";
import { Loading, QueryError } from "../../components/query-state";
import { GridCard } from "../admin/pages-grid";
import { FrameRoot } from "../design/frames";
import { PagePreview } from "../design/preview";
import { plural } from "../experiments/queries";
import { useReadOnly } from "../store/admin/shared";
import {
  type Design,
  type DesignKind,
  type DesignList,
  type DesignUser,
  useRefreshDesigns,
} from "./queries";

// Any source's kind: the tab never chooses, so what a choice takes is moot.
type AnyKind<D extends Design, U extends DesignUser> = DesignKind<D, U, never>;

/** "3 products", "1 category": the source's own word for its items. */
const counted =
  ({ source }: { source: DesignSourceId }) =>
  (n: number) =>
    plural(n, designSources[source].one, designSources[source].many);

/** How many items a design draws: the default's include those on Default. */
function usesLabel<D extends Design, U extends DesignUser>(
  kind: AnyKind<D, U>,
  design: D,
  list: DesignList<D>,
) {
  const own = design.uses;
  const following = design.isDefault ? list.following : 0;
  const uses = counted(kind)(own + following);
  if (!own && !following) return `No ${designSources[kind.source].many} yet`;
  if (!following) return uses;
  return own ? `${uses}, ${following} on Default` : `${uses} on Default`;
}

/** New design: its name, and the default or a starting design to begin as. */
function NewDesignDialog<D extends Design, U extends DesignUser>({
  kind,
  list,
  onClose,
}: {
  kind: AnyKind<D, U>;
  list: DesignList<D>;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const refresh = useRefreshDesigns(kind);
  const words = designSources[kind.source];
  const fallback = list.designs.find((design) => design.isDefault);
  const [title, setTitle] = useState("");
  const [start, setStart] = useState("default");
  const [error, setError] = useState<string | null>(null);
  const create = useMutation({
    mutationFn: () =>
      kind.api.create({
        title: title.trim(),
        ...(start === "default" ? {} : { starter: start }),
      }),
    onSuccess: (made) => {
      refresh();
      toast.success(`Added ${made.title}`);
      onClose();
      void navigate({
        to: "/admin/pages/$pageId/edit",
        params: { pageId: made.id },
      });
    },
  });
  const options = [
    {
      value: "default",
      label: fallback ? `Copy of ${fallback.title}` : "Copy of the default",
      description: "The default design as it is now, to change from there.",
    },
    ...list.starters.map((starter) => ({
      value: starter.id,
      label: starter.name,
      description: starter.description,
    })),
  ];
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-[560px]">
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (!title.trim()) return setError("Enter a name");
            setError(null);
            create.mutate();
          }}
        >
          <div className="grid gap-1">
            <DialogTitle>New {words.one} design</DialogTitle>
            <DialogDescription>
              It opens in the page editor. No {words.one} uses it until you
              choose it in {words.a}'s Page design, or make it the default.
            </DialogDescription>
          </div>
          <Field label="Name" hint={`Only admins see it: ${kind.examples}…`}>
            <Input
              autoFocus
              value={title}
              maxLength={pageLimits.title}
              onChange={(event) => setTitle(event.target.value)}
            />
          </Field>
          {options.length > 1 ? (
            <fieldset className="grid gap-2">
              <legend className="mb-1 font-[550] text-foreground">
                Start from
              </legend>
              <RadioCards
                aria-label="Start from"
                columns={options.length > 2 ? 3 : 2}
                value={start}
                onValueChange={setStart}
                options={options}
              />
            </fieldset>
          ) : (
            <p className="text-muted-foreground leading-[1.6]">
              It starts as a copy of {fallback?.title ?? "the default"}.
            </p>
          )}
          <Feedback error={error ?? create.error?.message} />
          <DialogFooter>
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={create.isPending}>
              Create and edit
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function RenameDialog<D extends Design, U extends DesignUser>({
  kind,
  design,
  onClose,
}: {
  kind: AnyKind<D, U>;
  design: D;
  onClose: () => void;
}) {
  const refresh = useRefreshDesigns(kind);
  const [title, setTitle] = useState(design.title);
  const rename = useMutation({
    mutationFn: () => kind.api.rename(design.id, title.trim()),
    onSuccess: (list) => {
      refresh(list);
      toast.success(`Renamed it ${title.trim()}`);
      onClose();
    },
  });
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-[440px]">
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (title.trim() && title.trim() !== design.title) rename.mutate();
            else onClose();
          }}
        >
          <div className="grid gap-1">
            <DialogTitle>Rename design</DialogTitle>
            <DialogDescription>
              Only admins see a design's name, so it changes at once.
            </DialogDescription>
          </div>
          <Field label="Name">
            <Input
              autoFocus
              value={title}
              maxLength={pageLimits.title}
              onChange={(event) => setTitle(event.target.value)}
            />
          </Field>
          <Feedback error={rename.error?.message} />
          <DialogFooter>
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={rename.isPending}>
              Rename
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** The items a deleted design's items move to, named before it goes. */
function DeleteDialog<D extends Design, U extends DesignUser>({
  kind,
  design,
  list,
  onClose,
}: {
  kind: AnyKind<D, U>;
  design: D;
  list: DesignList<D>;
  onClose: () => void;
}) {
  const refresh = useRefreshDesigns(kind);
  const words = designSources[kind.source];
  const count = counted(kind);
  const fallback = list.designs.find((each) => each.isDefault);
  const destroy = useMutation({
    mutationFn: () => kind.api.remove(design.id),
    onSuccess: ({ moved }) => {
      refresh();
      toast.success(
        moved.length
          ? `Deleted ${design.title}: ${count(moved.length)} moved to the default`
          : `Deleted ${design.title}`,
      );
    },
    onError: (failure) => toast.error(failure.message),
  });
  const users = design.uses;
  const shown = kind.usersOf(design).slice(0, 8);
  const more = users - shown.length;
  return (
    <AlertDialog open onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent>
        <AlertDialogTitle>Delete {design.title}?</AlertDialogTitle>
        <AlertDialogDescription>
          {users === 0
            ? `No ${words.one} uses it. The design and its draft are removed.`
            : `${count(users)} ${users === 1 ? "uses" : "use"} it and will show the default, ${fallback?.title ?? `the ${words.page}`}, instead:`}
        </AlertDialogDescription>
        {shown.length > 0 && (
          <ul
            aria-label={`${words.many[0]?.toUpperCase()}${words.many.slice(1)} moving to the default`}
            className="grid gap-1 rounded-(--fr-radius) bg-(--fr-input) p-3"
          >
            {shown.map((user) => (
              <li key={user.id} className="flex min-w-0 justify-between gap-3">
                <span className="truncate text-foreground">{user.title}</span>
                <span className="shrink-0 text-(--fr-text-muted)">
                  {kind.detailOf?.(user)}
                </span>
              </li>
            ))}
            {more > 0 && (
              <li className="text-(--fr-text-muted)">
                and {more} more {more === 1 ? words.one : words.many}
              </li>
            )}
          </ul>
        )}
        <div className="flex justify-end gap-2.5">
          <AlertDialogCancel>Keep it</AlertDialogCancel>
          <AlertDialogAction
            onClick={() => {
              destroy.mutate();
              onClose();
            }}
          >
            Delete design
          </AlertDialogAction>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  );
}

type Acting<D> = { act: "rename" | "delete"; design: D } | null;

function DesignMenu<D extends Design, U extends DesignUser>({
  kind,
  design,
  onAct,
}: {
  kind: AnyKind<D, U>;
  design: D;
  onAct: (acting: Acting<D>) => void;
}) {
  const navigate = useNavigate();
  const refresh = useRefreshDesigns(kind);
  const words = designSources[kind.source];
  // The source's first page: what its items show when no other is live.
  const base = design.slug === words.base;
  const setDefault = useMutation({
    mutationFn: () => kind.api.setDefault(design.id),
    onSuccess: (list) => {
      refresh(list);
      toast.success(`${design.title} is the default now`);
    },
    onError: (failure) => toast.error(failure.message),
  });
  const duplicate = useMutation({
    mutationFn: () => kind.api.duplicate(design.id),
    onSuccess: (made) => {
      refresh();
      toast.success(`Duplicated as ${made.title}`);
    },
    onError: (failure) => toast.error(failure.message),
  });
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label={`${design.title} actions`}
        >
          <MoreHorizontal />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem
          onSelect={() =>
            void navigate({
              to: "/admin/pages/$pageId/edit",
              params: { pageId: design.id },
            })
          }
        >
          <Pencil />
          Edit design
        </DropdownMenuItem>
        <DropdownMenuItem
          disabled={design.isDefault || !design.published}
          title={
            design.published
              ? undefined
              : "Publish it first: a draft can't be the default"
          }
          onSelect={() => setDefault.mutate()}
        >
          <Star />
          {design.published
            ? "Set as default"
            : "Set as default (publish it first)"}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => duplicate.mutate()}>
          <Copy />
          Duplicate
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => onAct({ act: "rename", design })}>
          <TextCursorInput />
          Rename
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          variant="destructive"
          disabled={design.isDefault || base}
          onSelect={() => onAct({ act: "delete", design })}
        >
          <Trash2 />
          {base
            ? `Delete (the ${words.page} stays)`
            : design.isDefault
              ? "Delete (make another the default first)"
              : "Delete"}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function DesignsTab<D extends Design, U extends DesignUser>({
  kind,
}: {
  kind: AnyKind<D, U>;
}) {
  const navigate = useNavigate();
  const readOnly = useReadOnly();
  const query = useQuery(kind.api.options);
  const fill = kind.useFill();
  const [creating, setCreating] = useState(false);
  const [acting, setActing] = useState<Acting<D>>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const words = designSources[kind.source];
  const list = query.data;
  if (query.isError)
    return (
      <div className="p-5">
        <QueryError error={query.error} retry={() => query.refetch()} />
      </div>
    );
  if (!list)
    return (
      <div className="p-5">
        <Loading />
      </div>
    );
  const fallback = list.designs.find((design) => design.isDefault);
  const shows = fallback?.title ?? "the default";
  return (
    <div ref={scroller} className="min-h-0 flex-1 overflow-auto">
      <FrameRoot.Provider value={scroller}>
        <div className="grid gap-4 px-5 pt-4 pb-10 max-sm:px-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <p className="max-w-150 text-muted-foreground leading-[1.6]">
              Every {words.one}'s page is drawn with a design, made in the page
              editor with the {words.one}'s fields. Choose one in {words.a}'s
              Page design;{" "}
              {list.following > 0
                ? `${counted(kind)(list.following)} left on Default ${list.following === 1 ? "shows" : "show"} ${shows}.`
                : `${words.many} left on Default show ${shows}.`}
              {kind.also && ` ${kind.also}`}
            </p>
            {!readOnly && (
              <Button onClick={() => setCreating(true)}>
                <Plus />
                New design
              </Button>
            )}
          </div>
          {list.designs.length === 0 ? (
            <p className="text-muted-foreground">
              Your site has no {words.page} yet. Add it from the alert above,
              then make more designs from it.
            </p>
          ) : (
            <ul
              {...{ [`data-${kind.source}-designs`]: "" }}
              className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,15rem),1fr))] gap-4"
            >
              {list.designs.map((design) => (
                <GridCard
                  key={design.id}
                  title={design.title}
                  detail={
                    <span className="block truncate font-sans text-[12px]">
                      {usesLabel(kind, design, list)}
                    </span>
                  }
                  status={
                    design.isDefault ? (
                      <Badge variant="tint">Default</Badge>
                    ) : !design.published ? (
                      <Badge
                        variant="neutral"
                        title={`A draft: its ${words.many} show the default until it's published`}
                      >
                        Draft
                      </Badge>
                    ) : undefined
                  }
                  preview={
                    <PagePreview
                      pageId={design.id}
                      title={design.title}
                      {...fill}
                    />
                  }
                  label={`Edit ${design.title}`}
                  onOpen={() =>
                    void navigate({
                      to: "/admin/pages/$pageId/edit",
                      params: { pageId: design.id },
                    })
                  }
                  menu={
                    readOnly ? undefined : (
                      <DesignMenu
                        kind={kind}
                        design={design}
                        onAct={setActing}
                      />
                    )
                  }
                />
              ))}
            </ul>
          )}
        </div>
      </FrameRoot.Provider>
      {creating && (
        <NewDesignDialog
          kind={kind}
          list={list}
          onClose={() => setCreating(false)}
        />
      )}
      {acting?.act === "rename" && (
        <RenameDialog
          kind={kind}
          design={acting.design}
          onClose={() => setActing(null)}
        />
      )}
      {acting?.act === "delete" && (
        <DeleteDialog
          kind={kind}
          design={acting.design}
          list={list}
          onClose={() => setActing(null)}
        />
      )}
    </div>
  );
}
