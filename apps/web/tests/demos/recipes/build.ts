// Build: the site (PRD 104). One recipe per feature, in catalogue order.
import { fileURLToPath } from "node:url";
import type { Locator } from "@playwright/test";
import type { Director } from "../director";
import type { Recipe } from "./recipe";

/** Glides to the middle of `target` and double-clicks it, as to edit text. */
async function doubleClick(d: Director, target: Locator) {
  const box = await target.boundingBox();
  if (!box) throw new Error("Nothing to double-click");
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  await d.moveTo(x, y);
  await d.page.mouse.dblclick(x, y, { delay: 60 });
  await d.hold(300);
}

/**
 * Retitles a page's hero. A click selects the hero (an instance of the Page
 * hero component, or a photo hero section), and its Title or Headline prop
 * takes the words; in a translation it selects the title itself, whose
 * field is Text.
 */
async function retitleHero(
  d: Director,
  title: Locator,
  text: string,
  // A page hero's prop is its Title; a photo hero's, its Headline.
  name: string | RegExp = /^(Title|Headline)$/,
) {
  await d.click(title);
  const field = d.page
    .getByRole("complementary", { name: "Style" })
    .getByRole("textbox", { name });
  await d.type(field, text, { clear: true });
  await d.press("Tab");
}

/** Types into whatever has focus, at about a person's pace (ms a key). */
async function keys(d: Director, text: string, each = 65) {
  for (const char of text) {
    await d.page.keyboard.type(char);
    await d.hold(char === " " ? each + 45 : each);
  }
}

/** Opens a page of the site in the editor, off camera, by its address. */
async function openEditor(d: Director, slug: string, ready: Locator) {
  await d.recorder.offCamera(async () => {
    await d.page.goto(new URL("/admin", d.origin).href);
    const id = await d.page.evaluate(async (slug) => {
      const response = await fetch("/api/admin/pages");
      const { pages } = (await response.json()) as {
        pages: { id: string; slug: string }[];
      };
      return pages.find((page) => page.slug === slug)?.id;
    }, slug);
    if (!id) throw new Error(`No page at /${slug}`);
    await d.open(`/admin/pages/${id}/edit`, ready);
  });
}

/**
 * Puts a site-wide setting back as the stage had it, so the clips recorded
 * after this one in the same run don't inherit it. A fetch from the page
 * paints nothing, so none of it reaches the clip.
 */
async function restore(d: Director, path: string, body: unknown) {
  await d.page.evaluate(
    async ({ path, body }) => {
      const response = await fetch(path, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!response.ok) throw new Error(`${path}: ${response.status}`);
    },
    { path, body },
  );
}

export const buildRecipes: Recipe[] = [
  {
    feature: "page-editor",
    title: "Page editor",
    alt: "The features page open in the editor: its heading retyped on the canvas, given more room above it on phones only, then published and seen on the live page.",
    docs: "edit-pages-in-place",
    as: "admin",
    async run(d) {
      const { page } = d;
      const canvas = page.locator(".page-editor-frame");
      const title = canvas.getByRole("heading", { level: 1 });
      // The features page: the other pages' plain heroes are instances of the
      // Page hero component, where a double-click opens the component.
      await openEditor(d, "features", title);
      d.caption(
        "Double-click any text on the canvas to change it. The draft saves as you go.",
      );
      await d.hold(400);
      await doubleClick(d, title);
      await page.keyboard.press("ControlOrMeta+A");
      await keys(d, "Everything in the stack");
      await d.press("Escape");
      await d.waitFor(page.getByRole("status").getByText("Saved"));
      await d.hold(700);
      d.caption(
        "Each width keeps its own styles: here, more room above the hero on phones only.",
      );
      await d.click(page.getByRole("button", { name: "Phone width" }));
      await d.hold(500);
      // The hero is a photo hero section: a click selects it, and its
      // layout has a value for each width.
      await d.click(title);
      const panel = page.getByRole("complementary", { name: "Style" });
      await d.type(panel.getByRole("textbox", { name: "Padding top" }), "96", {
        clear: true,
      });
      await d.press("Tab");
      await d.hold(1100);
      await d.click(page.getByRole("button", { name: "Desktop width" }));
      await d.hold(900);
      d.caption("Publish puts the draft live, with no deploy.");
      await d.click(page.getByRole("button", { name: "Publish", exact: true }));
      await d.waitFor(page.getByRole("button", { name: "Published" }));
      await d.hold(500);
      // Seen signed out, as a visitor would.
      await page.context().clearCookies();
      const live = page.getByRole("heading", {
        level: 1,
        name: /Everything in the stack/i,
      });
      await d.open("/features", live);
      // After the hero's fade-in.
      await d.hold(1100);
      d.poster();
      await d.hold(1500);
    },
  },
  {
    feature: "forms",
    title: "Forms",
    alt: "A question on the contact form renamed in Admin → Forms and published, the form filled in and sent on the contact page, then the answer opened in the form's inbox.",
    docs: "forms",
    as: "admin",
    async run(d) {
      const { page } = d;
      const company = page.getByRole("button", { name: "Edit Company" });
      await d.recorder.offCamera(async () => {
        const contact = page.getByText("Contact", { exact: true }).first();
        await d.open("/admin/forms", contact);
        await contact.click();
        await d.waitFor(company);
        await d.settle();
      });
      const builder = new URL(page.url()).pathname;
      d.caption(
        "Admin → Forms shows a form as visitors will see it. Click a question to change it.",
      );
      await d.click(company);
      // Added to, not cleared: an empty label flashes "Give the field a label".
      await d.click(page.getByRole("textbox", { name: "Label" }));
      // (On a Mac, End scrolls the panel instead of moving the caret.)
      await page.keyboard.press("ControlOrMeta+ArrowRight");
      await keys(d, " or project");
      await d.hold(740);
      d.caption("Edits save as you go. Visitors see them once you publish.");
      await d.click(page.getByRole("button", { name: "Publish changes" }));
      await d.waitFor(page.getByRole("button", { name: "Published" }));
      await d.hold(1500);
      // Sent signed out, as a visitor would.
      const context = page.context();
      const cookies = await context.cookies();
      await context.clearCookies();
      const title = page.getByRole("heading", { name: "Send us a message" });
      await d.recorder.offCamera(async () => {
        await d.open("/contact", title);
        await title.evaluate((node) => {
          node.scrollIntoView({ block: "start" });
          window.scrollBy(0, -140);
        });
        await d.settle();
      });
      d.caption("A Form block puts it on any page. Here, the contact page.");
      await d.hold(500);
      await d.type(
        page.getByRole("textbox", { name: "Name", exact: true }),
        "Sam Taylor",
      );
      await d.type(
        page.getByRole("textbox", { name: "Work email" }),
        "sam@example.com",
      );
      await d.type(
        page.getByRole("textbox", { name: "How can we help?" }),
        "Do you support SSO?",
      );
      d.poster();
      await d.click(page.getByRole("button", { name: /Send message/i }));
      await d.waitFor(
        page.getByRole("heading", { name: "Thanks, we've got it" }),
      );
      await d.hold(900);
      await context.addCookies(cookies);
      const answer = page
        .getByRole("row", { name: /Sam Taylor/ })
        .getByRole("cell", { name: /Sam Taylor/ });
      await d.open(`${builder}?tab=submissions`, answer);
      d.caption(
        "Answers land in the form's inbox, with the page they were sent from.",
      );
      await d.point(answer);
      await d.hold(600);
      await d.click(answer);
      await d.waitFor(page.getByRole("complementary", { name: "Details" }));
      await d.hold(1700);
    },
  },
  {
    feature: "components",
    title: "Reusable components",
    alt: "A stat card on the about page, a copy of the Stat card component, opened on its own canvas: its Default, Mint, Rose, Lemon and Dark variants, and a Sky variant added. Then the Stat card waits in the Insert panel, beside the Feature card, for any page.",
    docs: "reusable-components",
    as: "admin",
    async run(d) {
      const { page } = d;
      const canvas = page.locator(".page-editor-frame");
      // The about page's stats are copies of the site template's sample
      // Stat card (PRD 78, part A2), which demos:stage installs.
      const card = canvas.getByText(
        "Days of free trial on a first paid subscription, set in billing.ts.",
      );
      await openEditor(d, "about", card);
      await d.recorder.offCamera(() => card.scrollIntoViewIfNeeded());
      d.caption("The about page's stats are copies of one component.");
      await d.click(card);
      const panel = page.getByRole("complementary", { name: "Style" });
      const edit = panel.getByRole("button", { name: "Edit component" });
      await d.waitFor(edit);
      await d.point(panel.getByText("Stat card", { exact: true }).first());
      await d.hold(900);
      d.caption(
        "On its own canvas, its variants and the props each copy can set.",
      );
      await d.click(edit);
      const variants = page.getByRole("toolbar", { name: "Variants" });
      await d.waitFor(variants);
      await d.hold(500);
      await d.click(variants.getByRole("button", { name: "Dark" }));
      await d.hold(900);
      await d.click(variants.getByRole("button", { name: "Add variant" }));
      // Saved first, then named: its name field opens with "Variant" chosen.
      await d.waitFor(variants.getByRole("textbox", { name: "Variant name" }));
      await keys(d, "Sky");
      await d.press("Enter");
      await d.waitFor(variants.getByRole("button", { name: "Sky" }));
      d.poster();
      await d.hold(1200);
      d.caption(
        "Add it to any page from Insert. Publish it once, and every copy follows.",
      );
      await d.click(page.getByRole("button", { name: "Done", exact: true }));
      await d.click(page.getByRole("tab", { name: "Insert" }));
      const tile = page.getByRole("button", { name: "Add Stat card" });
      await d.waitFor(tile);
      await d.point(tile);
      await d.hold(2400);
    },
  },
  {
    feature: "overlays",
    title: "Overlays",
    alt: "The overlay gallery narrowed to Announce, where the top bar plays its entrance, then searched for surveys: the NPS survey and the pricing page's exit survey. The exit survey opens in the editor over the pricing page, already set to open as visitors head to leave, at most once every 30 days.",
    docs: "overlays",
    as: "admin",
    async run(d) {
      const { page } = d;
      const goals = page.getByRole("navigation", { name: "For" });
      const announce = goals.getByRole("link", { name: /^Announce/ });
      const card = (name: string) =>
        page.getByRole("listitem").filter({
          has: page.getByRole("heading", { name, exact: true }),
        });
      // A card draws its preview once it's near the screen: the first ones
      // are drawn before the clip starts.
      await d.open(
        "/admin/overlays/new",
        page.locator("[data-starter] .site-overlay-box").first(),
      );
      await d.settle();
      d.caption(
        "Overlays start from a gallery, grouped by what each one is for.",
      );
      await d.hold(700);
      await d.click(announce);
      const topBar = card("Top bar");
      await d.waitFor(topBar.locator(".site-overlay-box"));
      await d.hold(300);
      // Pointing at a card plays its entrance again.
      await d.point(topBar);
      await d.hold(1900);
      d.caption("Search them too, by name or by what they do.");
      await d.click(goals.getByRole("link", { name: /^All/ }));
      await d.type(page.getByLabel("Search starting points"), "survey");
      // "survey" finds the NPS survey by its name and the pricing page's
      // exit survey by what it does.
      const nps = card("NPS survey");
      const exit = card("What stopped you today?");
      await d.waitFor(nps.locator(".site-overlay-box"));
      await d.waitFor(exit.locator(".site-overlay-box"));
      await d.hold(300);
      await d.point(nps);
      await d.hold(1300);
      await d.point(exit);
      await d.hold(900);
      d.caption(
        "Use this opens it in the editor, with its form and timing set.",
      );
      await d.click(
        page.getByRole("button", { name: "Use this: What stopped you today?" }),
      );
      const opens = page.getByRole("button", { name: /^Opens when/ });
      await d.waitFor(opens);
      await d.settle();
      await d.hold(2000);
      d.caption(
        "This one opens as visitors head to leave the pricing page, at most once every 30 days.",
      );
      // Design folds away, so each part shows what it's set to. The pointer
      // rests on each part's chevron, clear of the words under its name.
      await d.click(page.getByRole("button", { name: "Design", exact: true }));
      await d.hold(300);
      const chevron = (part: RegExp) =>
        page.getByRole("button", { name: part }).locator("svg").first();
      await d.point(chevron(/^Opens when/));
      await d.hold(800);
      await d.point(chevron(/^Who sees it/));
      await d.hold(800);
      await d.point(chevron(/^How often/));
      await d.hold(300);
      d.poster();
      await d.hold(1500);
    },
  },
  {
    feature: "media",
    title: "Media library",
    alt: "Four images uploaded to Admin → Media, alt text written for one, then that image put on the about page from the editor's Library.",
    docs: "the-media-library",
    as: "admin",
    async run(d) {
      const { page } = d;
      const upload = page.getByRole("button", { name: "Upload", exact: true });
      await d.open("/admin/media", upload);
      d.caption(
        "Upload images, PDFs and videos to Admin → Media once, and use them on any page.",
      );
      const chooser = page.waitForEvent("filechooser");
      await d.click(upload);
      await (await chooser).setFiles(
        ["corridor.webp", "lounge.webp", "talk.webp", "window-seat.webp"].map(
          (file) =>
            fileURLToPath(
              new URL(`../../../public/site/${file}`, import.meta.url),
            ),
        ),
      );
      const talk = page.getByRole("button", { name: /^talk\.webp, WebP/ });
      await d.waitFor(talk);
      await d.hold(2400);
      d.caption(
        "Write an image's alt text once: every page that shows it uses it.",
      );
      await d.click(talk);
      await d.type(
        page.getByRole("textbox", { name: "Alt text" }),
        "Pinning notes to a glass wall",
      );
      await d.press("Tab");
      await d.waitFor(
        page.getByRole("button", {
          name: /^talk\.webp, WebP, 1920 × 1080 · [\d.]+ KB$/,
        }),
      );
      d.poster();
      await d.hold(1200);
      d.caption(
        "Each image is made in five sizes, and a browser loads the smallest that fills its space.",
      );
      await d.point(page.getByText("5 WebP, 320–1920px"));
      await d.hold(3600);
      const image = page.locator("img[src*='corridor']");
      await openEditor(d, "about", image);
      await d.recorder.offCamera(async () => {
        await image.evaluate((node) =>
          node.scrollIntoView({ block: "center" }),
        );
        await image.click();
        await d.waitFor(page.getByRole("button", { name: "Library" }));
        await d.settle();
      });
      d.caption(
        "In the editor, any image field's Library button picks from it.",
      );
      await d.click(page.getByRole("button", { name: "Library" }));
      const picker = page.getByRole("dialog", { name: "Choose an image" });
      await d.click(picker.getByRole("button", { name: /^talk\.webp/ }));
      await d.click(picker.getByRole("button", { name: "Use image" }));
      await d.waitFor(page.locator("img[src*='/media/']").first());
      await d.hold(600);
      await d.point(page.getByRole("textbox", { name: "Alt text" }));
      await d.hold(1800);
    },
  },
  {
    feature: "embeds",
    title: "Videos, maps, tabs and slideshows",
    alt: "The editor's Insert tab with its tabs, accordion, slideshow, video, map and embed blocks, a slideshow added to the integrations page and set to two slides at a time, then moved through on the live page.",
    docs: "embeds-tabs-and-slideshows",
    as: "admin",
    async run(d) {
      const { page } = d;
      const insert = page.getByRole("tab", { name: "Insert" });
      await openEditor(d, "integrations", insert);
      await d.recorder.offCamera(async () => {
        await page.getByRole("tab", { name: "Layers" }).click();
        await page
          .getByRole("tabpanel")
          .getByText("Use case cards", { exact: true })
          .first()
          .click();
        await insert.click();
        await d.settle();
      });
      d.caption(
        "Insert has tabs, an accordion and a slideshow, and embeds for videos, maps and your own code.",
      );
      await d.point(page.getByText("Interactive", { exact: true }));
      await d.hold(1700);
      await d.point(page.getByText("Embeds", { exact: true }));
      await d.hold(1700);
      d.caption(
        "A slideshow starts with three images. Its panel sets how many show at once.",
      );
      await d.click(page.getByRole("button", { name: /Slideshow/ }).first());
      await d.waitFor(page.getByRole("heading", { name: "Slides" }));
      await d.scrollTo(page.getByRole("region", { name: "Slideshow" }));
      await d.hold(500);
      await d.type(page.getByRole("textbox", { name: "Per view" }), "2", {
        clear: true,
      });
      await d.hold(1200);
      await d.click(page.getByRole("button", { name: "Publish", exact: true }));
      await d.waitFor(page.getByRole("button", { name: "Published" }));
      await d.hold(500);
      // Seen signed out, as a visitor would.
      await page.context().clearCookies();
      const slideshow = page.getByRole("region", { name: "Slideshow" });
      await d.recorder.offCamera(async () => {
        await d.open("/integrations", slideshow);
        await slideshow.evaluate((node) =>
          node.scrollIntoView({ block: "center" }),
        );
        await d.settle();
        // The cards above fade in as they scroll into view: let them finish.
        await page.evaluate(() =>
          Promise.all(
            document
              .getAnimations()
              .filter(
                (animation) =>
                  animation.effect?.getTiming().iterations !== Infinity,
              )
              .map((animation) => animation.finished.catch(() => undefined)),
          ),
        );
      });
      d.caption(
        "Published, visitors move through it with the arrows or the dots.",
      );
      await d.hold(1000);
      const next = page.getByRole("button", { name: "Next slide" });
      await d.click(next);
      // On the arrow, once the slide has moved.
      await d.hold(700);
      d.poster();
      await d.hold(400);
      await d.click(next);
      await d.hold(1100);
      await d.click(page.getByRole("button", { name: "Go to slide 1" }));
      await d.hold(1500);
    },
  },
  {
    feature: "effects",
    title: "Hover, press and scroll effects",
    alt: "On the about page in the editor, the chart card given a hover look that lifts it, the image section around it set to rise and fade in as it scrolls into view, then both tried in Preview.",
    docs: "hover-press-and-scroll-effects",
    as: "admin",
    async run(d) {
      const { page } = d;
      const canvas = page.locator(".page-editor-frame");
      const panel = page.getByRole("complementary", { name: "Style" });
      const layers = page.getByRole("navigation", { name: "Layers" });
      // The chart card: the stat cards above it are instances of the Stat
      // card component, where only Visible can change.
      const chart = canvas.getByText("Sample data, for illustration only");
      await openEditor(d, "about", chart);
      await d.recorder.offCamera(async () => {
        await layers
          // "Card", then its badges ("Has a motion"); not "Cards".
          .getByRole("button", { name: /^Card(?!s)/ })
          .click();
        await chart.evaluate((node) =>
          node.scrollIntoView({ block: "center" }),
        );
        await d.settle();
      });
      d.caption(
        "Select a layer and switch to Hover to set how it looks under the pointer.",
      );
      await d.click(panel.getByRole("radio", { name: "Hover" }));
      await d.type(panel.getByRole("textbox", { name: "Scale" }), "1.06");
      await d.click(panel.getByRole("combobox", { name: "Shadow presets" }));
      await d.click(page.getByRole("option", { name: "Large" }));
      await d.hold(1200);
      d.caption(
        "While scrolling moves a layer as it passes through the screen.",
      );
      await d.click(layers.getByRole("button", { name: /^Image with chart/ }));
      await d.click(panel.getByRole("radio", { name: "Transform" }));
      await d.hold(1600);
      d.caption(
        "Preview tries the page as a visitor: the card lifts, and the image rises in.",
      );
      await d.click(page.getByRole("button", { name: "Preview", exact: true }));
      const card = page.getByText("Sample data, for illustration only");
      await d.waitFor(card);
      await d.scrollTo(card);
      await d.point(card);
      await d.hold(600);
      d.poster();
      await d.hold(600);
      await d.scrollBy(480);
      await d.hold(1300);
    },
  },
  {
    feature: "page-history",
    title: "Page history",
    alt: "The use-cases page's history: three publishes grouped by day, the first one compared with the draft with its differences outlined, then restored to the draft.",
    docs: "page-history",
    as: "admin",
    async run(d) {
      const { page } = d;
      const history = page.getByRole("button", { name: /History/ }).first();
      await openEditor(d, "use-cases", history);
      d.caption(
        "Every publish of a page is kept: who published it, when, and what changed.",
      );
      await d.hold(500);
      await d.click(history);
      const first = page.getByRole("option", { name: /^Version 1/ });
      await d.waitFor(first);
      await d.hold(1800);
      d.caption(
        "Pick a version to see it beside your draft, with each difference outlined.",
      );
      await d.click(first);
      const compared = page.getByRole("region", {
        name: "Version 1 compared with the draft",
      });
      await d.waitFor(page.getByText("Blocks (3)"));
      await d.point(compared.getByRole("heading", { level: 1 }).first());
      d.poster();
      await d.hold(1800);
      await d.point(page.getByText("Blocks (3)"));
      await d.hold(1400);
      d.caption(
        "Restore puts it back in the draft. Visitors see no change until you publish.",
      );
      await d.click(page.getByRole("button", { name: "Restore to draft" }));
      await d.waitFor(page.getByText(/^Restored to draft/));
      await d.hold(2400);
    },
  },
  {
    feature: "preview-and-schedule",
    title: "Preview links and scheduled publishing",
    alt: "The contact page's heading changed in the editor, a preview link made for the draft and opened signed out, then a publish scheduled for tomorrow morning.",
    docs: "preview-links-and-scheduling",
    as: "admin",
    async run(d) {
      const { page } = d;
      const title = page.getByRole("heading", {
        level: 1,
        name: "Ask us anything",
      });
      await openEditor(d, "contact", title);
      d.caption(
        "Change a page in the editor: visitors see nothing until it's published.",
      );
      await retitleHero(d, title, "Talk to the team");
      await d.waitFor(page.getByText("Saved", { exact: true }));
      await d.hold(500);
      const options = page.getByRole("button", { name: "Schedule or share" });
      d.caption(
        "A preview link shows the draft to anyone who has it, without an account.",
      );
      await d.click(options);
      await d.click(
        page.getByRole("menuitem", { name: "Share preview link…" }),
      );
      await d.click(page.getByRole("button", { name: "Create link" }));
      const link = page.getByRole("textbox", { name: "Preview link" });
      await d.waitFor(link);
      await d.point(link);
      await d.hold(1500);
      const href = await page
        .getByRole("link", { name: "Open", exact: true })
        .getAttribute("href");
      if (!href) throw new Error("No preview link");
      // Opened signed out, as whoever it's sent to would.
      const context = page.context();
      const cookies = await context.cookies();
      await context.clearCookies();
      await d.open(
        href,
        page.getByRole("heading", { level: 1, name: "Talk to the team" }),
      );
      d.caption(
        "They see the draft, marked as a preview, with when the link expires.",
      );
      await d.point(page.getByText(/not live/i).first());
      d.poster();
      await d.hold(2500);
      await context.addCookies(cookies);
      const schedule = page.getByRole("button", { name: "Schedule or share" });
      await openEditor(d, "contact", schedule);
      d.caption(
        "Or schedule it: the page goes live at the time you pick, with the draft as it is then.",
      );
      await d.click(schedule);
      await d.click(page.getByRole("menuitem", { name: "Schedule publish…" }));
      await d.click(page.getByRole("button", { name: "Tomorrow, 09:00" }));
      await d.hold(900);
      await d.click(
        page.getByRole("button", { name: "Schedule publish", exact: true }),
      );
      await d.hold(2200);
    },
  },
  {
    feature: "comments",
    title: "Comments",
    alt: "A teammate's comment pinned to the pricing page's heading in the editor, a reply that mentions her, then the thread resolved.",
    docs: "comments-and-presence",
    as: "admin",
    async run(d) {
      const { page } = d;
      const pin = page.getByRole("button", { name: /^Comment by Priya Shah/ });
      await openEditor(d, "pricing", pin);
      d.caption(
        "Comments sit on the page in the editor, pinned to the block they're about. Visitors never see them.",
      );
      await d.point(pin);
      await d.hold(1800);
      await d.click(pin);
      const reply = page.getByRole("combobox", { name: "Reply" });
      await d.waitFor(reply);
      await d.hold(1200);
      d.caption(
        "Reply in the thread. Type @ to mention an admin: they're emailed a link to it.",
      );
      await d.type(reply, "@Pri");
      await d.waitFor(page.getByRole("option", { name: "Priya Shah" }));
      await d.hold(500);
      await d.press("Enter");
      await keys(
        d,
        "The line under it says billed per organisation, so I'll leave the heading.",
      );
      d.poster();
      await d.press("Enter");
      await d.waitFor(page.getByText(/so I'll leave the heading/));
      await d.hold(1200);
      d.caption(
        "Resolve it once it's dealt with, and the pin leaves the page.",
      );
      await d.click(page.getByRole("button", { name: "Resolve" }));
      await d.hold(2100);
      d.caption(
        "Press C, or choose Comment, to pin a new one anywhere on the page.",
      );
      // Straight to it: pointing scrolls a button this low into view, and
      // that scrolls the whole editor up.
      const box = await page
        .getByRole("button", { name: /^Comment(, \d+ unread)?$/ })
        .boundingBox();
      if (!box) throw new Error("No Comment button");
      await d.moveTo(box.x + box.width / 2, box.y + box.height / 2);
      await d.hold(2600);
    },
  },
  {
    feature: "site-search",
    title: "Site search",
    alt: "A visitor opens search with ⌘K, finds pages, answers and guides as they type, narrows it with a second word and opens the answer it finds.",
    docs: "site-search",
    as: "demo",
    async run(d) {
      const { page } = d;
      const button = page.getByRole("button", { name: "Search", exact: true });
      // Signed out, as a visitor: the demo account has the Edit page button.
      // (A signed-in page comes first, off camera, as in the montage.)
      await d.recorder.offCamera(() =>
        page.goto(new URL("/admin", d.origin).href),
      );
      await page.context().clearCookies();
      await d.open("/pricing", button);
      d.caption(
        "Turn on search in the header, and visitors can search the whole site.",
      );
      await d.point(button);
      await d.hold(2400);
      d.caption("⌘K opens it from anywhere on the page.");
      await d.press("Meta+k");
      const field = page.getByRole("combobox", { name: "Search the site" });
      await d.waitFor(field);
      await d.hold(1700);
      d.caption(
        "Pages, answers and guides come up as they type, best match first.",
      );
      await d.type(field, "affiliate");
      await d.waitFor(page.getByRole("option").first());
      d.poster();
      await d.hold(2200);
      d.caption("Each word narrows it down, and Enter opens the best match.");
      await d.type(field, " refund");
      await d.waitFor(
        page.getByRole("option").first().filter({ hasText: "Answer" }),
      );
      await d.hold(1300);
      await d.press("Enter");
      await d.waitFor(
        page.getByRole("heading", {
          level: 1,
          name: "How does an affiliate programme pay affiliates?",
        }),
      );
      await d.hold(1800);
    },
  },
  {
    feature: "languages",
    title: "Languages",
    alt: "French added in Site settings, the pricing page translated in the editor and published, then read at /fr/pricing with the language switcher in the footer.",
    docs: "languages-and-translations",
    as: "admin",
    async run(d) {
      const { page } = d;
      const add = page.getByRole("combobox", { name: "Add a language" });
      await d.open("/admin/site/languages", add);
      d.caption(
        "Add a language in Site settings. Each one gets its own addresses, like /fr/pricing.",
      );
      await d.click(add);
      await d.click(page.getByRole("option", { name: /^French · Français/ }));
      await d.click(page.getByRole("button", { name: "Add language" }));
      await d.waitFor(page.getByText("/fr/…"));
      await d.hold(1000);
      await d.open(
        "/admin/pages",
        page.getByRole("cell", { name: "Pricing", exact: true }),
      );
      d.caption(
        "Every page lists its languages. Translate opens a copy of it.",
      );
      await d.type(page.getByPlaceholder("Search…"), "Pricing");
      await d.click(page.getByRole("cell", { name: "Pricing", exact: true }));
      const french = page.getByRole("listitem", { name: "French" });
      await d.hold(400);
      await d.click(french.getByRole("button", { name: "Translate" }));
      const title = page.getByRole("heading", {
        level: 1,
        name: "Free. The code is on GitHub",
      });
      await d.waitFor(title);
      d.caption("Translate the page's words in place, then publish.");
      await retitleHero(
        d,
        title,
        "Des offres qui grandissent avec vous",
        "Text",
      );
      await d.waitFor(page.getByText("Saved", { exact: true }));
      await d.click(page.getByRole("button", { name: "Publish" }));
      await d.waitFor(page.getByRole("link", { name: "View live" }));
      await d.hold(600);
      await d.open(
        "/fr/pricing",
        page.getByRole("heading", { level: 1, name: /Des offres/ }),
      );
      d.caption("Published, it's live at /fr/pricing.");
      await d.point(page.getByRole("heading", { level: 1 }));
      d.poster();
      await d.hold(1300);
      d.caption("The footer links to the page in each of its languages.");
      const switcher = page.getByRole("link", { name: "English" });
      await d.scrollTo(switcher);
      await d.point(switcher);
      await d.hold(1600);
      await restore(d, "/api/admin/site/languages", {
        defaultLanguage: "en",
        languages: [],
      });
    },
  },
  {
    feature: "redirects",
    title: "Redirects and custom code",
    alt: "An old address redirected to the pricing page and followed, its visit counted, then a verification tag added to every page in Custom code.",
    docs: "redirects-and-custom-code",
    as: "admin",
    async run(d) {
      const { page } = d;
      await d.open(
        "/admin/site/redirects",
        page.getByRole("heading", { name: "Redirects" }),
      );
      d.caption(
        "Moving from another site? Send its old addresses to the new pages.",
      );
      await d.hold(300);
      // "/" on its own is the home page, which can't be redirected, and the
      // field checks as you type: it goes in with the next key, so it
      // doesn't flash red.
      await d.click(page.getByLabel("Old address"));
      await page.keyboard.insertText("/o");
      await keys(d, "ld-pricing");
      await d.type(page.getByLabel("New address"), "/pricing");
      d.caption(
        "Permanent tells search engines to move the old page's ranking over.",
      );
      await d.point(page.getByLabel("Kind of redirect"));
      await d.hold(1400);
      await d.click(page.getByRole("button", { name: "Add redirect" }));
      await d.waitFor(page.getByText("Not followed yet"));
      await d.hold(400);
      // Followed signed out, as a visitor would, without Admin's Edit page button.
      const cookies = await page.context().cookies();
      await page.context().clearCookies();
      await d.open("/old-pricing", page.getByRole("heading", { level: 1 }));
      d.caption("Anyone who opens /old-pricing now lands on Pricing.");
      await d.hold(2500);
      await page.context().addCookies(cookies);
      await d.open("/admin/site/redirects", page.getByText(/^1 visit/));
      d.caption(
        "Each redirect counts its visits, so you can see which old links still bring people in.",
      );
      await d.point(page.getByText(/^1 visit/));
      d.poster();
      await d.hold(3400);
      await d.open(
        "/admin/site/code",
        page.getByRole("heading", { name: "Custom code" }),
      );
      d.caption(
        "Custom code puts a tag on every public page: analytics, a chat widget or a verification tag.",
      );
      await d.click(page.getByRole("textbox", { name: /In the head/ }));
      // Quicker: a tag like this is copied in, not composed.
      await keys(
        d,
        '<meta name="google-site-verification" content="nw-2f9k">',
        45,
      );
      await d.click(page.getByRole("button", { name: "Save code" }));
      d.caption(
        "It never runs in the app or the admin, so a broken tag can't lock you out.",
      );
      await d.hold(3700);
    },
  },
  {
    feature: "cookie-banner",
    title: "Cookie banner",
    alt: "The cookie banner set to Ask first with a link to the privacy policy, then shown on the live site in a corner and declined.",
    docs: "cookie-banner",
    as: "admin",
    async run(d) {
      const { page } = d;
      await d.open(
        "/admin/site/cookies",
        page.getByRole("heading", { name: "Cookie banner" }),
      );
      d.caption(
        "Choose what visitors are told about cookies: nothing, a notice, or ask first.",
      );
      await d.hold(2600);
      await d.click(page.getByRole("radio", { name: /^Ask first/ }));
      d.caption(
        "With Ask first, analytics, A/B tests and custom code wait until the visitor accepts.",
      );
      await d.hold(1600);
      await d.type(page.getByLabel("Cookie policy"), "/legal/privacy");
      d.caption(
        "Accept and Decline are the same size, so no is as easy as yes.",
      );
      await d.point(
        page
          .getByRole("region", { name: "Cookies" })
          .getByRole("button", { name: "Decline" }),
      );
      d.poster();
      await d.hold(1600);
      await d.click(page.getByRole("button", { name: "Save cookie banner" }));
      await d.hold(600);
      // Seen signed out, as a visitor would, without Admin's Edit page button.
      const cookies = await page.context().cookies();
      await page.context().clearCookies();
      await d.open("/pricing", page.getByRole("region", { name: "Cookies" }));
      d.caption(
        "On the live site it waits in a corner, in the site's own type and buttons.",
      );
      const banner = page.getByRole("region", { name: "Cookies" });
      await d.point(banner.getByRole("link").first());
      await d.hold(2800);
      d.caption("Decline, and nothing tracks that visitor.");
      await d.click(banner.getByRole("button", { name: "Decline" }));
      await d.hold(1800);
      await page.context().addCookies(cookies);
      await restore(d, "/api/admin/site/consent", {
        mode: "off",
        regional: false,
        text: "",
        policyUrl: "",
      });
    },
  },
  {
    feature: "headers-and-files",
    title: "Response headers and files",
    alt: "The secure headers every page sends, a Referrer-Policy added from a starting point and checked for an address, then an ads.txt file added and opened at its address.",
    docs: "headers-and-files",
    as: "admin",
    async run(d) {
      const { page } = d;
      await d.open(
        "/admin/site/headers",
        page.getByRole("heading", { name: "Response headers" }),
      );
      d.caption("Every page already goes out with secure headers.");
      await d.point(
        page.getByText("X-Frame-Options", { exact: false }).first(),
      );
      await d.hold(1800);
      d.caption(
        "Start from a common one: this lets partners see you sent them visitors.",
      );
      await d.click(
        page.getByRole("button", {
          name: "Let other sites see you sent visitors",
        }),
      );
      await d.hold(1400);
      await d.click(page.getByRole("button", { name: "Save headers" }));
      d.caption(
        "Check an address to see exactly what it sends, yours and the defaults together.",
      );
      await d.type(page.getByLabel("Check an address"), "pricing");
      await d.point(page.getByRole("listitem").filter({ hasText: "yours" }));
      d.poster();
      await d.hold(1500);
      await d.open(
        "/admin/site/files",
        page.getByRole("heading", { name: "Files", exact: true }),
      );
      d.caption(
        "Files go where services look for them, like ads.txt for ad networks.",
      );
      await d.click(page.getByRole("button", { name: "Add a file" }));
      await d.click(page.getByRole("button", { name: "ads.txt", exact: true }));
      // Only the starting point's placeholder id is replaced: the 16 zeros
      // after "google.com, pub-" (16 characters).
      const contents = page.getByLabel("Contents");
      await d.click(contents);
      await page.keyboard.press("ControlOrMeta+ArrowUp");
      for (let step = 0; step < 16; step++)
        await page.keyboard.press("ArrowRight");
      for (let step = 0; step < 16; step++)
        await page.keyboard.press("Shift+ArrowRight");
      await d.hold(500);
      await keys(d, "4930716258204715");
      const sent = await contents.inputValue();
      if (!sent.startsWith("google.com, pub-4930716258204715, DIRECT,"))
        throw new Error(`ads.txt reads ${JSON.stringify(sent)}`);
      await d.hold(400);
      await d.click(page.getByRole("button", { name: "Add file" }));
      d.caption("It's live at its address as soon as it's saved.");
      await d.point(page.getByRole("link", { name: "/ads.txt" }));
      await d.hold(1200);
      // A file is sent sandboxed, with no scripts: no cursor, no settling.
      await d.recorder.offCamera(async () => {
        await page.goto(new URL("/ads.txt", d.origin).href);
        await page.getByText(/pub-4930716258204715/).waitFor();
      });
      await d.hold(1400);
    },
  },
  {
    feature: "site-status",
    title: "Coming soon and maintenance mode",
    alt: "Site status switched to coming soon with a launch time three weeks out, then the coming soon page with its countdown and waitlist, as a visitor sees it.",
    docs: "coming-soon-and-maintenance-mode",
    as: "admin",
    async run(d) {
      const { page } = d;
      await d.open(
        "/admin/site/status",
        page.getByRole("heading", { name: "Site status" }),
      );
      d.caption(
        "One switch puts the public site behind a coming soon or a maintenance page.",
      );
      await d.hold(2600);
      await d.click(page.getByRole("radio", { name: /^Coming soon/ }));
      d.caption(
        "Pick a launch time: the page counts down to it, and the site goes live by itself.",
      );
      // Three weeks from whenever it's recorded, at nine in the morning.
      const launch = new Date(Date.now() + 21 * 24 * 60 * 60 * 1000);
      const field = page.getByLabel(/^Launch time/);
      await d.click(field);
      await field.fill(`${launch.toISOString().slice(0, 10)}T09:00`);
      await d.hold(1300);
      await d.click(
        page.getByRole("button", { name: "Switch to coming soon" }),
      );
      await d.waitFor(page.getByRole("alertdialog"));
      await d.hold(700);
      await d.click(
        page
          .getByRole("alertdialog")
          .getByRole("button", { name: "Switch to coming soon" }),
      );
      await d.waitFor(
        page.getByRole("link", { name: "See what visitors see" }),
      );
      d.caption(
        "You and other admins still see the real site, and can check what visitors get.",
      );
      await d.point(page.getByRole("link", { name: "See what visitors see" }));
      await d.hold(2400);
      // The link opens a new tab; the clip cuts to the same address.
      await d.open("/?view=visitor", page.getByRole("timer"));
      d.caption("Visitors see the countdown and can join the waitlist.");
      await d.point(page.getByRole("timer"));
      d.poster();
      await d.hold(1600);
      await d.point(page.getByRole("button", { name: "Join the waitlist" }));
      await d.hold(1600);
      await restore(d, "/api/admin/site/status", {
        mode: "live",
        launchAt: null,
        backBy: null,
      });
    },
  },
  {
    feature: "rich-text",
    title: "Formatted text",
    alt: "An answer's full text in the formatted text editor: a heading from the slash menu, a list typed as Markdown and a link found by searching the site, with the preview beside it, then the Markdown underneath.",
    docs: "writing-formatted-text",
    as: "admin",
    async run(d) {
      const { page } = d;
      const field = page.getByRole("textbox", { name: "The full answer" });
      await d.recorder.offCamera(async () => {
        await page.goto(new URL("/admin", d.origin).href);
        const id = await page.evaluate(async () => {
          const response = await fetch("/api/admin/answers");
          const { answers } = (await response.json()) as {
            answers: { id: string; slug: string }[];
          };
          return answers.find(
            (answer) => answer.slug === "how-long-should-an-ab-test-run",
          )?.id;
        });
        if (!id) throw new Error("No answer on how long a test should run");
        await d.open(`/admin/answers/${id}/edit`, field);
        // The body near the top of the form, and the preview beside it
        // scrolled to the same paragraph. Each pane scrolls on its own.
        await field.evaluate((body) => {
          const first = body.querySelector("p");
          const shown = [...document.querySelectorAll("article p")].find(
            (paragraph) => paragraph.textContent === first?.textContent,
          );
          if (!first || !shown) throw new Error("No paragraph to line up");
          const form = body.getBoundingClientRect().top - 170;
          const preview =
            shown.getBoundingClientRect().top -
            (first.getBoundingClientRect().top - form);
          const moves: [Element, number][] = [
            [body, form],
            [shown, preview],
          ];
          for (const [node, by] of moves) {
            let pane = node.parentElement;
            while (
              pane &&
              !(
                /auto|scroll/.test(getComputedStyle(pane).overflowY) &&
                pane.scrollHeight > pane.clientHeight
              )
            )
              pane = pane.parentElement;
            if (!pane) throw new Error("No pane to scroll");
            pane.scrollTop += by;
          }
        });
        await d.settle();
      });
      d.caption(
        "Long text in Admin is written as it will look, with the preview beside it.",
      );
      await d.hold(2200);
      await d.click(field.locator("p").first());
      await d.press("Alt+ArrowDown");
      await d.press("Enter");
      d.caption(
        "Type / on an empty line for a heading, a list, a table or an image.",
      );
      await keys(d, "/");
      await d.hold(1100);
      await keys(d, "head");
      await d.hold(500);
      await d.press("Enter");
      await keys(d, "Before you start");
      await d.hold(500);
      d.caption(
        "Markdown shortcuts format as you go: a dash and a space starts a list.",
      );
      await d.press("Enter");
      await keys(d, "- Check the estimate");
      await d.press("Enter");
      await keys(d, "Pick what to test");
      await d.hold(500);
      d.caption(
        "⌘K links the selected words to a page, answer or guide, found by name.",
      );
      for (let word = 0; word < 3; word += 1)
        await d.press("Shift+Alt+ArrowLeft");
      await d.press("ControlOrMeta+k");
      await keys(d, "test first");
      await d.waitFor(
        page
          .getByRole("listbox", { name: "Places to link to" })
          .getByRole("option", { name: /^What should I A\/B test first/ }),
      );
      await d.hold(1300);
      await d.press("Enter");
      await d.hold(900);
      d.caption(
        "It's still Markdown underneath. Visitors see the change after Update.",
      );
      await d.click(
        page
          .getByRole("toolbar", { name: "Formatting" })
          .getByRole("button", { name: "Markdown", exact: true }),
      );
      await d.hold(700);
      d.poster();
      await d.hold(1800);
    },
  },
];
