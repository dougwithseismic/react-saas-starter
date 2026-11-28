/*
 * A case study (PRD 37): the client and the facts about them, the result in
 * big figures, then the problem, what was done and the result as chapters,
 * and the client's own words. "Client approved" keeps it private: the server
 * refuses to publish a page holding a story without it, and the editor says
 * why at the top of the block.
 */
import { ShieldAlert } from "lucide-react";
import { EImage, EText, Reveal, useEditing } from "../kit/editable";
import { defineBlock } from "../kit/ui";
import { Chip, cx, Frame, PAD_B, Section, WRAP } from "./pages/shared";

export type CustomerStoryProps = {
  approved?: boolean;
  client?: string;
  title?: string;
  summary?: string;
  image?: { src?: string; alt?: string };
  facts?: { label?: string; value?: string }[];
  stats?: { value?: string; text?: string }[];
  chapters?: { title?: string; text?: string }[];
  quote?: { text?: string; name?: string; role?: string };
};

function CustomerStoryView({
  approved = false,
  image,
  facts = [],
  stats = [],
  chapters = [],
  quote,
}: CustomerStoryProps) {
  const editing = useEditing();
  return (
    <Section className="bg-white">
      <div
        className={cx(
          WRAP,
          "pt-24 @max-[1280px]/page:pt-[54px] @max-[810px]/page:pt-12",
          PAD_B,
        )}
      >
        {editing && !approved && (
          <div
            role="status"
            className="t-sm mb-10 flex items-start gap-3 rounded-[4px] px-5 py-4"
            style={{
              background: "#fff6dc",
              color: "var(--ink)",
              boxShadow: "inset 0 0 0 1px #f1d98b",
            }}
          >
            <ShieldAlert aria-hidden size={18} className="mt-px shrink-0" />
            <span>
              Waiting for the client's approval. This page can't be published
              until <strong>Client approved</strong> is on in this block's
              settings, so nothing goes public before they agree.
            </span>
          </div>
        )}

        <div className="grid grid-cols-[minmax(0,1fr)_320px] items-end gap-x-[109px] gap-y-10 @max-[1280px]/page:grid-cols-[minmax(0,1fr)_280px] @max-[1280px]/page:gap-x-14 @max-[810px]/page:grid-cols-1">
          <div className="flex flex-col items-start gap-5">
            <Reveal>
              <Chip path="client" tone="lime" />
            </Reveal>
            <EText
              path="title"
              as="h1"
              multiline
              className="t-h1"
              style={{ color: "var(--deep)" }}
            />
            <EText
              path="summary"
              as="p"
              multiline
              className="t-lg max-w-[720px]"
              style={{ color: "var(--muted)" }}
            />
          </div>
          {facts.length > 0 && (
            <dl className="flex flex-col">
              {facts.map((_, i) => (
                <div
                  // biome-ignore lint/suspicious/noArrayIndexKey: facts have no ids
                  key={i}
                  className="flex items-baseline justify-between gap-6 py-3"
                  style={{ borderTop: "1px solid var(--line)" }}
                >
                  <EText
                    path={`facts.${i}.label`}
                    as="dt"
                    className="t-sm"
                    style={{ color: "var(--muted)" }}
                  />
                  <EText
                    path={`facts.${i}.value`}
                    as="dd"
                    className="t-body text-right font-medium"
                  />
                </div>
              ))}
            </dl>
          )}
        </div>

        {(editing || image?.src) && (
          <EImage
            path="image"
            reveal="zoom"
            eager
            className="mt-12 h-[560px] w-full rounded-[2px] @max-[1280px]/page:mt-10 @max-[1280px]/page:h-[460px] @max-[810px]/page:mt-8 @max-[810px]/page:h-[280px]"
          />
        )}

        {stats.length > 0 && (
          <Reveal className="mt-12 @max-[810px]/page:mt-8">
            <Frame deep>
              <div className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-[2px]">
                {stats.map((_, i) => (
                  <div
                    // biome-ignore lint/suspicious/noArrayIndexKey: figures have no ids
                    key={i}
                    className="flex min-h-[200px] flex-col justify-between gap-6 rounded-[2px] p-6"
                    style={{ background: "var(--deep-2)", color: "#fff" }}
                  >
                    <EText
                      path={`stats.${i}.value`}
                      as="p"
                      effect="count"
                      className="t-stat-lg @max-[1280px]/page:text-[72px]"
                      style={{ color: "var(--lime)" }}
                    />
                    <EText
                      path={`stats.${i}.text`}
                      as="p"
                      multiline
                      className="t-body"
                      style={{ color: "#ffffffb3" }}
                    />
                  </div>
                ))}
              </div>
            </Frame>
          </Reveal>
        )}

        {chapters.length > 0 && (
          <div className="mt-[120px] flex flex-col @max-[1280px]/page:mt-20 @max-[810px]/page:mt-14">
            {chapters.map((_, i) => (
              <Reveal
                // biome-ignore lint/suspicious/noArrayIndexKey: chapters have no ids
                key={i}
                className="grid grid-cols-[320px_minmax(0,1fr)] gap-x-[109px] gap-y-3 py-10 @max-[1280px]/page:grid-cols-[280px_minmax(0,1fr)] @max-[1280px]/page:gap-x-14 @max-[810px]/page:grid-cols-1 @max-[810px]/page:py-8"
                style={{ borderTop: "1px solid var(--line)" }}
              >
                <div className="flex items-baseline gap-4">
                  <span
                    aria-hidden
                    className="t-sm tabular-nums"
                    style={{ color: "var(--muted)" }}
                  >
                    {String(i + 1).padStart(2, "0")}
                  </span>
                  <EText
                    path={`chapters.${i}.title`}
                    as="h2"
                    className="t-h4"
                  />
                </div>
                <EText
                  path={`chapters.${i}.text`}
                  as="p"
                  multiline
                  className="t-lg whitespace-pre-line"
                  style={{ color: "var(--muted)" }}
                />
              </Reveal>
            ))}
          </div>
        )}

        {(editing || quote?.text) && (
          <Reveal className="mt-16 @max-[810px]/page:mt-10">
            <figure
              className="flex flex-col gap-8 rounded-[4px] p-12 @max-[1280px]/page:p-9 @max-[810px]/page:px-[22px] @max-[810px]/page:py-7"
              style={{ background: "var(--paper)" }}
            >
              <span
                aria-hidden
                className="block h-1.5 w-12 rounded-full"
                style={{ background: "var(--lime)" }}
              />
              <blockquote>
                <EText
                  path="quote.text"
                  as="p"
                  multiline
                  className="t-h3 max-w-[960px]"
                  style={{ color: "var(--deep)" }}
                />
              </blockquote>
              <figcaption className="flex flex-col gap-1">
                <EText path="quote.name" className="t-body font-medium" />
                <EText
                  path="quote.role"
                  className="t-sm"
                  style={{ color: "var(--muted)" }}
                />
              </figcaption>
            </figure>
          </Reveal>
        )}
      </div>
    </Section>
  );
}

export const CustomerStory = defineBlock(CustomerStoryView, {
  label: "Case study",
  fields: [
    {
      type: "toggle",
      key: "approved",
      label: "Client approved",
      fallback: false,
    },
    { type: "text", key: "client", label: "Client" },
    { type: "text", key: "title", label: "Title", multiline: true },
    { type: "text", key: "summary", label: "Summary", multiline: true },
    { type: "image", key: "image", label: "Image", optional: true },
    {
      type: "list",
      key: "facts",
      label: "Facts",
      title: "label",
      fields: [
        { type: "text", key: "label", label: "Label" },
        { type: "text", key: "value", label: "Value" },
      ],
      make: () => ({ label: "Industry", value: "Software" }),
      max: 6,
    },
    {
      type: "list",
      key: "stats",
      label: "Results in figures",
      title: "value",
      fields: [
        { type: "text", key: "value", label: "Figure" },
        { type: "text", key: "text", label: "Text", multiline: true },
      ],
      make: () => ({ value: "2x", text: "What the figure measures." }),
      max: 4,
    },
    {
      type: "list",
      key: "chapters",
      label: "Chapters",
      title: "title",
      fields: [
        { type: "text", key: "title", label: "Heading" },
        { type: "text", key: "text", label: "Text", multiline: true },
      ],
      make: () => ({ title: "New chapter", text: "What happened." }),
      max: 6,
    },
    { type: "text", key: "quote.text", label: "Quote", multiline: true },
    { type: "text", key: "quote.name", label: "Quoted person" },
    { type: "text", key: "quote.role", label: "Their role" },
  ],
});
