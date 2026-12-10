/*
 * The event editor's Page design card (PRD 155, part C): which design the
 * event's page is drawn with, as a small live preview filled in with this
 * event, a select of the site's designs ("Default (…)" first), Edit design
 * (the page editor, previewing this event) and Preview (its page). A
 * choice is saved at once, on its own: it isn't part of the event's form.
 * A date in a series asks whether the dates after it take it too.
 */
import {
  type AdminCommunityEvent,
  type EventChangeScope,
  eventPath,
} from "@repo/contracts";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  Button,
  Field,
  SettingsCard,
  toast,
} from "@repo/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ExternalLink, LayoutTemplate, Pencil } from "lucide-react";
import { useId, useState } from "react";
import { PagePreview } from "../../design/preview";
import { useReadOnly } from "../../store/admin/shared";
import { eventDesigns, eventDesignsOptions } from "../queries";
import { usePreviewEvents, useRefreshDesigns } from "./designs";
import { ScopeChoice, selectClass } from "./shared";

/** The select's value for the default: no design of its own. */
const followDefault = "";

/** A design for the event (null: the default), and which dates take it. */
type Choice = { designId: string | null; applyTo: EventChangeScope };

export function PageDesignCard({
  event,
}: {
  /** Null for an event not saved yet: it starts on the default. */
  event: AdminCommunityEvent | null;
}) {
  const id = useId();
  const readOnly = useReadOnly();
  const refresh = useRefreshDesigns();
  const designs = useQuery(eventDesignsOptions);
  const slug = event?.slug ?? undefined;
  const events = usePreviewEvents(slug);
  // A choice for a series' date waits for which dates it's for.
  const [asking, setAsking] = useState<Choice | null>(null);
  const choose = useMutation({
    mutationFn: ({ designId, applyTo }: Choice) =>
      eventDesigns.choose(event?.id ?? "", {
        designId,
        following: applyTo === "following",
      }),
    onSuccess: (chosen) => {
      refresh();
      const name = nameOf(chosen.designId, "the design");
      toast.success(
        chosen.dates > 1
          ? `${chosen.dates} dates use ${name} now`
          : `This event uses ${name} now`,
      );
    },
    onError: (failure) => toast.error(failure.message),
  });

  const list = designs.data?.designs ?? [];
  const nameOf = (designId: string | null, unknown: string) =>
    designId
      ? (list.find((design) => design.id === designId)?.title ?? unknown)
      : "the default";
  const fallback = list.find((design) => design.isDefault);
  // Its own design while it's there; one deleted since reads as Default.
  const own = list.find((design) => design.id === event?.designId) ?? null;
  const value = choose.isPending
    ? (choose.variables.designId ?? followDefault)
    : (own?.id ?? followDefault);
  const picked = list.find((design) => design.id === value) ?? null;
  // What its page shows: a draft design's events show the default.
  const shown = picked?.published ? picked : fallback;
  // Edit design opens the one chosen, a draft too: finishing it is why.
  const editing = picked ?? fallback;
  const pick = (next: string) => {
    const designId = next || null;
    if (!event || designId === (own?.id ?? null)) return;
    if (event.series) setAsking({ designId, applyTo: "this" });
    else choose.mutate({ designId, applyTo: "this" });
  };

  return (
    <SettingsCard
      title="Page design"
      description="How this event's page looks. Designs are made in the page editor with the event's fields."
    >
      <div
        data-event-design-card=""
        className="grid gap-3.5 sm:grid-cols-[176px_1fr] sm:items-start"
      >
        <div className="overflow-hidden rounded-(--fr-radius) border border-(--fr-card-border)">
          {shown ? (
            <PagePreview
              pageId={shown.id}
              title={shown.title}
              width={176}
              events={events}
            />
          ) : (
            <div className="grid aspect-[16/10] place-content-center bg-muted text-(--fr-text-muted)">
              <LayoutTemplate aria-hidden className="size-5" />
            </div>
          )}
        </div>
        <div className="grid min-w-0 gap-3">
          <Field
            label="Design"
            htmlFor={id}
            hint={
              !event
                ? "Save the event first, then choose its design. It starts on the default."
                : picked && !picked.published
                  ? `${picked.title} is a draft: this event shows ${fallback?.title ?? "the default"} until it's published.`
                  : picked
                    ? "Editing a design changes the page of every event that uses it."
                    : "Follows the default, whichever design that is later."
            }
          >
            <select
              id={id}
              className={selectClass}
              value={value}
              disabled={!event || readOnly || choose.isPending || !designs.data}
              onChange={(change) => pick(change.target.value)}
            >
              <option value={followDefault}>
                Default ({fallback?.title ?? "Event page"})
              </option>
              {list.map((design) => (
                <option key={design.id} value={design.id}>
                  {design.title}
                  {design.published ? "" : " (draft)"}
                </option>
              ))}
            </select>
          </Field>
          <div className="flex flex-wrap gap-2">
            {editing && (
              <Button asChild variant="secondary" size="sm">
                <Link
                  to="/admin/pages/$pageId/edit"
                  params={{ pageId: editing.id }}
                  search={slug ? { event: slug } : {}}
                >
                  <Pencil />
                  Edit design
                </Link>
              </Button>
            )}
            {slug && (
              <Button asChild variant="secondary" size="sm">
                <a href={eventPath(slug)} target="_blank" rel="noreferrer">
                  <ExternalLink />
                  Preview
                  <span className="sr-only">(opens in a new tab)</span>
                </a>
              </Button>
            )}
            <Button asChild variant="ghost" size="sm">
              <Link to="/admin/events" search={{ tab: "designs" }}>
                All designs
              </Link>
            </Button>
          </div>
        </div>
      </div>
      <AlertDialog
        open={!!asking}
        onOpenChange={(open) => !open && setAsking(null)}
      >
        <AlertDialogContent>
          <AlertDialogTitle>
            Use {nameOf(asking?.designId ?? null, "this design")} for…
          </AlertDialogTitle>
          {asking && (
            <ScopeChoice
              legend="Which dates"
              value={asking.applyTo}
              onChange={(applyTo) => setAsking({ ...asking, applyTo })}
            />
          )}
          <AlertDialogDescription>
            {asking?.applyTo === "following"
              ? "Dates the series adds later get it too."
              : "The other dates in the series keep theirs."}
          </AlertDialogDescription>
          <div className="flex justify-end gap-2.5">
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (asking) choose.mutate(asking);
                setAsking(null);
              }}
            >
              Use it
            </AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </SettingsCard>
  );
}
