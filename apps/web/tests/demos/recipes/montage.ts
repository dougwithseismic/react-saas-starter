// The montage: the whole product in quick cuts, for the home page's hero and /features.
import type { Recipe } from "./recipe";

export const montageRecipes: Recipe[] = [
  {
    feature: "montage",
    title: "A tour of the starter",
    alt: "The starter in quick cuts: its home page, pricing and contact form as a visitor sees them, the home page in the editor, a finished test's results, the affiliate programme and an agent's proposal waiting for approval.",
    docs: "whats-in-the-starter",
    as: "admin",
    async run(d) {
      const { page } = d;
      const context = page.context();
      // The site first, signed out, as a visitor sees it. (A page opened
      // signed in comes first, off camera: when the tab's first page was
      // signed out, the pages after signing back in showed as that page.)
      const cookies = await context.cookies();
      await d.recorder.offCamera(() =>
        page.goto(new URL("/admin", d.origin).href),
      );
      await context.clearCookies();
      await d.open("/", page.getByRole("heading", { level: 1 }));
      d.caption(
        "A full-stack starter for a subscription business, with its site built in.",
      );
      await d.hold(3500);
      await d.open(
        "/pricing",
        page.getByRole("heading", { level: 1, name: /Plans that grow/i }),
      );
      d.caption("Three plans, billed per organisation through Stripe.");
      await d.hold(500);
      // Down to the plans, the heading scrolled away rather than cut in half.
      await d.scrollBy(570);
      await d.hold(1500);
      const form = page.getByRole("heading", { name: "Send us a message" });
      await d.recorder.offCamera(async () => {
        await d.open("/contact", form);
        await form.evaluate((node) => {
          node.scrollIntoView({ block: "start" });
          window.scrollBy(0, -140);
        });
        await d.settle();
      });
      d.caption(
        "Forms are built in Admin and put on any page with a Form block.",
      );
      await d.hold(400);
      await d.type(
        page.getByRole("textbox", { name: "Name", exact: true }),
        "Sam Taylor",
      );
      await d.hold(800);

      // Then Admin, signed in again.
      await context.addCookies(cookies);
      const canvas = page.locator(".page-editor-frame");
      const title = canvas.getByRole("heading", { level: 1 });
      await d.recorder.offCamera(async () => {
        await page.goto(new URL("/admin", d.origin).href);
        const id = await page.evaluate(async () => {
          const response = await fetch("/api/admin/pages");
          const { pages } = (await response.json()) as {
            pages: { id: string; slug: string }[];
          };
          return pages.find((each) => each.slug === "home")?.id;
        });
        if (!id) throw new Error("No home page");
        await d.open(`/admin/pages/${id}/edit`, title);
      });
      d.caption(
        "Every page is edited in place and goes live without a deploy.",
      );
      await d.hold(600);
      await d.click(title);
      await d.hold(800);
      d.poster();
      await d.hold(1100);

      await d.open(
        "/admin/experiments/sample_tour_headline_test",
        page.getByText("Over time", { exact: true }),
      );
      d.caption(
        "A/B and bandit tests on site pages, with each version's chance to be best.",
      );
      await d.hold(500);
      await d.point(page.getByText(/chance to be best/));
      await d.hold(2300);

      await d.open(
        "/admin/affiliates",
        page.getByRole("heading", { name: "Affiliate admin" }),
      );
      d.caption(
        "An affiliate programme, with commissions from paid invoices and payouts.",
      );
      await d.hold(500);
      // The stat, after the tab of the same name.
      await d.point(page.getByText("Commissions", { exact: true }).last());
      await d.hold(2100);

      await d.open(
        "/admin/agents",
        page.getByRole("heading", { name: "Proposals" }),
      );
      d.caption(
        "Agents work through MCP tools, and changes set to Approval wait for you.",
      );
      await d.hold(500);
      await d.point(page.getByRole("button", { name: "Approve and run" }));
      await d.hold(2000);
    },
  },
];
