/*
 * What the forms list and a form's page do to forms: publish, close, reopen,
 * duplicate, rename and delete, one at a time or several at once, each with
 * a toast and fresh lists after.
 */
import type { FormDetail } from "@repo/contracts";
import { toast } from "@repo/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  deleteForm,
  formAction,
  formOptions,
  formsQueryKey,
  updateForm,
} from "../api";
import { wroteVersion } from "./save";

const done: Record<"publish" | "close" | "reopen" | "duplicate", string> = {
  publish: "Published. Visitors see this version now.",
  close: "Closed. The form shows its closed message.",
  reopen: "Reopened. The form takes answers again.",
  duplicate: "Duplicated as a new draft.",
};

export function useFormActions({
  onDuplicated,
  onDeleted,
}: {
  onDuplicated?: (copy: FormDetail) => void;
  onDeleted?: () => void;
} = {}) {
  const queryClient = useQueryClient();
  const act = useMutation({
    mutationFn: ({
      id,
      action,
    }: {
      id: string;
      action: "publish" | "close" | "reopen" | "duplicate";
    }) => formAction(id, action),
    onSuccess: (form, { action }) => {
      toast.success(done[action]);
      // This tab's own version: an open builder builds its saves on it.
      wroteVersion(form);
      queryClient.setQueryData(formOptions(form.id).queryKey, form);
      void queryClient.invalidateQueries({ queryKey: formsQueryKey });
      if (action === "duplicate") onDuplicated?.(form);
    },
    onError: (error) => toast.error(error.message),
  });
  const destroy = useMutation({
    mutationFn: (id: string) => deleteForm(id),
    onSuccess: (_result, id) => {
      toast.success("Form and its submissions deleted.");
      queryClient.removeQueries({ queryKey: formOptions(id).queryKey });
      void queryClient.invalidateQueries({ queryKey: formsQueryKey });
      onDeleted?.();
    },
    onError: (error) => toast.error(error.message),
  });
  const rename = useMutation({
    mutationFn: ({ id, name }: { id: string; name: string }) =>
      updateForm(id, { name }),
    onSuccess: (form) => {
      toast.success("Renamed.");
      wroteVersion(form);
      queryClient.setQueryData(formOptions(form.id).queryKey, form);
      void queryClient.invalidateQueries({ queryKey: formsQueryKey });
    },
    onError: (error) => toast.error(error.message),
  });
  // Each form goes through its own route, so every change is audited
  // against the form it touched; one toast sums them up.
  const bulk = useMutation({
    mutationFn: async ({
      ids,
      action,
    }: {
      ids: string[];
      action: BulkAction;
    }) =>
      Promise.allSettled(
        ids.map((id) =>
          action === "delete" ? deleteForm(id) : formAction(id, action),
        ),
      ),
    onSuccess: (results, { ids, action }) => {
      const failed = results.filter(
        (result): result is PromiseRejectedResult =>
          result.status === "rejected",
      );
      const worked = results.length - failed.length;
      if (worked)
        toast.success(
          `${worked} ${worked === 1 ? "form" : "forms"} ${bulkDone[action]}.`,
        );
      if (failed.length)
        toast.error(
          `${failed.length} couldn't be changed: ${
            failed[0]?.reason instanceof Error
              ? failed[0].reason.message
              : "try again"
          }`,
        );
      if (action === "delete")
        ids.forEach((id, index) => {
          if (results[index]?.status === "fulfilled")
            queryClient.removeQueries({ queryKey: formOptions(id).queryKey });
        });
      else
        for (const id of ids)
          void queryClient.invalidateQueries({
            queryKey: formOptions(id).queryKey,
          });
      void queryClient.invalidateQueries({
        queryKey: formsQueryKey,
        exact: true,
      });
    },
  });
  return { act, destroy, rename, bulk };
}

export type BulkAction = "close" | "reopen" | "duplicate" | "delete";
const bulkDone: Record<BulkAction, string> = {
  close: "closed",
  reopen: "reopened",
  duplicate: "duplicated as drafts",
  delete: "deleted",
};
