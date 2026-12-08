/*
 * "Talk to a person" (PRD 142): while the owner's agent is answering a
 * conversation, the chat says so and offers a person. Pressing it (or
 * writing "talk to a person") hands the conversation to the team, Open and
 * unassigned, and the agent stops replying there. The server answers with
 * the whole state again, so the cache is simply replaced.
 */
import { type SupportMe, supportMeSchema } from "@repo/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { post, problemOf } from "../../lib/api";
import { supportMeKey } from "./queries";

export const askForPerson = (): Promise<SupportMe> =>
  post("/api/support/person", supportMeSchema);

export function AskForPerson({ userId }: { userId: string | null }) {
  const client = useQueryClient();
  const [problem, setProblem] = useState<string | null>(null);
  const ask = useMutation({
    mutationFn: askForPerson,
    onMutate: () => setProblem(null),
    onSuccess: (next) => client.setQueryData(supportMeKey(userId), next),
    onError: (failure) => setProblem(problemOf(failure)),
  });
  return (
    <div className="support-note" data-testid="support-person">
      <span>An assistant is answering.</span>
      <button
        type="button"
        className="support-link"
        disabled={ask.isPending}
        onClick={() => ask.mutate()}
      >
        Talk to a person
      </button>
      {problem && <span role="alert">{problem}</span>}
    </div>
  );
}
