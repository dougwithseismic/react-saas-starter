/*
 * A form's questions to edit, in the page editor's Edit fields sheet
 * (PRD 88, part A): the Build tab's Form screen canvas (PRD 87, part B),
 * glued to the draft as the form's page glues it. The canvas hands up the
 * definition and layout its tree gives; they save as they change. A
 * layout the server would refuse isn't sent, and a good one made while
 * the draft has a problem waits for the draft to save. The one place the
 * sheet meets the forms editor.
 */
import {
  type FormDefinition,
  type FormDetail,
  type FormLayout,
  formLayoutIssues,
  formLayoutSchema,
  isReadOnly,
} from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import { lazy, Suspense, useCallback, useMemo, useRef, useState } from "react";
import { Loading } from "../../../components/query-state";
import { sessionOptions } from "../../auth/queries";
import type { CanvasRequest } from "./canvas";
import { draftProblems } from "./draft";
import { useFormSave } from "./save";

const FormCanvas = lazy(() => import("./canvas"));

/** A form's fields on its canvas, and how its saving stands. */
export function useFormFields(form: FormDetail) {
  const { save, flush, state, error } = useFormSave(form);
  const session = useQuery(sessionOptions);
  const [draft, setDraft] = useState(form.draft);
  // A good layout made while the draft had a problem: it goes with the
  // next draft that saves.
  const unsent = useRef<FormLayout | null>(null);
  // Why the canvas's latest layout can't be saved, if it can't.
  const [layoutProblem, setLayoutProblem] = useState<string>();
  const [request, setRequest] = useState<CanvasRequest | null>(null);
  const problems = useMemo(() => draftProblems(draft), [draft]);
  const change = useCallback(
    (next: FormDefinition, layout: FormLayout) => {
      setDraft(next);
      const check = formLayoutSchema.safeParse(layout);
      const problem = check.success
        ? formLayoutIssues(check.data, next)[0]
        : check.error.issues[0]?.message;
      setLayoutProblem(problem);
      if (problem) return;
      if (draftProblems(next).length) {
        unsent.current = layout;
        return;
      }
      unsent.current = null;
      save({ draft: next, layout });
    },
    [save],
  );
  const canvas = (
    <Suspense fallback={<Loading />}>
      <FormCanvas
        active
        definition={draft}
        layout={form.layout}
        unreadable={Boolean(form.unreadableLayout)}
        problems={problems}
        problem={layoutProblem}
        keyFollowsLabel={!form.published}
        readOnly={isReadOnly(session.data?.user.role)}
        screens={form.screens}
        switcher={null}
        request={request}
        onChange={change}
      />
    </Suspense>
  );
  return {
    canvas,
    state,
    error,
    /** What stops it saving: the draft's problems, and the layout's. */
    problems: problems.length + (layoutProblem ? 1 : 0),
    /** Selects the first problem's question or step. */
    showProblem: () => {
      const problem = problems[0];
      if (problem?.fieldId)
        setRequest({ kind: "field", id: problem.fieldId, at: Date.now() });
      else if (problem?.stepId)
        setRequest({ kind: "step", id: problem.stepId, at: Date.now() });
    },
    /** Sends what's waiting; says whether everything is saved now. */
    flush,
  };
}
