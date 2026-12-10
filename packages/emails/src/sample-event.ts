/*
 * The event an event's email is drawn with where nobody chose one (PRD 155,
 * part E): a share link, a copy from its history, an agent's look. The
 * breakfast the templates' samples are about, so its fields read the same
 * as their words. The editor's canvas previews a real event, or part A's
 * sample, and sends its values with each preview and test.
 */
import { eventEmailValues, type PublicEvent } from "@repo/contracts";

const sampleEvent: PublicEvent = {
  id: "sample-breakfast",
  slug: "founders-breakfast",
  title: "Founders' breakfast",
  summary: "Coffee, pastries and an hour with other founders before work.",
  cover: null,
  startsAt: "2027-01-14T08:00:00.000Z",
  endsAt: "2027-01-14T09:30:00.000Z",
  timeZone: "Europe/London",
  status: "upcoming",
  place: "in_person",
  where: "The Old Library",
  category: "Meetup",
  tags: ["founders"],
  full: false,
  href: "/events/founders-breakfast",
  audience: "anyone",
  description:
    "An hour for anyone building a company: coffee, pastries and **three short intros**, then time to meet everyone.",
  doorsOpenAt: "2027-01-14T07:45:00.000Z",
  venue: {
    name: "The Old Library",
    address: "12 High Street, Bristol",
    mapUrl: "",
    directions:
      "Five minutes from the station. Ring the bell at the side door.",
    accessibility:
      "Step-free entrance and an accessible toilet on the ground floor.",
  },
  online: null,
  hosts: [{ name: "Sam Rivera", line: "Host", photo: null }],
  agenda: [],
  faqs: [],
  refundPolicy:
    "It's free. If you can't come, cancel from your confirmation email so someone on the waitlist gets your place.",
  capacity: 40,
  going: 18,
  placesLeft: 22,
  registration: { open: true, reason: null },
  tickets: null,
  replay: null,
  repeats: null,
  calendar: {
    ics: "/api/events/founders-breakfast/ics",
    google: "",
    outlook: "",
  },
  updatedAt: "2027-01-01T09:00:00.000Z",
};

/** The sample event's fields, its links on `origin`. */
export const sampleEventFields = (origin: string) =>
  eventEmailValues(sampleEvent, origin);
