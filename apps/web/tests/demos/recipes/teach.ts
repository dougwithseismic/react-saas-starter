// Teach and community (PRD 104). One recipe per feature, in catalogue order.
import type { Recipe } from "./recipe";
import { asVisitor, revealed } from "./steps";

export const teachRecipes: Recipe[] = [
  {
    feature: "courses",
    title: "Courses",
    alt: "The sample course's page with its syllabus, a free preview lesson opened in the player, and the next lesson.",
    docs: "courses",
    as: "admin",
    async run(d) {
      const { page } = d;
      await asVisitor(d);
      await d.open(
        "/courses/zero-to-one-growth",
        page.getByRole("heading", { level: 1 }),
      );
      await revealed(d);
      d.caption(
        "A course's page: what you'll learn, the plan it's included with, and a free lesson to start.",
      );
      await d.point(page.getByText("Included with Pro.").first());
      await d.hold(3600);
      d.caption("The syllabus, with the free preview lessons marked.");
      // The syllabus row, not the "Watch a free lesson" link up by the plan.
      const row = page
        .locator("a.co-lesson-row")
        .filter({ hasText: "Pick the customer you can win first" })
        .first();
      await d.scrollTo(row, "center");
      await d.point(row.getByText("Free preview", { exact: true }));
      await d.hold(1300);
      d.caption("A free preview opens in the lesson player.");
      await d.click(row);
      await d.waitFor(
        page.getByRole("heading", {
          level: 1,
          name: /Pick the customer you can win first/i,
        }),
      );
      await revealed(d, 600);
      await d.hold(1200);
      d.caption("The lessons sit alongside it, the paid ones locked.");
      const rail = page.getByRole("complementary", { name: "Syllabus" });
      await d.point(rail.getByText("Price on the value you create"));
      d.poster();
      await d.hold(2300);
      d.caption("Next goes on to the following lesson.");
      await d.click(page.getByRole("link", { name: /^Next lesson:/ }).first());
      await d.waitFor(
        page.getByRole("heading", {
          level: 1,
          name: /Find the moment they switch/i,
        }),
      );
      await revealed(d, 600);
      await d.hold(1800);
    },
  },
  {
    feature: "newsletter",
    title: "Newsletter",
    alt: "A new newsletter post written in Admin → Newsletter, with a paywall break and a paid part, its email previewed as free and paid readers get it, then the sending domain's records.",
    docs: "the-newsletter",
    as: "admin",
    async run(d) {
      const { page } = d;
      const newPost = page.getByRole("button", { name: "New post" }).first();
      await d.open("/admin/newsletter", newPost);
      d.caption("Write a post once: it goes on your site and out by email.");
      await d.hold(500);
      await d.click(newPost);
      await d.type(
        page.getByRole("textbox", { name: "Title" }),
        "Weekly notes",
      );
      await d.click(page.getByRole("button", { name: "Create post" }));
      const body = page.getByRole("textbox", { name: "Post", exact: true });
      await d.waitFor(body);
      d.caption("Write it in the same editor as the rest of the site.");
      await d.type(body, "Twelve weeks, twelve releases.");
      d.caption("Add a paywall break: below it, only paying readers.");
      await d.click(page.getByRole("button", { name: "Add a paywall break" }));
      const paid = page.getByRole("textbox", {
        name: "Below the break",
        exact: true,
      });
      await d.waitFor(paid);
      await d.type(paid, "The numbers.");
      d.caption("Preview the email each reader gets, free or paid.");
      await d.click(page.getByRole("tab", { name: "Preview" }));
      await d.waitFor(page.getByRole("radio", { name: "Free subscribers" }));
      await d.click(page.getByRole("radio", { name: "Free subscribers" }));
      d.poster();
      await d.hold(1100);
      await d.click(page.getByRole("button", { name: "Save", exact: true }));
      await page.getByText("Unsaved changes").waitFor({ state: "hidden" });
      d.caption(
        "Sending waits until your domain's SPF, DKIM and DMARC records pass.",
      );
      await d.open(
        "/admin/newsletter/sending",
        page.getByRole("heading", { name: "Domain records" }),
      );
      await d.point(page.getByRole("heading", { name: "Domain records" }));
      await d.hold(2000);
    },
  },
  {
    feature: "community",
    title: "Community",
    alt: "The community's feed and spaces, a question thread with its reply box, a member's notification settings with the digest, and the moderation queue.",
    docs: "the-community",
    as: "admin",
    async run(d) {
      const { page } = d;
      // Demo staging's question, with its replies and answer
      // (demos-stage-community.ts).
      const thread = page.getByRole("link", {
        name: "Can a lesson open a week after someone enrols?",
      });
      await d.open("/community", thread.first());
      await revealed(d);
      d.caption(
        "A community on your own site, for the members you already have.",
      );
      await d.point(
        page.getByRole("navigation", { name: "Spaces" }).getByText("Questions"),
      );
      await d.hold(2200);
      d.caption("Threads with replies, reactions, mentions and answers.");
      await d.click(thread.first());
      await d.waitFor(
        page.getByRole("heading", {
          level: 1,
          name: "Can a lesson open a week after someone enrols?",
        }),
      );
      await revealed(d, 600);
      await d.scrollTo(page.getByRole("button", { name: "Reply" }).first());
      await d.hold(2000);
      d.caption(
        "Each member chooses what they hear, in the bell and by email.",
      );
      const settings = page.getByRole("link", {
        name: "Notification settings",
      });
      await d.scrollTo(settings.first(), "start");
      await d.click(settings.first());
      const digest = page.getByText("The digest", { exact: true });
      await d.waitFor(digest);
      await d.point(digest);
      d.poster();
      await d.hold(2600);
      d.caption("Reports and held posts wait for a moderator in the queue.");
      await d.click(page.getByRole("link", { name: /^Moderation/ }).first());
      await d.waitFor(
        page.getByRole("heading", { level: 1, name: "Moderation" }),
      );
      await d.hold(1400);
      // Both kinds: a reported reply, then a first post held for approval.
      await d.scrollTo(
        page.getByRole("heading", { level: 2, name: "Reported" }),
        "start",
      );
      await d.point(
        page.getByRole("heading", { level: 2, name: "Waiting for approval" }),
      );
      await d.hold(2200);
    },
  },
  {
    feature: "events",
    title: "Events",
    alt: "The community's events calendar, weekly office hours with an answer for one date or every date, and a past live lesson with its notes and the chat's summary.",
    docs: "events",
    as: "admin",
    async run(d) {
      const { page } = d;
      // The sample events, hosted by the admin (event-samples.ts): weekly
      // office hours always ahead, and a live lesson six days ago. The
      // office hours link is the month grid's, or "Next:" late in a month.
      const officeHours = page
        .getByRole("link", { name: /Office hours/ })
        .first();
      await d.open("/community/events", officeHours);
      await revealed(d);
      d.caption(
        "Calls, workshops and meetups, in each member's own time zone.",
      );
      await d.point(page.getByRole("heading", { level: 1, name: "Events" }));
      await d.hold(2000);
      d.caption(
        "A weekly series: each date keeps its own answers and reminders.",
      );
      await d.point(officeHours);
      await d.hold(1800);
      await d.click(officeHours);
      await d.waitFor(
        page.getByRole("heading", { level: 1, name: "Office hours" }),
      );
      await revealed(d, 600);
      d.caption("Members answer for one date, or for every date at once.");
      const answerFor = page.getByRole("group", { name: "Answer for" });
      await d.scrollTo(answerFor);
      await d.point(answerFor.getByText("Every date"));
      d.poster();
      await d.hold(2600);
      d.caption(
        "Afterwards, its notes and the chat's summary stay on its page.",
      );
      await d.click(
        page
          .getByRole("navigation", { name: "Breadcrumb" })
          .getByRole("link", { name: "Events" }),
      );
      const lesson = page
        .getByRole("link", { name: /Live lesson: pick the customer/ })
        .last();
      await d.waitFor(lesson);
      // Centred: a click near the top leaves the pointer where the next
      // page's header is, and hovering its menus opens them over the clip.
      await d.scrollTo(
        page.getByRole("heading", { level: 2, name: "Past events" }),
      );
      await d.click(lesson);
      const covered = page.getByRole("heading", {
        level: 2,
        name: "What was covered",
      });
      await d.waitFor(covered);
      await revealed(d, 600);
      await d.scrollTo(covered, "start");
      await d.point(page.getByRole("heading", { name: "From the chat" }));
      await d.hold(2600);
    },
  },
  {
    feature: "members-home",
    title: "Members' home",
    alt: "A member's own page on the site: the lesson they left off at, their courses with progress, their newsletter choices and their profile.",
    docs: "members-home",
    as: "admin",
    async run(d) {
      const { page } = d;
      // Demo staging puts the admin part way through the sample course
      // (demos-stage-members.ts).
      const resume = page.getByRole("link", {
        name: /Pick up where you left off/,
      });
      await d.open("/home", resume);
      await revealed(d);
      d.caption("Each member's own page on your site, in your site's look.");
      await d.point(page.getByRole("heading", { level: 1 }));
      await d.hold(2400);
      d.caption("Where they left off, at the lesson they had open.");
      await d.point(resume);
      d.poster();
      await d.hold(2600);
      d.caption("Their courses with progress, and what their plan includes.");
      await d.scrollTo(
        page.getByRole("heading", { level: 2, name: "Your courses" }),
        "start",
      );
      await d.hold(2600);
      d.caption("Their newsletter choices, changed right here.");
      await d.scrollTo(
        page.getByRole("heading", { level: 2, name: "Email" }),
        "start",
      );
      await d.hold(2400);
      d.caption("And their profile, with a page of their own.");
      await d.scrollTo(
        page.getByRole("heading", { level: 2, name: "Profile" }),
        "start",
      );
      await d.point(page.getByText("Display name").first());
      await d.hold(2600);
    },
  },
];
