/*
 * The newsletter's recommendations as a section any page can hold (PRD
 * 100, part C2): other newsletters the creator vouches for, kept in
 * Admin → Newsletter → Grow. Visitors see nothing until there's one; the
 * editor shows made-up samples until then, marked so.
 */
import { useQuery } from "@tanstack/react-query";
import { cx, PAD_Y, Section, WRAP } from "../../site/blocks/pages/shared";
import { EText, useEditing } from "../../site/kit/editable";
import { defineBlock } from "../../site/kit/ui";
import { recommendationsOptions } from "./data";
import { RecommendationCard } from "./recommended";
import { sampleRecommendations } from "./sample";
import { NewsletterNote } from "./shared";

export type NewsletterRecommendationsProps = {
  heading?: string;
  text?: string;
};

function NewsletterRecommendationsView(_: NewsletterRecommendationsProps) {
  const editing = useEditing();
  const query = useQuery(recommendationsOptions);
  const real = query.data?.recommendations ?? [];
  const sample = editing && !real.length;
  if (!editing && !real.length) return null;
  const shown = sample ? sampleRecommendations : real;
  return (
    <Section className="bg-white">
      <div className={cx(WRAP, PAD_Y, "nl-recs-block")}>
        {sample && (
          <NewsletterNote
            action={{ label: "Open Grow", href: "/admin/newsletter/grow" }}
          >
            Sample newsletters. Visitors see this section once you recommend one
            in Admin → Newsletter → Grow.
          </NewsletterNote>
        )}
        <div className="nl-archive-head">
          <EText
            path="heading"
            as="h2"
            multiline
            placeholder="Heading"
            className="t-h3"
          />
          <EText
            path="text"
            as="p"
            multiline
            placeholder="A line on why you read them"
            className="t-body nl-archive-intro"
          />
        </div>
        <ul className="nl-recs">
          {shown.map((recommendation) => (
            <RecommendationCard
              key={recommendation.id}
              recommendation={recommendation}
              still={editing}
              sample={sample}
            />
          ))}
        </ul>
      </div>
    </Section>
  );
}

export const NewsletterRecommendations = defineBlock(
  NewsletterRecommendationsView,
  {
    label: "Newsletter recommendations",
    fields: [
      { type: "text", key: "heading", label: "Heading", multiline: true },
      { type: "text", key: "text", label: "Text", multiline: true },
    ],
  },
);
