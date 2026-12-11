/*
 * Previewing the Answer page (PRD 159, part A): which answer the page
 * editor draws `answers/answer` with, in a bar over the canvas. Published
 * answers (and drafts for admins) are listed, with a made-up sample to
 * design with. Nothing is saved: the choice is the address's `?answer=`.
 */
import {
  type AnswerPagePreview,
  answerFieldValue,
  answerPageSlugs,
  answerPath,
  type Page,
  type SiteAnswer,
} from "@repo/contracts";
import { Tooltip } from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { HelpCircle, Pencil, RotateCw } from "lucide-react";
import { sampleAnswer } from "../answers/blocks/sample";
import { answerPagePreviewOptions } from "../answers/queries";
import { linkClass, PreviewingBar, sampleChoice } from "./previewing-bar";
import { patchEditorSearch } from "./search";

function usePreview(on: boolean) {
  const chosen = useSearch({
    strict: false,
    select: (search: { answer?: string }) => search.answer,
  });
  const made = chosen === sampleChoice;
  const preview = useQuery({
    ...answerPagePreviewOptions(made ? undefined : chosen),
    enabled: on,
  });
  const shown = (!made && preview.data?.shown) || null;
  return { preview, shown };
}

/**
 * What the editor's canvas gets as the Answer page's answer: the chosen
 * one, else the made-up sample; nothing on any other page.
 */
export function useAnswerPreview(page: Page): SiteAnswer | undefined {
  const on = page.slug === answerPageSlugs.answer;
  const { shown } = usePreview(on);
  return on ? (shown ?? sampleAnswer) : undefined;
}

type Item = AnswerPagePreview["items"][number];

/**
 * The bar over the Answer page's canvas: which answer fills its fields in,
 * to change it, and links to its live page and to edit it.
 */
export function AnswerPreviewBar() {
  const navigate = useNavigate();
  const { preview, shown } = usePreview(true);
  const items = preview.data?.items ?? [];
  const item = shown ?? sampleAnswer;
  const failed = preview.isError && !shown;
  const listed = shown
    ? items.find((entry) => entry.slug === shown.answer.slug)
    : undefined;
  const facts = [
    answerFieldValue(item, "readingTime"),
    answerFieldValue(item, "updatedAt"),
  ]
    .filter(Boolean)
    .join(" · ");
  const choice = (entry: Item) => ({
    value: entry.slug,
    title: entry.question,
    detail: entry.status === "draft" ? "Draft" : "",
  });
  return (
    <PreviewingBar
      source="answer"
      value={shown ? item.answer.slug : sampleChoice}
      label={shown ? item.answer.question : "Sample answer"}
      detail={
        shown
          ? `${facts}${shown.preview ? " · Draft" : ""}`
          : failed
            ? "Couldn't load your answers"
            : `${facts} · made up, to design with`
      }
      icon={<HelpCircle aria-hidden className="size-4" />}
      tooltip="The answer this page is filled in with: blue words on the canvas come from it. Nothing is saved."
      noun="answers"
      groups={[
        {
          choices: [
            {
              value: sampleChoice,
              title: "Sample answer",
              detail: "Made up, to design with",
            },
          ],
        },
        {
          heading: "Published",
          choices: items
            .filter((entry) => entry.status === "published")
            .map(choice),
        },
        {
          heading: "Drafts",
          choices: items
            .filter((entry) => entry.status !== "published")
            .map(choice),
        },
      ]}
      footer={
        failed
          ? "Couldn't load your answers. Try again from the bar."
          : preview.isSuccess && items.length === 0
            ? "No answers yet: add one in Admin → Answers."
            : undefined
      }
      onChoose={(next) => patchEditorSearch(navigate, { answer: next })}
      open={
        shown && !shown.preview
          ? {
              href: answerPath(shown.answer.slug),
              label: "Open this answer's page",
            }
          : undefined
      }
      edit={
        failed ? (
          <Tooltip content="Try loading your answers again" side="bottom">
            <button
              type="button"
              aria-label="Try loading your answers again"
              className={linkClass}
              onClick={() => preview.refetch()}
            >
              <RotateCw aria-hidden className="size-3.5" />
            </button>
          </Tooltip>
        ) : listed ? (
          <Tooltip content="Edit this answer" side="bottom">
            <Link
              to="/admin/answers/$answerId/edit"
              params={{ answerId: listed.id }}
              target="_blank"
              aria-label="Edit this answer"
              className={linkClass}
            >
              <Pencil aria-hidden className="size-3.5" />
            </Link>
          </Tooltip>
        ) : undefined
      }
    />
  );
}
