// Teach and community (PRD 104). One recipe per feature, in catalogue order.
import { type Recipe, stub } from "./recipe";

export const teachRecipes: Recipe[] = [
  stub(
    "courses",
    "Courses",
    "The sample course's page with its syllabus, a free preview lesson opened in the player, and the next lesson.",
    "courses",
  ),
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
      await d.hold(900);
      await d.click(newPost);
      await d.type(
        page.getByRole("textbox", { name: "Title" }),
        "What we learned shipping weekly",
      );
      await d.click(page.getByRole("button", { name: "Create post" }));
      const body = page.getByRole("textbox", { name: "Post", exact: true });
      await d.waitFor(body);
      d.caption("Write it in the same editor as the rest of the site.");
      await d.type(
        body,
        "Twelve weeks, twelve releases. Here's what changed for our customers.",
      );
      await d.hold(600);
      d.caption("Add a paywall break: below it, only paying readers.");
      await d.click(page.getByRole("button", { name: "Add a paywall break" }));
      const paid = page.getByRole("textbox", {
        name: "Below the break",
        exact: true,
      });
      await d.waitFor(paid);
      await d.type(paid, "The numbers behind each release, week by week.");
      await d.hold(600);
      d.caption("Preview the email each reader gets, free or paid.");
      await d.click(page.getByRole("tab", { name: "Preview" }));
      await d.waitFor(page.getByRole("radio", { name: "Free subscribers" }));
      await d.click(page.getByRole("radio", { name: "Free subscribers" }));
      d.poster();
      await d.hold(1600);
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
];
