import assert from "node:assert/strict";
import test from "node:test";
import {
  bookingAddress,
  bookingFields,
  bookingFieldValue,
  bookingMeetingWords,
  bookingPageHead,
  closestField,
  dataSources,
  emptyFieldsIn,
  hiddenNote,
  resolveFieldTokens,
  type SiteBooking,
} from "@repo/contracts";

// A booking type's page drawn from the site's Booking type page (PRD 156,
// part D): its fields, its address and how its sessions meet.
const booking: SiteBooking = {
  type: {
    slug: "strategy-hour",
    title: "Strategy *hour*",
    description: "An hour on your plans.",
    minutes: 90,
    price: 5000,
  },
  currency: "GBP",
  meeting: "Zoom",
  host: { name: "Sam Rivera", photo: "/media/sam.webp", href: "/members/sam" },
};

test("every booking field has a value, with no duplicate keys", () => {
  const keys = bookingFields.map((field) => field.key);
  assert.equal(new Set(keys).size, keys.length);
  assert.equal(dataSources.booking.fields, bookingFields);
  for (const field of bookingFields)
    assert.equal(
      typeof bookingFieldValue(booking, field.key),
      "string",
      field.key,
    );
  assert.equal(bookingFieldValue(booking, "nope"), undefined);
});

test("a booking type's fields read as its page shows them", () => {
  const value = (key: string) => bookingFieldValue(booking, key);
  assert.equal(value("length"), "1 hour 30 minutes");
  assert.equal(value("price"), "£50.00");
  assert.equal(value("meeting"), "Zoom");
  assert.equal(value("host"), "Sam Rivera");
  assert.equal(value("hostPhoto"), "/media/sam.webp");
  assert.equal(value("hostUrl"), "/members/sam");
  assert.equal(value("book"), "#times");
  assert.equal(value("url"), "/book/strategy-hour");
  // Free, as booking says; Markdown in a name is escaped in words.
  const free = { ...booking, type: { ...booking.type, price: 0 } };
  assert.equal(bookingFieldValue(free, "price"), "Free");
  assert.equal(
    resolveFieldTokens(
      "{booking.title}: {booking.price}",
      { booking: free },
      "inline",
    ),
    "Strategy \\*hour\\*: Free",
  );
  assert.deepEqual(bookingPageHead(booking), {
    title: "Strategy *hour*",
    description: "An hour on your plans.",
  });
});

test("a type without a host or meeting link leaves those fields empty", () => {
  const bare: SiteBooking = {
    ...booking,
    type: { ...booking.type, description: "" },
    meeting: "",
    host: null,
  };
  const empty = emptyFieldsIn(
    "{booking.host} {booking.meeting} {booking.description} {booking.title}",
    { booking: bare },
  );
  assert.deepEqual(
    empty.map((field) => field.key),
    ["host", "meeting", "description"],
  );
  assert.match(
    hiddenNote(empty, "booking"),
    /^Hidden on the site: this booking type has no host/,
  );
  assert.equal(closestField("booking", "name")?.key, "title");
  assert.equal(closestField("booking", "cost")?.key, "price");
});

test("a type's address, and how its sessions meet", () => {
  assert.deepEqual(bookingAddress("/book/intro-call"), { slug: "intro-call" });
  assert.deepEqual(bookingAddress("/book/Intro-Call/?ref=x#times"), {
    slug: "intro-call",
  });
  for (const path of [
    "/book",
    "/book/",
    "/book/a/b",
    "/bookings/x",
    "/book/-x",
  ])
    assert.equal(bookingAddress(path), null, path);
  assert.equal(bookingMeetingWords("https://us02web.zoom.us/j/1"), "Zoom");
  assert.equal(
    bookingMeetingWords("https://meet.google.com/abc-defg-hij"),
    "Google Meet",
  );
  assert.equal(
    bookingMeetingWords("https://teams.microsoft.com/l/x"),
    "Microsoft Teams",
  );
  assert.equal(bookingMeetingWords("https://notzoom.us/x"), "Video call");
  assert.equal(bookingMeetingWords(""), "");
  assert.equal(bookingMeetingWords("not a link"), "");
});
