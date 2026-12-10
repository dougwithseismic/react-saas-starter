/*
 * What the event blocks show in the editor before the site has a public
 * event (PRD 147, part A): an evening meetup and an online workshop, a
 * week and a fortnight from now, so the page's design can be seen.
 */
import type { EventCard, EventsList, PublicEvent } from "@repo/contracts";

const day = 86_400_000;

/** Seven in the evening, `days` from now, in UTC. */
function evening(days: number, hours = 18) {
  const at = new Date(Date.now() + days * day);
  at.setUTCHours(hours, 0, 0, 0);
  return at.toISOString();
}

const meetup: EventCard = {
  id: "sample-meetup",
  slug: "sample-meetup",
  title: "Founders' evening meetup",
  summary:
    "Short talks from three founders, then drinks and an hour to meet everyone.",
  cover: null,
  startsAt: evening(7),
  endsAt: evening(7, 21),
  timeZone: "Europe/London",
  status: "upcoming",
  place: "in_person",
  where: "The Old Library",
  category: "Meetup",
  tags: ["founders"],
  full: false,
  href: "/events/sample-meetup",
};

const workshop: EventCard = {
  id: "sample-workshop",
  slug: "sample-workshop",
  title: "Pricing workshop",
  summary: "Ninety minutes on pricing your product, with time for questions.",
  cover: null,
  startsAt: evening(14, 16),
  endsAt: evening(14, 17),
  timeZone: "Europe/London",
  status: "upcoming",
  place: "online",
  where: "",
  category: "Workshop",
  tags: [],
  full: false,
  href: "/events/sample-workshop",
};

export const sampleEventsList: EventsList = {
  upcoming: [meetup, workshop],
  past: [],
  categories: ["Meetup", "Workshop"],
};

export const sampleEvent: PublicEvent = {
  ...meetup,
  // A picture, so a design's cover can be seen before any event has one.
  cover: { src: "/site/talk.webp", alt: "A founder giving a short talk" },
  audience: "anyone",
  description:
    "An evening for anyone building a company. Three founders talk for ten minutes each about **one thing they'd do differently**, then there's time to meet everyone.\n\nBring a question for the speakers.",
  doorsOpenAt: evening(7, 17),
  venue: {
    name: "The Old Library",
    address: "12 High Street, London",
    mapUrl: "",
    directions:
      "Five minutes from the station. Ring the bell at the side door.",
    accessibility:
      "Step-free entrance and an accessible toilet on the ground floor.",
  },
  online: null,
  hosts: [
    { name: "Sam Rivera", line: "Host", photo: null },
    { name: "Alex Chen", line: "Founder, Northwind", photo: null },
  ],
  agenda: [
    { time: "18:00", title: "Doors and drinks", details: "" },
    {
      time: "18:30",
      title: "Three talks",
      details: "Ten minutes each, then questions.",
    },
    { time: "19:30", title: "Meet everyone", details: "" },
  ],
  faqs: [
    {
      question: "Is it free?",
      answer: "Yes. Register so we know how many are coming.",
    },
  ],
  refundPolicy:
    "It's free. If you can't come, cancel from your confirmation email so someone on the waitlist gets your place.",
  capacity: 60,
  going: 24,
  placesLeft: 36,
  registration: { open: true, reason: null },
  tickets: null,
  replay: null,
  repeats: null,
  calendar: { ics: "#", google: "#", outlook: "#" },
  updatedAt: meetup.startsAt,
};
