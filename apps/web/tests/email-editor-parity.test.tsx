/*
 * The email editor's canvas draws what the server sends (PRD 146): a tree
 * with every block, drawn by the canvas's Craft components, has the same
 * markup as the server's renderers draw for it, once the canvas's own
 * wrappers (one per block, to select and drag it) are taken off.
 */
import { Editor, Frame } from "@craftjs/core";
import {
  defaultEmailDesign,
  type EmailCardData,
  type EmailDesign,
  type EmailTree,
  emailCardKey,
  emailTreeBuilder,
  emailTreeFooter,
  emailTreeFromMarkdown,
  emailTreeFromTemplateHtml,
  emailTreeRoot,
  emailTreeView,
  fillEmailTree,
} from "@repo/contracts";
import {
  designedFooterNote,
  designedParts,
  FooterLines,
  LookContext,
  lookOf,
  Words,
} from "@repo/emails/canvas";
import { act, render } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { emailResolver } from "../src/features/email-editor/blocks";
import {
  canvasKit,
  EmailCardsContext,
  EmailFrameContext,
  type EmailFrameInfo,
} from "../src/features/email-editor/canvas";

const origin = "https://acme.example";

const design: EmailDesign = {
  ...defaultEmailDesign,
  footer: {
    postalAddress: "1 High Street, London",
    socials: [{ network: "x", url: "https://x.com/acme" }],
  },
};

const card: EmailCardData = {
  title: "How we price",
  detail: "What we charge, and why.",
  image: { src: "/media/price.png", alt: "A price tag" },
  path: "/blog/how-we-price",
  action: "Read the post",
};
const cards = { [emailCardKey({ kind: "post", ref: "how-we-price" })]: card };

/** Every block: sections on each ground, a row of columns, a card, a note. */
function everyBlock(): EmailTree {
  const { tree, add, footer } = emailTreeBuilder();
  const first = add("EmailSection", emailTreeRoot, {
    ground: "card",
    padding: "medium",
  });
  add("EmailHeading", first, {
    text: "Spring is here",
    level: "h1",
    align: "left",
  });
  add("EmailText", first, {
    text: "Everything is **twenty percent** off, [until Sunday](https://acme.example/sale).\n\nA second paragraph.",
    style: "body",
    align: "left",
  });
  add("EmailButton", first, {
    label: "Shop the sale",
    href: "https://acme.example/sale",
    align: "center",
    width: "auto",
  });
  add("EmailImage", first, {
    src: "/media/hero.png",
    alt: "The spring range",
    href: "",
    size: "full",
    align: "center",
  });
  add("EmailDivider", first, {});
  add("EmailSpacer", first, { size: "medium" });
  const row = add("EmailColumns", first, {});
  const left = add("EmailColumn", row, {});
  const right = add("EmailColumn", row, {});
  add("EmailText", left, {
    text: "On the left.",
    style: "body",
    align: "left",
  });
  add("EmailImage", right, {
    src: "https://images.example/right.png",
    alt: "On the right",
    href: "https://acme.example/right",
    size: "full",
    align: "center",
  });
  add("EmailCard", first, { kind: "post", ref: "how-we-price" });
  const second = add("EmailSection", emailTreeRoot, {
    ground: "accent",
    padding: "large",
  });
  add("EmailHeading", second, {
    text: "On the accent",
    level: "h2",
    align: "center",
  });
  add("EmailText", second, {
    text: "A quote, as a review might be.",
    style: "quote",
    align: "center",
  });
  add("EmailSocial", second, { align: "center" });
  footer({
    text: "Sent with care. [Read our terms](/terms).",
    align: "center",
  });
  return tree;
}

const frame: EmailFrameInfo = {
  view: "desktop",
  design,
  origin,
  siteName: "Acme",
  reason: "You're getting this because you subscribed to Acme.",
  links: [
    { href: "#", label: "Manage what you get" },
    { href: "#", label: "Unsubscribe" },
  ],
  postalAddress: "",
  variables: [],
};

/**
 * The canvas's wrappers off, then the markup written out the same way
 * whoever drew it: attributes in order, and each style as the properties
 * it sets (React and the server's HTML write the same style in a
 * different order).
 */
function normalise(root: Element) {
  for (const wrapper of [...root.querySelectorAll("div[data-email-node]")])
    wrapper.replaceWith(...wrapper.childNodes);
  for (const element of [...root.querySelectorAll("[data-email-node]")])
    element.removeAttribute("data-email-node");
  const write = (node: Node): string => {
    if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? "";
    if (node.nodeType !== Node.ELEMENT_NODE) return "";
    const element = node as HTMLElement;
    const attributes = [...element.attributes]
      .map((attribute) => {
        if (attribute.name !== "style")
          return `${attribute.name}="${attribute.value}"`;
        const set = [...Array(element.style.length).keys()]
          .map((index) => element.style.item(index))
          .sort()
          .map((name) => `${name}:${element.style.getPropertyValue(name)}`);
        return `style="${set.join(";")}"`;
      })
      .sort();
    const tag = element.tagName.toLowerCase();
    const inner = [...element.childNodes].map(write).join("");
    return `<${[tag, ...attributes].join(" ")}>${inner}</${tag}>`;
  };
  return [...root.childNodes].map(write).join("");
}

/** An account email's message, as the server writes it and the canvas samples it. */
const message = <Words body={"Thanks for writing in.\n\nWe've fixed it."} />;

function serverMarkup(tree: EmailTree) {
  const look = lookOf(design);
  const kit = {
    ...canvasKit({ origin, cards, design }),
    message: () => message,
  };
  const footer = emailTreeFooter(tree);
  const html = renderToStaticMarkup(
    <LookContext.Provider value={look}>
      <div data-part="sections">{designedParts(emailTreeView(tree), kit)}</div>
      <div data-part="footer">
        <FooterLines
          brand={{ origin }}
          look={look}
          reason={frame.reason}
          reasonLink={false}
          links={frame.links}
          address={design.footer.postalAddress}
          note={footer ? designedFooterNote(footer.text, kit) : null}
          align={footer?.align ?? "center"}
        />
      </div>
    </LookContext.Provider>,
  );
  const holder = document.createElement("div");
  holder.innerHTML = html;
  return {
    sections: normalise(
      holder.querySelector("[data-part=sections]") as Element,
    ),
    footer: normalise(holder.querySelector("[data-part=footer]") as Element),
  };
}

async function canvasMarkup(tree: EmailTree) {
  const view = render(
    <EmailFrameContext.Provider value={{ ...frame, message }}>
      <EmailCardsContext.Provider value={{ cards, loading: false }}>
        <Editor resolver={emailResolver} enabled={false}>
          <Frame data={JSON.stringify(tree)} />
        </Editor>
      </EmailCardsContext.Provider>
    </EmailFrameContext.Provider>,
  );
  await act(async () => {});
  const root = view.container.querySelector("[data-email-root]");
  if (!root) throw new Error("The canvas drew no email");
  // The sections sit in the card after the logo; the footer after the card.
  const sections = [
    ...root.querySelectorAll(
      `div[data-email-node="${tree[emailTreeRoot]?.nodes.join('"], div[data-email-node="')}"]`,
    ),
  ];
  const footerId = tree[emailTreeRoot]?.linkedNodes?.footer as string;
  const footer = root.querySelector(`div[data-email-node="${footerId}"]`);
  const holder = document.createElement("div");
  for (const section of sections) holder.append(section.cloneNode(true));
  const footerHolder = document.createElement("div");
  if (footer) footerHolder.append(footer.cloneNode(true));
  const markup = {
    sections: normalise(holder),
    footer: normalise(footerHolder),
  };
  view.unmount();
  return markup;
}

describe("the email editor's canvas", () => {
  it("draws every block as the server sends it", async () => {
    const tree = everyBlock();
    const canvas = await canvasMarkup(tree);
    const server = serverMarkup(tree);
    // Something of each block is there, so equal can't mean both empty.
    for (const words of [
      "Spring is here",
      "twenty percent",
      "Shop the sale",
      "The spring range",
      "On the left.",
      "How we price",
      "On the accent",
      "x.com/acme",
    ])
      expect(server.sections).toContain(words);
    expect(canvas.sections).toBe(server.sections);
    expect(server.footer).toContain("Read our terms");
    expect(canvas.footer).toBe(server.footer);
  });

  it("draws a newsletter post's design, made from its Markdown, as the server sends it", async () => {
    // A post designed on the canvas (PRD 146, part C) starts from its words.
    const tree = emailTreeFromMarkdown(
      [
        "## Notes from our first renewal season",
        "Renewal emails went out **thirty days** early, [as planned](/newsletter/plans).",
        "> Renewals are a second sale.",
        "![A desk calendar](/media/renewal.png)",
        "::button[Read the plans](/pricing)",
        '::card[]{post="how-we-price"}',
        ":::columns\nOn the left.\n+++\nOn the right.\n:::",
        "---",
      ].join("\n\n"),
    );
    const canvas = await canvasMarkup(tree);
    const server = serverMarkup(tree);
    for (const words of [
      "Notes from our first renewal season",
      "thirty days",
      "Renewals are a second sale.",
      "A desk calendar",
      "Read the plans",
      "How we price",
      "On the right.",
    ])
      expect(server.sections).toContain(words);
    expect(canvas.sections).toBe(server.sections);
    expect(canvas.footer).toBe(server.footer);
  });

  it("draws an account email's design, made from its template, as the server sends it", async () => {
    // An account email on the canvas (PRD 146, part C): its template's
    // words become blocks, the action button and the message locked; as it
    // sends, each {{name}} is filled and the message drawn in its place.
    const made = emailTreeFromTemplateHtml(
      [
        "<h1>Reset your password</h1>",
        "<p>Hi {{name}}, someone asked to reset the password for <strong>{{email}}</strong>.</p>",
        '<a href="{{url}}">Choose a new password</a>',
        "<p>{{body}}</p>",
        "<blockquote>Not you? You can ignore this email.</blockquote>",
        "<hr>",
      ].join(""),
    );
    const values: Record<string, string> = {
      name: "Sam",
      email: "sam@example.com",
      url: "https://acme.example/reset?token=abc",
    };
    const tree = fillEmailTree(made, (value) =>
      value.replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (whole, name: string) =>
        name in values ? (values[name] as string) : whole,
      ),
    );
    const canvas = await canvasMarkup(tree);
    const server = serverMarkup(tree);
    for (const words of [
      "Reset your password",
      "sam@example.com",
      "Choose a new password",
      "https://acme.example/reset?token=abc",
      "fixed it.",
      "Not you?",
    ])
      expect(server.sections).toContain(words);
    expect(canvas.sections).toBe(server.sections);
    expect(canvas.footer).toBe(server.footer);
  });
});
