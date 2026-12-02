import { answerPath } from "@repo/contracts";
import { useSuspenseQuery } from "@tanstack/react-query";
import { useParams } from "@tanstack/react-router";
import { GlossaryTerms } from "../glossary/links";
import { AnswerView } from "./answer-view";
import { answerOptions } from "./queries";
import { AnswersFrame } from "./site-frame";

/** An answer at /answers/$slug, or its translation at /$lang/answers/$slug. */
export default function AnswerPage() {
  const params = useParams({ strict: false });
  const slug = params.slug ?? "";
  const language = params.lang ?? null;
  const { data } = useSuspenseQuery(answerOptions(slug, language));
  return (
    <AnswersFrame
      language={language}
      alternates={data.alternates}
      inPlace={answerPath(slug)}
    >
      {/* The terms it mentions, none with a translation (PRD 96). */}
      <GlossaryTerms terms={data.terms}>
        <AnswerView page={data} language={language} />
      </GlossaryTerms>
    </AnswersFrame>
  );
}
