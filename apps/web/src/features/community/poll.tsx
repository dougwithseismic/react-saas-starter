/*
 * Polls in the community (PRD 120): the fields a new post's poll is written
 * in, and the poll in a thread, where members vote (and change their vote
 * until it closes), its author or a moderator can close it early, and the
 * space's moderators can see who chose what unless the poll is anonymous.
 */
import {
  type CommunityThread,
  type PollSettings,
  type PollView,
  pollLimits,
  pollResultsChoices,
  pollResultsLabels,
} from "@repo/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, X } from "lucide-react";
import { useId, useState } from "react";
import {
  canAddAnswer,
  canRemoveAnswer,
  isoOfLocalInput,
  localInputOf,
  withAnswer,
  withAnswerLabel,
  withoutAnswer,
} from "../polls/draft";
import { PollCard, votesLabel } from "../polls/poll-card";
import {
  closePoll,
  pollResultsOptions,
  problemOf,
  threadOptions,
  votePoll,
} from "./queries";

/** A new post's poll: the question, its answers and how it runs. */
export function PollFields({
  value,
  onChange,
  onRemove,
}: {
  value: PollSettings;
  onChange: (poll: PollSettings) => void;
  onRemove: () => void;
}) {
  const id = useId();
  return (
    <fieldset className="cm-poll-fields">
      <legend className="cm-poll-legend">
        Poll
        <button
          type="button"
          className="cm-icon-button"
          aria-label="Remove the poll"
          onClick={onRemove}
        >
          <X size={16} aria-hidden="true" />
        </button>
      </legend>
      <div className="cm-field">
        <label htmlFor={`${id}-question`}>Question</label>
        <input
          id={`${id}-question`}
          className="cm-input"
          value={value.question}
          maxLength={pollLimits.question}
          onChange={(event) =>
            onChange({ ...value, question: event.target.value })
          }
        />
      </div>
      <div className="cm-field">
        <span className="cm-poll-label" id={`${id}-answers`}>
          Answers
        </span>
        <ol className="cm-poll-answers" aria-labelledby={`${id}-answers`}>
          {value.answers.map((answer, index) => (
            // Answers have no ids until they're kept: their place is theirs.
            // biome-ignore lint/suspicious/noArrayIndexKey: see above
            <li key={index} className="cm-inline">
              <input
                className="cm-input"
                aria-label={`Answer ${index + 1}`}
                value={answer.label}
                maxLength={pollLimits.answer}
                onChange={(event) =>
                  onChange(withAnswerLabel(value, index, event.target.value))
                }
              />
              {canRemoveAnswer(value) && (
                <button
                  type="button"
                  className="cm-icon-button"
                  aria-label={`Remove answer ${index + 1}`}
                  onClick={() => onChange(withoutAnswer(value, index))}
                >
                  <X size={16} aria-hidden="true" />
                </button>
              )}
            </li>
          ))}
        </ol>
        {canAddAnswer(value) && (
          <button
            type="button"
            className="cm-action cm-poll-add"
            onClick={() => onChange(withAnswer(value))}
          >
            <Plus size={14} aria-hidden="true" />
            Add an answer
          </button>
        )}
      </div>
      <label className="cm-check">
        <input
          type="checkbox"
          checked={value.multiple}
          onChange={(event) =>
            onChange({ ...value, multiple: event.target.checked })
          }
        />
        Members can choose more than one answer
      </label>
      <label className="cm-check">
        <input
          type="checkbox"
          checked={value.anonymous}
          onChange={(event) =>
            onChange({ ...value, anonymous: event.target.checked })
          }
        />
        Anonymous: moderators see the counts, not who voted for what
      </label>
      <div className="cm-poll-row">
        <div className="cm-field">
          <label htmlFor={`${id}-closes`}>Closes (optional)</label>
          <input
            id={`${id}-closes`}
            className="cm-input"
            type="datetime-local"
            value={localInputOf(value.closesAt)}
            onChange={(event) =>
              onChange({
                ...value,
                closesAt: isoOfLocalInput(event.target.value),
              })
            }
          />
        </div>
        <div className="cm-field">
          <label htmlFor={`${id}-results`}>Results show</label>
          <select
            id={`${id}-results`}
            className="cm-input"
            value={value.results}
            onChange={(event) =>
              onChange({
                ...value,
                results: event.target.value as PollSettings["results"],
              })
            }
          >
            {pollResultsChoices.map((choice) => (
              <option key={choice} value={choice}>
                {pollResultsLabels[choice]}
              </option>
            ))}
          </select>
        </div>
      </div>
      <p className="cm-muted cm-small">
        A poll can't be changed once it's posted, so check the answers.
      </p>
    </fieldset>
  );
}

/** Who chose each answer, for the space's moderators. */
function Voters({ postId }: { postId: string }) {
  const results = useQuery(pollResultsOptions(postId));
  if (results.isPending) return <p className="pl-note">Loading who voted…</p>;
  if (results.isError)
    return <p className="pl-problem">{problemOf(results.error)}</p>;
  return (
    <dl className="pl-voters">
      {results.data.answers.map((answer) => (
        <div key={answer.id}>
          <dt>{answer.label}</dt>
          <dd>
            {votesLabel(answer.votes)}
            {answer.people?.length
              ? `: ${answer.people.map((person) => person.name).join(", ")}`
              : ""}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** The poll in a thread, wired to the member's vote. */
export function ThreadPoll({
  postId,
  poll,
}: {
  postId: string;
  poll: PollView;
}) {
  const client = useQueryClient();
  const [voters, setVoters] = useState(false);
  const adopt = (next: PollView) => {
    client.setQueryData(
      threadOptions(postId).queryKey,
      (thread: CommunityThread | undefined) =>
        thread && { ...thread, poll: next },
    );
    void client.invalidateQueries({
      queryKey: pollResultsOptions(postId).queryKey,
    });
  };
  const vote = useMutation({
    mutationFn: (choices: string[]) => votePoll(postId, choices),
    onSuccess: adopt,
  });
  const close = useMutation({
    mutationFn: () => closePoll(postId),
    onSuccess: adopt,
  });
  const failed = vote.error ?? close.error;
  return (
    <PollCard
      poll={poll}
      onVote={(choices) => {
        close.reset();
        return vote.mutateAsync(choices);
      }}
      pending={vote.isPending}
      problem={failed ? problemOf(failed) : null}
    >
      {(poll.canSeeVoters || poll.canClose) && (
        <div className="pl-actions">
          {poll.canSeeVoters && (
            <button
              type="button"
              className="pl-link"
              aria-expanded={voters}
              onClick={() => setVoters((open) => !open)}
            >
              {voters ? "Hide who voted" : "See who voted"}
            </button>
          )}
          {poll.canClose && (
            <button
              type="button"
              className="pl-link"
              disabled={close.isPending}
              onClick={() => {
                vote.reset();
                close.mutate();
              }}
            >
              {close.isPending ? "Closing…" : "Close the poll"}
            </button>
          )}
        </div>
      )}
      {voters && <Voters postId={postId} />}
    </PollCard>
  );
}
