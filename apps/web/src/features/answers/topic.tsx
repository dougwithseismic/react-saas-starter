import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { getRouteApi } from "@tanstack/react-router";
import { useCallback } from "react";
import { LibraryView } from "./library-view";
import { libraryOptions, topicOptions } from "./queries";
import { AnswersFrame } from "./site-frame";
import { HeroCrumbs, libraryCrumb } from "./ui";

const route = getRouteApi("/topics/$slug");

export default function TopicPage() {
  const { slug } = route.useParams();
  const { q } = route.useSearch();
  const navigate = route.useNavigate();
  const { data } = useSuspenseQuery(topicOptions(slug));
  const results = useQuery({
    ...libraryOptions({ q, topic: slug }),
    enabled: Boolean(q),
  });
  const onSearch = useCallback(
    (next: string | undefined) =>
      void navigate({ search: { q: next }, replace: true }),
    [navigate],
  );
  const { topic } = data;
  return (
    <AnswersFrame>
      <LibraryView
        kicker="Topic"
        title={topic.name}
        lead={
          topic.description ||
          `Answers about ${topic.name.toLowerCase()}, newest first.`
        }
        leadFormat={topic.description ? topic.descriptionFormat : undefined}
        crumbs={<HeroCrumbs trail={[libraryCrumb]} current="Topic" />}
        q={q}
        onSearch={onSearch}
        answers={q ? (results.data?.answers ?? data.answers) : data.answers}
        topics={data.topics}
        total={data.total}
        count={topic.count}
        current={topic.slug}
        searching={
          Boolean(q) && (results.isFetching || results.isPlaceholderData)
        }
      />
    </AnswersFrame>
  );
}
