/*
 * A newsletter post's poll on its page (PRD 120), after the part everyone
 * reads. The page's server render carries the poll's words, so it draws
 * them straight away; the browser then asks for the poll as this reader
 * sees it (their vote, the counts once they're theirs) and sends a signed-in
 * member's vote. Anyone else is pointed at signing in, or at the email.
 */
import {
  type Poll,
  type PollView,
  pollClosed,
  pollViewSchema,
} from "@repo/contracts";
import {
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useRouterState } from "@tanstack/react-router";
import { analytics } from "../../lib/analytics";
import { api, post } from "../../lib/api";
import { problem } from "../audience/api";
import { sessionOptions } from "../auth/queries";
import { PollCard } from "../polls/poll-card";
import { signInHref } from "../site/paywall/actions";

const pollApi = (postId: string) =>
  `/api/newsletter/posts/${encodeURIComponent(postId)}/poll`;

export const postPollOptions = (postId: string) =>
  queryOptions({
    queryKey: ["newsletter-site", "poll", postId],
    queryFn: ({ signal }) => api(pollApi(postId), pollViewSchema, signal),
    staleTime: 0,
  });

/** The poll as the page's render has it: its words, no counts, no vote. */
export const pollAsWritten = (poll: Poll): PollView => ({
  ...poll,
  answers: poll.answers.map((answer) => ({ ...answer, votes: null })),
  closed: pollClosed(poll),
  voters: null,
  mine: [],
  canVote: false,
  canClose: false,
  note: null,
  canSeeVoters: false,
});

export function NewsletterPostPoll({
  postId,
  poll,
  live = true,
}: {
  postId: string;
  poll: Poll;
  /** Off in the editor: the poll is drawn, not asked for. */
  live?: boolean;
}) {
  const client = useQueryClient();
  const path = useRouterState({ select: (state) => state.location.pathname });
  const shown = useQuery({ ...postPollOptions(postId), enabled: live });
  const session = useQuery({ ...sessionOptions, enabled: live });
  const vote = useMutation({
    mutationFn: (choices: string[]) =>
      post(pollApi(postId), pollViewSchema, { choices }, "PUT"),
    onSuccess: (next) => {
      client.setQueryData(postPollOptions(postId).queryKey, next);
      analytics.track("newsletter_poll_voted", {
        post: postId,
        poll: poll.question.slice(0, 120),
      });
    },
  });
  const view = shown.data ?? pollAsWritten(poll);
  const signedOut = session.isSuccess && !session.data;
  return (
    <PollCard
      poll={view}
      onVote={live ? (choices) => vote.mutateAsync(choices) : undefined}
      pending={vote.isPending}
      problem={vote.error ? problem(vote.error) : null}
    >
      {live && signedOut && !view.closed && (
        <p className="pl-note">
          <a className="pl-link" href={signInHref(path)}>
            Sign in to vote
          </a>
        </p>
      )}
    </PollCard>
  );
}
