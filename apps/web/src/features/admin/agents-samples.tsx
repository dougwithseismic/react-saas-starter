/*
 * The note above Admin → Agents → Analytics while it counts sample agent
 * activity (PRD 113, part A2): calls from sample people that show how the
 * board reads, topped up every hour. Admins can remove them, asked first;
 * viewers see the note without the button, and the server allows only
 * admins anyway.
 */
import {
  isReadOnly,
  mcpAnalyticsLimits,
  mcpSamplesRemovedSchema,
} from "@repo/contracts";
import {
  Alert,
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  Button,
  toast,
} from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { remove } from "../../lib/api";
import { agentToolsKey } from "../agent-tools/queries";
import { sessionOptions } from "../auth/queries";
import { plural } from "../experiments/queries";

export function SampleActivityNotice({ calls }: { calls: number }) {
  const session = useQuery(sessionOptions);
  const readOnly = isReadOnly(session.data?.user.role);
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const removal = useMutation({
    mutationFn: () =>
      remove("/api/admin/mcp-analytics/samples", mcpSamplesRemovedSchema),
    onSuccess: ({ removed }) => {
      // The call log and its counts on Agents read the same rows.
      void queryClient.invalidateQueries({ queryKey: agentToolsKey });
      toast.success(
        removed
          ? `Removed ${plural(removed, "sample agent call")}`
          : "No sample agent calls were left to remove",
      );
    },
    onError: (error) => toast.error(error.message),
  });
  return (
    <>
      <Alert
        tone="info"
        title="This board includes sample agent activity"
        action={
          !readOnly && (
            <Button
              size="sm"
              variant="secondary"
              loading={removal.isPending}
              onClick={() => setConfirming(true)}
            >
              Remove sample activity
            </Button>
          )
        }
      >
        {plural(calls, "call")} in this range{" "}
        {calls === 1 ? "is a sample" : "are samples"}: sessions by sample people
        in Claude Code, Cursor, VS Code and ChatGPT, to show how the board
        reads. More arrive every hour, and none go to PostHog.{" "}
        {readOnly
          ? "An admin can remove them."
          : "Removing them keeps your agents' own calls."}
      </Alert>
      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogTitle>Remove the sample agent activity?</AlertDialogTitle>
          <AlertDialogDescription>
            This deletes every sample call from the last{" "}
            {mcpAnalyticsLimits.rawDays} days, and no more arrive. Your agents'
            own calls stay. This can't be undone.
          </AlertDialogDescription>
          <div className="flex justify-end gap-2.5">
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => removal.mutate()}>
              Remove sample activity
            </AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
