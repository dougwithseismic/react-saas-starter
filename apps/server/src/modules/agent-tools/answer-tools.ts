import {
  answerDraftInputSchema,
  answerDraftInstructions,
  answerPath,
  answerTextInputSchema,
  answerTranslationInstructions,
  answerTranslationSaveSchema,
  contentLimits,
  siteLanguage,
  splitLanguage,
} from "@repo/contracts";
import { z } from "zod";
import type { Answers } from "../answers/service.js";
import type { Pages } from "../pages/service.js";
import { type AgentTool, AgentToolFailure, defineTool } from "./registry.js";

const readOnly = { readOnlyHint: true, destructiveHint: false } as const;
const writes = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
} as const;
const id = (what: string) =>
  z.string().min(1).max(200).describe(`The ${what}'s id`);
const language = (code: string) => ({
  code,
  name: siteLanguage(code)?.name ?? code,
});

/** Answers library research, drafting, and translation tools (PRD 59, 60). */
export function answerTools(services: {
  answers: Answers;
  pages: Pages;
  checkLinks: (
    texts: string[],
    sources: { url: string }[],
  ) => Promise<ReadonlySet<string>>;
}): AgentTool[] {
  const { answers, pages, checkLinks } = services;
  return [
    defineTool({
      name: "list_answers",
      title: "List answers",
      description: `Lists the answers library: each answer's id, question, address, status, topics, length, when it last changed, whether it's stale (published and not edited for ${contentLimits.staleAfterDays} days, or its new visitors halved) and whether an agent drafted it; every topic with its counts; and the gaps (topics without a published answer, thin answers). Read one with get_answer; write with draft_answer.`,
      audience: "admin",
      input: z
        .object({
          filter: z
            .enum(["all", "drafts", "published", "agent", "stale"])
            .default("all")
            .describe(
              "agent: drafted by an agent and not yet edited by a person; stale: needs a refresh",
            ),
          q: z.string().trim().max(200).optional().describe("Words to find"),
        })
        .strict(),
      annotations: readOnly,
      demo: "content",
      async handler(input) {
        const [list, topics] = await Promise.all([
          answers.list({
            q: input.q,
            status:
              input.filter === "drafts"
                ? "draft"
                : input.filter === "published"
                  ? "published"
                  : undefined,
            show:
              input.filter === "agent" || input.filter === "stale"
                ? input.filter
                : undefined,
          }),
          answers.topics(),
        ]);
        const thin = list.answers.filter(
          (answer) => answer.status === "published" && answer.words < 300,
        );
        return {
          counts: list.counts,
          staleAfterDays: contentLimits.staleAfterDays,
          answers: list.answers.map((answer) => ({
            id: answer.id,
            question: answer.question,
            path: answerPath(answer.slug),
            status: answer.status,
            topics: answer.topics.map((topic) => topic.name),
            words: answer.words,
            updatedAt: answer.updatedAt,
            publishedAt: answer.publishedAt,
            staleDays: answer.staleDays,
            falling: answer.falling,
            draftedByAgent: answer.draftedByAgent,
            revisionWaiting: answer.revisionWaiting,
          })),
          topics: topics.map((topic) => ({
            slug: topic.slug,
            name: topic.name,
            published: topic.published,
            drafts: topic.answers - topic.published,
          })),
          gaps: {
            topicsWithoutPublishedAnswers: topics
              .filter((topic) => topic.published === 0)
              .map((topic) => topic.name),
            thinAnswers: thin.map(({ id, question, words }) => ({
              id,
              question,
              words,
            })),
          },
          instructions: answerDraftInstructions,
        };
      },
    }),
    defineTool({
      name: "get_answer",
      title: "Get an answer",
      description:
        "Returns one answer, draft or published, by id (from list_answers) or address: question, short answer, Markdown body, topics, author, sources, status, staleness, any agent revision waiting, and updatedAt to send back with draft_answer.",
      audience: "admin",
      input: z
        .object({
          answerId: id("answer").optional(),
          path: z
            .string()
            .max(200)
            .optional()
            .describe('The answer\'s address, e.g. "/answers/how-much"'),
        })
        .strict(),
      annotations: readOnly,
      demo: "content",
      async handler(input) {
        let answerId = input.answerId;
        if (!answerId && input.path) {
          const slug = input.path
            .replace(/^\/?answers\//, "")
            .replace(/\/$/, "");
          answerId = (await answers.list({})).answers.find(
            (answer) => answer.slug === slug,
          )?.id;
        }
        if (!answerId)
          throw new AgentToolFailure(
            "NOT_FOUND",
            input.answerId || input.path
              ? "There's no answer there"
              : "Send an answerId or a path",
            input.answerId || input.path ? 404 : 400,
          );
        const [answer, topics, authors] = await Promise.all([
          answers.get(answerId),
          answers.topics(),
          answers.authors(),
        ]);
        const topicName = (topicId: string) =>
          topics.find((topic) => topic.id === topicId)?.name ?? topicId;
        return {
          answer: {
            id: answer.id,
            path: answerPath(answer.slug),
            question: answer.question,
            shortAnswer: answer.shortAnswer,
            body: answer.body,
            status: answer.status,
            topics: answer.topicIds.map(topicName),
            author:
              authors.find((author) => author.id === answer.authorId)?.name ??
              null,
            sources: answer.sources,
            nextStep: answer.nextStep,
            publishedAt: answer.publishedAt,
            staleDays: answer.staleDays,
            draftedByAgent: answer.agentDraftedAt !== null,
            revision: answer.revision && {
              question: answer.revision.question,
              shortAnswer: answer.revision.shortAnswer,
              body: answer.revision.body,
              topics: answer.revision.topicIds.map(topicName),
              sources: answer.revision.sources,
              note: answer.revision.note,
              draftedAt: answer.revision.draftedAt,
            },
          },
          // Sent back with draft_answer.
          updatedAt: answer.updatedAt,
          instructions: answerDraftInstructions,
        };
      },
    }),
    defineTool({
      name: "draft_answer",
      title: "Draft an answer",
      description:
        "Writes an answer's draft: a new draft answer, or, with the answerId and updatedAt get_answer returned, a redraft. A published answer stays live as it is: the redraft waits beside it as a revision for a person to publish or discard. Never publishes. Links must point to published pages on this site (list_site_pages, list_answers) or to a URL in sources; others are refused. Refused with CONFLICT when the answer changed since get_answer (a person editing wins); read it again and redraft.",
      audience: "admin",
      input: answerDraftInputSchema,
      annotations: writes,
      async handler(input, { session }) {
        await checkLinks([input.shortAnswer, input.body], input.sources);
        const { outcome, answer } = await answers.draft(session.user.id, input);
        const editor = `/admin/answers/${encodeURIComponent(answer.id)}/edit`;
        return {
          answer: {
            id: answer.id,
            path: answerPath(answer.slug),
            status: answer.status,
            updatedAt: answer.updatedAt,
          },
          editor,
          message:
            outcome === "created"
              ? `Drafted "${answer.question}" as a new answer. Nothing is published until a person publishes it in Admin → Answers.`
              : outcome === "redrafted"
                ? `Redrafted "${answer.question}". It's still a draft until a person publishes it.`
                : `Saved a revision of "${answer.question}" beside the live answer, which hasn't changed. A person publishes or discards it in the editor.`,
        };
      },
    }),
    // Agents translate answers (PRD 60), the way they translate pages:
    // read the words, save the translation's draft; a person publishes it.
    defineTool({
      name: "get_answer_text",
      title: "Get answer text",
      description:
        "Returns an answer's words for translating into one of the site's other languages: its question, short answer and Markdown body (key, label, text), with the existing translation's text where there is one, which fields the original changed since they were translated (outdated), the translation's status and baseUpdatedAt to send back with save_answer_translation. Find answers with list_answers.",
      audience: "admin",
      input: answerTextInputSchema,
      annotations: readOnly,
      demo: "content",
      async handler(input) {
        let answerId = input.answerId;
        if (!answerId && input.path) {
          const site = await pages.languages();
          const slug = splitLanguage(input.path, site.languages)
            .path.replace(/^\/?answers\//, "")
            .replace(/\/$/, "");
          answerId = (await answers.list({})).answers.find(
            (answer) => answer.slug === slug,
          )?.id;
        }
        if (!answerId)
          throw new AgentToolFailure(
            "NOT_FOUND",
            "There's no answer there",
            404,
          );
        const [text, site] = await Promise.all([
          answers.translations.text(answerId, input.language),
          pages.languages(),
        ]);
        return {
          answer: {
            id: text.answer.id,
            path: answerPath(text.answer.slug),
            status: text.answer.status,
          },
          language: language(input.language),
          defaultLanguage: language(site.defaultLanguage),
          siteLanguages: site.languages.map(language),
          translation: text.translation && {
            status: text.translation.status,
            hasUnpublishedChanges: text.translation.hasUnpublishedChanges,
            outdated: text.translation.outdated,
            path: text.translation.path,
            updatedAt: text.translation.updatedAt,
          },
          baseUpdatedAt: text.baseUpdatedAt,
          instructions: answerTranslationInstructions,
          fields: text.fields,
        };
      },
    }),
    defineTool({
      name: "save_answer_translation",
      title: "Save an answer translation",
      description:
        "Saves translated text into an answer's draft in one of the site's other languages, by the keys get_answer_text returned (question, shortAnswer, body), starting the translation if there's none. Only words change: a field whose Markdown links, images or web addresses differ from the original's is refused. Never publishes: a person reviews and publishes it in Admin → Answers. Refused with CONFLICT when the draft changed since get_answer_text (a person editing wins); read it again and retry.",
      audience: "admin",
      input: answerTranslationSaveSchema,
      annotations: writes,
      async handler(input, { session }) {
        const translation = await answers.translations.saveText(
          session.user.id,
          input.answerId,
          input.language,
          input.fields,
          input.baseUpdatedAt,
        );
        return {
          translation,
          editor: `/admin/answers/${encodeURIComponent(input.answerId)}/translations/${input.language}`,
          message: `Saved ${input.fields.length} field${input.fields.length === 1 ? "" : "s"} to the ${language(input.language).name} draft. Nothing is published until a person publishes it in Admin → Answers.`,
        };
      },
    }),
  ];
}
