/*
 * A poll as a reader meets it (PRD 120), in a community post, a newsletter
 * post and the page an email's vote opens: the answers to choose from, then
 * the counts once they're theirs to see (the team's beside the answers
 * before they vote), with their own vote marked. The page around it
 * decides who may vote and sends the vote.
 */
import "./polls.css";
import { type PollView, pollClosingText, pollShare } from "@repo/contracts";
import { Check } from "lucide-react";
import { type FormEvent, type ReactNode, useId, useState } from "react";
import { useHydrated } from "../../lib/ssr";

export const votesLabel = (count: number) =>
  `${count.toLocaleString()} ${count === 1 ? "vote" : "votes"}`;
const votersLabel = (count: number) =>
  `${count.toLocaleString()} ${count === 1 ? "person" : "people"} voted`;

/** The answers with their counts, or plain when the counts are hidden. */
export function PollAnswers({ poll }: { poll: PollView }) {
  const total = poll.voters ?? 0;
  return (
    <ul className="pl-answers">
      {poll.answers.map((answer) => {
        const mine = poll.mine.includes(answer.id);
        const share =
          answer.votes === null ? null : pollShare(answer.votes, total);
        return (
          <li
            key={answer.id}
            className="pl-answer"
            data-mine={mine || undefined}
          >
            <span className="pl-answer-line">
              <span className="pl-answer-label">
                {mine && <Check size={14} aria-hidden="true" />}
                {answer.label}
                {mine && <span className="pl-sr"> (your vote)</span>}
              </span>
              {answer.votes !== null && (
                <span className="pl-answer-count">
                  {share}% · {votesLabel(answer.votes)}
                </span>
              )}
            </span>
            {share !== null && (
              <span className="pl-bar" aria-hidden="true">
                <span style={{ width: `${share}%` }} />
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function PollCard({
  poll,
  onVote,
  pending = false,
  problem = null,
  children,
}: {
  poll: PollView;
  /** Sends the vote; resolves once it's counted. */
  onVote?: (choices: string[]) => Promise<unknown>;
  pending?: boolean;
  problem?: string | null;
  /** Below the poll: a close button, who voted. */
  children?: ReactNode;
}) {
  const id = useId();
  const [changing, setChanging] = useState(false);
  const [chosen, setChosen] = useState<string[]>(poll.mine);
  const voting = !!onVote && poll.canVote && (!poll.mine.length || changing);
  // In the reader's own clock: not in a server render, which has another.
  const closing = useHydrated() ? pollClosingText(poll) : null;
  const meta = [
    poll.multiple ? "Choose any that fit" : "Choose one",
    closing,
    poll.voters === null ? null : votersLabel(poll.voters),
  ].filter(Boolean);

  // The page shows the refusal; the card stays as it was.
  const send = (choices: string[]) =>
    onVote?.(choices).then(
      () => setChanging(false),
      () => {},
    );
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (chosen.length) void send(chosen);
  };
  const pick = (answerId: string, on: boolean) =>
    setChosen((current) =>
      poll.multiple
        ? on
          ? [...current.filter((each) => each !== answerId), answerId]
          : current.filter((each) => each !== answerId)
        : [answerId],
    );

  return (
    <section
      className="pl-card"
      aria-labelledby={`${id}-question`}
      data-closed={poll.closed || undefined}
    >
      <p className="pl-kicker">{poll.closed ? "Poll · closed" : "Poll"}</p>
      <h2 id={`${id}-question`} className="pl-question">
        {poll.question}
      </h2>
      <p className="pl-meta">{meta.join(" · ")}</p>
      {voting ? (
        <form className="pl-form" onSubmit={submit}>
          <fieldset className="pl-choices">
            <legend className="pl-sr">{poll.question}</legend>
            {poll.answers.map((answer) => (
              <label key={answer.id} className="pl-choice">
                <input
                  type={poll.multiple ? "checkbox" : "radio"}
                  name={`${id}-answer`}
                  value={answer.id}
                  checked={chosen.includes(answer.id)}
                  onChange={(event) => pick(answer.id, event.target.checked)}
                />
                <span className="pl-choice-label">{answer.label}</span>
                {/* The team sees the counts before voting. */}
                {answer.votes !== null && (
                  <span className="pl-answer-count">
                    {pollShare(answer.votes, poll.voters ?? 0)}% ·{" "}
                    {votesLabel(answer.votes)}
                  </span>
                )}
              </label>
            ))}
          </fieldset>
          <div className="pl-actions">
            <button
              type="submit"
              className="site-btn"
              data-variant="dark"
              disabled={pending || !chosen.length}
              aria-busy={pending || undefined}
            >
              {pending ? "Voting…" : poll.mine.length ? "Save my vote" : "Vote"}
            </button>
            {poll.mine.length > 0 && (
              <button
                type="button"
                className="pl-link"
                disabled={pending}
                onClick={() => void send([])}
              >
                Take my vote back
              </button>
            )}
            {changing && (
              <button
                type="button"
                className="pl-link"
                disabled={pending}
                onClick={() => {
                  setChanging(false);
                  setChosen(poll.mine);
                }}
              >
                Cancel
              </button>
            )}
          </div>
        </form>
      ) : (
        <>
          <PollAnswers poll={poll} />
          {onVote && poll.canVote && poll.mine.length > 0 && (
            <div className="pl-actions">
              <button
                type="button"
                className="pl-link"
                onClick={() => {
                  setChosen(poll.mine);
                  setChanging(true);
                }}
              >
                Change my vote
              </button>
            </div>
          )}
        </>
      )}
      {poll.note && <p className="pl-note">{poll.note}</p>}
      {problem && (
        <p role="alert" className="pl-problem">
          {problem}
        </p>
      )}
      {children}
    </section>
  );
}
