import { useSuspenseQuery } from "@tanstack/react-query";
import { useParams } from "@tanstack/react-router";
import { AnswersFrame } from "../answers/site-frame";
import { GlossaryTerms } from "./links";
import { glossaryTermOptions } from "./queries";
import { TermView } from "./term-view";

/**
 * A term at /glossary/$slug (PRD 96), or its translation at
 * /$lang/glossary/$slug (part B).
 */
export default function GlossaryTermPage() {
  const params = useParams({ strict: false });
  const language = params.lang ?? null;
  const { data } = useSuspenseQuery(
    glossaryTermOptions(params.slug ?? "", language),
  );
  return (
    <AnswersFrame language={language} alternates={data.alternates}>
      {/* The other terms its explanation mentions (PRD 96). */}
      <GlossaryTerms terms={data.terms}>
        <TermView page={data} />
      </GlossaryTerms>
    </AnswersFrame>
  );
}
