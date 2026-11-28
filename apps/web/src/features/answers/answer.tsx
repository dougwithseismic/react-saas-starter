import { useSuspenseQuery } from "@tanstack/react-query";
import { getRouteApi } from "@tanstack/react-router";
import { AnswerView } from "./answer-view";
import { answerOptions } from "./queries";
import { AnswersFrame } from "./site-frame";

const route = getRouteApi("/answers/$slug");

export default function AnswerPage() {
  const { slug } = route.useParams();
  const { data } = useSuspenseQuery(answerOptions(slug));
  return (
    <AnswersFrame>
      <AnswerView page={data} />
    </AnswersFrame>
  );
}
