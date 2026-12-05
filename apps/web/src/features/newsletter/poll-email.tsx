/*
 * Where a newsletter poll's answer links land (PRD 120), at
 * /email/poll?token=…: the link's token names the issue it went in and the
 * answer clicked, so the page sends it once on arrival and the server
 * counts the vote, then shows the poll as the subscriber now sees it, with
 * the way to change their answer until it closes and to the post. No
 * sign-in: the signed token is the proof. A test send's links open
 * /email/poll?test=1, which counts nothing.
 */
import "../site/kit/site.css";
import "../audience/audience.css";
import { type PollEmailVote, pollEmailVoteSchema } from "@repo/contracts";
import { useMutation } from "@tanstack/react-query";
import { useRouterState } from "@tanstack/react-router";
import { ArrowRight, BarChart3, Check } from "lucide-react";
import { post } from "../../lib/api";
import { problem } from "../audience/api";
import {
  Broken,
  Mark,
  Shell,
  Text,
  Title,
  usePostOnce,
  Working,
} from "../audience/landing-kit";
import { PollCard } from "../polls/poll-card";

const voteApi = "/api/newsletter/poll-votes";

const sendVote = (token: string, choices?: string[]) =>
  post(voteApi, pollEmailVoteSchema, choices ? { token, choices } : { token });

function headingOf({ counted, poll }: PollEmailVote) {
  if (counted) return "Thanks, your vote is in";
  if (poll.closed) return "This poll has closed";
  return poll.mine.length ? "Your vote" : "Choose your answer";
}

function Voted({ token, first }: { token: string; first: PollEmailVote }) {
  const change = useMutation({
    mutationFn: (choices: string[]) => sendVote(token, choices),
  });
  const shown = change.data ?? first;
  return (
    <>
      <Mark
        icon={
          shown.counted ? (
            <Check size={18} strokeWidth={2.5} />
          ) : (
            <BarChart3 size={18} />
          )
        }
        fill={shown.counted ? "var(--leaf)" : "var(--sky)"}
      />
      <Title>{headingOf(shown)}</Title>
      <Text>
        From “{shown.post.title}”.
        {!shown.poll.closed &&
          " You can change your answer here until the poll closes."}
      </Text>
      <div className="w-full">
        <PollCard
          poll={shown.poll}
          onVote={(choices) => change.mutateAsync(choices)}
          pending={change.isPending}
          problem={change.error ? problem(change.error) : null}
        />
      </div>
      {shown.post.url && (
        <a href={shown.post.url} className="site-btn mt-2" data-variant="dark">
          Read the post
          <ArrowRight size={16} aria-hidden="true" />
        </a>
      )}
    </>
  );
}

export default function NewsletterPollPage() {
  // Read as typed: a parsed search could turn a token of digits into a number.
  const search = useRouterState({
    select: (state) => state.location.searchStr,
  });
  const params = new URLSearchParams(search);
  const test = params.get("test") === "1";
  const token = params.get("token")?.trim() ?? "";
  const valid = !test && token.length >= 16 && token.length <= 200;
  const vote = usePostOnce(valid ? token : undefined, (each) => sendVote(each));
  if (test)
    return (
      <Shell>
        <Mark icon={<BarChart3 size={18} />} fill="var(--sky)" />
        <Title>This came from a test email</Title>
        <Text>
          Votes from a test send aren't counted. In the real issue, each answer
          is a link that counts the reader's vote and opens the poll here.
        </Text>
      </Shell>
    );
  if (!valid || vote.isError)
    return (
      <Shell>
        <Broken error={vote.error} what="vote" />
      </Shell>
    );
  if (!vote.data)
    return (
      <Shell>
        <Working>Counting your vote…</Working>
      </Shell>
    );
  return (
    <Shell live={false}>
      <Voted token={token} first={vote.data} />
    </Shell>
  );
}
