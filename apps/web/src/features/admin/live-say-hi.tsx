/*
 * Say hi from a Live row (PRD 141, part B): words, prefilled, for the
 * visitor's chat bubble. The hello waits for their tab, whose next beat
 * (within a minute) takes it into a conversation assigned to whoever said
 * it, which the row then links to. Never an email. Only where the bubble
 * is on their page; the read-only demo sees the column without the button.
 * Someone with a chat open already gets a link to it instead: answer them
 * there rather than say hi over their question.
 */
import {
  type AdminLive,
  type LiveHelloState,
  type LiveVisitor,
  liveHelloDefault,
  liveHelloStateSchema,
  supportLimits,
} from "@repo/contracts";
import {
  Button,
  Field,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Textarea,
} from "@repo/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { MessageCircle } from "lucide-react";
import { useState } from "react";
import { post, problemOf } from "../../lib/api";
import { liveOptions } from "./queries";

const muted = "whitespace-nowrap text-muted-foreground";

export function SayHi({
  row,
  readOnly,
}: {
  row: LiveVisitor;
  readOnly: boolean;
}) {
  const hello = row.hello;
  if (!hello) return <span className={muted}>—</span>;
  if (hello.conversationId) return <ChatLink id={hello.conversationId} />;
  if (hello.said === "waiting")
    return (
      <span
        className={muted}
        title="Their tab takes it within a minute, on a page with the chat bubble."
      >
        Waiting for their tab
      </span>
    );
  if (hello.openChat)
    return (
      <ChatLink
        id={hello.openChat}
        title="They have a chat open with the team: answer it in Support."
      />
    );
  if (!hello.can)
    return (
      <span className={muted} title="The chat bubble isn't on their page.">
        No chat here
      </span>
    );
  if (readOnly) return <span className={muted}>—</span>;
  return <SayHiForm row={row} />;
}

function ChatLink({ id, title }: { id: string; title?: string }) {
  return (
    <Link
      to="/admin/support/$conversationId"
      params={{ conversationId: id }}
      className="whitespace-nowrap"
      title={title}
    >
      Open chat
    </Link>
  );
}

function SayHiForm({ row }: { row: LiveVisitor }) {
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const [body, setBody] = useState(liveHelloDefault);
  const say = useMutation({
    mutationFn: () =>
      post("/api/admin/live/hello", liveHelloStateSchema, {
        visitor: row.id,
        body,
      }),
    onSuccess: (state: LiveHelloState) => {
      client.setQueryData(
        liveOptions.queryKey,
        (data: AdminLive | undefined) =>
          data
            ? {
                ...data,
                rows: data.rows.map((other) =>
                  other.id === row.id ? { ...other, hello: state } : other,
                ),
              }
            : data,
      );
      setOpen(false);
    },
  });
  const who = row.user?.name ?? "this visitor";
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) {
          say.reset();
          setBody(liveHelloDefault);
        }
      }}
    >
      <PopoverTrigger asChild>
        <Button variant="tinted" size="sm">
          <MessageCircle aria-hidden />
          Say hi
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80">
        <form
          className="grid gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (body.trim()) say.mutate();
          }}
        >
          <Field
            label={`Say hi to ${who}`}
            hint="It pops up from their chat bubble within a minute, and starts a chat assigned to you. Never emailed."
            error={say.isError ? problemOf(say.error) : null}
          >
            <Textarea
              rows={3}
              value={body}
              maxLength={supportLimits.body}
              onChange={(event) => setBody(event.target.value)}
            />
          </Field>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              onClick={() => setOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={!body.trim() || say.isPending}>
              {say.isPending ? "Sending…" : "Send"}
            </Button>
          </div>
        </form>
      </PopoverContent>
    </Popover>
  );
}
