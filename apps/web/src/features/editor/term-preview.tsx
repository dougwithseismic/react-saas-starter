/*
 * Previewing the Glossary term page (PRD 159, part A): which term the page
 * editor draws `glossary/term` with, in a bar over the canvas. Published
 * terms (and drafts for admins) are listed, with a made-up sample to design
 * with. Nothing is saved: the choice is the address's `?term=`.
 */
import {
  type GlossaryPagePreview,
  glossaryPageSlugs,
  glossaryTermPath,
  type Page,
  type SiteTerm,
  termFieldValue,
} from "@repo/contracts";
import { Tooltip } from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { BookOpen, Pencil, RotateCw } from "lucide-react";
import { sampleTerm } from "../glossary/blocks/sample";
import { glossaryPagePreviewOptions } from "../glossary/queries";
import { linkClass, PreviewingBar, sampleChoice } from "./previewing-bar";
import { patchEditorSearch } from "./search";

function usePreview(on: boolean) {
  const chosen = useSearch({
    strict: false,
    select: (search: { term?: string }) => search.term,
  });
  const made = chosen === sampleChoice;
  const preview = useQuery({
    ...glossaryPagePreviewOptions(made ? undefined : chosen),
    enabled: on,
  });
  const shown = (!made && preview.data?.shown) || null;
  return { preview, shown };
}

/**
 * What the editor's canvas gets as the Glossary term page's term: the
 * chosen one, else the made-up sample; nothing on any other page.
 */
export function useTermPreview(page: Page): SiteTerm | undefined {
  const on = page.slug === glossaryPageSlugs.term;
  const { shown } = usePreview(on);
  return on ? (shown ?? sampleTerm) : undefined;
}

type Item = GlossaryPagePreview["items"][number];

/**
 * The bar over the Glossary term page's canvas: which term fills its
 * fields in, to change it, and links to its live page and to edit it.
 */
export function TermPreviewBar() {
  const navigate = useNavigate();
  const { preview, shown } = usePreview(true);
  const items = preview.data?.items ?? [];
  const item = shown ?? sampleTerm;
  const failed = preview.isError && !shown;
  const listed = shown
    ? items.find((entry) => entry.slug === shown.term.slug)
    : undefined;
  const aliases = termFieldValue(item, "aliases");
  const facts = [aliases, termFieldValue(item, "updatedAt")]
    .filter(Boolean)
    .join(" · ");
  const choice = (entry: Item) => ({
    value: entry.slug,
    title: entry.name,
    detail: entry.status === "draft" ? "Draft" : "",
  });
  return (
    <PreviewingBar
      source="term"
      value={shown ? item.term.slug : sampleChoice}
      label={shown ? item.term.name : "Sample term"}
      detail={
        shown
          ? `${facts}${shown.preview ? " · Draft" : ""}`
          : failed
            ? "Couldn't load your glossary terms"
            : `${facts} · made up, to design with`
      }
      icon={<BookOpen aria-hidden className="size-4" />}
      tooltip="The glossary term this page is filled in with: blue words on the canvas come from it. Nothing is saved."
      noun="glossary terms"
      groups={[
        {
          choices: [
            {
              value: sampleChoice,
              title: "Sample term",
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
          ? "Couldn't load your glossary terms. Try again from the bar."
          : preview.isSuccess && items.length === 0
            ? "No glossary terms yet: add one in Admin → Glossary."
            : undefined
      }
      onChoose={(next) => patchEditorSearch(navigate, { term: next })}
      open={
        shown && !shown.preview
          ? {
              href: glossaryTermPath(shown.term.slug),
              label: "Open this term's page",
            }
          : undefined
      }
      edit={
        failed ? (
          <Tooltip
            content="Try loading your glossary terms again"
            side="bottom"
          >
            <button
              type="button"
              aria-label="Try loading your glossary terms again"
              className={linkClass}
              onClick={() => preview.refetch()}
            >
              <RotateCw aria-hidden className="size-3.5" />
            </button>
          </Tooltip>
        ) : listed ? (
          <Tooltip content="Edit this term" side="bottom">
            <Link
              to="/admin/glossary/$termId/edit"
              params={{ termId: listed.id }}
              target="_blank"
              aria-label="Edit this term"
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
