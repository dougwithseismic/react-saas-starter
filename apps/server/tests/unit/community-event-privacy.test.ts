import assert from "node:assert/strict";
import test from "node:test";
import type { AdminCommunityEvent } from "@repo/contracts";
import { hiddenInDemo, privacyFor } from "../../src/lib/demo-privacy.js";
import { communityEventsView } from "../../src/modules/community/privacy.js";
import { publicEventSamples } from "../../src/modules/events/samples.js";

const viewer = privacyFor({ id: "viewer", role: "viewer" });
const [meetup] = publicEventSamples;

/** An event as Admin → Events lists it, with the sample meetup's words. */
const row = (id: string): AdminCommunityEvent =>
  ({
    id,
    series: null,
    title: meetup?.title,
    summary: meetup?.summary,
    description: meetup?.description,
    cover: null,
    address: null,
    venue: {
      name: meetup?.venueName,
      address: meetup?.address,
      mapUrl: "https://maps.example.test/ours",
      directions: meetup?.directions,
      accessibility: meetup?.accessibility,
    },
    hosts: [{ name: "Ada Owner", line: meetup?.hostLine, photo: null }],
    agenda: meetup?.agenda ?? [],
    faqs: meetup?.faqs ?? [],
    refundPolicy: meetup?.refundPolicy,
    online: null,
    host: null,
    replay: null,
    recap: null,
    meetingUrl: "",
    streamUrl: "",
    notes: "",
    chatSummary: "",
    recording: "",
  }) as unknown as AdminCommunityEvent;

test("the demo reads a sample event on /events whole, and an owner's event hidden", () => {
  assert.ok(meetup);
  const sample = communityEventsView(viewer).admin(row(meetup.id));
  assert.equal(sample.title, meetup.title);
  assert.equal(sample.summary, meetup.summary);
  assert.equal(sample.venue?.address, meetup.address);
  assert.equal(sample.agenda[0]?.title, meetup.agenda[0]?.title);
  assert.equal(sample.faqs[0]?.answer, meetup.faqs[0]?.answer);
  // Its host is the first admin, by name: a person.
  assert.equal(sample.hosts[0]?.name, hiddenInDemo);
  assert.equal(sample.venue?.mapUrl, "");

  // The same words on the owner's own event are theirs.
  const theirs = communityEventsView(viewer).admin(row("their-event"));
  assert.equal(theirs.title, hiddenInDemo);
  assert.equal(theirs.summary, hiddenInDemo);
  assert.equal(theirs.agenda[0]?.title, hiddenInDemo);
  assert.equal(theirs.faqs[0]?.question, hiddenInDemo);
  assert.equal(theirs.hosts[0]?.line, hiddenInDemo);
});
