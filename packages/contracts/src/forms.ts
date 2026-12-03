import { z } from "zod";
import { adminListQuerySchema } from "./admin.js";
import { visitContextSchema } from "./audience.js";
import { formLayoutInputSchema, formLayoutSchema } from "./form-layout.js";
import {
  formQuizSchema,
  publicQuizSchema,
  quizResultSchema,
} from "./form-quiz.js";
import {
  formScreenKinds,
  formScreensInputSchema,
  formScreensSchema,
} from "./form-screens.js";
import { isSafeUrl } from "./pages.js";
import {
  checkShortText,
  shortMarkdownCap,
  textFormatSchema,
} from "./short-text.js";

// Forms (PRD 73): any fields, steps and show/hide rules, built in Admin →
// Forms, placed on pages with the Form block and checked on the server with
// the same validator the browser runs, so the messages match.

export const formLimits = {
  steps: 10,
  fields: 60,
  options: 50,
  conditions: 10,
  label: 200,
  help: 500,
  shortText: 1000,
  longText: 10_000,
  // A human needs at least this long between seeing a form and sending it.
  fillMs: 1500,
  // Submissions one form takes per day before the rest are kept as spam.
  dailyCap: 500,
  maxDailyCap: 100_000,
  // Rows one CSV export holds.
  exportRows: 10_000,
  // File upload fields (PRD 75): files per field, the largest a field may
  // allow and its default (in MB), how long an upload waits for its form to
  // be sent, and how long a link in a webhook works.
  files: 10,
  fileMb: 25,
  defaultFileMb: 10,
  unclaimedHours: 24,
  fileLinkDays: 7,
  // Pages a form sends visitors to by their answers (PRD 106).
  routes: 10,
} as const;

export const formFieldTypes = [
  "text",
  "email",
  "phone",
  "number",
  "url",
  "textarea",
  "select",
  "radio",
  "checkboxes",
  "checkbox",
  "date",
  "file",
  "rating",
  "hidden",
  "heading",
  "paragraph",
] as const;
export type FormFieldType = (typeof formFieldTypes)[number];

type FieldTypeInfo = {
  label: string;
  group: "Text" | "Choice" | "Other" | "Content";
  // Content items show text and take no answer.
  content?: boolean;
  choices?: boolean;
};

/** What the builder's palette lists, in order. */
export const formFieldTypeInfo: Record<FormFieldType, FieldTypeInfo> = {
  text: { label: "Short text", group: "Text" },
  email: { label: "Email", group: "Text" },
  phone: { label: "Phone", group: "Text" },
  number: { label: "Number", group: "Text" },
  url: { label: "Website", group: "Text" },
  textarea: { label: "Long text", group: "Text" },
  select: { label: "Dropdown", group: "Choice", choices: true },
  radio: { label: "Single choice", group: "Choice", choices: true },
  checkboxes: { label: "Multiple choice", group: "Choice", choices: true },
  checkbox: { label: "Consent box", group: "Choice" },
  rating: { label: "Rating", group: "Choice" },
  date: { label: "Date", group: "Other" },
  file: { label: "File upload", group: "Other" },
  hidden: { label: "Hidden value", group: "Other" },
  heading: { label: "Heading", group: "Content", content: true },
  paragraph: { label: "Paragraph", group: "Content", content: true },
};

export const isContentField = (type: FormFieldType) =>
  Boolean(formFieldTypeInfo[type].content);

// ---------------------------------------------------------------------------
// File uploads (PRD 75, part B): what a file field may take, told apart by
// the file's bytes on the server. Files are private: only admins download
// them, and webhooks get links that expire.

export const formFileKinds = ["image", "pdf", "document"] as const;
export type FormFileKind = (typeof formFileKinds)[number];

export const formFileTypes = {
  "image/jpeg": { kind: "image", ext: "jpg", label: "JPEG" },
  "image/png": { kind: "image", ext: "png", label: "PNG" },
  "image/webp": { kind: "image", ext: "webp", label: "WebP" },
  "image/gif": { kind: "image", ext: "gif", label: "GIF" },
  "image/avif": { kind: "image", ext: "avif", label: "AVIF" },
  "image/heic": { kind: "image", ext: "heic", label: "HEIC" },
  "application/pdf": { kind: "pdf", ext: "pdf", label: "PDF" },
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": {
    kind: "document",
    ext: "docx",
    label: "Word",
  },
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": {
    kind: "document",
    ext: "xlsx",
    label: "Excel",
  },
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": {
    kind: "document",
    ext: "pptx",
    label: "PowerPoint",
  },
} as const satisfies Record<
  string,
  { kind: FormFileKind; ext: string; label: string }
>;
export type FormFileMime = keyof typeof formFileTypes;

export const formFileKindInfo: Record<
  FormFileKind,
  { label: string; hint: string }
> = {
  image: { label: "Images", hint: "JPEG, PNG, WebP, GIF, AVIF or HEIC" },
  pdf: { label: "PDFs", hint: "PDF" },
  document: { label: "Office documents", hint: "Word, Excel or PowerPoint" },
};

const mimesOf = (kinds: readonly FormFileKind[]) =>
  (Object.keys(formFileTypes) as FormFileMime[]).filter((mime) =>
    kinds.includes(formFileTypes[mime].kind),
  );

/** What a file field takes: its kinds, size limit (bytes) and count. */
export function formFileRules(field: FormField) {
  const kinds = field.accept?.length ? field.accept : [...formFileKinds];
  const mimes = mimesOf(kinds);
  return {
    kinds,
    mimes,
    maxBytes: (field.maxSize ?? formLimits.defaultFileMb) * 1024 * 1024,
    count: Math.min(field.max ?? 1, formLimits.files),
    // The file input's accept attribute: types and extensions, as phones
    // and browsers read either.
    accept: [
      ...mimes,
      ...mimes.map((mime) => `.${formFileTypes[mime].ext}`),
    ].join(","),
  };
}

/** "PDF or Word, up to 10 MB", under a file field. */
export function formFileHint(field: FormField) {
  const rules = formFileRules(field);
  const kinds = rules.kinds.map((kind) => formFileKindInfo[kind].hint);
  const what =
    kinds.length > 1
      ? `${kinds.slice(0, -1).join(", ")} or ${kinds.at(-1)}`
      : (kinds[0] ?? "");
  const count = rules.count > 1 ? `Up to ${rules.count} files: ` : "";
  return `${count}${what}, up to ${field.maxSize ?? formLimits.defaultFileMb} MB${rules.count > 1 ? " each" : ""}.`;
}

/** A sent file's id as the browser posts it. */
export const formFileIdPattern = /^[0-9a-f]{32}$/;

/**
 * A file answer as stored: `<id>/<name>`, so the inbox, the export and
 * messages can name the file without a lookup.
 */
export function fileAnswers(value: unknown): { id: string; name: string }[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (typeof item !== "string") return [];
    const slash = item.indexOf("/");
    const id = slash === -1 ? item : item.slice(0, slash);
    if (!formFileIdPattern.test(id)) return [];
    return [{ id, name: slash === -1 ? "File" : item.slice(slash + 1) }];
  });
}

/** An uploaded file, as the upload answers and the inbox shows it. */
export const formFileSchema = z.object({
  id: z.string(),
  name: z.string(),
  type: z.string(),
  size: z.number().int(),
});
export type FormFile = z.infer<typeof formFileSchema>;

export const formRuleOps = [
  "equals",
  "not_equals",
  "contains",
  "filled",
  "empty",
  "gt",
  "lt",
] as const;
export type FormRuleOp = (typeof formRuleOps)[number];
export const formRuleOpLabels: Record<FormRuleOp, string> = {
  equals: "is",
  not_equals: "is not",
  contains: "contains",
  filled: "is filled in",
  empty: "is empty",
  gt: "is more than",
  lt: "is less than",
};
/** Ops that compare against a value; the rest only look at the answer. */
export const formRuleOpTakesValue = (op: FormRuleOp) =>
  op !== "filled" && op !== "empty";

const id = z
  .string()
  .regex(/^[a-z0-9]{1,16}$/i, "Ids are short letters and numbers");
const line = (max: number) => z.string().trim().max(max);

export const formConditionSchema = z.object({
  field: id,
  op: z.enum(formRuleOps),
  value: line(200).optional(),
});
export type FormCondition = z.infer<typeof formConditionSchema>;

export const formRuleSchema = z.object({
  match: z.enum(["all", "any"]),
  conditions: z.array(formConditionSchema).min(1).max(formLimits.conditions),
});
export type FormRule = z.infer<typeof formRuleSchema>;

export const formFieldKeySchema = z
  .string()
  .trim()
  .min(1, "Give the field a key")
  .max(40)
  .regex(
    /^[a-z][a-z0-9_]*$/,
    "Use lowercase letters, numbers and _, starting with a letter",
  );

const isRegex = (value: string) => {
  try {
    new RegExp(value);
    return true;
  } catch {
    return false;
  }
};

/**
 * How a rating looks (PRD 95): numbers in a row (0–10 or 1–5), stars,
 * faces (1–5) or thumbs (down or up). Without one it's stars for 1 to 5 or
 * fewer, numbers otherwise, as before.
 */
export const formRatingStyles = [
  "numbers",
  "stars",
  "faces",
  "thumbs",
] as const;
export type FormRatingStyle = (typeof formRatingStyles)[number];
export const formRatingStyleLabels: Record<FormRatingStyle, string> = {
  numbers: "Numbers",
  stars: "Stars",
  faces: "Faces",
  thumbs: "Thumbs",
};

/**
 * The number a question's answers add up to (PRD 95), shown in the form's
 * and its overlay's results: NPS from a 0–10 rating, CSAT from 1–5, PMF
 * from "how disappointed", thumbs as % helpful, and each choice's share.
 */
export const formScoreTypes = [
  "nps",
  "csat",
  "pmf",
  "thumbs",
  "choices",
] as const;
export type FormScoreType = (typeof formScoreTypes)[number];
export const formScoreTypeLabels: Record<FormScoreType, string> = {
  nps: "NPS",
  csat: "CSAT",
  pmf: "Product–market fit",
  thumbs: "Thumbs",
  choices: "Choices",
};

/**
 * "Other" with a box (PRD 95): a choice field's extra option whose answer
 * is stored as `other`, or `other:` and what they typed.
 */
export const formOtherValue = "other";
const otherPrefix = `${formOtherValue}:`;
/** How long the Other box's text may be. */
export const formOtherMax = 180;
/** What the Other option says: its own label, else "Other". */
export const formOtherLabel = (field: { otherLabel?: string }) =>
  field.otherLabel || "Other";
/** Whether a choice's stored value is Other (with or without its text). */
export const isOtherAnswer = (value: unknown): value is string =>
  typeof value === "string" &&
  (value === formOtherValue || value.startsWith(otherPrefix));
/** What they typed in the Other box, or "". */
export const otherAnswerText = (value: unknown) =>
  typeof value === "string" && value.startsWith(otherPrefix)
    ? value.slice(otherPrefix.length).trim()
    : "";
/** Other as stored, with what they typed. */
export const otherAnswer = (text: string) => {
  const trimmed = text.trim().slice(0, formOtherMax);
  return trimmed ? `${otherPrefix}${trimmed}` : formOtherValue;
};

export const formOptionSchema = z.object({
  value: line(200).min(1, "Give the option a value"),
  label: line(200),
});
export type FormOption = z.infer<typeof formOptionSchema>;

export const formFieldSchema = z.object({
  id,
  // The answer's column in the inbox and the export, and its name in webhooks.
  key: formFieldKeySchema,
  type: z.enum(formFieldTypes),
  // Its words are kept to formLimits.label (checkShortText), its Markdown
  // to more once it's formatted.
  label: line(shortMarkdownCap(formLimits.label)),
  // A Paragraph's text once it's formatted (PRD 97 part B): "markdown".
  // Absent, it's plain text shown as typed.
  format: textFormatSchema.optional(),
  placeholder: line(200).optional(),
  help: line(formLimits.help).optional(),
  required: z.boolean().optional(),
  width: z.enum(["full", "half"]).optional(),
  options: z.array(formOptionSchema).max(formLimits.options).optional(),
  // Numbers and ratings: the range. Multiple choice: how many to pick.
  min: z.number().finite().optional(),
  max: z.number().finite().optional(),
  minLength: z.number().int().min(0).max(formLimits.longText).optional(),
  maxLength: z.number().int().min(1).max(formLimits.longText).optional(),
  pattern: z
    .object({
      regex: z.string().max(200).refine(isRegex, "That pattern isn't valid"),
      message: line(200),
    })
    .optional(),
  // Rating: the words under each end, like "Not likely" and "Very likely".
  lowLabel: line(60).optional(),
  highLabel: line(60).optional(),
  // Rating: how it looks (PRD 95).
  style: z.enum(formRatingStyles).optional(),
  // Single and multiple choice: an Other option with a box (PRD 95).
  other: z.boolean().optional(),
  otherLabel: line(60).optional(),
  // The number its results show (PRD 95): found from its settings when
  // unset; "off" shows none.
  score: z.enum([...formScoreTypes, "off"]).optional(),
  // Saves the answer to the visitor's audience record, named by its key
  // (PRD 95, part B), for the kinds in `formAudienceFieldTypes`.
  audience: z.boolean().optional(),
  // Hidden: the address parameter to read (?plan=pro), else `default`.
  param: z
    .string()
    .regex(/^[a-zA-Z0-9_-]{1,40}$/, "Use letters, numbers, - or _")
    .optional(),
  default: line(formLimits.shortText).optional(),
  // File upload: which kinds of file, and the largest, in MB. `max` is how
  // many files.
  accept: z.array(z.enum(formFileKinds)).min(1).max(3).optional(),
  maxSize: z.number().int().min(1).max(formLimits.fileMb).optional(),
  showIf: formRuleSchema.optional(),
});
export type FormField = z.infer<typeof formFieldSchema>;

export const formStepSchema = z.object({
  id,
  title: line(formLimits.label).optional(),
  // Its words are kept to formLimits.help, as a field's label is.
  description: line(shortMarkdownCap(formLimits.help)).optional(),
  // The intro's format once it's formatted (PRD 97 part B).
  descriptionFormat: textFormatSchema.optional(),
  fields: z.array(formFieldSchema).max(formLimits.fields),
  showIf: formRuleSchema.optional(),
});
export type FormStep = z.infer<typeof formStepSchema>;

/**
 * A page to send the visitor to when their answers pass a rule (PRD 106),
 * like a "What are you building?" form sending shops to the store's page.
 * The first route whose rule passes wins; when none does, the form does
 * what it does after sending (`redirectUrl`, or the Thank you screen).
 */
export const formRouteSchema = z.object({
  id,
  when: formRuleSchema,
  to: line(500)
    .min(1, "Give the page's address")
    .refine((value) => isSafeUrl(value), {
      message: "Use a web address or a path on this site",
    }),
});
export type FormRoute = z.infer<typeof formRouteSchema>;

export const formSettingsSchema = z.object({
  submitLabel: line(60).min(1),
  nextLabel: line(60).min(1),
  backLabel: line(60).min(1),
  successTitle: line(formLimits.label),
  successMessage: line(formLimits.help),
  // Sends the visitor here instead of showing the message.
  redirectUrl: line(500)
    .refine((value) => !value || isSafeUrl(value), {
      message: "Use a web address or a path on this site",
    })
    .optional(),
  // Pages to send visitors to by their answers, before the above.
  routes: z.array(formRouteSchema).max(formLimits.routes).optional(),
  closedMessage: line(formLimits.help),
  dailyCap: z.number().int().min(1).max(formLimits.maxDailyCap),
  progress: z.enum(["bar", "steps", "none"]),
  // A sandbox (PRD 106): a form for trying forms out, like the site's own
  // "Try it here". Its answers stay in its own inbox: no destination,
  // webhook or hook hears of them, none reaches the audience, and none
  // counts as a conversion. It keeps only its answers (below). Ask no
  // personal details in one; anyone who can read the inbox sees them.
  sandbox: z.boolean().optional(),
  // Keeps only the answers and the page they were sent from (PRD 106):
  // nothing about who sent them (their account, where they came from,
  // their device or country). A sandbox always does; a quiz never does,
  // as it counts each person's tries.
  answersOnly: z.boolean().optional(),
});
export type FormSettings = z.infer<typeof formSettingsSchema>;

/** Whether a form keeps only its answers and the page they came from. */
export const formKeepsAnswersOnly = (
  settings: Pick<FormSettings, "answersOnly" | "sandbox">,
) => settings.answersOnly === true || settings.sandbox === true;

export const defaultFormSettings: FormSettings = {
  submitLabel: "Send",
  nextLabel: "Next",
  backLabel: "Back",
  successTitle: "Thanks, we've got it",
  successMessage: "We'll be in touch soon.",
  closedMessage: "This form isn't taking answers right now.",
  dailyCap: formLimits.dailyCap,
  progress: "bar",
};

export const formFields = (definition: { steps: FormStep[] }) =>
  definition.steps.flatMap((step) => step.fields);

/** How many questions a form asks: its fields that take an answer, shown. */
export const formQuestionCount = (definition: { steps: FormStep[] }) =>
  formFields(definition).filter(
    (field) => !isContentField(field.type) && field.type !== "hidden",
  ).length;

export const formDefinitionSchema = z
  .object({
    steps: z.array(formStepSchema).min(1).max(formLimits.steps),
    settings: formSettingsSchema,
  })
  .superRefine((definition, ctx) => {
    const fields = formFields(definition);
    if (fields.length > formLimits.fields)
      ctx.addIssue({
        code: "custom",
        message: `A form holds up to ${formLimits.fields} fields`,
        path: ["steps"],
      });
    const ids = new Set<string>();
    const keys = new Set<string>();
    // Rules may only look at fields that come before them.
    const seen = new Set<string>();
    const checkRule = (rule: FormRule | undefined, path: PropertyKey[]) => {
      rule?.conditions.forEach((condition, index) => {
        if (!seen.has(condition.field))
          ctx.addIssue({
            code: "custom",
            message: "A rule can only use a field above it",
            path: [...path, "conditions", index, "field"],
          });
        if (formRuleOpTakesValue(condition.op) && !condition.value?.trim())
          ctx.addIssue({
            code: "custom",
            message: "Give the rule a value to compare",
            path: [...path, "conditions", index, "value"],
          });
      });
    };
    const stepIds = new Set<string>();
    definition.steps.forEach((step, stepIndex) => {
      if (stepIds.has(step.id))
        ctx.addIssue({
          code: "custom",
          message: "Two steps share an id",
          path: ["steps", stepIndex, "id"],
        });
      stepIds.add(step.id);
      checkRule(step.showIf, ["steps", stepIndex, "showIf"]);
      checkShortText(
        step.description,
        step.descriptionFormat,
        ctx,
        ["steps", stepIndex, "description"],
        formLimits.help,
      );
      step.fields.forEach((field, fieldIndex) => {
        const path = ["steps", stepIndex, "fields", fieldIndex];
        if (ids.has(field.id))
          ctx.addIssue({
            code: "custom",
            message: "Two fields share an id",
            path: [...path, "id"],
          });
        ids.add(field.id);
        if (keys.has(field.key))
          ctx.addIssue({
            code: "custom",
            message: `Two fields use the key "${field.key}"`,
            path: [...path, "key"],
          });
        keys.add(field.key);
        checkRule(field.showIf, [...path, "showIf"]);
        checkShortText(
          field.label,
          field.format,
          ctx,
          [...path, "label"],
          formLimits.label,
        );
        if (formFieldTypeInfo[field.type].choices) {
          const values = (field.options ?? []).map((option) => option.value);
          if (!values.length)
            ctx.addIssue({
              code: "custom",
              message: "Add at least one option",
              path: [...path, "options"],
            });
          if (new Set(values).size !== values.length)
            ctx.addIssue({
              code: "custom",
              message: "Two options share a value",
              path: [...path, "options"],
            });
          if (
            field.other &&
            values.some((value) => value.toLowerCase() === formOtherValue)
          )
            ctx.addIssue({
              code: "custom",
              message: `An option already uses the value "${formOtherValue}": remove it, as Other adds its own`,
              path: [...path, "options"],
            });
        }
        if (
          field.min !== undefined &&
          field.max !== undefined &&
          field.min > field.max
        )
          ctx.addIssue({
            code: "custom",
            message: "The lowest value is above the highest",
            path: [...path, "min"],
          });
        if (
          field.type === "file" &&
          field.max !== undefined &&
          (!Number.isInteger(field.max) ||
            field.max < 1 ||
            field.max > formLimits.files)
        )
          ctx.addIssue({
            code: "custom",
            message: `Allow between 1 and ${formLimits.files} files`,
            path: [...path, "max"],
          });
        if (!isContentField(field.type) && !field.label.trim())
          ctx.addIssue({
            code: "custom",
            message: "Give the field a label",
            path: [...path, "label"],
          });
        seen.add(field.id);
      });
    });
    // A route may use any field: it's checked once every answer is in.
    definition.settings.routes?.forEach((route, index) => {
      checkRule(route.when, ["settings", "routes", index, "when"]);
    });
  });
export type FormDefinition = z.infer<typeof formDefinitionSchema>;

// ---------------------------------------------------------------------------
// Answers, rules and validation, shared by the browser and the server.

export type FormValue = string | string[] | boolean | number;
/** Answers keyed by field key, as the browser holds and posts them. */
export type FormAnswers = Record<string, FormValue | undefined>;

export const formAnswersSchema = z
  .record(
    z.string().max(40),
    z.union([
      z.string().max(formLimits.longText),
      z.array(z.string().max(200)).max(formLimits.options),
      z.boolean(),
      z.number().finite(),
    ]),
  )
  .refine((answers) => Object.keys(answers).length <= formLimits.fields * 2, {
    message: "Too many answers",
  });

export function isFilled(value: FormValue | undefined) {
  if (value === undefined || value === null) return false;
  if (typeof value === "string") return value.trim() !== "";
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === "boolean") return value;
  return Number.isFinite(value);
}

const asText = (value: FormValue | undefined) =>
  value === undefined ? "" : String(value).trim().toLowerCase();

function conditionHolds(
  condition: FormCondition,
  value: FormValue | undefined,
) {
  const target = (condition.value ?? "").trim().toLowerCase();
  // An option picked; Other with its text is still Other (PRD 95).
  const is = (item: string) =>
    item === target || (target === formOtherValue && isOtherAnswer(item));
  switch (condition.op) {
    case "filled":
      return isFilled(value);
    case "empty":
      return !isFilled(value);
    case "equals":
    case "not_equals": {
      const same = Array.isArray(value)
        ? value.some((item) => is(item.trim().toLowerCase()))
        : is(asText(value));
      return condition.op === "equals" ? same : !same;
    }
    case "contains":
      return Array.isArray(value)
        ? value.some((item) => is(item.trim().toLowerCase()))
        : asText(value).includes(target);
    case "gt":
    case "lt": {
      const left = Number(value);
      const right = Number(condition.value);
      if (!isFilled(value) || !Number.isFinite(left) || !Number.isFinite(right))
        return false;
      return condition.op === "gt" ? left > right : left < right;
    }
  }
}

export function ruleHolds(
  rule: FormRule | undefined,
  answerOf: (fieldId: string) => FormValue | undefined,
) {
  if (!rule) return true;
  const results = rule.conditions.map((condition) =>
    conditionHolds(condition, answerOf(condition.field)),
  );
  return rule.match === "all" ? results.every(Boolean) : results.some(Boolean);
}

/**
 * Which steps and fields a visitor sees with these answers, and each field's
 * answer as the rules read it. A field hidden by a rule counts as empty for
 * the rules after it, so chains behave.
 */
export function formVisibility(
  definition: FormDefinition,
  answers: FormAnswers,
) {
  const steps = new Set<string>();
  const fields = new Set<string>();
  const shown = new Map<string, FormValue | undefined>();
  const answerOf = (fieldId: string) => shown.get(fieldId);
  for (const step of definition.steps) {
    const stepShown = ruleHolds(step.showIf, answerOf);
    if (stepShown) steps.add(step.id);
    for (const field of step.fields) {
      const visible = stepShown && ruleHolds(field.showIf, answerOf);
      if (visible) fields.add(field.id);
      shown.set(field.id, visible ? answers[field.key] : undefined);
    }
  }
  return { steps, fields, answerOf };
}

/**
 * Where these answers send the visitor (PRD 106): the first route whose
 * rule passes, reading only the answers they could see, or null.
 */
export function formRouteFor(
  definition: FormDefinition,
  answers: FormAnswers,
): string | null {
  const routes = definition.settings.routes ?? [];
  if (!routes.length) return null;
  const { answerOf } = formVisibility(definition, answers);
  return routes.find((route) => ruleHolds(route.when, answerOf))?.to ?? null;
}

const requiredMessage = (field: FormField) => {
  switch (field.type) {
    case "select":
    case "radio":
    case "rating":
      return "Choose an option";
    case "checkboxes":
      return "Choose at least one";
    case "checkbox":
      return "Tick this to continue";
    case "email":
      return "Enter your email address";
    case "file":
      return "Add a file";
    default:
      return "Fill this in";
  }
};

const phonePattern = /^[+()\d\s.-]{5,30}$/;
const datePattern = /^\d{4}-\d{2}-\d{2}$/;

/** How a rating looks: its style, or stars for 1–5 or fewer, else numbers. */
export function ratingStyle(field: FormField): FormRatingStyle {
  if (field.style) return field.style;
  const min = field.min ?? 1;
  const max = field.max ?? 5;
  return min === 1 && max <= 5 ? "stars" : "numbers";
}

/**
 * A rating's range: 1–5 unless the builder set it. Faces are always 1–5
 * and thumbs 0 (down) or 1 (up), whatever the numbers say.
 */
export const ratingRange = (field: FormField) => {
  const style = field.type === "rating" ? ratingStyle(field) : null;
  if (style === "thumbs") return { min: 0, max: 1 };
  if (style === "faces") return { min: 1, max: 5 };
  return { min: field.min ?? 1, max: field.max ?? 5 };
};

/** The words for one point on a rating, for screen readers and the results. */
export function ratingPointLabel(field: FormField, value: number) {
  const style = ratingStyle(field);
  const { min, max } = ratingRange(field);
  if (style === "thumbs")
    return value >= 1
      ? field.highLabel || "Thumbs up"
      : field.lowLabel || "Thumbs down";
  if (style === "faces") {
    const faces = ["Very unhappy", "Unhappy", "Neutral", "Happy", "Very happy"];
    const word = faces[value - 1] ?? String(value);
    const end =
      value === min ? field.lowLabel : value === max ? field.highLabel : "";
    return end && end !== word ? `${word} (${end})` : word;
  }
  const end =
    value === min ? field.lowLabel : value === max ? field.highLabel : "";
  return end ? `${value}: ${end}` : `${value} of ${max}`;
}

/** A rating's points, lowest first, as the value stored and their names. */
export function ratingChoices(field: FormField) {
  const { min, max } = ratingRange(field);
  return Array.from({ length: max - min + 1 }, (_, at) => ({
    value: String(min + at),
    label: ratingPointLabel(field, min + at),
  }));
}

/**
 * Checks one filled answer and returns it in its stored type, or a message.
 * Empty answers are handled by the caller.
 */
function checkValue(
  field: FormField,
  raw: FormValue,
): { value: FormValue } | { error: string } {
  const text = typeof raw === "string" ? raw.trim() : String(raw);
  const length = (fallback: number) => {
    const max = Math.min(field.maxLength ?? fallback, fallback);
    if (text.length > max) return `Keep it to ${max} characters`;
    if (field.minLength && text.length < field.minLength)
      return `Write at least ${field.minLength} characters`;
    if (field.pattern && !new RegExp(field.pattern.regex).test(text))
      return field.pattern.message || "That doesn't look right";
    return null;
  };
  const options = (field.options ?? []).map((option) => option.value);
  switch (field.type) {
    case "text":
    case "hidden": {
      const problem = length(formLimits.shortText);
      return problem ? { error: problem } : { value: text };
    }
    case "textarea": {
      const problem = length(formLimits.longText);
      return problem ? { error: problem } : { value: text };
    }
    case "email": {
      const parsed = z.email().safeParse(text.toLowerCase());
      return parsed.success && parsed.data.length <= 254
        ? { value: parsed.data }
        : { error: "Enter a valid email address" };
    }
    case "phone":
      return phonePattern.test(text)
        ? { value: text }
        : { error: "Enter a valid phone number" };
    case "url": {
      const withScheme = /^https?:\/\//i.test(text) ? text : `https://${text}`;
      try {
        const url = new URL(withScheme);
        if (!url.hostname.includes(".")) throw new Error("no host");
        return { value: url.toString() };
      } catch {
        return { error: "Enter a web address, like example.com" };
      }
    }
    case "number": {
      const number = Number(text);
      if (!Number.isFinite(number)) return { error: "Enter a number" };
      if (field.min !== undefined && number < field.min)
        return { error: `Enter ${field.min} or more` };
      if (field.max !== undefined && number > field.max)
        return { error: `Enter ${field.max} or less` };
      return { value: number };
    }
    case "rating": {
      const number = Number(text);
      const { min, max } = ratingRange(field);
      return Number.isInteger(number) && number >= min && number <= max
        ? { value: number }
        : { error: "Choose an option" };
    }
    case "date":
      return datePattern.test(text) && !Number.isNaN(Date.parse(text))
        ? { value: text }
        : { error: "Enter a date" };
    case "select":
    case "radio":
      if (field.type === "radio" && field.other && isOtherAnswer(text))
        return { value: otherAnswer(otherAnswerText(text)) };
      return options.includes(text)
        ? { value: text }
        : { error: "Choose one of the options" };
    case "checkboxes": {
      const picked = (Array.isArray(raw) ? raw : [text]).map((item) =>
        field.other && isOtherAnswer(item)
          ? otherAnswer(otherAnswerText(item))
          : item,
      );
      if (
        picked.some(
          (item) =>
            !options.includes(item) && !(field.other && isOtherAnswer(item)),
        )
      )
        return { error: "Choose from the options" };
      if (picked.filter((item) => isOtherAnswer(item)).length > 1)
        return { error: "Choose Other once" };
      const unique = [...new Set(picked)];
      if (field.min !== undefined && unique.length < field.min)
        return { error: `Choose at least ${field.min}` };
      if (field.max !== undefined && unique.length > field.max)
        return { error: `Choose up to ${field.max}` };
      return { value: unique };
    }
    case "checkbox":
      return { value: raw === true || text === "true" };
    case "file": {
      // The ids of files uploaded for this field; the server checks they're
      // this form's and not yet sent.
      const ids = [...new Set(Array.isArray(raw) ? raw : [text])];
      if (ids.some((item) => !formFileIdPattern.test(item)))
        return { error: "Upload the file again" };
      const { count } = formFileRules(field);
      if (ids.length > count)
        return {
          error: count === 1 ? "Add one file" : `Add up to ${count} files`,
        };
      return { value: ids };
    }
    case "heading":
    case "paragraph":
      return { value: "" };
  }
}

export type FormCheck =
  | { ok: true; values: Record<string, FormValue> }
  | { ok: false; errors: Record<string, string> };

/**
 * Checks answers against a form: only visible fields count, hidden ones are
 * never required and their answers are dropped, and unknown keys are ignored.
 * Pass `stepId` to check one step (the browser's Next button).
 */
export function checkFormAnswers(
  definition: FormDefinition,
  answers: FormAnswers,
  options: { stepId?: string } = {},
): FormCheck {
  const visible = formVisibility(definition, answers);
  const values: Record<string, FormValue> = {};
  const errors: Record<string, string> = {};
  for (const step of definition.steps) {
    if (!visible.steps.has(step.id)) continue;
    if (options.stepId && step.id !== options.stepId) continue;
    for (const field of step.fields) {
      if (isContentField(field.type) || !visible.fields.has(field.id)) continue;
      const raw = answers[field.key];
      if (!isFilled(raw)) {
        if (field.required && field.type !== "hidden")
          errors[field.key] = requiredMessage(field);
        continue;
      }
      const result = checkValue(field, raw as FormValue);
      if ("error" in result) errors[field.key] = result.error;
      else values[field.key] = result.value;
    }
  }
  return Object.keys(errors).length
    ? { ok: false, errors }
    : { ok: true, values };
}

/**
 * Checks answers an admin typed in. Every answer field counts whatever the
 * rules say and none is required (a phone call rarely covers everything),
 * but each filled one must still be valid, and at least one must be filled.
 */
export function checkAdminAnswers(
  fields: FormField[],
  answers: FormAnswers,
): FormCheck {
  const values: Record<string, FormValue> = {};
  const errors: Record<string, string> = {};
  for (const field of fields) {
    // Files come from visitors only; an edit keeps them as they are.
    if (isContentField(field.type) || field.type === "file") continue;
    const raw = answers[field.key];
    if (!isFilled(raw)) continue;
    const result = checkValue(field, raw as FormValue);
    if ("error" in result) errors[field.key] = result.error;
    else values[field.key] = result.value;
  }
  if (Object.keys(errors).length) return { ok: false, errors };
  if (!Object.keys(values).length)
    return { ok: false, errors: { "": "Fill in at least one answer." } };
  return { ok: true, values };
}

/** The kinds of question whose answer can go on the audience record. */
export const formAudienceFieldTypes: readonly FormFieldType[] = [
  "text",
  "number",
  "select",
  "radio",
  "checkboxes",
  "rating",
  "hidden",
];

/**
 * The property a question's answer is saved as on the visitor's audience
 * record (PRD 95, part B): its key when it's turned on, else null.
 */
export function formAudienceProperty(field: FormField): string | null {
  return field.audience && formAudienceFieldTypes.includes(field.type)
    ? field.key
    : null;
}

/** An answer as text, for the inbox, the export and emails. */
export function formatFormValue(field: FormField | undefined, value: unknown) {
  if (value === undefined || value === null || value === "") return "";
  if (field?.type === "file")
    return fileAnswers(value)
      .map((file) => file.name)
      .join(", ");
  const choice = (item: unknown) => {
    if (field?.other && isOtherAnswer(item)) {
      const said = otherAnswerText(item);
      const label = formOtherLabel(field);
      return said ? `${label}: ${said}` : label;
    }
    return (
      field?.options?.find((option) => option.value === item)?.label ||
      String(item)
    );
  };
  if (Array.isArray(value)) return value.map(choice).join(", ");
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (field?.type === "rating" && typeof value === "number") {
    const style = ratingStyle(field);
    if (style === "thumbs" || style === "faces")
      return ratingPointLabel(field, value);
  }
  if (field?.options && typeof value === "string") return choice(value);
  return String(value);
}

// ---------------------------------------------------------------------------
// Forms and submissions as the API returns them.

export const formStatuses = ["draft", "live", "closed"] as const;
export const formStatusSchema = z.enum(formStatuses);
export type FormStatus = z.infer<typeof formStatusSchema>;
export const formStatusLabels: Record<FormStatus, string> = {
  draft: "Draft",
  live: "Live",
  closed: "Closed",
};

export const formSlugSchema = z
  .string()
  .trim()
  .min(1, "Give the form a slug")
  .max(60)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Use lowercase words and hyphens");

export const formSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  slug: z.string(),
  status: formStatusSchema,
  // The draft differs from what visitors see.
  unpublished: z.boolean(),
  submissions: z.number().int(),
  newSubmissions: z.number().int(),
  lastSubmissionAt: z.string().nullable(),
  updatedAt: z.string(),
  publishedAt: z.string().nullable(),
  // The questions its draft asks (PRD 88's form picker).
  fields: z.number().int().nonnegative().default(0),
  // In quiz mode, drafted or live (PRD 99, part B1's lesson quiz picker).
  quiz: z.boolean().optional(),
});
export type FormSummary = z.infer<typeof formSummarySchema>;
export const formListSchema = z.object({ forms: z.array(formSummarySchema) });
export type FormList = z.infer<typeof formListSchema>;

export const formDetailSchema = formSummarySchema.extend({
  draft: formDefinitionSchema,
  published: formDefinitionSchema.nullable(),
  // The designed Thank you, Error and Closed screens (PRD 87, part A): the
  // draft's, and the ones visitors see. A missing screen shows its default;
  // the defaults keep an older server's answer readable.
  screens: formScreensSchema.default({}),
  publishedScreens: formScreensSchema.nullable().default(null),
  // Draft screens stored in a shape this version can't read: they show
  // their defaults until changed, and the others are kept.
  unreadableScreens: z.array(z.enum(formScreenKinds)).optional(),
  // The Form screen's layout (PRD 87, part B): the draft's, and the one
  // visitors see. None yet shows the fields as the definition lists them.
  layout: formLayoutSchema.nullable().default(null),
  publishedLayout: formLayoutSchema.nullable().default(null),
  // A draft layout stored in a shape this version can't read: the form
  // shows its fields as the definition lists them until it's changed.
  unreadableLayout: z.boolean().optional(),
  // Quiz mode (PRD 99, part B1): the draft's right answers, pass mark and
  // tries. Publish puts it live with the definition.
  quiz: formQuizSchema.nullable().optional(),
  // Pages whose Form block shows this form.
  pages: z.array(
    z.object({ id: z.string(), title: z.string(), path: z.string() }),
  ),
});
export type FormDetail = z.infer<typeof formDetailSchema>;

export const formCreateSchema = z.object({
  name: line(120).min(1, "Name the form"),
  slug: formSlugSchema.optional(),
  template: z.string().max(40).optional(),
});
export type FormCreate = z.infer<typeof formCreateSchema>;

export const formUpdateSchema = z.object({
  name: line(120).min(1, "Name the form").optional(),
  slug: formSlugSchema.optional(),
  draft: formDefinitionSchema.optional(),
  screens: formScreensInputSchema.optional(),
  // The Form screen's layout, saved with the definition it was derived from.
  layout: formLayoutInputSchema.optional(),
  // Quiz mode (PRD 99, part B1).
  quiz: formQuizSchema.optional(),
  // The draft the change was based on, to catch two people editing at once.
  updatedAt: z.string().optional(),
});
export type FormUpdate = z.infer<typeof formUpdateSchema>;

/** What a Form block on a page needs: the live definition, or why not. */
export const publicFormSchema = z.object({
  id: z.string(),
  slug: z.string(),
  status: formStatusSchema,
  definition: formDefinitionSchema.nullable(),
  // The published screens (PRD 87, part A); a missing one shows its default.
  screens: formScreensSchema.default({}),
  // The published layout (PRD 87, part B); none shows the fields in order.
  layout: formLayoutSchema.nullable().default(null),
  // A live form that has had its most answers for the day shows Closed.
  full: z.boolean().default(false),
  // Set when Turnstile is on; the block loads the widget with it.
  turnstileSiteKey: z.string().nullable(),
  // A live quiz (PRD 99, part B1): its pass mark and tries, never its
  // answers. Taking it needs an account.
  quiz: publicQuizSchema.nullable().optional(),
});
export type PublicForm = z.infer<typeof publicFormSchema>;

export const formClickIdKeys = ["gclid", "fbclid", "msclkid"] as const;

export const formSubmitInputSchema = visitContextSchema.extend({
  answers: formAnswersSchema,
  title: line(300).optional(),
  locale: line(20).optional(),
  clickIds: z.partialRecord(z.enum(formClickIdKeys), line(300)).optional(),
  turnstileToken: z.string().max(2048).optional(),
  nickname: z.string().max(200).optional(),
  elapsedMs: z.number().int().min(0).max(86_400_000).optional(),
  // The overlay the form was in (PRD 79, part C), by its page's id. The
  // server keeps it only when it's a published overlay.
  overlay: z.string().max(200).optional(),
  // One id per set of answers sent (PRD 87, part A): sending them again
  // after a lost answer returns the first submission instead of a second.
  attempt: z.uuid().optional(),
  // A newsletter referral code from the landing address (PRD 100, part B),
  // handed to the newsletter's signup when the form has its consent box.
  referral: line(40).optional(),
});
export type FormSubmitInput = z.input<typeof formSubmitInputSchema>;

export const formSubmitResultSchema = z.discriminatedUnion("ok", [
  z.object({
    ok: z.literal(true),
    id: z.string().nullable(),
    // A quiz's mark (PRD 99, part B1), scored on the server.
    quiz: quizResultSchema.optional(),
  }),
  z.object({ ok: z.literal(false), errors: z.record(z.string(), z.string()) }),
]);
export type FormSubmitResult = z.infer<typeof formSubmitResultSchema>;

export const submissionStatuses = ["new", "read", "archived", "spam"] as const;
export const submissionStatusSchema = z.enum(submissionStatuses);
export type SubmissionStatus = z.infer<typeof submissionStatusSchema>;
export const submissionStatusLabels: Record<SubmissionStatus, string> = {
  new: "New",
  read: "Read",
  archived: "Archived",
  spam: "Spam",
};

/** Where a submission came from, captured by the browser and the server. */
export const submissionContextSchema = z.object({
  page: z.string().nullable(),
  title: z.string().nullable(),
  referrer: z.string().nullable(),
  utm: z.record(z.string(), z.string()),
  clickIds: z.record(z.string(), z.string()),
  firstTouch: z
    .object({
      landingPath: z.string(),
      referrer: z.string().nullable(),
      utm: z.record(z.string(), z.string()),
      firstSeenAt: z.string(),
    })
    .nullable(),
  locale: z.string().nullable(),
  device: z.enum(["desktop", "tablet", "phone"]).nullable(),
  country: z.string().nullable(),
  variants: z.array(z.object({ experiment: z.string(), variant: z.string() })),
  userId: z.string().nullable(),
  userEmail: z.string().nullable(),
  // Why the spam check flagged it, when it did.
  spamReason: z.string().nullable(),
  // Set when an admin typed it in (a phone call, an email) rather than a
  // visitor sending it, and when an admin last changed its answers.
  addedBy: z.object({ id: z.string(), name: z.string() }).nullish(),
  editedBy: z
    .object({ id: z.string(), name: z.string(), at: z.string() })
    .nullish(),
  // When an admin restored it from Spam and it was sent on (once).
  restoredAt: z.string().nullish(),
  // Sent from a form inside an overlay (PRD 79, part C): which one.
  overlay: z.object({ id: z.string(), title: z.string() }).nullish(),
  // The browser's id for this send, so sending it again stores it once.
  attempt: z.string().nullish(),
  // The newsletter referral code it came with (PRD 100, part B).
  referral: z.string().nullish(),
});
export type SubmissionContext = z.infer<typeof submissionContextSchema>;

export const submissionSchema = z.object({
  id: z.string(),
  formId: z.string(),
  status: submissionStatusSchema,
  starred: z.boolean(),
  email: z.string().nullable(),
  answers: z.record(z.string(), z.unknown()),
  context: submissionContextSchema,
  createdAt: z.string(),
});
export type Submission = z.infer<typeof submissionSchema>;

export const submissionListQuerySchema = adminListQuerySchema.extend({
  // "inbox" is everything but spam and archived.
  status: z
    .enum(["inbox", "all", "starred", ...submissionStatuses])
    .default("inbox"),
  from: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  to: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  // Only answers sent from inside this overlay (PRD 88, part C), by its id.
  overlay: z.string().min(1).max(200).optional(),
});
export type SubmissionListQuery = z.input<typeof submissionListQuerySchema>;

export const submissionListSchema = z.object({
  submissions: z.array(submissionSchema),
  // The fields the columns show, from the live form or else the draft.
  fields: z.array(formFieldSchema),
  counts: z.record(z.string(), z.number().int()),
  total: z.number().int(),
  page: z.number().int(),
  pageSize: z.number().int(),
});
export type SubmissionList = z.infer<typeof submissionListSchema>;

export const submissionBulkSchema = z.object({
  ids: z.array(z.string().min(1).max(100)).min(1).max(500),
  action: z.enum([
    "read",
    "new",
    "archive",
    "spam",
    "restore",
    "star",
    "unstar",
    "delete",
  ]),
});
export type SubmissionBulk = z.infer<typeof submissionBulkSchema>;

/** An admin adding a submission by hand, or changing one's answers. */
export const submissionWriteSchema = z.object({ answers: formAnswersSchema });
export type SubmissionWrite = z.infer<typeof submissionWriteSchema>;

export const formResultsSchema = z.object({
  days: z.number().int(),
  views: z.number().int(),
  // Of those, visitors who saw it closed (its Closed screen, PRD 87).
  closedViews: z.number().int(),
  starts: z.number().int(),
  submissions: z.number().int(),
  // Visitors who saw (or started) the form in the window and then sent it.
  // The rates use these: answers posted by scripts, or by signed-in admins
  // (whom analytics leaves out), never "saw" the form.
  sentAfterView: z.number().int(),
  sentAfterStart: z.number().int(),
  // Visitors who finished each step, in order, for the drop-off chart.
  steps: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      completed: z.number().int(),
    }),
  ),
  daily: z.array(
    z.object({
      day: z.string(),
      views: z.number().int(),
      submissions: z.number().int(),
    }),
  ),
  // Where submissions came from, by UTM source or referrer.
  sources: z.array(
    z.object({ source: z.string(), submissions: z.number().int() }),
  ),
});
export type FormResults = z.infer<typeof formResultsSchema>;

// ---------------------------------------------------------------------------
// Templates offered on New form.

let counter = 0;
const nextId = () => `f${(++counter).toString(36)}`;
type FieldInput = Omit<FormField, "id"> & { id?: string };
const field = (input: FieldInput): FormField => ({ id: nextId(), ...input });
const options = (...labels: string[]): FormOption[] =>
  labels.map((label) => ({
    label,
    value: label
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, ""),
  }));
const consent = () =>
  field({
    key: "consent",
    type: "checkbox",
    label: "Send me occasional product news. Unsubscribe any time.",
  });

const definition = (
  steps: Omit<FormStep, "id">[],
  settings: Partial<FormSettings> = {},
): FormDefinition => ({
  steps: steps.map((step, index) => ({ id: `s${index + 1}`, ...step })),
  settings: { ...defaultFormSettings, ...settings },
});

export type FormTemplate = {
  id: string;
  name: string;
  description: string;
  definition: () => FormDefinition;
};

/** Fresh ids per use, so two forms made from one template never share them. */
const fresh = (make: () => FormDefinition) => () => {
  counter = 0;
  return make();
};

export const formTemplates: FormTemplate[] = [
  {
    id: "blank",
    name: "Blank form",
    description: "One step with a name and an email field.",
    definition: fresh(() =>
      definition([
        {
          fields: [
            field({ key: "name", type: "text", label: "Name", required: true }),
            field({
              key: "email",
              type: "email",
              label: "Email",
              required: true,
            }),
          ],
        },
      ]),
    ),
  },
  {
    id: "contact",
    name: "Contact",
    description: "Name, email, company and a message.",
    definition: fresh(() =>
      definition(
        [
          {
            fields: [
              field({
                key: "name",
                type: "text",
                label: "Name",
                required: true,
                width: "half",
                placeholder: "Jane Smith",
              }),
              field({
                key: "email",
                type: "email",
                label: "Work email",
                required: true,
                width: "half",
                placeholder: "jane@company.com",
              }),
              field({
                key: "company",
                type: "text",
                label: "Company",
                width: "half",
              }),
              field({
                key: "website",
                type: "url",
                label: "Website",
                width: "half",
                placeholder: "company.com",
              }),
              field({
                key: "message",
                type: "textarea",
                label: "How can we help?",
                required: true,
                placeholder: "A few lines about what you need",
              }),
            ],
          },
        ],
        { submitLabel: "Send message" },
      ),
    ),
  },
  {
    id: "lead",
    name: "Lead capture",
    description: "A short form for a guide, a trial or a waitlist.",
    definition: fresh(() =>
      definition(
        [
          {
            fields: [
              field({
                key: "email",
                type: "email",
                label: "Work email",
                required: true,
                placeholder: "you@company.com",
              }),
              field({
                key: "role",
                type: "select",
                label: "Your role",
                options: options(
                  "Founder",
                  "Marketing",
                  "Product",
                  "Engineering",
                  "Other",
                ),
              }),
              field({
                key: "utm_campaign",
                type: "hidden",
                label: "Campaign",
                param: "utm_campaign",
              }),
              consent(),
            ],
          },
        ],
        { submitLabel: "Get access", successTitle: "You're on the list" },
      ),
    ),
  },
  {
    id: "demo",
    name: "Demo request",
    description: "Two steps: who they are, then what they need.",
    definition: fresh(() =>
      definition(
        [
          {
            title: "About you",
            fields: [
              field({
                key: "name",
                type: "text",
                label: "Name",
                required: true,
                width: "half",
              }),
              field({
                key: "email",
                type: "email",
                label: "Work email",
                required: true,
                width: "half",
              }),
              field({
                key: "company",
                type: "text",
                label: "Company",
                required: true,
                width: "half",
              }),
              field({
                key: "team_size",
                type: "select",
                label: "Team size",
                required: true,
                width: "half",
                options: options(
                  "1–10",
                  "11–50",
                  "51–200",
                  "201–1000",
                  "1000+",
                ),
              }),
            ],
          },
          {
            title: "What you need",
            fields: [
              field({
                key: "goals",
                type: "checkboxes",
                label: "What do you want to do?",
                required: true,
                options: options(
                  "Grow sign-ups",
                  "Run A/B tests",
                  "Launch a site",
                  "Something else",
                ),
              }),
              field({
                key: "goals_other",
                type: "text",
                label: "Tell us more",
                showIf: {
                  match: "any",
                  conditions: [
                    { field: "f5", op: "contains", value: "something-else" },
                  ],
                },
              }),
              field({
                key: "timeline",
                type: "radio",
                label: "When do you want to start?",
                options: options("This month", "This quarter", "Just looking"),
              }),
              field({
                key: "notes",
                type: "textarea",
                label: "Anything else?",
              }),
            ],
          },
        ],
        {
          submitLabel: "Request a demo",
          successTitle: "Thanks, we'll be in touch",
          successMessage:
            "Someone from the team will reply within one working day.",
        },
      ),
    ),
  },
  {
    id: "newsletter",
    name: "Newsletter",
    description: "One email field and a consent line.",
    definition: fresh(() =>
      definition(
        [
          {
            fields: [
              field({
                key: "email",
                type: "email",
                label: "Email",
                required: true,
                placeholder: "you@example.com",
              }),
              field({
                key: "consent",
                type: "checkbox",
                label: "Email me new posts. Unsubscribe any time.",
                required: true,
              }),
            ],
          },
        ],
        {
          submitLabel: "Subscribe",
          successTitle: "Check your inbox",
          successMessage: "Confirm your address and you're in.",
        },
      ),
    ),
  },
  {
    id: "email",
    name: "Email only",
    description: "One email field, for a quick signup in an overlay.",
    definition: fresh(() =>
      definition(
        [
          {
            fields: [
              field({
                key: "email",
                type: "email",
                label: "Email",
                required: true,
                placeholder: "you@example.com",
              }),
            ],
          },
        ],
        {
          submitLabel: "Send",
          successTitle: "Thank you",
          successMessage: "We'll be in touch.",
        },
      ),
    ),
  },
  {
    id: "job",
    name: "Job application",
    description: "Contact details, links and a cover note.",
    definition: fresh(() =>
      definition(
        [
          {
            title: "Your details",
            fields: [
              field({
                key: "name",
                type: "text",
                label: "Full name",
                required: true,
                width: "half",
              }),
              field({
                key: "email",
                type: "email",
                label: "Email",
                required: true,
                width: "half",
              }),
              field({
                key: "phone",
                type: "phone",
                label: "Phone",
                width: "half",
              }),
              field({
                key: "location",
                type: "text",
                label: "Where are you based?",
                width: "half",
              }),
            ],
          },
          {
            title: "Your work",
            fields: [
              field({
                key: "role",
                type: "select",
                label: "Role",
                required: true,
                options: options(
                  "Engineering",
                  "Design",
                  "Marketing",
                  "Sales",
                  "Other",
                ),
              }),
              field({
                key: "linkedin",
                type: "url",
                label: "LinkedIn or CV link",
                required: true,
              }),
              field({
                key: "portfolio",
                type: "url",
                label: "Portfolio or GitHub",
              }),
              field({
                key: "note",
                type: "textarea",
                label: "Why this role?",
                required: true,
                maxLength: 3000,
              }),
              field({
                key: "right_to_work",
                type: "checkbox",
                label: "I have the right to work where this role is based.",
                required: true,
              }),
            ],
          },
        ],
        {
          submitLabel: "Apply",
          successTitle: "Application sent",
          successMessage: "We read every one and reply within two weeks.",
        },
      ),
    ),
  },
  {
    id: "feedback",
    name: "Feedback with NPS",
    description: "A 0–10 score, then a follow-up that changes with the answer.",
    definition: fresh(() =>
      definition(
        [
          {
            fields: [
              field({
                key: "score",
                type: "rating",
                label: "How likely are you to recommend us to a friend?",
                required: true,
                min: 0,
                max: 10,
                lowLabel: "Not likely",
                highLabel: "Very likely",
              }),
              field({
                key: "improve",
                type: "textarea",
                label: "What would make it a 10?",
                showIf: {
                  match: "all",
                  conditions: [{ field: "f1", op: "lt", value: "9" }],
                },
              }),
              field({
                key: "love",
                type: "textarea",
                label: "What do you like most?",
                showIf: {
                  match: "all",
                  conditions: [{ field: "f1", op: "gt", value: "8" }],
                },
              }),
              field({
                key: "email",
                type: "email",
                label: "Email, if we can follow up",
              }),
            ],
          },
        ],
        {
          submitLabel: "Send feedback",
          successTitle: "Thank you",
          successMessage: "Your answer goes straight to the team.",
        },
      ),
    ),
  },
  {
    id: "rsvp",
    name: "Event RSVP",
    description: "Attending or not, with guests and dietary needs.",
    definition: fresh(() =>
      definition(
        [
          {
            fields: [
              field({
                key: "name",
                type: "text",
                label: "Name",
                required: true,
                width: "half",
              }),
              field({
                key: "email",
                type: "email",
                label: "Email",
                required: true,
                width: "half",
              }),
              field({
                key: "attending",
                type: "radio",
                label: "Will you be there?",
                required: true,
                options: options("Yes", "No"),
              }),
              field({
                key: "guests",
                type: "number",
                label: "Guests you're bringing",
                min: 0,
                max: 5,
                showIf: {
                  match: "all",
                  conditions: [{ field: "f3", op: "equals", value: "yes" }],
                },
              }),
              field({
                key: "dietary",
                type: "text",
                label: "Dietary needs",
                showIf: {
                  match: "all",
                  conditions: [{ field: "f3", op: "equals", value: "yes" }],
                },
              }),
            ],
          },
        ],
        {
          submitLabel: "Send RSVP",
          successTitle: "See you there",
          successMessage: "We'll email the details a week before.",
        },
      ),
    ),
  },
];

export const formTemplate = (templateId: string | undefined) =>
  formTemplates.find((template) => template.id === templateId) ??
  (formTemplates[0] as FormTemplate);

/** A short random id for a new field or step, unique within a form. */
export function newFormId(taken: Iterable<string>, prefix = "f") {
  const used = new Set(taken);
  for (;;) {
    const candidate = `${prefix}${Math.random().toString(36).slice(2, 8)}`;
    if (!used.has(candidate)) return candidate;
  }
}

/** A key from a label, made unique: "Work email" → "work_email". */
export function formFieldKey(label: string, taken: Iterable<string>) {
  const used = new Set(taken);
  const base =
    label
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .replace(/^[^a-z]+/, "")
      .slice(0, 34) || "field";
  let key = base;
  for (let n = 2; used.has(key); n++) key = `${base}_${n}`;
  return key;
}
