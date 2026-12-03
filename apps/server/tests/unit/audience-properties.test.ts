/*
 * What visitors told the site (PRD 95, part B): which answers go on the
 * audience record and under which key, the newest answer winning, and what
 * a read-only account sees of them.
 */
import assert from "node:assert/strict";
import test from "node:test";
import {
  defaultFormSettings,
  type FormDefinition,
  type FormField,
  formAudienceProperty,
  formDefinitionSchema,
} from "@repo/contracts";
import { privacyFor } from "../../src/lib/demo-privacy.js";
import {
  answeredProperties,
  mergedProperties,
  propertiesShown,
} from "../../src/modules/audience/properties.js";

const field = (more: Partial<FormField>): FormField => ({
  id: "f1",
  key: "q",
  type: "text",
  label: "Q",
  ...more,
});

const form = (fields: Omit<FormField, "id">[]): FormDefinition =>
  formDefinitionSchema.parse({
    steps: [
      {
        id: "s1",
        fields: fields.map((each, at) => ({ id: `f${at + 1}`, ...each })),
      },
    ],
    settings: defaultFormSettings,
  });

test("an answer is saved under its key only when its question turns it on", () => {
  assert.equal(
    formAudienceProperty(field({ key: "role", audience: true })),
    "role",
  );
  // A job form's "role" (the position applied for) isn't anyone's record.
  assert.equal(formAudienceProperty(field({ key: "role" })), null);
  assert.equal(
    formAudienceProperty(field({ key: "role", audience: false })),
    null,
  );
  assert.equal(
    formAudienceProperty(field({ key: "company", audience: true })),
    "company",
  );
  // Never files, a long answer, an address or a consent box.
  for (const type of ["file", "textarea", "email", "checkbox"] as const)
    assert.equal(
      formAudienceProperty(field({ key: "role", type, audience: true })),
      null,
      type,
    );
});

test("a sent form's answers as properties: labels, and what was typed", () => {
  const definition = form([
    {
      key: "role",
      type: "radio",
      label: "Which best describes you?",
      audience: true,
      other: true,
      options: [
        { label: "Developer", value: "developer" },
        { label: "Founder", value: "founder" },
      ],
    },
    {
      key: "heard_from",
      type: "checkboxes",
      label: "How did you hear about us?",
      audience: true,
      options: [
        { label: "Search engine", value: "search" },
        { label: "A friend", value: "friend" },
      ],
    },
    { key: "team", type: "number", label: "Team size", audience: true },
    { key: "notes", type: "textarea", label: "Anything else?" },
    // Not turned on: kept with the answers only.
    { key: "company", type: "text", label: "Company" },
  ]);
  const at = new Date("2026-12-01T10:00:00Z");
  const properties = answeredProperties(
    { id: "form-1", definition },
    {
      role: "developer",
      heard_from: ["search", "friend"],
      team: 4,
      notes: "Long words",
      company: "Acme",
    },
    at,
  );
  assert.deepEqual(properties, {
    role: {
      label: "Developer",
      value: "developer",
      typed: false,
      formId: "form-1",
      at: at.toISOString(),
    },
    heard_from: {
      label: "Search engine, A friend",
      value: ["search", "friend"],
      typed: false,
      formId: "form-1",
      at: at.toISOString(),
    },
    // A number is theirs to read, as in the form's inbox.
    team: {
      label: "4",
      value: 4,
      typed: true,
      formId: "form-1",
      at: at.toISOString(),
    },
  });
  // Other's box is what they typed; an empty answer saves nothing.
  const other = answeredProperties(
    { id: "form-1", definition },
    { role: "other:Designer", heard_from: [] },
    at,
  );
  assert.deepEqual(Object.keys(other), ["role"]);
  assert.equal(other.role?.typed, true);
  assert.match(other.role?.label ?? "", /Designer/);
  // Other picked with its box left empty is a choice like the rest.
  assert.equal(
    answeredProperties({ id: "form-1", definition }, { role: "other" }, at).role
      ?.typed,
    false,
  );
});

test("the newest answer to each key wins, from any record", () => {
  const property = (label: string, at: string) => ({
    label,
    value: label,
    typed: false,
    formId: "f",
    at,
  });
  assert.deepEqual(
    mergedProperties([
      {
        role: property("Founder", "2026-12-02T00:00:00Z"),
        team: property("4", "2026-11-01T00:00:00Z"),
      },
      { role: property("Developer", "2026-11-30T00:00:00Z") },
      { team: property("12", "2026-12-01T00:00:00Z") },
    ]),
    {
      role: property("Founder", "2026-12-02T00:00:00Z"),
      team: property("12", "2026-12-01T00:00:00Z"),
    },
  );
});

test("a read-only account sees choices, but not what visitors typed", () => {
  const properties = {
    role: {
      label: "Developer",
      value: "developer",
      typed: false,
      formId: "f",
      at: "2026-12-01T00:00:00Z",
    },
    company: {
      label: "Acme Ltd",
      value: "Acme Ltd",
      typed: true,
      formId: "f",
      at: "2026-12-01T00:00:00Z",
    },
  };
  const viewer = privacyFor({ id: "viewer_1", role: "viewer" });
  const shown = propertiesShown(properties, viewer, "sub_1");
  assert.equal(shown.role?.label, "Developer");
  assert.notEqual(shown.company?.label, "Acme Ltd");
  assert.equal(shown.company?.value, shown.company?.label);
  // Admins see everything.
  assert.deepEqual(
    propertiesShown(properties, privacyFor({ id: "a", role: "admin" }), "s"),
    properties,
  );
});
