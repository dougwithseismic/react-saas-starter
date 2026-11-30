/*
 * A form's layout as visitors see it (PRD 87, part B). The layout is a
 * Craft.js tree drawn read-only, like a designed screen: its root holds the
 * steps, each step its fields and the blocks between them. The renderer
 * runs the form around it, so a step shows only while it's the one on show
 * and a field draws as the renderer's own question (or nothing, while a
 * rule hides it). The builder's canvas uses the editable versions in
 * admin/blocks.tsx under the same names.
 */
import type { Resolver, UserComponent } from "@craftjs/core";
import { createContext, type ReactNode, useContext } from "react";

/** What the layout's steps and fields read from the form around them. */
export type FormRun = {
  /** The step on show. */
  stepId: string;
  /** A field's place: its question, or nothing while a rule hides it. */
  cell: (fieldId: string) => ReactNode;
  /** A step's wrapper around its blocks: its title, then the grid. */
  body: (stepId: string, children: ReactNode) => ReactNode;
};

export const FormRunContext = createContext<FormRun | null>(null);

/** The layout's root: the steps, with nothing of its own around them. */
const LiveFormRoot: UserComponent<{ children?: ReactNode }> = ({
  children,
}) => <>{children}</>;
LiveFormRoot.craft = { displayName: "Page" };

/** A step: drawn only while it's the one on show. */
const LiveFormStep: UserComponent<{ stepId: string; children?: ReactNode }> = ({
  stepId,
  children,
}) => {
  const run = useContext(FormRunContext);
  if (!run || run.stepId !== stepId) return null;
  return <>{run.body(stepId, children)}</>;
};
LiveFormStep.craft = { displayName: "FormStep" };

/** A field: the form's own question in its place. */
const LiveFormField: UserComponent<{ fieldId: string }> = ({ fieldId }) => {
  const run = useContext(FormRunContext);
  return <>{run?.cell(fieldId) ?? null}</>;
};
LiveFormField.craft = { displayName: "FormField" };

const resolvers = new WeakMap<Resolver, Resolver>();

/** The site's blocks, with the form's root, steps and fields. */
export function layoutResolver(site: Resolver): Resolver {
  let found = resolvers.get(site);
  if (!found) {
    found = {
      ...site,
      Page: LiveFormRoot,
      FormStep: LiveFormStep,
      FormField: LiveFormField,
    };
    resolvers.set(site, found);
  }
  return found;
}
