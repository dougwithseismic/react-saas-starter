/*
 * Admin → Events → Designs (PRD 155, part C): the pages a site draws its
 * events' pages with. Each design is drawn live, filled in with the next
 * event (or the sample one), with how many events use it. A click opens it
 * in the page editor; its menu sets it as the default, duplicates, renames
 * or deletes it. Deleting names the events that move to the default.
 * New design starts from the default or a starting design (part B's).
 */
import {
  designBases,
  type EventDesign,
  type EventDesignList,
  eventDay,
  pageLimits,
  type SiteEvents,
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
import { useMemo, useRef, useState } from "react";
import { Loading, QueryError } from "../../../components/query-state";
import { queryClient } from "../../../lib/query-client";
import { GridCard } from "../../admin/pages-grid";
import { FrameRoot } from "../../design/frames";
import { PagePreview } from "../../design/preview";
import { plural } from "../../experiments/queries";
import { useReadOnly } from "../../store/admin/shared";
import {
  eventDesigns,
  eventDesignsOptions,
  eventPreviewOptions,
  shownEvents,
} from "../queries";
import { useRefreshEvents } from "./shared";

/** How many events a design draws: the default's include those on Default. */
function usesLabel(design: EventDesign, list: EventDesignList) {
  const own = design.events.length;
  const following = design.isDefault ? list.following : 0;
  const uses = plural(own + following, "event");
  if (!own && !following) return "No events yet";
  if (!following) return uses;
  return own ? `${uses}, ${following} on Default` : `${uses} on Default`;
}

/** The next event as visitors see it, to fill the designs' fields in. */
export function usePreviewEvents(slug?: string): SiteEvents | undefined {
  const shown = useQuery(eventPreviewOptions(slug)).data?.shown;
  return useMemo(() => shownEvents(shown), [shown]);
}

/** After a change: the designs, and the events whose design moved. */
export function useRefreshDesigns() {
  const refresh = useRefreshEvents();
  return (list?: EventDesignList) => {
    if (list) queryClient.setQueryData(eventDesignsOptions.queryKey, list);
    else
      void queryClient.invalidateQueries({
        queryKey: eventDesignsOptions.queryKey,
      });
    void refresh();
  };
}

/** New design: its name, and the default or a starting design to begin as. */
function NewDesignDialog({
  list,
  onClose,
}: {
  list: EventDesignList;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const refresh = useRefreshDesigns();
  const fallback = list.designs.find((design) => design.isDefault);
  const [title, setTitle] = useState("");
  const [start, setStart] = useState("default");
  const [error, setError] = useState<string | null>(null);
  const create = useMutation({
    mutationFn: () =>
      eventDesigns.create({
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
            <DialogTitle>New event design</DialogTitle>
            <DialogDescription>
              It opens in the page editor. No event uses it until you choose it
              in an event's Page design, or make it the default.
            </DialogDescription>
          </div>
          <Field label="Name" hint="Only admins see it: Workshop, Conference…">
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

function RenameDialog({
  design,
  onClose,
}: {
  design: EventDesign;
  onClose: () => void;
}) {
  const refresh = useRefreshDesigns();
  const [title, setTitle] = useState(design.title);
  const rename = useMutation({
    mutationFn: () => eventDesigns.rename(design.id, title.trim()),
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

/** The events a deleted design's events move to, named before it goes. */
function DeleteDialog({
  design,
  list,
  onClose,
}: {
  design: EventDesign;
  list: EventDesignList;
  onClose: () => void;
}) {
  const refresh = useRefreshDesigns();
  const fallback = list.designs.find((each) => each.isDefault);
  const destroy = useMutation({
    mutationFn: () => eventDesigns.remove(design.id),
    onSuccess: ({ moved }) => {
      refresh();
      toast.success(
        moved.length
          ? `Deleted ${design.title}: ${plural(moved.length, "event")} moved to the default`
          : `Deleted ${design.title}`,
      );
    },
    onError: (failure) => toast.error(failure.message),
  });
  const shown = design.events.slice(0, 8);
  const more = design.events.length - shown.length;
  return (
    <AlertDialog open onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent>
        <AlertDialogTitle>Delete {design.title}?</AlertDialogTitle>
        <AlertDialogDescription>
          {design.events.length === 0
            ? "No event uses it. The design and its draft are removed."
            : `${plural(design.events.length, "event")} ${design.events.length === 1 ? "uses" : "use"} it and will show the default, ${fallback?.title ?? "the Event page"}, instead:`}
        </AlertDialogDescription>
        {shown.length > 0 && (
          <ul
            aria-label="Events moving to the default"
            className="grid gap-1 rounded-(--fr-radius) bg-(--fr-input) p-3"
          >
            {shown.map((event) => (
              <li key={event.id} className="flex min-w-0 justify-between gap-3">
                <span className="truncate text-foreground">{event.title}</span>
                <span className="shrink-0 text-(--fr-text-muted)">
                  {eventDay(event.startsAt, event.timeZone)}
                </span>
              </li>
            ))}
            {more > 0 && (
              <li className="text-(--fr-text-muted)">
                and {plural(more, "more event")}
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

type Acting = { kind: "rename" | "delete"; design: EventDesign } | null;

function DesignMenu({
  design,
  onAct,
}: {
  design: EventDesign;
  onAct: (acting: Acting) => void;
}) {
  const navigate = useNavigate();
  const refresh = useRefreshDesigns();
  // The Event page: what events show when no other design is live.
  const base = design.slug === designBases.event;
  const setDefault = useMutation({
    mutationFn: () => eventDesigns.setDefault(design.id),
    onSuccess: (list) => {
      refresh(list);
      toast.success(`${design.title} is the default now`);
    },
    onError: (failure) => toast.error(failure.message),
  });
  const duplicate = useMutation({
    mutationFn: () => eventDesigns.duplicate(design.id),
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
        <DropdownMenuItem onSelect={() => onAct({ kind: "rename", design })}>
          <TextCursorInput />
          Rename
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          variant="destructive"
          disabled={design.isDefault || base}
          onSelect={() => onAct({ kind: "delete", design })}
        >
          <Trash2 />
          {base
            ? "Delete (the Event page stays)"
            : design.isDefault
              ? "Delete (make another the default first)"
              : "Delete"}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function EventDesignsTab() {
  const navigate = useNavigate();
  const readOnly = useReadOnly();
  const query = useQuery(eventDesignsOptions);
  const events = usePreviewEvents();
  const [creating, setCreating] = useState(false);
  const [acting, setActing] = useState<Acting>(null);
  const scroller = useRef<HTMLDivElement>(null);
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
  return (
    <div ref={scroller} className="min-h-0 flex-1 overflow-auto">
      <FrameRoot.Provider value={scroller}>
        <div className="grid gap-4 px-5 pt-4 pb-10 max-sm:px-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <p className="max-w-150 text-muted-foreground leading-[1.6]">
              Every event's page is drawn with a design, made in the page editor
              with the event's fields. Choose one in an event's Page design;{" "}
              {list.following > 0
                ? `${plural(list.following, "event")} left on Default ${list.following === 1 ? "shows" : "show"} ${fallback?.title ?? "the default"}.`
                : `events left on Default show ${fallback?.title ?? "the default"}.`}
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
              Your site has no Event page yet. Add it from the alert above, then
              make more designs from it.
            </p>
          ) : (
            <ul
              data-event-designs=""
              className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,15rem),1fr))] gap-4"
            >
              {list.designs.map((design) => (
                <GridCard
                  key={design.id}
                  title={design.title}
                  detail={
                    <span className="block truncate font-sans text-[12px]">
                      {usesLabel(design, list)}
                    </span>
                  }
                  status={
                    design.isDefault ? (
                      <Badge variant="tint">Default</Badge>
                    ) : !design.published ? (
                      <Badge
                        variant="neutral"
                        title="A draft: its events show the default until it's published"
                      >
                        Draft
                      </Badge>
                    ) : undefined
                  }
                  preview={
                    <PagePreview
                      pageId={design.id}
                      title={design.title}
                      events={events}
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
                      <DesignMenu design={design} onAct={setActing} />
                    )
                  }
                />
              ))}
            </ul>
          )}
        </div>
      </FrameRoot.Provider>
      {creating && (
        <NewDesignDialog list={list} onClose={() => setCreating(false)} />
      )}
      {acting?.kind === "rename" && (
        <RenameDialog design={acting.design} onClose={() => setActing(null)} />
      )}
      {acting?.kind === "delete" && (
        <DeleteDialog
          design={acting.design}
          list={list}
          onClose={() => setActing(null)}
        />
      )}
    </div>
  );
}
