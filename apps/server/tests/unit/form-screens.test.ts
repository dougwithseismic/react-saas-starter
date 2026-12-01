import assert from "node:assert/strict";
import test from "node:test";
import {
  defaultFormScreen,
  defaultFormSettings,
  formScreenActionOf,
  formScreenActions,
  formScreenContent,
  formScreenKinds,
  formScreenSchema,
  formScreensSchema,
  type PageContent,
} from "@repo/contracts";

// PRD 87, part A: a form's Thank you, Error and Closed screens.

const wording = {
  successTitle: "Got it, thanks",
  successMessage: "We reply within a day.",
  closedMessage: "Applications closed on Friday.",
};

/** Every text a tree shows, in order. */
const texts = (content: PageContent) =>
  Object.values(content)
    .map((node) => (node.props.text ?? node.props.label) as string | undefined)
    .filter(Boolean);

test("each default screen is a valid screen made of ordinary blocks", () => {
  for (const kind of formScreenKinds) {
    const content = defaultFormScreen(kind, defaultFormSettings);
    const parsed = formScreenSchema.safeParse(content);
    assert.ok(parsed.success, `${kind}: ${parsed.error?.message}`);
    assert.equal(content.ROOT?.type.resolvedName, "Page");
    // Transparent, so the form's section shows through.
    assert.equal(content.ROOT?.props.background, "transparent");
  }
});

test("the defaults carry the form's own wording", () => {
  const success = defaultFormScreen("success", wording);
  assert.deepEqual(texts(success), [
    "Got it, thanks",
    "We reply within a day.",
    "Send another",
  ]);
  assert.ok(
    Object.values(success).some(
      (node) =>
        node.type.resolvedName === "Icon" && node.props.name === "check",
    ),
    "a tick",
  );
  // No message, no empty line.
  assert.deepEqual(
    texts(defaultFormScreen("success", { ...wording, successMessage: "" })),
    ["Got it, thanks", "Send another"],
  );
  assert.ok(
    texts(defaultFormScreen("closed", wording)).includes(
      "Applications closed on Friday.",
    ),
  );
  const error = defaultFormScreen("error", wording);
  const retry = Object.values(error).find(
    (node) => node.props.label === "Try again",
  );
  assert.equal(retry?.props.href, formScreenActions.retry);
});

test("a designed screen wins over the default", () => {
  const designed = defaultFormScreen("closed", {
    ...wording,
    closedMessage: "Back in January.",
  });
  assert.equal(
    formScreenContent("closed", { closed: designed }, wording),
    designed,
  );
  assert.deepEqual(
    formScreenContent("closed", {}, wording),
    defaultFormScreen("closed", wording),
  );
  assert.deepEqual(
    formScreenContent("success", null, wording),
    defaultFormScreen("success", wording),
  );
});

test("screens refuse forms, site parts, overlays and unsafe links", () => {
  const base = defaultFormScreen("closed", wording);
  const withBlock = (resolvedName: string, props = {}) => ({
    ...base,
    ROOT: { ...base.ROOT, nodes: [...(base.ROOT?.nodes ?? []), "extra"] },
    extra: {
      type: { resolvedName },
      isCanvas: false,
      props,
      nodes: [],
      linkedNodes: {},
      parent: "ROOT",
    },
  });
  // A Locked block (PRD 94) too: a form goes to every visitor as it is.
  for (const name of ["Form", "SiteNav", "SiteFooter", "SplitTest", "Locked"])
    assert.equal(
      formScreensSchema.safeParse({ closed: withBlock(name) }).success,
      false,
      name,
    );
  assert.equal(
    formScreensSchema.safeParse({
      closed: withBlock("Button", {
        label: "Go",
        href: "javascript:alert(1)",
      }),
    }).success,
    false,
  );
  assert.equal(
    formScreensSchema.safeParse({
      closed: {
        ...base,
        ROOT: { ...base.ROOT, props: { ...base.ROOT?.props, overlay: {} } },
      },
    }).success,
    false,
  );
  // An image is fine.
  assert.ok(
    formScreensSchema.safeParse({
      closed: withBlock("Image", { src: "/media/a.png", alt: "" }),
    }).success,
  );
});

test("form actions are read from links", () => {
  assert.equal(formScreenActionOf("#form-retry"), "retry");
  assert.equal(formScreenActionOf("#form-edit"), "edit");
  assert.equal(formScreenActionOf("#form-reset"), "reset");
  assert.equal(formScreenActionOf("#close"), null);
  assert.equal(formScreenActionOf("/thanks"), null);
  assert.equal(formScreenActionOf(undefined), null);
});
