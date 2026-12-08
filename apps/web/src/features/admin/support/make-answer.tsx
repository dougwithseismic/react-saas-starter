/*
 * Make it an answer (PRD 142): a resolved conversation becomes a draft page
 * in Answers, the customer's question and the team's reply with names,
 * emails and phone numbers taken out, for an admin to edit and publish.
 * Nothing goes live from here.
 */
import { DropdownMenuItem, toast } from "@repo/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { problemOf } from "../../../lib/api";
import { answersAdminKey } from "../../answers/admin/queries";
import { makeAnswer } from "./agent-queries";

/** The More menu's item, for a resolved conversation. */
export function MakeAnswerItem({
  conversationId,
  disabled,
}: {
  conversationId: string;
  disabled: boolean;
}) {
  const client = useQueryClient();
  const navigate = useNavigate();
  const make = useMutation({
    mutationFn: () => makeAnswer(conversationId),
    onSuccess: (made) => {
      void client.invalidateQueries({ queryKey: answersAdminKey });
      toast.success("Draft answer made, names taken out", {
        description: made.question,
        action: {
          label: "Open",
          onClick: () =>
            void navigate({
              to: "/admin/answers/$answerId/edit",
              params: { answerId: made.id },
            }),
        },
      });
    },
    onError: (failure) => toast.error(problemOf(failure)),
  });
  return (
    <DropdownMenuItem
      disabled={disabled || make.isPending}
      onSelect={() => make.mutate()}
    >
      Make it an answer
    </DropdownMenuItem>
  );
}
