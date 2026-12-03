/*
 * A CSV export's download link (PRD 114). An export of people's details
 * (`csvExports.people` in the contracts) carries them whole, so the server
 * refuses it to a read-only account; for one, the link is a disabled button
 * that says why, on hover, focus and to a screen reader, instead of a
 * download that fails. An export of content or counts downloads for it as
 * for an admin, and admins get every link as before.
 */
import { exportsPeople, isReadOnly } from "@repo/contracts";
import { Button, Tooltip, TooltipProvider } from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { sessionOptions } from "../auth/queries";

/** Why a read-only account's export button is off. */
export const readOnlyExportHint =
  "Only admins can export: this read-only account shows people masked.";

/** Whether the signed-in account is read-only (the demo login). */
export function useReadOnly() {
  const session = useQuery(sessionOptions);
  return isReadOnly(session.data?.user.role);
}

export function ExportLink({
  href,
  children,
  hint,
  className,
  buttonClassName,
}: {
  href: string;
  /** What the link shows: an icon and a label. */
  children: ReactNode;
  /** A tooltip for admins, as the screen had. */
  hint?: string;
  /**
   * The app's own button classes (`"button secondary"`), for screens
   * outside the admin panel's look; otherwise the UI kit's secondary Button.
   */
  className?: string;
  /** Extra classes for the UI kit's Button. */
  buttonClassName?: string;
}) {
  const refused = useReadOnly() && exportsPeople(href);
  if (refused)
    return (
      <TooltipProvider delayDuration={300}>
        <Tooltip content={readOnlyExportHint}>
          {/* A disabled button gets no pointer events: its wrapper takes
              the hover and focus that open the tooltip. */}
          {/* biome-ignore lint/a11y/noNoninteractiveTabindex: it's focusable so a keyboard reaches the hint. */}
          <span className="inline-flex" tabIndex={0} data-export="read-only">
            {className ? (
              <button type="button" className={className} disabled>
                {children}
              </button>
            ) : (
              <Button variant="secondary" className={buttonClassName} disabled>
                {children}
              </Button>
            )}
            <span className="sr-only">{readOnlyExportHint}</span>
          </span>
        </Tooltip>
      </TooltipProvider>
    );
  const link = className ? (
    <a className={className} href={href} download>
      {children}
    </a>
  ) : (
    <Button asChild variant="secondary" className={buttonClassName}>
      <a href={href} download>
        {children}
      </a>
    </Button>
  );
  // Its own provider, so it doesn't lean on the screen around it.
  return hint ? (
    <TooltipProvider delayDuration={300}>
      <Tooltip content={hint}>{link}</Tooltip>
    </TooltipProvider>
  ) : (
    link
  );
}
