import assert from "node:assert/strict";
import test from "node:test";
import {
  appBlockContentPaths,
  applyContentChanges,
  type ContentTree,
  contentChanges,
  contentEditorPublish,
  contentEditorSave,
  contentEditorSaveIssue,
  contentPaths,
  contentPathsOf,
  defineAppBlock,
  describeAppBlocks,
  entersAdmin,
  isContentEditor,
  isContentPath,
  keepsLinkTargets,
  libraryPictureId,
  opensAdmin,
  picturePaths,
  picturePathsOf,
  possibleLinkTargets,
  shownWords,
  siteBlockContent,
  siteBlockPictures,
  userRoles,
} from "@repo/contracts";
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../../src/lib/context.js";
import type { Logger } from "../../src/lib/logger.js";
import { requireAdmin } from "../../src/middleware/admin.js";
import { errorHandler } from "../../src/middleware/error-handler.js";
import type { Auth } from "../../src/modules/auth/auth.js";

// PRD 83, part B: a content editor changes words and pictures only. The
// server holds every page save of theirs to `contentChanges`; the routes
// are tested against a database in tests/integration/content-editor.test.ts.

type Node = ContentTree[string];
/** A file in the media library, by one hex digit repeated as its id. */
const library = (digit: string, file = "original.webp") =>
  `/media/${digit.repeat(32)}/${file}`;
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
      src: library("a"),
      alt: "The editor",
      style: { desktop: { width: "100%" } },
    }),
    button: node("Button", "hero", {
      label: "Start",
      href: "/sign-up",
      variant: "primary",
    }),
    callout: node("ImageCallout", "ROOT", {
      image: { src: library("b"), alt: "A team" },
      title: "Work together",
      text: "Comments and [presence](/presence).",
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
    props(tree, "button").label = "Begin";
  });
  assert.equal(issue, null);
  assert.deepEqual(
    changes.map(({ node, path, value }) => [node, path.join("."), value]),
    [
      ["heading", "text", "Build your shop"],
      ["text", "text", "In **one** afternoon."],
      ["button", "label", "Begin"],
    ],
  );
  // Whether a text is formatted stays as it is.
  assert.equal(
    edit((tree) => {
      props(tree, "text").format = "markdown";
    }).issue?.kind,
    "settings",
  );
});

test("an image change is a content editor's, to a picture in the library", () => {
  const { changes, issue } = edit((tree) => {
    props(tree, "picture").src = library("c", "photo.png");
    props(tree, "picture").alt = "A new screenshot";
    props(tree, "callout").image = { src: library("d"), alt: "" };
  });
  assert.equal(issue, null);
  assert.deepEqual(
    changes.map(({ node, path, picture }) => [
      `${node}:${path.join(".")}`,
      picture ?? false,
    ]),
    [
      ["picture:src", true],
      ["picture:alt", false],
      ["callout:image.src", true],
      ["callout:image.alt", false],
    ],
  );
  // Anywhere else, or something that only ends like a library address, is
  // refused: another site, a data URL, a script, another path here.
  for (const src of [
    "https://example.com/photo.png",
    `https://example.com${library("c")}`,
    `//example.com${library("c")}`,
    "data:image/png;base64,AAAA",
    "javascript:alert(1)",
    "/media/c/three.png",
    "/uploads/photo.png",
    `${library("c")}#x`,
  ]) {
    const found = edit((tree) => {
      props(tree, "picture").src = src;
    });
    assert.equal(found.issue?.kind, "pictures", src);
    assert.equal(
      found.issue?.message,
      "Content editors can change words and pictures only, so you can't use a picture from outside the media library (Image).",
    );
  }
  // An address that was there already can stay, whatever it is.
  const kept = page();
  props(kept, "picture").src = "https://example.com/old.png";
  const after = structuredClone(kept);
  props(after, "picture").alt = "Old";
  assert.equal(contentChanges(kept, after).issue, null);
  assert.equal(
    libraryPictureId(library("e", "original.webp?v=3")),
    "e".repeat(32),
  );
  assert.deepEqual(picturePaths(page().picture as Node), ["src"]);
  assert.deepEqual(picturePaths(page().callout as Node), ["image.src"]);
});

test("words and pictures change where there are some, and aren't added or taken away", () => {
  // A background picture where there was none.
  assert.equal(
    edit((tree) => {
      props(tree, "hero").image = { src: library("e"), alt: "Sky" };
    }).issue?.kind,
    "parts",
  );
  // A picture's alt text taken away.
  assert.equal(
    edit((tree) => {
      delete props(tree, "picture").alt;
    }).issue?.kind,
    "parts",
  );
  // An empty string is still words.
  assert.equal(
    edit((tree) => {
      props(tree, "text").text = "";
    }).issue,
    null,
  );
  // A list item's link where it had none, or a key of their own.
  assert.equal(
    edit((tree) => {
      props(tree, "faq").items[1].link = { label: "Export" };
    }).issue?.kind,
    "parts",
  );
  assert.equal(
    edit((tree) => {
      props(tree, "faq").items[0].extra = "x";
    }).issue?.kind,
    "settings",
  );
  // Words stay strings: not a number, an object or a list of them.
  for (const value of [5, { text: "x" }, ["x"], null])
    assert.equal(
      edit((tree) => {
        props(tree, "heading").text = value;
      }).issue?.kind,
      "settings",
      JSON.stringify(value),
    );
  // A list stays a list, never an object with the same keys.
  assert.equal(
    edit((tree) => {
      const items = props(tree, "faq").items as unknown[];
      props(tree, "faq").items = { ...items };
    }).issue?.kind,
    "settings",
  );
  // An object on the way to words stays one.
  assert.equal(
    edit((tree) => {
      props(tree, "callout").cta = "See how";
    }).issue?.kind,
    "settings",
  );
});

test("links in the words: their words change, where they go doesn't", () => {
  const words = (text: string) =>
    edit((tree) => {
      props(tree, "callout").text = text;
    });
  // The link's words, or the words around it.
  assert.equal(words("Comments and [who's here](/presence).").issue, null);
  assert.equal(words("Work together: [presence](/presence).").issue, null);
  // A link taken out is fine.
  assert.equal(words("Comments and presence.").issue, null);
  // A new one, or the same one going somewhere else, isn't, however it's
  // written.
  for (const text of [
    "Comments and [presence](/elsewhere).",
    "Comments and [presence](/presence) and [more](https://example.com).",
    "Comments and [presence](</presence> ) [x](<https://evil.test>).",
    "Comments and [presence][p].\n\n[p]: https://example.com",
    "Comments and <https://example.com>.",
    "Comments, presence and https://example.com.",
    "Comments, presence and www.example.com.",
    "Write to <someone@example.com>.",
    "Write to someone@example.com.",
    'Comments <a href="https://example.com">here</a>.',
    "![A picture](https://example.com/p.png)",
    '::video{src="media:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}',
  ]) {
    const found = words(text);
    assert.equal(found.issue?.kind, "links", text);
    assert.match(found.issue?.message ?? "", /can't change where a link goes/);
  }
  // Read loosely: more than the page would link counts, never less.
  const targets = possibleLinkTargets(
    '[a](/x "Title") and [b](<y z>) and <mailto:m@n.io>',
  );
  for (const target of ["/x", "y z", "mailto:m@n.io", "m@n.io"])
    assert.ok(targets.has(target), target);
  assert.ok(!targets.has("Title"));
  assert.equal(keepsLinkTargets("[a](/x) [b](/y)", "[b](/y)"), true);
  assert.equal(keepsLinkTargets("[a](/x)", "[a](/x) [b](/x)"), true);
});

test("a Markdown field's links are read as the site reads them", () => {
  const before = "Read [the guide](https://good.test) first.";
  const tree = (markdown: string): ContentTree => ({
    ROOT: node("Page", null, {}, ["article"]),
    article: node("Article", "ROOT", { title: "The guide", markdown }),
  });
  const write = (markdown: string) =>
    contentChanges(tree(before), tree(markdown));
  // The words around a link change, and so may how it's written.
  assert.equal(write("Read [our guide](https://good.test) first.").issue, null);
  assert.equal(
    write("Read [the guide][1] first.\n\n[1]: https://good.test").issue,
    null,
  );
  // GFM makes each of these a new link or picture, where no pattern of
  // ours would: an address after a digit or an underscore, a www. one, one
  // whose host is after a quote, and a reference defined on the next line,
  // with an entity, in a quote or under an escaped label.
  for (const markdown of [
    `${before} 1https://evil.test`,
    `${before} _https://evil.test_`,
    `${before} _www.evil.test_`,
    `${before} https://good.test'@evil.test`,
    "Read [the guide][1] first.\n\n[1]:\n//evil.test/x",
    "Read [the guide][1] first.\n\n[1]:\nhttps&#58;//evil.test/x",
    "Read [the guide][1] first.\n\n> [1]: //evil.test/x",
    "Read [a\\]] first.\n\n[a\\]]: //evil.test/x",
    `${before} ![x][1]\n\n[1]:\n//tracker.test/p.gif`,
  ]) {
    assert.equal(keepsLinkTargets(before, markdown), false, markdown);
    const found = write(markdown);
    assert.equal(found.issue?.kind, "links", markdown);
    assert.deepEqual(found.changes, [], markdown);
  }
});

test("words are read as the site shows them: plan tokens filled in, an Article trimmed", () => {
  // Free has no yearly price, so this token fills in empty.
  const empty = "{plan.free.yearly}";
  assert.equal(shownWords(empty), "");
  const text = "Read [the guide](/guide) first.";
  const article = "Read [the guide](https://good.test) first.";
  const tree = (words: string, markdown: string): ContentTree => ({
    ROOT: node("Page", null, {}, ["text", "article"]),
    text: node("Text", "ROOT", { text: words, format: "markdown" }),
    article: node("Article", "ROOT", { title: "The guide", markdown }),
  });
  const write = (words: string, markdown: string) =>
    contentChanges(tree(text, article), tree(words, markdown));
  // Rewording around a link, a plan token that fills in, spaces either end.
  for (const [words, markdown] of [
    ["Read [our guide](/guide) first.", `Read [our guide](https://good.test).`],
    [`${text} From {plan.team.price}.`, `${article} From {plan.team.price}.`],
    [`  ${text}  `, `    ${article}\n\n`],
  ] as const) {
    const found = write(words, markdown);
    assert.equal(found.issue, null, `${words} | ${markdown}`);
    assert.equal(found.changes.length, 2);
  }
  // A token that fills in empty joins pieces into a link, and the trim
  // makes an indented line (code as stored) a reference definition.
  const refused: [string, string][] = [
    [`${text} [Offer]${empty}(https:${empty}//evil.test/x)`, article],
    [text, `${article} [deal]${empty}(//evil.test/deal)`],
    [text, `${article} https:${empty}//evil.test/auto`],
    [text, `${article} www${empty}.evil.test`],
    [text, `${article} ![x]${empty}(https:${empty}//evil.test/p.gif)`],
    [text, `${empty}[a]: //tracker.test/p.gif\n\n${article} ![a]`],
    [text, `    [a]: //tracker.test/p.gif\n\n${article} ![a]`],
    [text, `    [a]: https&#58;//evil.test/p.gif\n\n${article} ![a]`],
  ];
  for (const [words, markdown] of refused) {
    const [was, now] = words === text ? [article, markdown] : [text, words];
    assert.equal(keepsLinkTargets(was, now), false, now);
    const found = write(words, markdown);
    assert.equal(found.issue?.kind, "links", now);
    assert.deepEqual(found.changes, [], now);
  }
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
  });
  assert.equal(words.issue, null);
  assert.deepEqual(
    words.changes.map(({ path }) => path.join(".")),
    ["items.0.link.label", "items.1.answer"],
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
  assert.deepEqual(picturePaths(tree().quote as Node), ["props.photo"]);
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

test("a block from code: a text prop named like an address or an id isn't words", () => {
  const [card] = describeAppBlocks([
    defineAppBlock({
      name: "app_video_card",
      title: "Video card",
      description: "A video with words beside it.",
      props: z.object({
        title: z.string(),
        notes: z.string().meta({ field: "markdown" }),
        videoUrl: z.string(),
        slug: z.string(),
        formId: z.string().meta({ field: "multiline" }),
        poster: z.string().default("").meta({ field: "image" }),
        steps: z
          .array(z.object({ label: z.string(), pdfDownload: z.string() }))
          .default([]),
      }),
      example: {
        title: "Watch",
        notes: "",
        videoUrl: "https://video.test/1",
        slug: "watch",
        formId: "form_1",
      },
    }),
  ]).values();
  assert.ok(card);
  assert.deepEqual(appBlockContentPaths(card.fields), [
    "props.title",
    "props.notes",
    "props.poster",
    "props.steps.*.label",
  ]);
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
  props(words, "picture").src = library("f");
  assert.deepEqual(contentEditorSave(current, { content: words }), {
    issue: null,
    pictures: ["f".repeat(32)],
  });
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
  delete props(stored, "picture").alt;
  const loaded = page();
  props(loaded, "text").placeholder = "Type here";
  const edited = structuredClone(loaded);
  props(edited, "heading").text = "Hello";
  props(edited, "callout").image.alt = "";
  // Alt text the editor filled in on load, which the stored draft hasn't.
  props(edited, "picture").alt = "A screenshot";
  const { changes, issue } = contentChanges(loaded, edited);
  assert.equal(issue, null);
  const { tree, missed, made } = applyContentChanges(stored, changes);
  // Never added: it's missed, and the rest are made.
  assert.equal(missed, 1);
  assert.deepEqual(
    made.map(({ node, path }) => `${node}:${path.join(".")}`),
    ["heading:text", "callout:image.alt"],
  );
  assert.equal(props(tree, "heading").text, "Hello");
  assert.equal(props(tree, "callout").image.alt, "");
  assert.equal("alt" in props(tree, "picture"), false);
  // Nothing else moved: the stored draft's own props are as they were.
  assert.equal("variant" in props(tree, "button"), false);
  assert.equal("placeholder" in props(tree, "text"), false);
  // And the result is a save a content editor may make.
  assert.equal(contentChanges(stored, tree).issue, null);
  // The stored draft itself is untouched.
  assert.equal(props(stored, "heading").text, "Build your site");

  // No layer, no parent, or something other than words there: missed,
  // and nothing made on the way.
  const missing = applyContentChanges(page(), [
    { node: "gone", path: ["text"], value: "Hi" },
    { node: "hero", path: ["image", "alt"], value: "Sky" },
    { node: "faq", path: ["items", 5, "answer"], value: "No" },
    { node: "faq", path: ["items", 0, "link"], value: "x" },
  ]);
  assert.equal(missing.missed, 4);
  assert.deepEqual(missing.made, []);
  assert.equal("image" in props(missing.tree, "hero"), false);
  assert.equal(props(missing.tree, "faq").items.length, 2);
});

test("with all, the changes that are theirs come back beside the first that isn't", () => {
  const before = page();
  const after = structuredClone(before);
  props(after, "heading").text = "Hello";
  props(after, "hero").style.desktop.padding = "0";
  props(after, "callout").title = "Together";
  props(after, "callout").text = "See [more](https://example.com).";
  props(after, "picture").src = "https://example.com/x.png";
  const strict = contentChanges(before, after);
  assert.equal(strict.issue?.kind, "layout");
  assert.deepEqual(strict.changes, []);
  const all = contentChanges(before, after, { all: true });
  assert.equal(all.issue?.kind, "layout");
  assert.deepEqual(
    all.changes.map(({ node, path }) => `${node}:${path.join(".")}`),
    ["heading:text", "callout:title"],
  );
});

test("publishing: only a live page, and only its words and pictures", () => {
  const live = { title: "Home", description: "", content: page() };
  const draft = {
    ...live,
    headCode: "",
    shareImage: "",
    noindex: false,
    inSiteSearch: true,
    content: page(),
  };
  // Never published: an admin's.
  assert.equal(contentEditorPublish(draft, null).may, false);
  assert.deepEqual(contentEditorPublish(draft, live), {
    may: true,
    pictures: [],
  });
  const words = structuredClone(draft);
  props(words.content, "heading").text = "Hello";
  props(words.content, "picture").src = library("9");
  assert.deepEqual(contentEditorPublish(words, live), {
    may: true,
    pictures: ["9".repeat(32)],
  });
  // Anything an admin changed beyond words and pictures since, or a page
  // setting: an admin publishes it.
  const layout = structuredClone(draft);
  props(layout.content, "hero").style.desktop.padding = "0";
  assert.equal(contentEditorPublish(layout, live).may, false);
  const outside = structuredClone(draft);
  props(outside.content, "picture").src = "https://example.com/p.png";
  assert.equal(contentEditorPublish(outside, live).may, false);
  for (const change of [
    { title: "Welcome" },
    { description: "New" },
    { headCode: "<script></script>" },
    { shareImage: "/share.png" },
    { noindex: true },
    { inSiteSearch: false },
  ])
    assert.equal(
      contentEditorPublish({ ...draft, ...change }, live).may,
      false,
      JSON.stringify(change),
    );
  // The live copy leaves defaults out; the draft's columns have them.
  assert.equal(
    contentEditorPublish(
      { ...draft, headCode: null, shareImage: null, noindex: null },
      { ...live, inSiteSearch: true },
    ).may,
    true,
  );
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
  // Addresses, ids, slugs and downloads aren't words, whatever they're
  // called.
  assert.deepEqual(
    contentPathsOf([
      { type: "text", key: "slug" },
      { type: "text", key: "id" },
      { type: "text", key: "download" },
      { type: "text", key: "formId" },
      { type: "text", key: "videoUrl" },
      { type: "text", key: "pdfDownload" },
      { type: "text", key: "paid" },
    ]),
    ["paid"],
  );
  assert.deepEqual(
    picturePathsOf([
      { type: "image", key: "image" },
      { type: "image", key: "logo", srcOnly: true },
      { type: "list", key: "cards", fields: [{ type: "image", key: "image" }] },
    ]),
    ["image.src", "logo", "cards.*.image.src"],
  );
  // Site blocks come from the registry (checked by the web's tests).
  assert.ok(siteBlockContent.FaqList?.includes("items.*.question"));
  assert.ok(!siteBlockContent.FaqList?.includes("anchor"));
  // A gated download's file is named by its slug: an admin's.
  assert.ok(siteBlockContent.GatedDownload?.includes("title"));
  assert.ok(!siteBlockContent.GatedDownload?.includes("download"));
  assert.deepEqual(siteBlockPictures.GatedDownload, ["image.src"]);
});

test("an admin route mounted on its own refuses a content editor with the role's code", async () => {
  // As if the global guard weren't in front: `requireAdmin` asks the same
  // question and answers the same way.
  const auth = {
    api: {
      getSession: async () => ({
        session: { id: "session_1" },
        user: { id: "user_1", role: "content-editor" },
      }),
    },
  } as unknown as Auth;
  const app = new Hono<AppEnv>();
  app.onError(errorHandler({ error() {}, warn() {} } as unknown as Logger));
  app.use("/api/admin/*", requireAdmin(auth));
  app.get("/api/admin/pages", (c) => c.json({ ok: true }));
  app.get("/api/admin/users", (c) => c.json({ ok: true }));
  const request = (path: string) =>
    app.request(path, { headers: { cookie: "session=1" } });

  assert.equal((await request("/api/admin/pages")).status, 200);
  const closed = await request("/api/admin/users");
  assert.equal(closed.status, 403);
  const body = (await closed.json()) as { error: { code: string } };
  assert.equal(body.error.code, "CONTENT_EDITOR");
});
