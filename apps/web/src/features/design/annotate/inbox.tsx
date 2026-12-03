/*
 * The inbox (PRD 111), in the admin header and on Admin → Design: design
 * tasks waiting for an agent, notes ready to review, and comments that
 * mention the admin they haven't read. It says where, never who. Nothing
 * shows while there's nothing in it, or when it can't be read.
 */
import { Button, cn, Popover, PopoverContent, PopoverTrigger } from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { Inbox as InboxIcon } from "lucide-react";
import { useState } from "react";
import { ago } from "../../editor/comments/thread";
import { PathLink } from "./panel";
import { inboxOptions } from "./queries";

export function InboxButton({
  detailed = false,
  className,
}: {
  /** Each count by name (Admin → Design), rather than their total. */
  detailed?: boolean;
  className?: string;
}) {
  const inbox = useQuery(inboxOptions);
  const [open, setOpen] = useState(false);
  if (!inbox.data) return null;
  const { waiting, ready, mentions, items } = inbox.data;
  const count = waiting + ready + mentions;
  const label = `Inbox: ${waiting} waiting for an agent, ${ready} ready to review, ${mentions} ${mentions === 1 ? "mention" : "mentions"}`;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          aria-label={label}
          data-inbox-count={count}
          className={cn("relative gap-1.5 tabular-nums", className)}
        >
          <InboxIcon />
          {detailed ? (
            <>
              <span className="sm:hidden">{count}</span>
              <span className="max-sm:hidden">
                {waiting} waiting · {ready} to review · {mentions}{" "}
                {mentions === 1 ? "mention" : "mentions"}
              </span>
            </>
          ) : (
            count > 0 && <span>{count}</span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="grid w-[min(320px,calc(100vw-16px))] gap-2 p-2.5"
      >
        <dl className="grid grid-cols-3 gap-1 text-center">
          {[
            ["Waiting for agent", waiting],
            ["Ready to review", ready],
            ["Mentions", mentions],
          ].map(([term, value]) => (
            <div
              key={term}
              className="flex flex-col-reverse gap-0.5 rounded-md bg-button p-1.5"
            >
              <dt className="text-(--fr-text-muted) text-[10px] leading-3">
                {term}
              </dt>
              <dd className="font-[550] text-[15px] text-foreground tabular-nums">
                {value}
              </dd>
            </div>
          ))}
        </dl>
        {items.length ? (
          <ul className="grid max-h-[50dvh] gap-0.5 overflow-y-auto">
            {items.map((item) => (
              <li key={`${item.kind}-${item.id}`}>
                <PathLink
                  href={item.href}
                  onFollow={() => setOpen(false)}
                  className="grid min-h-11 gap-0.5 rounded-md px-2 py-1.5 hover:bg-button"
                >
                  <span className="flex items-center gap-2">
                    <span className="truncate font-[550]">{item.title}</span>
                    <time
                      dateTime={item.at}
                      className="ml-auto shrink-0 text-(--fr-text-muted)"
                    >
                      {ago(item.at)}
                    </time>
                  </span>
                  <span className="text-(--fr-text-muted) text-[11px]">
                    {item.kind === "ready" ? "Ready to review" : "Mentions you"}
                  </span>
                </PathLink>
              </li>
            ))}
          </ul>
        ) : (
          <p className="py-2 text-center text-muted-foreground">
            Nothing to review and no new mentions.
          </p>
        )}
      </PopoverContent>
    </Popover>
  );
}
