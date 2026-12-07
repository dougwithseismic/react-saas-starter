import assert from "node:assert/strict";
import test from "node:test";
import {
  applyContentChanges,
  type ContentTree,
  contentChanges,
  contentEditorSaveIssue,
  contentPaths,
  contentPathsOf,
  entersAdmin,
  isContentEditor,
  isContentPath,
  opensAdmin,
  siteBlockContent,
  userRoles,
} from "@repo/contracts";

// PRD 83, part B: a content editor changes words and pictures only. The
// server holds every page save of theirs to `contentChanges`; the routes
// are tested against a database in tests/integration/content-editor.test.ts.

type Node = ContentTree[string];
const node = (
  name: string,
  parent: string | null,
  props: Record<string, unknown> = {},
  nodes: string[] = [],
  extra: Partial<Node> = {},
): Node => ({
  type: { resolvedName: name },
  isCanvas: nodes.length > 0 || name === "Section" || name === "Page",
  props,
  displayName: name,
  custom: {},
  hidden: false,
  nodes,
  linkedNodes: {},
  parent,
  ...extra,
});

/** A page: a hero section with a heading, a paragraph, a picture and a button, then a call-out and an FAQ. */
function page(): ContentTree {
  return {
    ROOT: node("Page", null, { background: "#ffffff" }, [
      "hero",
      "callout",
      "faq",
    ]),
    hero: node(
      "Section",
      "ROOT",
      { style: { desktop: { padding: "64px", background: "#f5f5f5" } } },
      ["heading", "text", "picture", "button"],
      { custom: { displayName: "Hero" } },
    ),
    heading: node("Heading", "hero", {
      text: "Build your site",
      tag: "h1",
      style: { desktop: { fontSize: 48 } },
    }),
    text: node("Text", "hero", { text: "In an afternoon." }),
    picture: node("Image", "hero", {
      src: "/media/a/one.png",
      alt: "The editor",
      style: { desktop: { width: "100%" } },
    }),
    button: node("Button", "hero", {
      label: "Start",
      href: "/sign-up",
      variant: "primary",
    }),
    callout: node("ImageCallout", "ROOT", {
      image: { src: "/media/b/two.png", alt: "A team" },
      title: "Work together",
      text: "Comments and presence.",
      cta: { label: "See how", href: "/features" },
      icons: [{ icon: "layers" }],
    }),
    faq: node("FaqList", "ROOT", {
      anchor: "faq",
      title: "Questions",
      items: [
        {
          question: "Is it fast?",
          answer: "Yes.",
          link: { label: "Read more", href: "/speed" },
        },
        { question: "Can I export?", answer: "Any time." },
      ],
    }),
  };
}

const edit = (change: (tree: ContentTree) => void) => {
  const before = page();
  const after = structuredClone(before);
  change(after);
  return contentChanges(before, after);
};
const props = (tree: ContentTree, id: string) =>
  // biome-ignore lint/suspicious/noExplicitAny: a test's loose read of JSON
  (tree[id] as Node).props as Record<string, any>;

test("the role opens only its part of Admin", () => {
  assert.ok(userRoles.includes("content-editor"));
  assert.equal(isContentEditor("content-editor"), true);
  assert.equal(isContentEditor("admin"), false);
  // Every check that opens the whole admin panel stays closed to one.
  assert.equal(opensAdmin("content-editor"), false);
  assert.equal(entersAdmin("content-editor"), true);
  assert.equal(entersAdmin("viewer"), true);
  assert.equal(entersAdmin("user"), false);
});

test("a text change is a content editor's", () => {
  const { changes, issue } = edit((tree) => {
    props(tree, "heading").text = "Build your shop";
    props(tree, "text").text = "In **one** afternoon.";
    props(tree, "text").format = "markdown";
    props(tree, "button").label = "Begin";
  });
  assert.equal(issue, null);
  assert.deepEqual(
    changes.map(({ node, path, value }) => [node, path.join("."), value]),
    [
      ["heading", "text", "Build your shop"],
      ["text", "text", "In **one** afternoon."],
      ["text", "format", "markdown"],
      ["button", "label", "Begin"],
    ],
  );
});

test("an image change is a content editor's", () => {
  const { changes, issue } = edit((tree) => {
    props(tree, "picture").src = "/media/c/three.png";
    props(tree, "picture").alt = "A new screenshot";
    props(tree, "callout").image = { src: "/media/d/four.png", alt: "" };
    // A background picture where there was none.
    props(tree, "hero").image = { src: "/media/e/five.png", alt: "Sky" };
  });
  assert.equal(issue, null);
  assert.deepEqual(
    changes.map(({ node, path }) => `${node}:${path.join(".")}`).sort(),
    [
      "callout:image.alt",
      "callout:image.src",
      "hero:image.alt",
      "hero:image.src",
      "picture:alt",
      "picture:src",
    ],
  );
});

test("adding, removing, swapping or moving a layer is refused", () => {
  const added = edit((tree) => {
    tree.extra = node("Text", "hero", { text: "New" });
    (tree.hero as Node).nodes.push("extra");
  });
  assert.equal(added.issue?.kind, "add");
  assert.deepEqual(added.changes, []);

  const removed = edit((tree) => {
    delete tree.text;
    (tree.hero as Node).nodes = ["heading", "picture", "button"];
  });
  assert.equal(removed.issue?.kind, "remove");

  const swapped = edit((tree) => {
    (tree.text as Node).type = { resolvedName: "Heading" };
  });
  assert.equal(swapped.issue?.kind, "replace");

  const reordered = edit((tree) => {
    (tree.hero as Node).nodes = ["text", "heading", "picture", "button"];
  });
  assert.equal(reordered.issue?.kind, "move");
  assert.match(
    reordered.issue?.message ?? "",
    /move or reorder layers \(Hero\)/,
  );

  const reparented = edit((tree) => {
    (tree.hero as Node).nodes = ["heading", "picture", "button"];
    (tree.ROOT as Node).nodes = ["hero", "text", "callout", "faq"];
    (tree.text as Node).parent = "ROOT";
  });
  assert.equal(reparented.issue?.kind, "move");
});

test("a style change is refused, and a layout change is named as one", () => {
  const colour = edit((tree) => {
    props(tree, "hero").style.desktop.background = "#000000";
  });
  assert.equal(colour.issue?.kind, "styles");
  assert.match(colour.issue?.message ?? "", /styles \(Hero\)/);

  const padding = edit((tree) => {
    props(tree, "hero").style.desktop.padding = "16px";
  });
  assert.equal(padding.issue?.kind, "layout");
  assert.equal(
    padding.issue?.message,
    "Content editors can change words and pictures only, so you can't change a layer's layout (Hero).",
  );

  const phoneWidth = edit((tree) => {
    props(tree, "picture").style.phone = { width: "50%" };
  });
  assert.equal(phoneWidth.issue?.kind, "layout");

  const size = edit((tree) => {
    props(tree, "heading").style.desktop.fontSize = 64;
  });
  assert.equal(size.issue?.kind, "styles");

  const variant = edit((tree) => {
    props(tree, "button").variant = "ghost";
  });
  assert.equal(variant.issue?.kind, "styles");

  const page = edit((tree) => {
    props(tree, "ROOT").background = "#000000";
  });
  assert.equal(page.issue?.kind, "styles");
});

test("a link's target, a tag and a layer's settings are refused", () => {
  assert.equal(
    edit((tree) => {
      props(tree, "button").href = "/elsewhere";
    }).issue?.kind,
    "links",
  );
  assert.equal(
    edit((tree) => {
      props(tree, "heading").tag = "h2";
    }).issue?.kind,
    "settings",
  );
  assert.equal(
    edit((tree) => {
      props(tree, "faq").anchor = "questions";
    }).issue?.kind,
    "links",
  );
  // A text prop's value must stay words.
  assert.equal(
    edit((tree) => {
      props(tree, "heading").text = 5;
    }).issue?.kind,
    "settings",
  );
});

test("hiding, renaming or locking a layer is refused", () => {
  assert.equal(
    edit((tree) => {
      (tree.text as Node).hidden = true;
    }).issue?.kind,
    "hide",
  );
  assert.equal(
    edit((tree) => {
      (tree.hero as Node).custom = { displayName: "Top" };
    }).issue?.kind,
    "rename",
  );
  assert.equal(
    edit((tree) => {
      (tree.hero as Node).custom = { displayName: "Hero", locked: true };
    }).issue?.kind,
    "settings",
  );
});

test("a block with words and settings side by side: only the words change", () => {
  const words = edit((tree) => {
    props(tree, "callout").title = "Work as one";
    props(tree, "callout").cta.label = "Show me";
  });
  assert.equal(words.issue, null);
  assert.equal(words.changes.length, 2);

  const target = edit((tree) => {
    props(tree, "callout").title = "Work as one";
    props(tree, "callout").cta.href = "/pricing";
  });
  assert.equal(target.issue?.kind, "links");
  assert.deepEqual(target.changes, []);

  const icon = edit((tree) => {
    props(tree, "callout").icons[0].icon = "star";
  });
  assert.equal(icon.issue?.kind, "settings");
});

test("a list's items: their words change, the list doesn't grow or shrink", () => {
  const words = edit((tree) => {
    props(tree, "faq").items[1].answer = "Whenever you like.";
    props(tree, "faq").items[0].link.label = "How";
    // An item without a link gets one's words: still words.
    props(tree, "faq").items[1].link = { label: "Export" };
  });
  assert.equal(words.issue, null);
  assert.deepEqual(
    words.changes.map(({ path }) => path.join(".")),
    ["items.0.link.label", "items.1.answer", "items.1.link.label"],
  );

  const more = edit((tree) => {
    props(tree, "faq").items.push({ question: "New?", answer: "Yes." });
  });
  assert.equal(more.issue?.kind, "items");

  const fewer = edit((tree) => {
    props(tree, "faq").items.pop();
  });
  assert.equal(fewer.issue?.kind, "items");

  const linked = edit((tree) => {
    props(tree, "faq").items[0].link.href = "/elsewhere";
  });
  assert.equal(linked.issue?.kind, "links");
});

test("linked layers: their words change, the links between them don't", () => {
  const tree = (): ContentTree => ({
    ROOT: node("Page", null, {}, ["test"]),
    test: node("SplitTest", "ROOT", { experimentId: "x" }, [], {
      linkedNodes: { a: "armA", b: "armB" },
    }),
    armA: node("SplitArm", "test", {}, ["textA"]),
    armB: node("SplitArm", "test", {}, ["textB"]),
    textA: node("Text", "armA", { text: "Control" }),
    textB: node("Text", "armB", { text: "Variant" }),
  });
  const after = tree();
  props(after, "textB").text = "Variant, rewritten";
  const words = contentChanges(tree(), after);
  assert.equal(words.issue, null);
  assert.deepEqual(words.changes, [
    { node: "textB", path: ["text"], value: "Variant, rewritten" },
  ]);

  const relinked = tree();
  (relinked.test as Node).linkedNodes = { a: "armB", b: "armA" };
  assert.equal(contentChanges(tree(), relinked).issue?.kind, "move");

  const test = tree();
  props(test, "test").experimentId = "y";
  assert.equal(contentChanges(tree(), test).issue?.kind, "settings");
});

test("a block from code: its text props change, its choices don't", () => {
  const tree = (): ContentTree => ({
    ROOT: node("Page", null, {}, ["quote"]),
    quote: node("AppBlock", "ROOT", {
      block: "app_quote",
      props: { quote: "Fast.", name: "Priya", tone: "light", rating: 5 },
    }),
  });
  assert.deepEqual(contentPaths(tree().quote as Node), [
    "props.quote",
    "props.name",
    "props.role",
    "props.photo",
  ]);
  const words = tree();
  props(words, "quote").props.quote = "Very fast.";
  assert.equal(contentChanges(tree(), words).issue, null);
  const tone = tree();
  props(tone, "quote").props.tone = "dark";
  assert.equal(contentChanges(tree(), tone).issue?.kind, "styles");
  const rating = tree();
  props(rating, "quote").props.rating = 4;
  assert.equal(contentChanges(tree(), rating).issue?.kind, "settings");
  const block = tree();
  props(block, "quote").block = "app_other";
  assert.equal(contentChanges(tree(), block).issue?.kind, "settings");
});

test("nothing changed is no issue, and no changes", () => {
  assert.deepEqual(contentChanges(page(), page()), {
    changes: [],
    issue: null,
  });
});

test("a block with no words is locked whole", () => {
  const tree = (): ContentTree => ({
    ROOT: node("Page", null, {}, ["icon"]),
    icon: node("Icon", "ROOT", { name: "layers", size: 24 }),
  });
  assert.deepEqual(contentPaths(tree().icon as Node), []);
  const after = tree();
  props(after, "icon").name = "star";
  assert.equal(contentChanges(tree(), after).issue?.kind, "settings");
});

test("a page save: settings and code are refused, the same values pass", () => {
  const current = {
    title: "Home",
    slug: "home",
    description: "",
    headCode: "",
    shareImage: "",
    noindex: false,
    inSiteSearch: true,
    content: page(),
  };
  assert.equal(contentEditorSaveIssue(current, { title: "Home" }), null);
  assert.equal(
    contentEditorSaveIssue(current, { title: "Welcome" })?.kind,
    "page",
  );
  assert.equal(
    contentEditorSaveIssue(current, { slug: "welcome" })?.kind,
    "page",
  );
  assert.equal(
    contentEditorSaveIssue(current, { noindex: true })?.kind,
    "page",
  );
  assert.equal(
    contentEditorSaveIssue(current, { headCode: "<script></script>" })?.kind,
    "code",
  );
  const words = page();
  props(words, "heading").text = "Hello";
  assert.equal(contentEditorSaveIssue(current, { content: words }), null);
  const layout = page();
  props(layout, "hero").style.desktop.padding = "0";
  assert.equal(
    contentEditorSaveIssue(current, { content: layout })?.kind,
    "layout",
  );
});

test("changes found in the editor's copy are made on the stored draft", () => {
  // The editor's copy carries defaults the stored draft doesn't (Craft
  // fills them in on load); only the words go across.
  const stored = page();
  delete props(stored, "button").variant;
  const loaded = page();
  props(loaded, "text").placeholder = "Type here";
  const edited = structuredClone(loaded);
  props(edited, "heading").text = "Hello";
  props(edited, "callout").image.alt = "";
  delete props(edited, "picture").alt;
  props(edited, "hero").image = { src: "/media/f/six.png", alt: "" };
  const { changes, issue } = contentChanges(loaded, edited);
  assert.equal(issue, null);
  const { tree, missed } = applyContentChanges(stored, changes);
  assert.equal(missed, 0);
  assert.equal(props(tree, "heading").text, "Hello");
  assert.equal(props(tree, "callout").image.alt, "");
  assert.equal("alt" in props(tree, "picture"), false);
  assert.deepEqual(props(tree, "hero").image, {
    src: "/media/f/six.png",
    alt: "",
  });
  // Nothing else moved: the stored draft's own props are as they were.
  assert.equal("variant" in props(tree, "button"), false);
  assert.equal("placeholder" in props(tree, "text"), false);
  // And the result is a save a content editor may make.
  assert.equal(contentChanges(stored, tree).issue, null);
  // The stored draft itself is untouched.
  assert.equal(props(stored, "heading").text, "Build your site");

  const gone = applyContentChanges({ ROOT: node("Page", null) }, [
    { node: "heading", path: ["text"], value: "Hi" },
  ]);
  assert.equal(gone.missed, 1);
});

test("paths: list items by place, nothing else", () => {
  assert.equal(
    isContentPath(["items.*.question"], ["items", 3, "question"]),
    true,
  );
  assert.equal(
    isContentPath(["items.*.question"], ["items", "x", "question"]),
    false,
  );
  assert.equal(isContentPath(["items.*.question"], ["items", 3]), false);
  assert.deepEqual(
    contentPathsOf([
      { type: "text", key: "title" },
      { type: "text", key: "anchor" },
      { type: "text", key: "source" },
      { type: "text", key: "url", parse: () => null },
      { type: "markdown", key: "body" },
      { type: "link", key: "cta" },
      { type: "href", key: "href" },
      { type: "image", key: "image" },
      { type: "image", key: "", srcOnly: false },
      { type: "image", key: "logo", srcOnly: true },
      { type: "choice", key: "tone" },
      {
        type: "list",
        key: "items",
        fields: [
          { type: "text", key: "source" },
          { type: "icon", key: "icon" },
        ],
      },
    ]),
    [
      "title",
      "body",
      "cta.label",
      "image.src",
      "image.alt",
      "src",
      "alt",
      "logo",
      "items.*.source",
    ],
  );
  // Site blocks come from the registry (checked by the web's tests).
  assert.ok(siteBlockContent.FaqList?.includes("items.*.question"));
  assert.ok(!siteBlockContent.FaqList?.includes("anchor"));
});
