import assert from "node:assert/strict";
import test from "node:test";
import {
  liveChatLimits,
  type SupportPlacement,
  supportAppPathShows,
} from "@repo/contracts";
import {
  bubbleOn,
  createHellos,
  createTeamPresence,
} from "../../src/modules/support/hello.js";

// Say hi from Admin → Live and the team's presence (PRD 141, part B).
const minute = 60_000;
const said = {
  key: "visitor:v1",
  rowId: "session-1",
  body: "Hi!",
  adminId: "admin-1",
  path: "/pricing",
  surface: "site" as const,
};

test("the team is here for two minutes after an admin's admin says so", () => {
  let now = 0;
  const team = createTeamPresence(() => now);
  assert.equal(team.here(), false);
  team.seen("a");
  now += liveChatLimits.hereMs;
  assert.equal(team.here(), true);
  now += 1;
  assert.equal(team.here(), false, "two minutes have gone");
  team.seen("b");
  assert.equal(team.here(), true);
});

test("a hello waits for the browser, is taken once, and shows on its row", () => {
  let now = 0;
  const hellos = createHellos(() => now);
  assert.deepEqual(hellos.ofRow("session-1"), {
    said: null,
    conversationId: null,
  });
  hellos.say(said);
  assert.equal(hellos.waiting("v1", null), true);
  assert.equal(hellos.waiting("v2", null), false);
  assert.deepEqual(hellos.ofRow("session-1"), {
    said: "waiting",
    conversationId: null,
  });
  assert.equal(hellos.pending("v1", null), true);
  const taken = hellos.take("v1", null);
  assert.ok(taken);
  assert.equal(taken.state, "taking");
  assert.equal(hellos.take("v1", null), null, "a second tab gets nothing");
  assert.equal(hellos.waiting("v1", null), false, "the beat goes quiet");
  // Going in now: another would land as a second.
  assert.equal(hellos.pending("v1", null), true);
  assert.equal(hellos.ofRow("session-1").said, "waiting");
  hellos.opened(taken, "c1");
  assert.equal(taken.state, "opened");
  assert.equal(hellos.pending("v1", null), false);
  assert.deepEqual(hellos.ofRow("session-1"), {
    said: "opened",
    conversationId: "c1",
  });
  now += liveChatLimits.helloMinutes * minute;
  assert.deepEqual(hellos.ofRow("session-1"), {
    said: null,
    conversationId: null,
  });
});

test("a hello that failed to go waits again; one that can't go is dropped", () => {
  const hellos = createHellos(() => 0);
  hellos.say(said);
  const taken = hellos.take("v1", null);
  assert.ok(taken);
  hellos.opened(taken, null);
  assert.equal(taken.state, "waiting");
  assert.equal(hellos.waiting("v1", null), true);
  const again = hellos.take("v1", null);
  assert.ok(again);
  hellos.drop(again);
  assert.equal(hellos.waiting("v1", null), false);
  assert.equal(hellos.pending("v1", null), false);
  assert.equal(hellos.ofRow("session-1").said, null);
});

test("a signed-in visitor's hello is theirs on any browser", () => {
  const hellos = createHellos(() => 0);
  hellos.say({ ...said, key: "user:u1" });
  assert.equal(hellos.waiting(null, "u1"), true);
  assert.equal(hellos.waiting("v1", null), false);
  assert.ok(hellos.take("other-browser", "u1"));
});

test("a hello after one opened replaces it", () => {
  const hellos = createHellos(() => 0);
  hellos.say(said);
  const first = hellos.take("v1", null);
  assert.ok(first);
  hellos.opened(first, "c1");
  hellos.say({ ...said, rowId: "session-2", body: "Hello again" });
  assert.equal(hellos.ofRow("session-1").said, null);
  assert.equal(hellos.take("v1", null)?.body, "Hello again");
});

test("hellos past the limit go oldest first", () => {
  let now = 0;
  const hellos = createHellos(() => now);
  for (let index = 0; index <= liveChatLimits.hellos; index += 1) {
    hellos.say({ ...said, key: `visitor:${index}`, rowId: `row-${index}` });
    now += 1;
  }
  assert.equal(hellos.waiting("0", null), false);
  assert.equal(hellos.waiting("1", null), true);
  assert.equal(hellos.waiting(String(liveChatLimits.hellos), null), true);
});

test("the bubble shows by Support → Settings' placement", () => {
  const all: SupportPlacement = {
    siteChat: true,
    appChat: true,
    pages: { mode: "all", paths: [] },
  };
  const visitor = (path: string | null) => ({ path, userId: null });
  const member = (path: string) => ({ path, userId: "u1" });
  assert.equal(bubbleOn(all, visitor("/pricing")), "site");
  assert.equal(bubbleOn(all, visitor(null)), null);
  assert.equal(bubbleOn({ ...all, siteChat: false }, visitor("/")), null);
  assert.equal(
    bubbleOn(
      { ...all, pages: { mode: "except", paths: ["/pricing"] } },
      visitor("/pricing"),
    ),
    null,
  );
  assert.equal(bubbleOn(all, member("/dashboard")), "app");
  assert.equal(bubbleOn(all, visitor("/dashboard")), null, "signed out");
  assert.equal(
    bubbleOn({ ...all, appChat: false }, member("/dashboard")),
    null,
  );
  assert.equal(
    bubbleOn(all, member("/account/support")),
    null,
    "the chat page",
  );
  assert.equal(
    bubbleOn(all, member("/account/support/c1")),
    null,
    "a conversation on the chat page",
  );
  assert.equal(bubbleOn(all, member("/account/settings")), "app");
  assert.equal(bubbleOn(all, member("/invitations/i1")), "app");
  assert.equal(bubbleOn(all, member("/organisation/members")), "app");
  // By whole segments: a site page named like an app screen is the site's.
  assert.equal(supportAppPathShows("/account"), true);
  assert.equal(supportAppPathShows("/accounts"), false);
  assert.equal(supportAppPathShows("/account/supporters"), true);
  assert.equal(supportAppPathShows("/account/support/c1"), false);
  assert.equal(bubbleOn(all, member("/admin/live")), null, "the admin");
});
