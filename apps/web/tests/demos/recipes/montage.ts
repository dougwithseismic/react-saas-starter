// The montage: the whole product in quick cuts, for the home page's tour film, its hero card and /features.
import type { Recipe } from "./recipe";
import { asVisitor, pageId, revealed, signedInAgain } from "./steps";

export const montageRecipes: Recipe[] = [
  {
    feature: "montage",
    title: "A tour of the WithSeismic Starter",
    alt: "The WithSeismic Starter in quick cuts: the home page, its uses picker and a feature opened from it, the hero rewritten and its photo swapped in the editor, overlays, a test's results, analytics, the shop and a product, the ad platforms' feeds, a course, the newsletter, the community, its events and a member's home, the affiliate programme, the glossary, a comparison, a free tool, the admin panel, single sign-on, an agent's proposal waiting for approval, webhooks and the deploy guide.",
    docs: "whats-in-the-starter",
    as: "admin",
    async run(d) {
      const { page } = d;
      // Signed in first, off camera: when the tab's first page was signed
      // out, the pages after signing back in showed as that page.
      await d.recorder.offCamera(() =>
        page.goto(new URL("/admin", d.origin).href),
      );
      const homeId = await pageId(d, "home");
      // The admin's cookies while the site shows as a visitor sees it. Off
      // an admin page before signing out, or its redirect to sign-in races
      // the next page.
      let cookies: Awaited<ReturnType<typeof asVisitor>> | null = null;
      const visitor = async () => {
        if (cookies) return;
        await d.recorder.offCamera(() =>
          page.goto("about:blank").then(() => {}),
        );
        cookies = await asVisitor(d);
      };
      const admin = async () => {
        if (!cookies) return;
        await signedInAgain(d, cookies);
        cookies = null;
      };
      /** A cut: a page, held while it reads. */
      const cut = async (
        path: string,
        ready: Parameters<typeof d.open>[1],
        caption: string,
        ms = 1700,
      ) => {
        await d.open(path, ready);
        if (!path.startsWith("/admin")) await revealed(d, 600);
        d.caption(caption);
        await d.hold(ms);
      };

      // The site, as a visitor sees it, and what it's for.
      await visitor();
      await cut(
        "/",
        page.getByRole("heading", { level: 1 }),
        "Your site, store, courses, newsletter and community, on code you own.",
        2200,
      );
      const picks = page.locator("#for");
      // Straight to it, under the header (its scroll margin).
      await d.recorder.offCamera(async () => {
        await page.evaluate(() =>
          document
            .querySelector("#for")
            ?.scrollIntoView({ block: "start", behavior: "instant" }),
        );
        await d.hold(400);
      });
      d.caption("Tick what you're building, and see what's in it.");
      await d.hold(500);
      // Everything shows until a use is ticked.
      await d.click(picks.getByRole("button", { name: "Courses" }));
      await d.hold(900);
      // A feature's badge opens it beside the row.
      await d.click(
        picks.getByRole("button", {
          name: "Members-only content",
          exact: true,
        }),
      );
      await d.scrollTo(picks.locator(".os-use-more"));
      await d.hold(1600);

      // The same hero in the editor: new words, a new photo, every width.
      await admin();
      const canvas = page.locator(".page-editor-frame");
      const title = canvas.getByRole("heading", { level: 1 });
      await d.open(`/admin/pages/${homeId}/edit`, title);
      d.caption("Edit any page in place, like a design tool.");
      await d.hold(300);
      const box = await title.boundingBox();
      if (!box) throw new Error("No hero heading on the canvas");
      const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
      await d.moveTo(x, y);
      await page.mouse.dblclick(x, y, { delay: 50 });
      await d.hold(200);
      await page.keyboard.press("ControlOrMeta+A");
      for (const char of "Run the whole business from one stack.") {
        await page.keyboard.type(char);
        await d.hold(char === " " ? 60 : 32);
      }
      await d.press("Escape");
      await d.hold(300);
      const panel = page.getByRole("complementary", { name: "Style" });
      await d.click(panel.getByText("Pictures 1", { exact: true }));
      await d.click(
        panel.getByRole("button", { name: /^Picture: hero-canyon-1\b/ }),
      );
      // The picker: down the template art to the photo, then use it.
      const picker = page
        .getByRole("dialog")
        .filter({ hasText: "Choose an image" });
      const photo = picker.getByRole("button", {
        name: "path-sell, template art",
        exact: true,
      });
      await photo.scrollIntoViewIfNeeded();
      await d.hold(200);
      await d.click(photo);
      await d.hold(300);
      await d.click(picker.getByRole("button", { name: "Use image" }));
      await d.hold(700);
      d.poster();
      await d.hold(500);
      await d.click(page.getByRole("button", { name: "Phone width" }));
      await d.hold(1100);

      await cut(
        "/admin/overlays/new",
        page.getByRole("heading", { name: "Pick a starting point" }),
        "Forms, overlays and paywalls, laid out like pages.",
        1500,
      );
      await d.open(
        "/admin/experiments/sample_tour_headline_test",
        page.getByText("Over time", { exact: true }),
      );
      d.caption("A/B and bandit tests on any section, scored on revenue.");
      await d.point(page.getByText(/chance to be best/));
      await d.hold(1500);
      await d.open(
        "/admin/analytics",
        page.getByRole("radio", { name: "Traffic" }),
      );
      await d.waitFor(page.getByText("Sessions from other sites"));
      d.caption("Your own analytics, with no third-party script.");
      await d.hold(1600);

      // What visitors buy.
      await visitor();
      await cut(
        "/shop",
        page.getByRole("heading", { level: 1 }),
        "A shop with products, editions, bundles and a cart.",
        1100,
      );
      await d.click(
        page.locator('main a[href="/products/fit-for-business"]').first(),
      );
      await d.waitFor(
        page.getByRole("heading", { level: 1, name: /^Fit for Business/ }),
      );
      await revealed(d, 500);
      await d.hold(1300);
      await admin();
      await cut(
        "/admin/store/feeds",
        page.getByRole("navigation", { name: "Store" }),
        "Feeds for Meta, Google, Pinterest and TikTok catalogues.",
        1500,
      );

      // What they learn and read.
      await visitor();
      await cut(
        "/courses/zero-to-one-growth",
        page.getByRole("heading", { level: 1 }),
        "Courses with free previews, quizzes, certificates and progress.",
        1800,
      );
      await cut(
        "/newsletter",
        page.getByRole("heading", { level: 1 }),
        "A newsletter on your site, emailed from your own domain.",
        1700,
      );

      // The members.
      await admin();
      const thread = page.getByRole("link", {
        name: "Can a lesson open a week after someone enrols?",
      });
      await d.open("/community", thread.first());
      await revealed(d, 600);
      d.caption("A community with spaces, threads and moderation.");
      await d.point(thread.first());
      await d.hold(1300);
      await cut(
        "/community/events",
        page.getByRole("link", { name: /Office hours/ }),
        "Events with RSVPs and replays.",
        1400,
      );
      await cut(
        "/home",
        page.getByRole("link", { name: /Pick up where you left off/ }),
        "And each member's own home: courses, orders and downloads.",
        1500,
      );
      await d.open(
        "/admin/affiliates",
        page.getByRole("heading", { name: "Affiliate admin" }),
      );
      d.caption("An affiliate programme paid from Stripe invoices.");
      // The stat, after the tab of the same name.
      await d.point(page.getByText("Commissions", { exact: true }).last());
      await d.hold(1300);

      // Pages that bring visitors in.
      await visitor();
      await cut(
        "/glossary",
        page.getByRole("heading", { level: 1 }),
        "A glossary, answers and pages search engines and assistants can read.",
        1500,
      );
      await cut(
        "/compare/starter-vs-building-it-yourself",
        page.getByRole("heading", { level: 1 }),
        "Comparisons with the alternatives.",
        1400,
      );
      await cut(
        "/tools/ab-test-sample-size",
        page.getByRole("textbox", { name: "Visitors a day to the page" }),
        "Free tools visitors share.",
        1400,
      );

      // And the business underneath.
      await admin();
      await cut(
        "/admin",
        page.getByRole("heading", { name: "Overview" }),
        "One admin panel for users, teams, pages and tests.",
        1500,
      );
      await cut(
        "/organisation/sso",
        page.getByText("Redirect URI", { exact: true }),
        "Teams with roles, single sign-on and an audit log.",
        1400,
      );
      await d.open(
        "/admin/agents",
        page.getByRole("heading", { name: "Proposals" }),
      );
      d.caption("Agents work through MCP tools, and wait for your approval.");
      await d.point(page.getByRole("button", { name: "Approve and run" }));
      await d.hold(1500);
      await cut(
        "/admin/integrations",
        page.getByRole("link", { name: "Deliveries" }),
        "Signed webhooks, Slack alerts and hooks for your own code.",
        1400,
      );
      await cut(
        "/docs/deploy-to-railway",
        page.getByRole("img", { name: "Deploy on Railway" }).first(),
        "Deploy it to Railway in one click, or anywhere with Docker.",
        1900,
      );
    },
  },
];
