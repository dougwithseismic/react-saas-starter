/*
 * Admin → Events → People (PRD 147, parts A, C1 and C2): the door (its
 * page and the door staff link) for an event that sells tickets, messages
 * to the attendees and how it went, then who registered or holds a
 * ticket, filtered by what the address says.
 */
import {
  type AdminCommunityEvent,
  type AttendeeFilters,
  doorPath,
  isPublicAudience,
} from "@repo/contracts";
import {
  Alert,
  Button,
  ConfirmAction,
  Field,
  Input,
  SettingsCard,
  toast,
} from "@repo/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { Copy, DoorOpen } from "lucide-react";
import { useId } from "react";
import { ApiError } from "../../../lib/auth-client";
import { queryClient } from "../../../lib/query-client";
import { useReadOnly } from "../../admin/export-link";
import {
  adminTicketsOptions,
  closeDoorLink,
  doorLinkOptions,
  newDoorLink,
} from "../queries";
import { FeedbackCard, MessagesCard } from "./messages";
import { Attendees } from "./shared";

export function PeopleTab({ event }: { event: AdminCommunityEvent }) {
  const search = useSearch({ from: "/admin/events/$eventId" });
  const navigate = useNavigate();
  const open = isPublicAudience(event.audience);
  const tickets = useQuery({ ...adminTicketsOptions(event.id), enabled: open });
  const sells = (tickets.data?.tiers.length ?? 0) > 0;
  const filters: AttendeeFilters = {
    q: search.q,
    tier: search.tier,
    in: search.in,
  };
  return (
    <>
      {sells && <DoorCard event={event} />}
      {open && <MessagesCard event={event} />}
      {open && <FeedbackCard event={event} />}
      <SettingsCard
        title={open ? "Who registered" : "Who answered"}
        description={
          open
            ? "Registrations from the event's page, ticket holders and members who answered. Each got a confirmation with the calendar file, and gets the reminders."
            : "Members of the space who answered, and who came to the live room."
        }
      >
        <Attendees
          event={event}
          filters={filters}
          onFilters={(next) =>
            void navigate({
              to: "/admin/events/$eventId",
              params: { eventId: event.id },
              search: { tab: "people", ...next },
              replace: true,
            })
          }
        />
      </SettingsCard>
    </>
  );
}

/** The door page, and the link that opens it for staff with no account. */
function DoorCard({ event }: { event: AdminCommunityEvent }) {
  const readOnly = useReadOnly();
  const inputId = useId();
  const link = useQuery({ ...doorLinkOptions(event.id), enabled: !readOnly });
  const key = doorLinkOptions(event.id).queryKey;
  const failed = (failure: unknown) =>
    toast.error(
      failure instanceof ApiError
        ? failure.message
        : "That didn't go through. Try again.",
    );
  const make = useMutation({
    mutationFn: () => newDoorLink(event.id),
    onSuccess: (next) => {
      queryClient.setQueryData(key, next);
      toast.success("Made a door staff link");
    },
    onError: failed,
  });
  const close = useMutation({
    mutationFn: () => closeDoorLink(event.id),
    onSuccess: (next) => {
      queryClient.setQueryData(key, next);
      toast.success("Turned the door staff link off");
    },
    onError: failed,
  });
  const staffHref = link.data?.href
    ? `${window.location.origin}${link.data.href}`
    : null;
  return (
    <SettingsCard
      title="The door"
      description="Scan tickets from a phone's camera, find people by name, and sell tickets at the door. It keeps working when the connection drops."
    >
      <div className="grid gap-4">
        <Button asChild variant="secondary" className="justify-self-start">
          <a href={doorPath(event.id)} target="_blank" rel="noreferrer">
            <DoorOpen />
            Open the door page
            <span className="sr-only">(opens in a new tab)</span>
          </a>
        </Button>
        {readOnly ? (
          <p className="text-muted-foreground">
            The door staff link opens the door to whoever has it, so the demo
            doesn't show it.
          </p>
        ) : staffHref ? (
          <div className="grid gap-2">
            <Field
              label="Door staff link"
              htmlFor={inputId}
              hint="Anyone with it can let people in and sell at the door, no account needed. A new link shuts this one."
            >
              <div className="flex gap-2">
                <Input
                  id={inputId}
                  readOnly
                  value={staffHref}
                  className="font-mono"
                  onFocus={(focus) => focus.target.select()}
                />
                <Button
                  variant="secondary"
                  onClick={() =>
                    void navigator.clipboard
                      .writeText(staffHref)
                      .then(() => toast.success("Copied the door staff link"))
                      .catch(() => toast.error("Couldn't copy"))
                  }
                >
                  <Copy />
                  Copy
                </Button>
              </div>
            </Field>
            <div className="flex flex-wrap gap-2">
              <ConfirmAction
                title="Make a new door staff link?"
                description="The link you have now stops working, on every phone that has it. Send the new one to your door staff."
                confirmLabel="Make a new link"
                disabled={make.isPending}
                onConfirm={() => make.mutate()}
              >
                New link
              </ConfirmAction>
              <ConfirmAction
                title="Turn the door staff link off?"
                description="Phones with the link can't open the door any more. Scans they haven't sent yet are lost."
                confirmLabel="Turn it off"
                disabled={close.isPending}
                onConfirm={() => close.mutate()}
              >
                Turn off
              </ConfirmAction>
            </div>
          </div>
        ) : link.isError ? (
          <Alert tone="danger">{link.error.message}</Alert>
        ) : (
          <div className="grid gap-2">
            <p className="text-muted-foreground">
              Door staff don't need an account: make a link and send it to them.
            </p>
            <Button
              className="justify-self-start"
              disabled={make.isPending || link.isPending}
              onClick={() => make.mutate()}
            >
              Make a door staff link
            </Button>
          </div>
        )}
      </div>
    </SettingsCard>
  );
}
