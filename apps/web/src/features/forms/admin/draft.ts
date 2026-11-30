/*
 * Changes the builder makes to a form's draft, as pure functions: add, edit,
 * move, copy and delete fields and steps, and the problems that stop a
 * draft saving, each pinned to the field or step it's about.
 */
import {
  type FormDefinition,
  type FormField,
  type FormFieldType,
  type FormRule,
  type FormStep,
  formDefinitionSchema,
  formFieldKey,
  formFields,
  newFormId,
} from "@repo/contracts";

const ids = (definition: FormDefinition) => [
  ...definition.steps.map((step) => step.id),
  ...formFields(definition).map((field) => field.id),
];
const keys = (definition: FormDefinition) =>
  formFields(definition).map((field) => field.key);

const option = (label: string) => ({
  label,
  value: label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, ""),
});

const starters: Record<
  FormFieldType,
  Omit<FormField, "id" | "key" | "type">
> = {
  text: { label: "Name", required: true },
  email: { label: "Email", required: true, placeholder: "you@company.com" },
  phone: { label: "Phone" },
  number: { label: "How many?" },
  url: { label: "Website", placeholder: "example.com" },
  textarea: { label: "Message", placeholder: "Tell us a little more" },
  select: {
    label: "Choose one",
    options: ["Option one", "Option two", "Option three"].map(option),
  },
  radio: {
    label: "Pick one",
    options: ["Option one", "Option two", "Option three"].map(option),
  },
  checkboxes: {
    label: "Pick any",
    options: ["Option one", "Option two", "Option three"].map(option),
  },
  checkbox: { label: "I agree to be contacted about my request" },
  date: { label: "Date" },
  file: { label: "Attach a file" },
  rating: { label: "How would you rate us?" },
  hidden: { label: "Source", param: "source" },
  heading: { label: "A heading for this part" },
  paragraph: { label: "A few words to explain what comes next." },
};

export function newField(
  definition: FormDefinition,
  type: FormFieldType,
): FormField {
  const start = starters[type];
  return {
    id: newFormId(ids(definition)),
    key: formFieldKey(
      type === "heading" || type === "paragraph" ? type : start.label,
      keys(definition),
    ),
    type,
    ...structuredClone(start),
  };
}

const mapSteps = (
  definition: FormDefinition,
  map: (step: FormStep, index: number) => FormStep,
): FormDefinition => ({ ...definition, steps: definition.steps.map(map) });

/** Inserts a field after another, or at the end of the step. */
export function insertField(
  definition: FormDefinition,
  field: FormField,
  stepId: string,
  afterId?: string | null,
): FormDefinition {
  return mapSteps(definition, (step) => {
    if (step.id !== stepId) return step;
    const at = afterId
      ? step.fields.findIndex((item) => item.id === afterId) + 1
      : step.fields.length;
    const fields = [...step.fields];
    fields.splice(at > 0 ? at : fields.length, 0, field);
    return { ...step, fields };
  });
}

export function updateField(
  definition: FormDefinition,
  fieldId: string,
  change: (field: FormField) => FormField,
): FormDefinition {
  return mapSteps(definition, (step) =>
    step.fields.some((field) => field.id === fieldId)
      ? {
          ...step,
          fields: step.fields.map((field) =>
            field.id === fieldId ? change(field) : field,
          ),
        }
      : step,
  );
}

/** A rule without the conditions on a field, or nothing when none are left. */
function dropField(rule: FormRule | undefined, fieldId: string) {
  if (!rule) return undefined;
  const conditions = rule.conditions.filter(
    (condition) => condition.field !== fieldId,
  );
  return conditions.length ? { ...rule, conditions } : undefined;
}

/** Deletes a field and the rule conditions that looked at it. */
export function removeField(
  definition: FormDefinition,
  fieldId: string,
): FormDefinition {
  return mapSteps(definition, (step) => ({
    ...step,
    showIf: dropField(step.showIf, fieldId),
    fields: step.fields
      .filter((field) => field.id !== fieldId)
      .map((field) => ({ ...field, showIf: dropField(field.showIf, fieldId) })),
  }));
}

export function duplicateField(
  definition: FormDefinition,
  fieldId: string,
): { definition: FormDefinition; id: string } | null {
  const step = definition.steps.find((item) =>
    item.fields.some((field) => field.id === fieldId),
  );
  const field = step?.fields.find((item) => item.id === fieldId);
  if (!step || !field) return null;
  const copy: FormField = {
    ...structuredClone(field),
    id: newFormId(ids(definition)),
    key: formFieldKey(field.key, keys(definition)),
  };
  return {
    definition: insertField(definition, copy, step.id, field.id),
    id: copy.id,
  };
}

/** Moves a field before another (or to the end of a step). */
export function moveField(
  definition: FormDefinition,
  fieldId: string,
  stepId: string,
  beforeId: string | null,
): FormDefinition {
  if (fieldId === beforeId) return definition;
  const field = formFields(definition).find((item) => item.id === fieldId);
  if (!field) return definition;
  const without = mapSteps(definition, (step) => ({
    ...step,
    fields: step.fields.filter((item) => item.id !== fieldId),
  }));
  return mapSteps(without, (step) => {
    if (step.id !== stepId) return step;
    const fields = [...step.fields];
    const at = beforeId
      ? fields.findIndex((item) => item.id === beforeId)
      : fields.length;
    fields.splice(at < 0 ? fields.length : at, 0, field);
    return { ...step, fields };
  });
}

/** Moves a field one place up or down, across into the next step at an end. */
export function nudgeField(
  definition: FormDefinition,
  fieldId: string,
  direction: -1 | 1,
): FormDefinition {
  const stepIndex = definition.steps.findIndex((step) =>
    step.fields.some((field) => field.id === fieldId),
  );
  const step = definition.steps[stepIndex];
  if (!step) return definition;
  const index = step.fields.findIndex((field) => field.id === fieldId);
  const target = index + direction;
  if (target >= 0 && target < step.fields.length) {
    const before =
      direction === -1
        ? (step.fields[target]?.id ?? null)
        : (step.fields[target + 1]?.id ?? null);
    return moveField(definition, fieldId, step.id, before);
  }
  const next = definition.steps[stepIndex + direction];
  if (!next) return definition;
  return moveField(
    definition,
    fieldId,
    next.id,
    direction === 1 ? (next.fields[0]?.id ?? null) : null,
  );
}

export function addStep(definition: FormDefinition): {
  definition: FormDefinition;
  id: string;
} {
  const id = newFormId(ids(definition), "s");
  return {
    definition: {
      ...definition,
      steps: [
        ...definition.steps,
        { id, title: `Step ${definition.steps.length + 1}`, fields: [] },
      ],
    },
    id,
  };
}

export function updateStep(
  definition: FormDefinition,
  stepId: string,
  change: (step: FormStep) => FormStep,
): FormDefinition {
  return mapSteps(definition, (step) =>
    step.id === stepId ? change(step) : step,
  );
}

/** Deletes a step and its fields, and the rules that looked at them. */
export function removeStep(
  definition: FormDefinition,
  stepId: string,
): FormDefinition {
  const step = definition.steps.find((item) => item.id === stepId);
  if (!step || definition.steps.length === 1) return definition;
  let next: FormDefinition = {
    ...definition,
    steps: definition.steps.filter((item) => item.id !== stepId),
  };
  for (const field of step.fields) next = removeField(next, field.id);
  return next;
}

export function moveStep(
  definition: FormDefinition,
  stepId: string,
  direction: -1 | 1,
): FormDefinition {
  const index = definition.steps.findIndex((step) => step.id === stepId);
  const target = index + direction;
  if (index < 0 || target < 0 || target >= definition.steps.length)
    return definition;
  const steps = [...definition.steps];
  const [step] = steps.splice(index, 1);
  if (step) steps.splice(target, 0, step);
  return { ...definition, steps };
}

export type Problem = {
  message: string;
  stepId?: string;
  fieldId?: string;
  /** The setting it's about, like "options" or "key". */
  path?: string;
};

/** Why the draft can't be saved, each pinned to its field or step. */
export function draftProblems(definition: FormDefinition): Problem[] {
  const result = formDefinitionSchema.safeParse(definition);
  if (result.success) return [];
  return result.error.issues.map((issue) => {
    const [root, stepIndex, kind, fieldIndex, ...rest] = issue.path;
    if (root !== "steps" || typeof stepIndex !== "number")
      return { message: issue.message, path: issue.path.join(".") };
    const step = definition.steps[stepIndex];
    if (kind === "fields" && typeof fieldIndex === "number") {
      const field = step?.fields[fieldIndex];
      return {
        message: issue.message,
        stepId: step?.id,
        fieldId: field?.id,
        path: rest.map(String).join("."),
      };
    }
    return {
      message: issue.message,
      stepId: step?.id,
      path: [kind, fieldIndex, ...rest]
        .filter((part) => part !== undefined)
        .join("."),
    };
  });
}

/** Where a field sits: its step and the fields above it, for rules. */
export function fieldsAbove(definition: FormDefinition, id: string) {
  const above: FormField[] = [];
  for (const step of definition.steps) {
    if (step.id === id) return above;
    for (const field of step.fields) {
      if (field.id === id) return above;
      above.push(field);
    }
  }
  return above;
}
