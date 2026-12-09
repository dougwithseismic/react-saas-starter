/*
 * Admin → Emails → Campaigns (PRD 145, part C): one email to a segment of
 * people, now or at a set time, started from a template. The list shows
 * each campaign's segment, its send and what it did; a new one starts as a
 * draft from a template and opens in the editor, which shows who it
 * reaches before it goes.
 */
import {
  adminPostSchema,
  type CampaignCreate,
  type CampaignRow,
  newsletterLimits,
  opensLabel,
  sendStatusLabels,
} from "@repo/contracts";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  Field,
  Input,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  toast,
} from "@repo/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { Megaphone, Plus } from "lucide-react";
import { useId, useState } from "react";
import { Loading, QueryError } from "../../../components/query-state";
import { post } from "../../../lib/api";
import { ApiError } from "../../../lib/auth-client";
import { relativeTime } from "../../account/shared";
import { ClickableRow, ListToolbar } from "../../admin/list";
import {
  count,
  PostStatusBadge,
  SendingAlert,
  useReadOnly,
  when,
} from "../../newsletter/admin/shared";
import { refreshNewsletter } from "../../newsletter/queries";
import { EmailTabs } from "../admin/shared";
import { type ChosenTemplate, TemplateChooser } from "../templates";
import { campaignListOptions, campaignsApi } from "./queries";
import { CampaignSegmentField } from "./reach";

/** A new campaign: its name, the segment it goes to and what it starts from. */
function NewCampaignDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const navigate = useNavigate();
  const id = useId();
  const [title, setTitle] = useState("");
  const [segmentId, setSegmentId] = useState<string | null>(null);
  const [start, setStart] = useState<ChosenTemplate | null>(null);
  const [error, setError] = useState<string | null>(null);
  const create = useMutation({
    mutationFn: () => {
      const input: CampaignCreate = {
        title: title.trim(),
        segmentId,
        start: start
          ? {
              subject: start.subject,
              preheader: start.preheader,
              body: start.body,
              // A template built with blocks starts it with them (PRD 146).
              design: start.design ?? null,
            }
          : undefined,
      };
      return post(campaignsApi, adminPostSchema, input);
    },
    onSuccess: (created) => {
      refreshNewsletter();
      reset(false);
      void navigate({
        to: "/admin/email/campaigns/$campaignId",
        params: { campaignId: created.id },
      });
    },
    onError: (failure) => {
      if (failure instanceof ApiError && failure.status < 500)
        setError(failure.message);
      else toast.error(failure.message);
    },
  });
  const reset = (next: boolean) => {
    if (!next) {
      setTitle("");
      setSegmentId(null);
      setStart(null);
      setError(null);
    }
    onOpenChange(next);
  };
  return (
    <Dialog open={open} onOpenChange={reset}>
      <DialogContent className="w-[min(760px,calc(100%-32px))]">
        <form
          className="grid gap-4"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            if (!title.trim()) return setError("Name the campaign");
            create.mutate();
          }}
        >
          <div className="grid gap-1">
            <DialogTitle>New campaign</DialogTitle>
            <DialogDescription>
              One email to a segment of people, now or at a time you pick. It
              starts as a draft: nothing is sent until you send it.
            </DialogDescription>
          </div>
          <Field
            label="Name"
            htmlFor={id}
            error={error}
            hint="For you; the email's subject is set in the editor."
          >
            <Input
              id={id}
              autoFocus
              maxLength={newsletterLimits.title}
              value={title}
              aria-invalid={!!error || undefined}
              onChange={(event) => {
                setTitle(event.target.value);
                setError(null);
              }}
            />
          </Field>
          <CampaignSegmentField value={segmentId} onChange={setSegmentId} />
          <div className="grid gap-2">
            <p className="font-[550] text-foreground">Start from</p>
            {open && (
              <TemplateChooser value={start?.id ?? null} onChange={setStart} />
            )}
          </div>
          <DialogFooter>
            <Button
              variant="secondary"
              type="button"
              onClick={() => reset(false)}
            >
              Cancel
            </Button>
            <Button type="submit" loading={create.isPending}>
              Create campaign
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const dash = <span className="text-(--fr-text-muted)">—</span>;

function StatusCell({ row }: { row: CampaignRow }) {
  return (
    <span className="grid justify-items-start gap-0.5">
      <PostStatusBadge status={row.status} />
      {row.status === "scheduled" && row.scheduledAt && (
        <span className="whitespace-nowrap text-(--fr-text-muted) text-[11px]">
          {when(row.scheduledAt)}
        </span>
      )}
      {row.send && row.send.status !== "sent" && (
        <span
          className={
            row.send.status === "paused"
              ? "text-(--fr-warning) text-[11px]"
              : "text-(--fr-text-muted) text-[11px]"
          }
        >
          {sendStatusLabels[row.send.status]}
        </span>
      )}
    </span>
  );
}

export default function AdminCampaignsPage() {
  const navigate = useNavigate();
  const readOnly = useReadOnly();
  const [creating, setCreating] = useState(false);
  const list = useQuery(campaignListOptions);
  const rows = list.data?.campaigns;
  const open = (row: CampaignRow) =>
    void navigate({
      to: "/admin/email/campaigns/$campaignId",
      params: { campaignId: row.id },
    });
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <ListToolbar title="Emails" titleOnPhones={false}>
        <EmailTabs current="/admin/email/campaigns" />
        {!readOnly && (
          <Button onClick={() => setCreating(true)} aria-label="New campaign">
            <Plus />
            <span className="max-sm:hidden">New campaign</span>
          </Button>
        )}
      </ListToolbar>
      <div className="min-h-0 flex-1 overflow-auto">
        <div className="grid gap-3 px-5 pt-4 empty:hidden">
          <SendingAlert />
        </div>
        {list.isError ? (
          <div className="p-5">
            <QueryError error={list.error} retry={() => list.refetch()} />
          </div>
        ) : !rows ? (
          <div className="p-5">
            <Loading />
          </div>
        ) : rows.length === 0 ? (
          <div className="mx-auto grid max-w-[460px] justify-items-center gap-3 px-5 py-16 text-center">
            <span className="grid size-10 place-content-center rounded-full bg-(--fr-input)">
              <Megaphone className="size-4 text-(--fr-component)" />
            </span>
            <h2 className="font-[550] text-[14px] text-foreground">
              Send your first campaign
            </h2>
            <p className="text-muted-foreground leading-[1.6]">
              A campaign is one email to a segment of people: a launch to trial
              users, an offer to people who haven't bought. It reaches only the
              people in it who agreed to marketing email, and says how many it
              leaves out and why before it goes.
            </p>
            {!readOnly && (
              <Button onClick={() => setCreating(true)}>
                <Plus />
                New campaign
              </Button>
            )}
          </div>
        ) : (
          <div className="px-5 pt-4 pb-6">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Campaign</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="max-md:hidden">Segment</TableHead>
                  <TableHead className="text-right max-lg:hidden">
                    Recipients
                  </TableHead>
                  <TableHead
                    className="text-right max-xl:hidden"
                    title={opensLabel}
                  >
                    Opens
                    <span className="sr-only">
                      {" "}
                      (includes Apple Mail privacy opens)
                    </span>
                  </TableHead>
                  <TableHead
                    className="text-right max-lg:hidden"
                    title="People who clicked a link, scanners left out"
                  >
                    Clicks
                  </TableHead>
                  <TableHead className="text-right max-xl:hidden">
                    Unsubscribes
                  </TableHead>
                  <TableHead className="text-right max-sm:hidden">
                    Last edited
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row) => (
                  <ClickableRow key={row.id} onActivate={() => open(row)}>
                    <TableCell className="w-[34%] max-w-0">
                      <Link
                        to="/admin/email/campaigns/$campaignId"
                        params={{ campaignId: row.id }}
                        className="block truncate font-[550] text-foreground outline-none hover:underline focus-visible:underline"
                      >
                        {row.title || "Untitled campaign"}
                      </Link>
                    </TableCell>
                    <TableCell>
                      <StatusCell row={row} />
                    </TableCell>
                    <TableCell className="max-w-0 truncate max-md:hidden">
                      {row.segment?.name ?? dash}
                    </TableCell>
                    <TableCell className="text-right tabular-nums max-lg:hidden">
                      {row.send ? count(row.send.recipients) : dash}
                    </TableCell>
                    <TableCell className="text-right tabular-nums max-xl:hidden">
                      {row.send ? count(row.opens) : dash}
                    </TableCell>
                    <TableCell className="text-right tabular-nums max-lg:hidden">
                      {row.send ? count(row.clicks) : dash}
                    </TableCell>
                    <TableCell className="text-right tabular-nums max-xl:hidden">
                      {row.send ? count(row.unsubscribes) : dash}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-right text-muted-foreground max-sm:hidden">
                      {relativeTime(row.updatedAt)}
                    </TableCell>
                  </ClickableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </div>
      <NewCampaignDialog open={creating} onOpenChange={setCreating} />
    </div>
  );
}
