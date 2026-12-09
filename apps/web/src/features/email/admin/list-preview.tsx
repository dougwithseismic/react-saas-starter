/*
 * An email in Admin → Emails' grid (PRD 146, part B): the top of it as it
 * arrives, drawn at an inbox's width and scaled down to the card, out of
 * reach of the pointer and keyboard. It draws once it scrolls near.
 */
import type { EmailListItem } from "@repo/contracts";
import { Skeleton } from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { useRoom } from "../../design/frames";
import { emailListPreviewOptions } from "./list-queries";
import { framed, useSeenOnce } from "./shared";

/** The width an email is drawn at: an inbox's reading pane. */
const inboxWidth = 640;

export function EmailListPreview({ email }: { email: EmailListItem }) {
  const { ref, seen } = useSeenOnce<HTMLDivElement>();
  const width = useRoom(ref);
  const preview = useQuery({
    ...emailListPreviewOptions(email),
    enabled: seen,
  });
  const scale = width / inboxWidth;
  return (
    <div ref={ref} className="relative aspect-[4/3] overflow-hidden bg-muted">
      {preview.data && width > 0 ? (
        <iframe
          title={`${email.name}, as it arrives`}
          srcDoc={framed(preview.data.html)}
          sandbox=""
          tabIndex={-1}
          aria-hidden="true"
          className="pointer-events-none absolute top-0 left-0 origin-top-left border-0 bg-white"
          style={{
            width: inboxWidth,
            // The card's 4:3, at the inbox's width.
            height: inboxWidth * 0.75,
            transform: `scale(${scale})`,
            // Drawn light, as the editor's Desktop view draws it: the
            // admin's dark scheme would otherwise reach its dark styles.
            colorScheme: "light",
          }}
        />
      ) : preview.isError ? (
        <p className="p-3 text-[12px] text-muted-foreground leading-[1.45]">
          This email couldn't be drawn: {preview.error.message}
        </p>
      ) : (
        <div aria-hidden="true" className="grid gap-2 p-4">
          <Skeleton className="h-3 w-1/3 rounded-sm" />
          <Skeleton className="h-2 w-5/6 rounded-sm" />
          <Skeleton className="h-2 w-2/3 rounded-sm" />
        </div>
      )}
    </div>
  );
}
