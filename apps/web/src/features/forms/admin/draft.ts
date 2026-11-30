/*
 * A form's draft in the builder: a new field's starting settings, the
 * problems that stop a draft saving (each pinned to the field or step it's
 * about), and the fields a rule can look at. The Form screen's canvas makes
 * every other change, in its tree (PRD 87, part B).
 */
import {
  type FormDefinition,
  type FormField,
  type FormFieldType,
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
