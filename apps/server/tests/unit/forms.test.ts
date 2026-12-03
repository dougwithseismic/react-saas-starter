import assert from "node:assert/strict";
import test from "node:test";
import {
  checkAdminAnswers,
  checkFormAnswers,
  describeGoal,
  type FormDefinition,
  formDefinitionSchema,
  formFieldKey,
  formFields,
  formRouteFor,
  formTemplate,
  formTemplates,
  formVisibility,
  goalStepSchema,
  stepMatches,
} from "@repo/contracts";

// PRD 73: the rules and validator the browser and the server share.

test("every template is a valid form with fresh, consistent ids", () => {
  for (const template of formTemplates) {
    const parsed = formDefinitionSchema.safeParse(template.definition());
    assert.ok(parsed.success, `${template.id}: ${parsed.error?.message}`);
  }
  // Rules in templates point at the fields they mean.
  const feedback = formTemplate("feedback").definition();
  const score = feedback.steps[0]?.fields[0];
  assert.equal(score?.key, "score");
  assert.equal(
    feedback.steps[0]?.fields[1]?.showIf?.conditions[0]?.field,
    score?.id,
  );
  assert.equal(formTemplate("missing").id, "blank");
  // Email only (PRD 88): the draft an overlay's New form starts from.
  const email = formTemplate("email").definition();
  assert.deepEqual(
    email.steps.flatMap((step) =>
      step.fields.map((field) => [field.type, field.required]),
    ),
    [["email", true]],
  );
});

test("rules show and hide fields, chain, and hide whole steps", () => {
  const definition: FormDefinition = formDefinitionSchema.parse({
    steps: [
      {
        id: "s1",
        fields: [
          {
            id: "a",
            key: "kind",
            type: "radio",
            label: "Kind",
            required: true,
            options: [
              { value: "team", label: "Team" },
              { value: "solo", label: "Solo" },
            ],
          },
          {
            id: "b",
            key: "size",
            type: "number",
            label: "Size",
            required: true,
            showIf: {
              match: "all",
              conditions: [{ field: "a", op: "equals", value: "team" }],
            },
          },
          {
            id: "c",
            key: "big",
            type: "text",
            label: "Why so big",
            showIf: {
              match: "all",
              conditions: [{ field: "b", op: "gt", value: "50" }],
            },
          },
        ],
      },
      {
        id: "s2",
        showIf: {
          match: "any",
          conditions: [{ field: "a", op: "equals", value: "team" }],
        },
        fields: [
          {
            id: "d",
            key: "admin",
            type: "email",
            label: "Admin",
            required: true,
          },
        ],
      },
    ],
    settings: formTemplate("blank").definition().settings,
  });
  let seen = formVisibility(definition, { kind: "solo", size: 80 });
  assert.deepEqual([...seen.fields], ["a"]);
  assert.deepEqual([...seen.steps], ["s1"]);
  seen = formVisibility(definition, { kind: "team", size: "80" });
  assert.deepEqual([...seen.fields], ["a", "b", "c", "d"]);
  assert.deepEqual([...seen.steps], ["s1", "s2"]);

  // Hidden fields are never required and their answers are dropped.
  const solo = checkFormAnswers(definition, {
    kind: "solo",
    size: "80",
    admin: "x",
  });
  assert.deepEqual(solo, { ok: true, values: { kind: "solo" } });
  const team = checkFormAnswers(definition, { kind: "team" });
  assert.deepEqual(team, {
    ok: false,
    errors: { size: "Fill this in", admin: "Enter your email address" },
  });
  // One step at a time, for the Next button.
  assert.deepEqual(
    checkFormAnswers(definition, { kind: "team", size: "3" }, { stepId: "s1" }),
    {
      ok: true,
      values: { kind: "team", size: 3 },
    },
  );
});

test("answers are checked and stored in their types", () => {
  const definition = formDefinitionSchema.parse({
    steps: [
      {
        id: "s1",
        fields: [
          { id: "e", key: "email", type: "email", label: "Email" },
          { id: "u", key: "site", type: "url", label: "Site" },
          {
            id: "n",
            key: "seats",
            type: "number",
            label: "Seats",
            min: 1,
            max: 10,
          },
          {
            id: "r",
            key: "score",
            type: "rating",
            label: "Score",
            min: 0,
            max: 10,
          },
          {
            id: "m",
            key: "tags",
            type: "checkboxes",
            label: "Tags",
            max: 2,
            options: [
              { value: "a", label: "A" },
              { value: "b", label: "B" },
              { value: "c", label: "C" },
            ],
          },
          {
            id: "k",
            key: "agree",
            type: "checkbox",
            label: "I agree",
            required: true,
          },
          {
            id: "p",
            key: "code",
            type: "text",
            label: "Code",
            pattern: { regex: "^[A-Z]{3}$", message: "Three capitals" },
          },
          { id: "d", key: "when", type: "date", label: "When" },
        ],
      },
    ],
    settings: formTemplate("blank").definition().settings,
  });
  const good = checkFormAnswers(definition, {
    email: " Ada@Example.COM ",
    site: "example.com",
    seats: "4",
    score: "0",
    tags: ["a", "b"],
    agree: true,
    code: "ABC",
    when: "2026-12-01",
  });
  assert.deepEqual(good, {
    ok: true,
    values: {
      email: "ada@example.com",
      site: "https://example.com/",
      seats: 4,
      score: 0,
      tags: ["a", "b"],
      agree: true,
      code: "ABC",
      when: "2026-12-01",
    },
  });
  const bad = checkFormAnswers(definition, {
    email: "nope",
    site: "localhost",
    seats: "40",
    score: "11",
    tags: ["a", "b", "c"],
    agree: false,
    code: "abc",
    when: "tomorrow",
  });
  assert.deepEqual(bad, {
    ok: false,
    errors: {
      email: "Enter a valid email address",
      site: "Enter a web address, like example.com",
      seats: "Enter 10 or less",
      score: "Choose an option",
      tags: "Choose up to 2",
      agree: "Tick this to continue",
      code: "Three capitals",
      when: "Enter a date",
    },
  });
});

test("answers an admin types skip rules and requirements but must be valid", () => {
  const definition = formDefinitionSchema.parse({
    steps: [
      {
        id: "s1",
        fields: [
          {
            id: "a",
            key: "email",
            type: "email",
            label: "Email",
            required: true,
          },
          {
            id: "b",
            key: "reason",
            type: "text",
            label: "Reason",
            showIf: {
              match: "all",
              conditions: [{ field: "a", op: "equals", value: "never@x.io" }],
            },
          },
          { id: "c", key: "title", type: "heading", label: "Hi" },
        ],
      },
    ],
    settings: formTemplate("blank").definition().settings,
  });
  // A required field left empty is fine; a field its rule hides still counts.
  assert.deepEqual(
    checkAdminAnswers(formFields(definition), { reason: "Phoned in" }),
    {
      ok: true,
      values: { reason: "Phoned in" },
    },
  );
  const bad = checkAdminAnswers(formFields(definition), { email: "nope" });
  assert.equal(bad.ok, false);
  assert.ok(!bad.ok && bad.errors.email);
  const empty = checkAdminAnswers(formFields(definition), {
    email: "",
    title: "x",
  });
  assert.ok(!empty.ok && empty.errors[""]);
});

test("definitions refuse duplicate keys, rules on later fields and empty choices", () => {
  const settings = formTemplate("blank").definition().settings;
  const result = formDefinitionSchema.safeParse({
    steps: [
      {
        id: "s1",
        fields: [
          {
            id: "a",
            key: "name",
            type: "text",
            label: "Name",
            showIf: {
              match: "all",
              conditions: [{ field: "b", op: "filled" }],
            },
          },
          { id: "b", key: "name", type: "select", label: "Pick" },
        ],
      },
    ],
    settings,
  });
  assert.equal(result.success, false);
  const messages = result.error?.issues.map((issue) => issue.message) ?? [];
  assert.ok(messages.includes("A rule can only use a field above it"));
  assert.ok(messages.includes('Two fields use the key "name"'));
  assert.ok(messages.includes("Add at least one option"));
  assert.equal(formFieldKey("Work email", ["work_email"]), "work_email_2");
  assert.equal(formFieldKey("123", []), "field");
});

test("routes send people to a page by their answers, the first that passes winning", () => {
  const base = formTemplate("blank").definition();
  const pick = (value: string) => ({
    match: "all" as const,
    conditions: [{ field: "what", op: "equals" as const, value }],
  });
  const definition: FormDefinition = {
    steps: [
      {
        id: "s1",
        fields: [
          {
            id: "what",
            key: "what",
            type: "radio",
            label: "What are you building?",
            options: [
              { value: "shop", label: "A shop" },
              { value: "course", label: "A course" },
              { value: "other", label: "Something else" },
            ],
          },
          {
            id: "size",
            key: "size",
            type: "radio",
            label: "How big?",
            options: [{ value: "big", label: "Big" }],
            // Hidden unless it's a shop: a hidden answer never routes.
            showIf: pick("shop"),
          },
        ],
      },
    ],
    settings: {
      ...base.settings,
      redirectUrl: "/thanks",
      routes: [
        {
          id: "r1",
          when: {
            match: "all",
            conditions: [{ field: "size", op: "equals", value: "big" }],
          },
          to: "/pricing",
        },
        { id: "r2", when: pick("shop"), to: "/features/store" },
        { id: "r3", when: pick("course"), to: "/features/courses" },
      ],
    },
  };
  assert.ok(formDefinitionSchema.safeParse(definition).success);
  assert.equal(formRouteFor(definition, { what: "shop" }), "/features/store");
  assert.equal(
    formRouteFor(definition, { what: "shop", size: "big" }),
    "/pricing",
  );
  assert.equal(
    formRouteFor(definition, { what: "course", size: "big" }),
    "/features/courses",
    "an answer to a hidden question doesn't count",
  );
  assert.equal(formRouteFor(definition, { what: "other" }), null);
  // A route names a field that's there, and an address it may go to.
  const broken = formDefinitionSchema.safeParse({
    ...definition,
    settings: {
      ...definition.settings,
      routes: [
        { id: "r1", when: pick("shop"), to: "javascript:alert(1)" },
        {
          id: "r2",
          when: {
            match: "all",
            conditions: [{ field: "gone", op: "filled" }],
          },
          to: "/x",
        },
      ],
    },
  });
  const messages = broken.error?.issues.map((issue) => issue.message) ?? [];
  assert.ok(messages.includes("Use a web address or a path on this site"));
  assert.ok(messages.includes("A rule can only use a field above it"));
});

test("a submitted form can be an experiment goal", () => {
  const step = goalStepSchema.parse({
    name: "form.submitted",
    filter: { op: "equals", value: "form-1" },
  });
  assert.equal(
    stepMatches(step, {
      name: "form.submitted",
      properties: { form: "form-1" },
    }),
    true,
  );
  assert.equal(
    stepMatches(step, {
      name: "form.submitted",
      properties: { form: "form-2" },
    }),
    false,
  );
  assert.equal(
    goalStepSchema.safeParse({
      name: "form.submitted",
      filter: { op: "starts_with", value: "form" },
    }).success,
    false,
  );
  assert.equal(
    describeGoal(
      { match: "any", events: [step] },
      { "form-1": "Demo request" },
    ),
    "Submitted a form “Demo request”",
  );
});
