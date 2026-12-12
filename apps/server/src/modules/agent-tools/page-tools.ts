import {
  appBlockInitial,
  appBlocks,
  articleDraftInputSchema,
  articleSections,
  buildContent,
  componentInstanceBlock,
  importBlockNames,
  importBlocks,
  importInstanceSection,
  importInstructions,
  importNav,
  importPageInputSchema,
  isOverlaySlug,
  oldSiteImages,
  pageContentInputSchema,
  pageEditInputSchema,
  pageEditInstructions,
  pageHasAddress,
  pagePath,
  pageSections,
  pageTextInputSchema,
  pageTranslationSaveSchema,
  sectionTestInstructions,
  siteLanguage,
  sitePartSlugs,
  slugFromPath,
  sourcesMarkdown,
  splitLanguage,
  translationInstructions,
} from "@repo/contracts";
import type { Components } from "../components/service.js";
import type { PageEdits } from "../pages/edits.js";
import type { Pages } from "../pages/service.js";
import type { PageTranslations } from "../pages/translations.js";
import { checkPlacedInstances } from "./component-tools.js";
import {
  type AgentTool,
  AgentToolFailure,
  defineTool,
  inputJsonSchema,
  noInput,
} from "./registry.js";

const readOnly = { readOnlyHint: true, destructiveHint: false } as const;
const writes = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
} as const;

const language = (code: string) => ({
  code,
  name: siteLanguage(code)?.name ?? code,
});

/** Page text reading, translation drafts, and copy edit proposals (PRD 54, 58). */
export function pageEditTools(services: {
  pages: Pages;
  translations: PageTranslations;
  pageEdits: PageEdits;
}): AgentTool[] {
  const { pages, translations, pageEdits } = services;
  return [
    defineTool({
      name: "get_page_text",
      title: "Get page text",
      description:
        "Returns a site page's words, field by field (key, label, text). Without a language, or with the default one, it returns the page's sections (sectionId, label, fields) and baseUpdatedAt, for editing the copy with propose_page_edit or writing a test with propose_section_test. With one of the site's other languages it returns every field for translating, with the existing translation's text where there is one, the translation's status and baseUpdatedAt to send back with save_page_translation. Find pages with list_site_pages; the header, footer and not-found page need their pageId.",
      audience: "admin",
      input: pageTextInputSchema,
      annotations: readOnly,
      demo: "content",
      async handler(input) {
        const site = await pages.languages();
        const { pages: all } = await pages.list();
        const slug = input.path
          ? slugFromPath(splitLanguage(input.path, site.languages).path)
          : null;
        // An overlay (PRD 88, part C) isn't in the page list: by its id.
        const page =
          all.find((entry) =>
            input.pageId ? entry.id === input.pageId : entry.slug === slug,
          ) ??
          (input.pageId
            ? await pages
                .get(input.pageId)
                .then((found) => (isOverlaySlug(found.slug) ? found : null))
                .catch(() => null)
            : null);
        if (!page)
          throw new AgentToolFailure(
            "NOT_FOUND",
            input.pageId
              ? "There's no page with that id"
              : "There's no page at that address",
            404,
          );
        const addressed = pageHasAddress(page.slug);
        const about = {
          id: page.id,
          title: page.title,
          path: addressed ? pagePath(page.slug) : null,
        };
        if (!input.language || input.language === site.defaultLanguage) {
          // The draft is what a test wraps and an edit changes; the header
          // and footer have no sections.
          const { content, updatedAt } = await pages.get(page.id);
          return {
            page: about,
            language: language(site.defaultLanguage),
            defaultLanguage: language(site.defaultLanguage),
            siteLanguages: site.languages.map(language),
            // Sent back with propose_page_edit.
            baseUpdatedAt: updatedAt,
            instructions: `${pageEditInstructions} ${sectionTestInstructions}`,
            sections: sitePartSlugs.includes(page.slug)
              ? []
              : pageSections(content),
          };
        }
        const text = await translations.text(page.id, input.language);
        return {
          page: about,
          language: language(input.language),
          defaultLanguage: language(site.defaultLanguage),
          siteLanguages: site.languages.map(language),
          translation: text.translation && {
            status: text.translation.status,
            hasUnpublishedChanges: text.translation.hasUnpublishedChanges,
            updatedAt: text.translation.updatedAt,
          },
          baseUpdatedAt: text.baseUpdatedAt,
          instructions: translationInstructions,
          fields: text.fields,
        };
      },
    }),
    defineTool({
      name: "save_page_translation",
      title: "Save a page translation",
      description:
        "Saves translated text into a page's draft in one of the site's other languages, by the keys get_page_text returned, starting the translation if there's none. Only text changes: blocks, links and images stay as they are, and a field whose Markdown link or web addresses differ from the original's is refused. Never publishes: a person reviews and publishes it in the editor. Refused with CONFLICT when the draft changed since get_page_text (a person editing wins); read it again and retry.",
      audience: "admin",
      input: pageTranslationSaveSchema,
      annotations: writes,
      async handler(input, { session }) {
        const translation = await translations.saveText(
          session.user.id,
          input.pageId,
          input.language,
          input.fields,
          input.baseUpdatedAt,
        );
        return {
          translation,
          editor: `/admin/pages/${encodeURIComponent(input.pageId)}/edit?language=${input.language}`,
          message: `Saved ${input.fields.length} field${input.fields.length === 1 ? "" : "s"} to the ${language(input.language).name} draft. Nothing is published until a person publishes it in the editor.`,
        };
      },
    }),
    // Agent-written copy edits (PRD 58): stored for review, never applied.
    defineTool({
      name: "propose_page_edit",
      title: "Propose a page edit",
      description:
        "Proposes new text for some fields of a site page's sections, by the keys and baseUpdatedAt get_page_text returned, with a short note for the reviewer. Only text changes: blocks, links and images stay as they are, and a field whose Markdown link or web addresses differ from the original's is refused. Nothing on the page changes: a person reviews the edit as a diff in the editor and accepts all, some or none of it, then publishes. Refused with CONFLICT when the page changed since get_page_text; read it again and redo the edit. A newer edit for the same page replaces one still waiting.",
      audience: "admin",
      input: pageEditInputSchema,
      annotations: writes,
      async handler(input, { session }) {
        const edit = await pageEdits.propose(session.user.id, input);
        const count = edit.fields.length;
        const sections = new Set(edit.fields.map((field) => field.sectionId))
          .size;
        return {
          edit: {
            id: edit.id,
            status: edit.status,
            fields: edit.fields.map(({ key, label, sectionId }) => ({
              key,
              label,
              sectionId,
            })),
          },
          editor: `/admin/pages/${encodeURIComponent(edit.pageId)}/edit`,
          message: `Proposed ${count} change${count === 1 ? "" : "s"} in ${sections} section${sections === 1 ? "" : "s"} of "${edit.page.title}". Nothing changes until a person accepts them in the editor and publishes the page.`,
        };
      },
    }),
  ];
}

/** Drafting new article pages and importing pages from an existing site (PRD 59, 66). */
export function pageImportTools(services: {
  pages: Pages;
  components?: Pick<Components, "list" | "get" | "update">;
  origin?: string;
  checkLinks: (
    texts: string[],
    sources: { url: string }[],
  ) => Promise<ReadonlySet<string>>;
}): AgentTool[] {
  const { pages, checkLinks } = services;
  return [
    defineTool({
      name: "draft_article",
      title: "Draft an article",
      description:
        "Creates a new unpublished site page holding an Article block with your Markdown, laid out from a preset (guide, post or plain), with its sources listed at the end. Never publishes: a person reviews it in the page editor and publishes it. The address must be free. Links must point to published pages on this site (list_site_pages, list_answers) or to a URL in sources; others are refused.",
      audience: "admin",
      input: articleDraftInputSchema,
      annotations: writes,
      async handler(input, { session }) {
        const listed = sourcesMarkdown(input.sources);
        const markdown = listed
          ? `${input.markdown}\n\n${listed}`
          : input.markdown;
        // Checked as the page will show it, sources list included.
        const paths = await checkLinks([input.lead, markdown], input.sources);
        const content = pageContentInputSchema.safeParse(
          buildContent(
            articleSections(
              input.preset,
              {
                kicker: input.kicker,
                title: input.title,
                lead: input.lead,
                markdown,
              },
              paths,
            ),
            { nav: "light" },
          ),
        );
        if (!content.success)
          throw new AgentToolFailure(
            "INVALID_INPUT",
            content.error.issues[0]?.message ??
              "The article doesn't fit on a page",
            400,
          );
        const page = await pages.create(
          session.user.id,
          { title: input.title, slug: input.slug },
          {
            description: input.description,
            content: content.data,
            byAgent: true,
          },
        );
        return {
          page: {
            id: page.id,
            title: page.title,
            path: pagePath(page.slug),
            status: page.status,
          },
          editor: `/admin/pages/${encodeURIComponent(page.id)}/edit`,
          message: `Drafted "${page.title}" at ${pagePath(page.slug)}. It isn't published: a person reviews it in the page editor and publishes it.`,
        };
      },
    }),
    // Importing an existing site (PRD 66): the agent reads the old pages
    // itself; the server never fetches them.
    defineTool({
      name: "list_blocks",
      title: "List blocks",
      description:
        "Returns the section blocks a page can be imported into: each block's name, what it's for, its props as JSON Schema and a short example. Blocks named app_ are the site's own, registered in its code. Map each section of the old page to the closest block, then save the page with import_page.",
      audience: "admin",
      input: noInput,
      annotations: readOnly,
      demo: "content",
      async handler() {
        return {
          blocks: [
            ...importBlockNames.map((name) => ({
              name,
              about: importBlocks[name].about,
              props: inputJsonSchema(importBlocks[name].props),
              example: importBlocks[name].example,
            })),
            {
              name: componentInstanceBlock,
              about: importInstanceSection.about,
              props: inputJsonSchema(importInstanceSection.props),
              example: importInstanceSection.example,
            },
            // The buyer's own blocks, registered in code (PRD 105, part C2).
            ...appBlocks.map((block) => ({
              name: block.name,
              about: block.description,
              props: inputJsonSchema(block.props),
              example: appBlockInitial(block),
            })),
          ],
          instructions: importInstructions,
        };
      },
    }),
    defineTool({
      name: "import_page",
      title: "Import a page",
      description:
        "Recreates a page of the buyer's old site (one you've read yourself) as a new unpublished page: its title, address, description and sections, each a block from list_blocks with its props. Every section is checked against its block; one that doesn't fit is refused with the field to fix. Links and images stay as given (an image path on the old site becomes its full address there), so images keep loading from the old site until a person replaces them. The address must be free, with no page or redirect on it: nothing already on the site is changed. Never publishes: a person reviews it in the editor, publishes it and can redirect the old address to it.",
      audience: "admin",
      input: importPageInputSchema,
      annotations: writes,
      async handler(input, { session }) {
        await checkPlacedInstances(services.components, input.sections);
        const content = pageContentInputSchema.safeParse(
          buildContent(input.sections, { nav: importNav(input) }),
        );
        if (!content.success)
          throw new AgentToolFailure(
            "INVALID_INPUT",
            content.error.issues[0]?.message ??
              "The sections don't fit on a page",
            400,
          );
        const page = await pages.create(
          session.user.id,
          { title: input.title, slug: input.slug },
          {
            description: input.description,
            content: content.data,
            byAgent: true,
            importedFrom: input.sourceUrl,
          },
        );
        const images = oldSiteImages(content.data, [services.origin]).length;
        return {
          page: {
            id: page.id,
            title: page.title,
            path: pagePath(page.slug),
            status: page.status,
            importedFrom: page.importedFrom,
          },
          editor: `/admin/pages/${encodeURIComponent(page.id)}/edit`,
          imagesOnOldSite: images,
          message: `Imported "${page.title}" at ${pagePath(page.slug)} as a draft${images ? ` with ${images} image${images === 1 ? "" : "s"} still on the old site` : ""}. It isn't published: a person reviews it in the page editor and publishes it.`,
        };
      },
    }),
  ];
}
