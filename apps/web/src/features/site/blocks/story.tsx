/*
 * A case study (PRD 37), as the reference's blog post: the dark hero with the
 * client, the title and the facts about them, then the image, the result in
 * big figures on pricing-card fills, the problem, what was done and the
 * result as chapters, and the client's own words. "Client approved" keeps
 * it private: the server refuses to publish a page holding a story without
 * it, and the editor says why at the top of the block.
 */
import { ShieldAlert } from "lucide-react";
import { EImage, EText, Reveal, useEditing } from "../kit/editable";
import { defineBlock } from "../kit/ui";
import { HeroBadge, Section } from "./pages/shared";
import "./marketing.css";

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

/** The pricing cards' fills for the figures: mint, near-black, rose. */
const statFills = [
  "var(--mint)",
  "var(--neutral)",
  "var(--rose)",
  "var(--sky)",
];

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
      <div className="pages-hero">
        <div className="site-wrap">
          {editing && !approved && (
            <div
              role="status"
              className="t-sm mx-auto mb-10 flex max-w-[760px] items-start gap-3 rounded-[8px] px-5 py-4 text-left"
              style={{ background: "var(--lemon)", color: "var(--neutral)" }}
            >
              <ShieldAlert aria-hidden size={18} className="mt-px shrink-0" />
              <span>
                Waiting for the client's approval. This page can't be published
                until <strong>Client approved</strong> is on in this block's
                settings, so nothing goes public before they agree.
              </span>
            </div>
          )}
          <div className="mk-hero-wrap site-appear site-appear-grow">
            <EText path="client" as="p" className="mk-crumbs" />
            <div className="mk-hero-title">
              <EText path="title" as="h1" multiline className="t-hero" />
              <HeroBadge />
            </div>
            <EText
              path="summary"
              as="p"
              multiline
              className="t-lg mk-hero-text"
            />
            {facts.length > 0 && (
              <div className="mk-hero-facts w-full">
                <div className="mk-rule" data-plain="" />
                <dl className="mk-facts">
                  {facts.map((_, i) => (
                    <Reveal
                      // biome-ignore lint/suspicious/noArrayIndexKey: facts have no ids
                      key={i}
                      delay={0.1 * i}
                      className="mk-fact"
                    >
                      <EText
                        path={`facts.${i}.label`}
                        as="dt"
                        className="t-h5"
                      />
                      <EText
                        path={`facts.${i}.value`}
                        as="dd"
                        className="t-body"
                      />
                    </Reveal>
                  ))}
                </dl>
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="mk-section">
        <div className="site-wrap">
          <div className="mk-post">
            {(editing || image?.src) && (
              <EImage path="image" reveal="zoom" className="mk-post-image" />
            )}

            {stats.length > 0 && (
              <div className="mk-stats">
                {stats.map((_, i) => {
                  const fill = statFills[i % statFills.length];
                  const dark = fill === "var(--neutral)";
                  return (
                    <Reveal
                      // biome-ignore lint/suspicious/noArrayIndexKey: figures have no ids
                      key={i}
                      delay={0.1 * i}
                      className="mk-stat"
                      style={{
                        background: fill,
                        color: dark ? "var(--off-white)" : "var(--neutral)",
                      }}
                    >
                      <EText
                        path={`stats.${i}.value`}
                        as="p"
                        effect="count"
                        className="t-stat-lg"
                      />
                      <EText
                        path={`stats.${i}.text`}
                        as="p"
                        multiline
                        className="t-body"
                        style={{
                          color: dark
                            ? "var(--light-text)"
                            : "var(--dark-text)",
                        }}
                      />
                    </Reveal>
                  );
                })}
              </div>
            )}

            {chapters.length > 0 && (
              <div className="mk-chapters">
                {chapters.map((_, i) => (
                  <Reveal
                    // biome-ignore lint/suspicious/noArrayIndexKey: chapters have no ids
                    key={i}
                  >
                    <EText
                      path={`chapters.${i}.title`}
                      as="h2"
                      className="t-h4"
                    />
                    <EText
                      path={`chapters.${i}.text`}
                      as="p"
                      multiline
                      className="t-body whitespace-pre-line"
                    />
                  </Reveal>
                ))}
              </div>
            )}

            {(editing || quote?.text) && (
              <Reveal className="mt-10">
                <figure className="mk-quote">
                  <blockquote>
                    <EText
                      path="quote.text"
                      as="p"
                      multiline
                      className="t-h4"
                    />
                  </blockquote>
                  <figcaption className="flex flex-col gap-1">
                    <EText path="quote.name" className="t-h6" />
                    <EText
                      path="quote.role"
                      className="t-body"
                      style={{ color: "var(--disable)" }}
                    />
                  </figcaption>
                </figure>
              </Reveal>
            )}
          </div>
        </div>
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
