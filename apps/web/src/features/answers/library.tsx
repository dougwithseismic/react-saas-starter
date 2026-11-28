import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { getRouteApi } from "@tanstack/react-router";
import { useCallback } from "react";
import { libraryCopy } from "./library-copy";
import { LibraryView } from "./library-view";
import { libraryOptions } from "./queries";
import { AnswersFrame } from "./site-frame";

const route = getRouteApi("/answers");

export default function LibraryPage() {
  const { q } = route.useSearch();
  const navigate = route.useNavigate();
  // Everything, for the topic counts and the totals; the loader fetched it.
  const all = useSuspenseQuery(libraryOptions({})).data;
  const results = useQuery({ ...libraryOptions({ q }), enabled: Boolean(q) });
  const onSearch = useCallback(
    (next: string | undefined) =>
      void navigate({ search: { q: next }, replace: true }),
    [navigate],
  );
  const answers = q ? (results.data?.answers ?? all.answers) : all.answers;
  return (
    <AnswersFrame>
      <LibraryView
        {...libraryCopy}
        q={q}
        onSearch={onSearch}
        answers={answers}
        topics={all.topics}
        total={all.total}
        count={all.total}
        searching={
          Boolean(q) && (results.isFetching || results.isPlaceholderData)
        }
      />
    </AnswersFrame>
  );
}
