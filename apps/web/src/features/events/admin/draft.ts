/*
 * Admin → Events' editor (PRD 147, part A) as data: an event as the form
 * holds it (strings for the inputs, times in the event's own zone), the
 * new event it starts from, and what the server takes from it: a whole
 * new event, or only the fields that changed (so a change to a series'
 * following dates leaves the rest of each date alone).
 */
import {
  type AdminCommunityEvent,
  type CommunityEventEdit,
  type CommunityEventInput,
  type EventAgendaItem,
  type EventAudience,
  type EventChangeScope,
  type EventFaq,
  type EventPlace,
  type EventRepeat,
  isPublicAudience,
  placeHasVenue,
  placeIsOnline,
  seriesLabel,
  zonedPickerMoment,
  zonedPickerValue,
} from "@repo/contracts";

const hour = 3_600_000;

export type HostDraft = { name: string; line: string; photo: string };

export type Draft = {
  audience: EventAudience;
  spaceId: string;
  slug: string;
  title: string;
  summary: string;
  description: string;
  cover: string;
  coverAlt: string;
  start: string;
  end: string;
  /** When the doors open, "" for not said. */
  doors: string;
  timeZone: string;
  place: EventPlace;
  meetingUrl: string;
  streamUrl: string;
  venueName: string;
  address: string;
  mapUrl: string;
  directions: string;
  accessibility: string;
  hostId: string;
  hosts: HostDraft[];
  agenda: EventAgendaItem[];
  faqs: EventFaq[];
  refundPolicy: string;
  category: string;
  /** Comma-separated, as typed. */
  tags: string;
  capacity: string;
  published: boolean;
  notes: string;
  chatSummary: string;
  recording: string;
  /** A new event's repeat, or a series' (which can't change); "" for none. */
  repeat: EventRepeat | "";
  /** The series' last date ("2027-03-31"), "" for no end. */
  until: string;
  /** A series' date: change it alone, or with the ones after it. */
  applyTo: EventChangeScope;
};

/** The event as the form holds it; a new one starts tomorrow at six. */
export function draftOf(
  event: AdminCommunityEvent | null,
  defaults: { timeZone: string; spaceId: string; audience: EventAudience },
): Draft {
  if (event)
    return {
      audience: event.audience,
      spaceId: event.spaceId ?? defaults.spaceId,
      slug: event.slug ?? "",
      title: event.title,
      summary: event.summary,
      description: event.description,
      cover: event.cover?.src ?? "",
      coverAlt: event.cover?.alt ?? "",
      start: zonedPickerValue(event.startsAt, event.timeZone),
      end: zonedPickerValue(event.endsAt, event.timeZone),
      doors: event.doorsOpenAt
        ? zonedPickerValue(event.doorsOpenAt, event.timeZone)
        : "",
      timeZone: event.timeZone,
      place: event.place,
      meetingUrl: event.meetingUrl,
      streamUrl: event.streamUrl,
      venueName: event.venue?.name ?? "",
      address: event.address ?? event.venue?.address ?? "",
      mapUrl: event.venue?.mapUrl ?? "",
      directions: event.venue?.directions ?? "",
      accessibility: event.venue?.accessibility ?? "",
      hostId: event.hostId ?? "",
      hosts: event.hosts.map((host) => ({
        name: host.name,
        line: host.line,
        photo: host.photo?.src ?? "",
      })),
      agenda: event.agenda,
      faqs: event.faqs,
      refundPolicy: event.refundPolicy,
      category: event.category,
      tags: event.tags.join(", "),
      capacity: event.capacity === null ? "" : String(event.capacity),
      published: event.published,
      notes: event.notes,
      chatSummary: event.chatSummary,
      recording: event.recording,
      repeat: event.series?.every ?? "",
      until: event.series?.until ?? "",
      applyTo: "this",
    };
  const tomorrow = zonedPickerValue(
    new Date(Date.now() + 24 * hour),
    defaults.timeZone,
  );
  return {
    audience: defaults.audience,
    spaceId: defaults.spaceId,
    slug: "",
    title: "",
    summary: "",
    description: "",
    cover: "",
    coverAlt: "",
    start: `${tomorrow.slice(0, 10)}T18:00`,
    end: `${tomorrow.slice(0, 10)}T19:00`,
    doors: "",
    timeZone: defaults.timeZone,
    place: "online",
    meetingUrl: "",
    streamUrl: "",
    venueName: "",
    address: "",
    mapUrl: "",
    directions: "",
    accessibility: "",
    hostId: "",
    hosts: [],
    agenda: [],
    faqs: [],
    refundPolicy: "",
    category: "",
    tags: "",
    capacity: "",
    // A new event is a draft until it's published from its page.
    published: false,
    notes: "",
    chatSummary: "",
    recording: "",
    repeat: "",
    until: "",
    applyTo: "this",
  };
}

/** "a, b, , c" → ["a", "b", "c"], without repeats. */
export const tagsOf = (typed: string) => [
  ...new Set(
    typed
      .split(",")
      .map((tag) => tag.trim())
      .filter(Boolean),
  ),
];

/** The draft as the server takes it; a problem to show when it can't be. */
export function inputOf(draft: Draft): CommunityEventInput | string {
  const startsAt = zonedPickerMoment(draft.start, draft.timeZone);
  const endsAt = zonedPickerMoment(draft.end, draft.timeZone);
  const doorsOpenAt = draft.doors
    ? zonedPickerMoment(draft.doors, draft.timeZone)
    : null;
  if (!draft.title.trim()) return "Give the event a title";
  const space = draft.audience === "space";
  if (space && !draft.spaceId) return "Choose a space";
  if (!startsAt) return "Choose when it starts";
  if (!endsAt) return "Choose when it ends";
  if (draft.doors && !doorsOpenAt) return "Choose when the doors open";
  const capacity = draft.capacity.trim() ? Number(draft.capacity) : null;
  if (capacity !== null && !(Number.isInteger(capacity) && capacity >= 1))
    return "Places is a whole number, or empty for no limit";
  const online = placeIsOnline(draft.place);
  const venue = placeHasVenue(draft.place);
  return {
    audience: draft.audience,
    spaceId: space ? draft.spaceId : null,
    // A space's event keeps any address it has; a public one's is made
    // from its title when left empty.
    slug: draft.slug.trim() || null,
    title: draft.title.trim(),
    summary: draft.summary.trim(),
    description: draft.description.trim(),
    cover: draft.cover.trim()
      ? { src: draft.cover.trim(), alt: draft.coverAlt.trim() }
      : null,
    startsAt,
    endsAt,
    doorsOpenAt,
    timeZone: draft.timeZone,
    place: draft.place,
    meetingUrl: online ? draft.meetingUrl.trim() : "",
    streamUrl: online ? draft.streamUrl.trim() : "",
    venueName: venue ? draft.venueName.trim() : "",
    address: venue ? draft.address.trim() : "",
    mapUrl: venue ? draft.mapUrl.trim() : "",
    directions: venue ? draft.directions.trim() : "",
    accessibility: venue ? draft.accessibility.trim() : "",
    hostId: draft.hostId || null,
    hosts: draft.hosts.map((host) => ({
      name: host.name.trim(),
      line: host.line.trim(),
      photo: host.photo.trim() ? { src: host.photo.trim(), alt: "" } : null,
    })),
    agenda: draft.agenda.map((item) => ({
      time: item.time.trim(),
      title: item.title.trim(),
      details: item.details.trim(),
    })),
    faqs: draft.faqs.map((faq) => ({
      question: faq.question.trim(),
      answer: faq.answer.trim(),
    })),
    refundPolicy: draft.refundPolicy.trim(),
    category: draft.category.trim(),
    tags: tagsOf(draft.tags),
    capacity,
    published: draft.published,
    notes: draft.notes.trim(),
    chatSummary: draft.chatSummary.trim(),
    recording: draft.recording.trim(),
    repeat: draft.repeat
      ? { every: draft.repeat, until: draft.until || null }
      : null,
  };
}

/**
 * A change as the server takes it: only the fields that changed. Null when
 * nothing changed; a problem to show when the draft can't be saved.
 */
export function editOf(
  before: Draft,
  draft: Draft,
): CommunityEventEdit | string | null {
  const was = inputOf(before);
  const next = inputOf(draft);
  if (typeof next === "string") return next;
  const { repeat: _, ...fields } = next;
  const edit: Record<string, unknown> = Object.fromEntries(
    Object.entries(fields).filter(
      ([key, value]) =>
        typeof was === "string" ||
        JSON.stringify(was[key as keyof CommunityEventInput]) !==
          JSON.stringify(value),
    ),
  );
  if (draft.applyTo === "following" && draft.until !== before.until)
    edit.repeatUntil = draft.until || null;
  if (Object.keys(edit).length === 0) return null;
  if (before.repeat) edit.applyTo = draft.applyTo;
  return edit as CommunityEventEdit;
}

/** How a new series repeats, from its first date: "Every week on Thursday". */
export function repeatPreview(draft: Draft) {
  const anchorAt = zonedPickerMoment(draft.start, draft.timeZone);
  return draft.repeat && anchorAt
    ? seriesLabel({ every: draft.repeat, anchorAt, timeZone: draft.timeZone })
    : "";
}

/** Where visitors find it, for the editor's address line. */
export const isPublic = (draft: Pick<Draft, "audience">) =>
  isPublicAudience(draft.audience);
