/*
 * An event's attendee list as CSV (PRD 147, part C1), filtered as the
 * People tab is: who, their answer, their ticket's tier and door code,
 * when they came (checked in at the door, or into the live room), who
 * let them in, whether the door sold it, and one column per question.
 * People's details whole, so the read-only demo is refused it
 * (`csvExports.people`).
 */
import {
  type AttendeeFilters,
  attendeeMatches,
  type CommunityEventAttendees,
  doorPaymentLabels,
  type RsvpState,
  rsvpLabels,
} from "@repo/contracts";
import { csvLines } from "../../lib/csv.js";

const answerWords: Record<RsvpState, string> = {
  ...rsvpLabels,
  waitlist: "Waitlist",
};

/** `2026-12-10 19:42` in UTC, which a spreadsheet reads as a time. */
const when = (value: string | null) =>
  value ? `${value.slice(0, 10)} ${value.slice(11, 16)}` : null;

export function attendeesCsv(
  found: CommunityEventAttendees,
  filters: AttendeeFilters,
) {
  const rows = found.attendees.filter((row) => attendeeMatches(row, filters));
  // The questions, in the order they're first answered.
  const questions = [
    ...new Set(
      rows.flatMap(
        (row) => row.ticket?.answers.map((each) => each.label) ?? [],
      ),
    ),
  ];
  return csvLines([
    [
      "Name",
      "Email",
      "Answer",
      "Ticket",
      "Door code",
      "Came (UTC)",
      "Let in by",
      "Sold at the door",
      "Newsletter",
      "Registered (UTC)",
      ...questions,
    ],
    ...rows.map((row) => [
      row.name,
      row.email,
      row.rsvp ? answerWords[row.rsvp] : "No answer",
      row.ticket?.tier ?? null,
      row.ticket?.code ?? null,
      when(row.came),
      row.ticket?.checkedInBy ?? null,
      row.ticket?.door ? doorPaymentLabels[row.ticket.door] : null,
      row.newsletter ? "Yes" : null,
      when(row.at),
      ...questions.map(
        (label) =>
          row.ticket?.answers.find((each) => each.label === label)?.value ??
          null,
      ),
    ]),
  ]);
}
