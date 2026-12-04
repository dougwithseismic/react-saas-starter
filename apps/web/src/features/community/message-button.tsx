/*
 * "Message" (PRD 118, part A): opens the conversation with a member,
 * starting it if need be, from their card in the directory or their
 * profile. Kept apart from the messages pages so a profile doesn't load
 * them, nor the community's stylesheet: the caller styles the button.
 */
import { communityHref, isReadOnly } from "@repo/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { MessageCircle } from "lucide-react";
import { sessionOptions } from "../auth/queries";
import { messagesKey, startConversation } from "./message-queries";
import { notificationCountOptions, problemOf } from "./queries";

/** Who's signed in, and whether their account only reads. */
export function useViewer() {
  const session = useQuery(sessionOptions);
  const user = session.data?.user as
    | { id: string; role?: string | null }
    | undefined;
  return { id: user?.id ?? null, readOnly: isReadOnly(user?.role) };
}

/**
 * Only for a signed-in member of the community who can write, and not on
 * their own card or profile. A refusal (they take no messages, say) shows
 * under it.
 */
export function MessageButton({
  userId,
  name,
  className,
  variant,
  problemClassName = "cm-problem",
}: {
  userId: string;
  name: string;
  className: string;
  /** The site button's look, when it is one. */
  variant?: string;
  problemClassName?: string;
}) {
  const router = useRouter();
  const client = useQueryClient();
  const viewer = useViewer();
  const count = useQuery({ ...notificationCountOptions, enabled: !!viewer.id });
  const base = count.data?.active ? count.data.path : undefined;
  const start = useMutation({
    mutationFn: () => startConversation(userId),
    onSuccess: ({ id }) => {
      void client.invalidateQueries({ queryKey: messagesKey });
      if (base)
        void router.navigate({ href: communityHref.conversation(base, id) });
    },
  });
  if (!viewer.id || viewer.readOnly || viewer.id === userId || !base)
    return null;
  return (
    <>
      <button
        type="button"
        className={className}
        data-variant={variant}
        aria-label={`Message ${name}`}
        disabled={start.isPending}
        onClick={() => start.mutate()}
      >
        <MessageCircle size={15} aria-hidden="true" />
        Message
      </button>
      {start.isError && (
        <p role="alert" className={problemClassName}>
          {problemOf(start.error)}
        </p>
      )}
    </>
  );
}
