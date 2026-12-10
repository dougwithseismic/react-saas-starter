/*
 * An event's fields in its emails (PRD 155, part E). An event's account
 * emails (its confirmation and reminders, its tickets, the after-event
 * email) and its messages to attendees can hold `{{event.when}}` and the
 * rest of part A's fields: Personalise and typing "{{" list them under
 * their groups, each with its value for the event the canvas previews.
 */
import {
  type AdminCommunityEvent,
  eventEmailFields,
  eventEmailName,
  eventEmailValues,
  fieldKeywords,
  hiddenEventEmailValues,
} from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { useReadOnly } from "../admin/export-link";
import { usePreviewedEvent } from "../editor/event-preview";
import { eventPreviewOptions } from "../events/queries";
import type { EmailVariable } from "./canvas";

const origin = () => (typeof window === "undefined" ? "" : location.origin);

/** Each field as a value an email's words can hold, its sample `values`'. */
export function eventFieldVariables(
  values: Record<string, string> | null,
): EmailVariable[] {
  return eventEmailFields.map((item) => {
    const name = eventEmailName(item.key);
    return {
      name,
      label: item.label,
      group: item.group,
      sample: values?.[name] ?? "",
      hint: `${item.label}, from the event it's about${item.hint ? ` (${item.hint})` : ""}`,
      keywords: fieldKeywords(item),
    };
  });
}

/**
 * An event's kind of email (its confirmation, its tickets…): its fields'
 * values for the event the canvas previews, chosen in its Previewing bar.
 * Null when `on` is false.
 */
export function usePreviewedEventFields(on: boolean) {
  const event = usePreviewedEvent(on);
  return useMemo(
    () => (event ? eventEmailValues(event, origin()) : null),
    [event],
  );
}

/**
 * A message to an event's attendees: its own event's values, hidden from a
 * read-only demo account as the events admin hides a real event's title
 * (the server's preview hides them the same way). Null while they load,
 * or for an event without a page.
 */
export function useMessageEventFields(event: AdminCommunityEvent) {
  const viewer = useReadOnly();
  const preview = useQuery({
    ...eventPreviewOptions(event.slug ?? undefined),
    enabled: !!event.slug,
  });
  const shown = preview.data?.shown?.event;
  const answered = preview.isSuccess;
  return useMemo(() => {
    if (shown?.id === event.id) return eventEmailValues(shown, origin());
    if (viewer && answered) return hiddenEventEmailValues("Hidden in the demo");
    return null;
  }, [shown, event.id, viewer, answered]);
}
