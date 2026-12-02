/*
 * The editor's Publish button (PRD 81, part B): publish now, or from its
 * menu schedule a publish or unpublish, or share a preview link. What's
 * scheduled shows beside it; a click changes it. Viewers see what's
 * scheduled, read only, and no menu.
 */
import {
  isPreviewablePage,
  isReadOnly,
  type Page,
  type PageScheduleAction,
} from "@repo/contracts";
import {
  Badge,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Tooltip,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import {
  CalendarClock,
  CalendarX2,
  ChevronDown,
  Link2,
  TriangleAlert,
} from "lucide-react";
import { useState } from "react";
import {
  canScheduleUnpublish,
  firstSchedule,
  ScheduleDialog,
  scheduleSummary,
  scheduleWhen,
  usePageSchedule,
} from "../admin/page-schedule";
import { ShareDialog } from "../admin/page-share";
import { sessionOptions } from "../auth/queries";

export function PublishControls({
  page,
  publishing,
  upToDate,
  onPublish,
  extras,
  save,
  locked,
  beforeSchedule,
}: {
  page: Page;
  publishing: boolean;
  upToDate: boolean;
  onPublish: () => void;
  /** Scheduling and sharing; off for a translation. */
  extras: boolean;
  /** Saves the draft, before a link is made or a publish scheduled. */
  save: () => Promise<void>;
  /**
   * Why publishing waits, while someone else is editing (the soft lock,
   * PRD 83): Publish says so and its menu is gone.
   */
  locked?: string;
  /**
   * Checks the draft before a publish is scheduled (PRD 88), then `open`s
   * the schedule, or asks first; with `components` (PRD 78) to publish
   * with it.
   */
  beforeSchedule?: (open: (components?: string[]) => void) => void;
}) {
  const session = useQuery(sessionOptions);
  const readOnly = isReadOnly(session.data?.user.role);
  const { query } = usePageSchedule(page.id, extras);
  // The schedule being set, with the components to publish with it.
  const [scheduling, setScheduling] = useState<{
    action: PageScheduleAction;
    components?: string[];
  } | null>(null);
  const [sharing, setSharing] = useState(false);
  const schedule = (action: PageScheduleAction) => {
    if (action === "publish" && beforeSchedule)
      beforeSchedule((components) => setScheduling({ action, components }));
    else setScheduling({ action });
  };
  const live = page.status === "published";
  const schedules = query.data;
  const shown = extras ? firstSchedule(schedules) : null;
  const previewable = isPreviewablePage(page.slug);
  const label = publishing ? "Publishing…" : upToDate ? "Published" : "Publish";
  const plain = (
    <Button
      data-tour="editor-publish"
      disabled={publishing || upToDate}
      onClick={onPublish}
    >
      {label}
    </Button>
  );
  const chip = shown && {
    tip: shown.failedAt
      ? (shown.failure ?? "It was refused")
      : `${scheduleSummary(shown)}, with the draft as it is then`,
    icon: shown.failedAt ? (
      <TriangleAlert />
    ) : shown.action === "publish" ? (
      <CalendarClock />
    ) : (
      <CalendarX2 />
    ),
    text: shown.failedAt
      ? "Schedule failed"
      : `${shown.action === "publish" ? "Publishes" : "Unpublishes"} ${scheduleWhen(shown.at)}`,
  };
  if (locked)
    return (
      <Tooltip content={locked}>
        {/* Not disabled, so it can be focused and hovered for the reason. */}
        <Button
          data-tour="editor-publish"
          aria-disabled
          className="cursor-not-allowed opacity-50 active:scale-100"
          onClick={(event) => event.preventDefault()}
        >
          {label}
        </Button>
      </Tooltip>
    );
  if (!extras) return plain;
  // Viewers: what's scheduled, to read, beside the button.
  if (readOnly)
    return (
      <>
        {shown && chip && (
          <Tooltip content={chip.tip}>
            <Badge
              // Focusable, so the tooltip with why it failed opens by key.
              tabIndex={0}
              variant={shown.failedAt ? "warning" : "outline"}
              aria-label={scheduleSummary(shown)}
              className="h-7 gap-1.5 px-2 outline-none focus-visible:ring-2 focus-visible:ring-ring [&>svg]:size-3.5"
            >
              {chip.icon}
              <span className="max-lg:hidden">{chip.text}</span>
            </Badge>
          </Tooltip>
        )}
        {plain}
      </>
    );
  return (
    <>
      {shown && chip && (
        <Tooltip content={chip.tip}>
          <Button
            variant={shown.failedAt ? "danger" : "tinted"}
            aria-label={`${scheduleSummary(shown)}. Change it`}
            onClick={() => schedule(shown.action)}
          >
            {chip.icon}
            <span className="max-lg:hidden">{chip.text}</span>
          </Button>
        </Tooltip>
      )}
      <div className="flex items-center">
        <Button
          data-tour="editor-publish"
          className="rounded-r-none"
          disabled={publishing || upToDate}
          onClick={onPublish}
        >
          {label}
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              // Not "…publish": "Publish" alone must name one button, for
              // voice control ("click Publish") as for tests.
              aria-label="Schedule or share"
              className="rounded-l-none border-l-white/25 px-1.5 data-[state=open]:bg-(--fr-tint-active)"
            >
              <ChevronDown />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-52">
            <DropdownMenuItem onSelect={() => schedule("publish")}>
              <CalendarClock />
              {schedules?.publish && !schedules.publish.failedAt
                ? "Change scheduled publish…"
                : "Schedule publish…"}
            </DropdownMenuItem>
            <DropdownMenuItem
              disabled={!canScheduleUnpublish(live, schedules)}
              onSelect={() => schedule("unpublish")}
            >
              <CalendarX2 />
              {schedules?.unpublish && !schedules.unpublish.failedAt
                ? "Change scheduled unpublish…"
                : "Schedule unpublish…"}
            </DropdownMenuItem>
            {previewable && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => setSharing(true)}>
                  <Link2 />
                  Share preview link…
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <ScheduleDialog
        pageId={page.id}
        action={scheduling?.action ?? null}
        live={live}
        components={scheduling?.components}
        onClose={() => setScheduling(null)}
        beforeSave={save}
      />
      {previewable && (
        <ShareDialog
          pageId={page.id}
          open={sharing}
          onOpenChange={setSharing}
          beforeCreate={save}
        />
      )}
    </>
  );
}
