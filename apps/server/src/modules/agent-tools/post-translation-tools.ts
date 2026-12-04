/*
 * Translating newsletter posts for agents (PRD 100, part C2):
 * get_post_text reads a post's words beside their translation in one of
 * the site's other languages, and save_post_translation writes the
 * translation's draft, which a person reviews and publishes in the post's
 * Translations tab. Neither sends anything: emails go out in the default
 * language. A translation keeps the post's links and images exactly, as
 * every agent translation does (PRD 60): only the words change.
 */
import {
  postTextInputSchema,
  postTranslationInstructions,
  postTranslationToolSchema,
} from "@repo/contracts";
import type { PostTranslations } from "../newsletter/translations.js";
import { linkChanges } from "./links.js";
import { type AgentTool, AgentToolFailure, defineTool } from "./registry.js";

const readOnly = { readOnlyHint: true, destructiveHint: false } as const;
const drafts = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
} as const;

export function postTranslationTools({
  translations,
}: {
  translations?: Pick<PostTranslations, "get" | "save">;
}): AgentTool[] {
  const available = () => {
    if (!translations)
      throw new AgentToolFailure(
        "TOOL_ERROR",
        "Post translations aren't available here",
        503,
      );
    return translations;
  };
  const editor = (postId: string, language: string) =>
    `/admin/newsletter/${encodeURIComponent(postId)}?panel=translations&language=${language}`;
  return [
    defineTool({
      name: "get_post_text",
      title: "Get a newsletter post's text",
      description:
        "Returns a newsletter post's words for translating into one of the site's other languages, field by field (key, label, the original, the translation so far and its length limit): the title, subtitle, body, the part below the paywall break, and the search title and description. Also the translation's status, which fields changed since they were translated (`outdated`), and baseUpdatedAt to send back with save_post_translation. Emails go out in the site's default language; a translation is for the web.",
      audience: "admin",
      input: postTextInputSchema.strict(),
      annotations: readOnly,
      demo: "content",
      async handler(input) {
        const text = await available().get(input.postId, input.language);
        return {
          ...text,
          instructions: postTranslationInstructions,
          editor: editor(input.postId, input.language),
        };
      },
    }),
    defineTool({
      name: "save_post_translation",
      title: "Save a newsletter post's translation",
      description:
        "Saves translated text into a newsletter post's translation draft in one of the site's other languages, by the keys get_post_text returned, starting the translation if there's none. Keys you don't send keep their text. Keep every Markdown link, image and web address exactly as in the original: only the words change. Never publishes: a person reviews it in Admin → Newsletter → the post → Translations and publishes it, and the post then shows at /<language>/newsletter/<slug>. Refused with CONFLICT when the draft changed since get_post_text; read it again and retry.",
      audience: "admin",
      input: postTranslationToolSchema.strict(),
      annotations: drafts,
      async handler(input, { session }) {
        const service = available();
        const current = await service.get(input.postId, input.language);
        const original = new Map(
          current.fields.map((field) => [field.key, field.original]),
        );
        const moved = input.fields.flatMap((field) => {
          const { added, dropped } = linkChanges(
            original.get(field.key) ?? "",
            field.text,
          );
          return [...added, ...dropped];
        });
        if (moved.length)
          throw new AgentToolFailure(
            "INVALID_INPUT",
            `The translation changes, adds or drops these link or image addresses: ${[...new Set(moved)].slice(0, 5).join(", ")}. Keep every Markdown link and web address exactly as in the original; translate only the words.`,
            400,
          );
        const saved = await service.save(
          input.postId,
          input.language,
          {
            fields: Object.fromEntries(
              input.fields.map((field) => [field.key, field.text]),
            ),
            baseUpdatedAt: input.baseUpdatedAt,
          },
          { actorId: session.user.id, agent: true },
        );
        return {
          translation: {
            language: saved.language,
            status: saved.status,
            translated: saved.translated,
            total: saved.total,
            outdated: saved.outdated,
            updatedAt: saved.updatedAt,
          },
          editor: editor(input.postId, input.language),
          message: `Saved ${input.fields.length} field${input.fields.length === 1 ? "" : "s"} to the draft. Nothing is published until a person publishes it in the post's Translations tab.`,
        };
      },
    }),
  ];
}
