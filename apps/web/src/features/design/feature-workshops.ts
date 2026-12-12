/*
 * The app's feature components' workshops (PRD 108, part C1), in the UI
 * kit's format: a `<file>.workshop.tsx` beside the component file, listed
 * here by that file's path under features/. The design manifest lists a
 * feature component (kind "feature") when its file's workshop draws it, so
 * it shows live wherever the UI kit does.
 *
 * Which components need one: every component exported under features/ that
 * at least `featureWorkshopThreshold` of the app's files import (tests and
 * workshop files don't count), outside `featureWorkshopSkip`, unless
 * `featureWorkshopsLeftOut` says why not. apps/web/tests/feature-workshops
 * .test.tsx fails when one has neither.
 */
import type { Workshop } from "@repo/ui/workshop";
import accountTokens from "../account/tokens.workshop";
import adminAutomationsTabs from "../admin/automations-tabs.workshop";
import adminExportLink from "../admin/export-link.workshop";
import adminList from "../admin/list.workshop";
import adminPageTranslations from "../admin/page-translations.workshop";
import adminPagesGrid from "../admin/pages-grid.workshop";
import affiliatesLinks from "../affiliates/links.workshop";
import agentHandoff from "../agent-tools/agent-handoff.workshop";
import answersMarkdown from "../answers/markdown.workshop";
import answersOutline from "../answers/outline.workshop";
import answersUi from "../answers/ui.workshop";
import audienceEmailForm from "../audience/email-form.workshop";
import audienceFields from "../audience/fields.workshop";
import audienceLandingKit from "../audience/landing-kit.workshop";
import communityBody from "../community/body.workshop";
import eventsBlocksShared from "../events/blocks/shared.workshop";
import licensesShared from "../licenses/shared.workshop";
import linksShare from "../links/share.workshop";
import markdownShortText from "../markdown/short-text.workshop";
import mediaPicker from "../media/picker.workshop";
import mediaTiles from "../media/tiles.workshop";
import newsletterAdminShared from "../newsletter/admin/shared.workshop";
import storeAdminProducts from "../store/admin/products.workshop";
import storeAdminShared from "../store/admin/shared.workshop";
import storeBlocksShared from "../store/blocks/shared.workshop";
import storeCartLink from "../store/cart/link.workshop";
import storeCartPreviewLabel from "../store/cart/preview-label.workshop";

/** Each workshop file's entries, by its component file's path under features/. */
export const featureWorkshopFiles: Record<string, Record<string, Workshop>> = {
  "account/tokens": accountTokens,
  "admin/automations-tabs": adminAutomationsTabs,
  "admin/export-link": adminExportLink,
  "admin/list": adminList,
  "admin/page-translations": adminPageTranslations,
  "admin/pages-grid": adminPagesGrid,
  "affiliates/links": affiliatesLinks,
  "agent-tools/agent-handoff": agentHandoff,
  "answers/markdown": answersMarkdown,
  "answers/outline": answersOutline,
  "answers/ui": answersUi,
  "audience/email-form": audienceEmailForm,
  "audience/fields": audienceFields,
  "audience/landing-kit": audienceLandingKit,
  "community/body": communityBody,
  "events/blocks/shared": eventsBlocksShared,
  "licenses/shared": licensesShared,
  "links/share": linksShare,
  "markdown/short-text": markdownShortText,
  "media/picker": mediaPicker,
  "media/tiles": mediaTiles,
  "newsletter/admin/shared": newsletterAdminShared,
  "store/admin/products": storeAdminProducts,
  "store/admin/shared": storeAdminShared,
  "store/blocks/shared": storeBlocksShared,
  "store/cart/link": storeCartLink,
  "store/cart/preview-label": storeCartPreviewLabel,
};

/** How many of the app's files must import a component before it needs a workshop. */
export const featureWorkshopThreshold = 5;

/**
 * Folders under features/ whose components don't need one: the site's
 * blocks and the kit they're made of, drawn whole as site blocks (their
 * parts need the page editor's node); the page editor's own chrome, which
 * needs its editor; the design-system showcase; and this workspace.
 */
export const featureWorkshopSkip: readonly string[] = [
  "site",
  "editor",
  "design-system",
  "design",
];

/** Components over the threshold without a workshop, by `<path>#<name>`, and why. */
export const featureWorkshopsLeftOut: Record<string, string> = {
  "audience/fields#Honeypot":
    "A field only bots fill in: it's kept off screen and out of the tab order, so there is nothing to see.",
  "store/cart/frame#StoreFrame":
    "A public page's chrome: it reads the published site's header and footer from the server and wraps the cart, checkout and gift pages in them.",
  "answers/site-frame#AnswersFrame":
    "A public page's chrome: it reads the published site from the server and sets the document's language.",
  "glossary/links#GlossaryTerms":
    "A context provider: it draws only its children.",
  "store/blocks/shared#WithMedia":
    "A context provider: it gives the pictures inside it their sizes, and draws only its children.",
  "site-styles/sheet#SiteStylesSheet":
    "Draws nothing: it puts the site's styles in a <style> in the document's head, which the canvas and every workshop already show.",
  "media/editor-media#EditorMedia":
    "A context provider that fetches the media library's manifest for the files it shows.",
  "markdown/markdown-editor#MarkdownEditor":
    "The rich-text editor with the app's link search, link checks, pickers and uploads wired in: each reads the server (checking its text's links fetches the site's pages).",
  "members/shared#MembersSection":
    "A members' home block's section: its heading is the block's editable text, which needs the page editor's node, like the site's blocks. The blocks are drawn whole in the editor with sample content.",
};

/**
 * The workshop that draws a feature component: `name` is the id after
 * `feature:`, the component's name with the folders that tell it apart
 * when more than one file exports it (`admin.Tile`).
 */
export function featureWorkshopFor(name: string): Workshop | null {
  const dot = name.lastIndexOf(".");
  const code = name.slice(dot + 1);
  const folders = dot < 0 ? [] : name.slice(0, dot).split(".");
  const found = Object.entries(featureWorkshopFiles).flatMap(
    ([path, entries]) => {
      // Own keys only: a name from an address can be "constructor".
      if (!Object.hasOwn(entries, code)) return [];
      const at = path.split("/").slice(0, folders.length);
      return at.join("/") === folders.join("/") ? [entries[code]] : [];
    },
  );
  return found.length === 1 ? (found[0] ?? null) : null;
}
