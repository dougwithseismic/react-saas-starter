import { answerOutline } from "@repo/contracts";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { answersHead } from "../src/features/answers/head";
import { AnswerMarkdown } from "../src/features/answers/markdown";

describe("answers head", () => {
  it("adds the feed link to the shared page head", () => {
    const head = answersHead({
      origin: "https://example.com/",
      path: "/answers/how-much",
      title: "How much? | Acme",
      description: "It depends.",
      type: "article",
      structuredData: [{ "@type": "Article", headline: "How much?" }],
    });
    expect(head.links).toEqual([
      { rel: "canonical", href: "https://example.com/answers/how-much" },
      {
        rel: "alternate",
        type: "application/rss+xml",
        title: "Answers",
        href: "https://example.com/answers/rss.xml",
      },
    ]);
    expect(head.meta).toContainEqual({ title: "How much? | Acme" });
    expect(head.meta).toContainEqual({
      property: "og:url",
      content: "https://example.com/answers/how-much",
    });
    // JSON-LD rides in meta, which the server writes into the first response.
    expect(head.meta).toContainEqual({
      "script:ld+json": { "@type": "Article", headline: "How much?" },
    });
  });

  it("keeps search results out of the index and makes a photo absolute", () => {
    const head = answersHead({
      origin: "https://example.com",
      path: "/answers",
      title: "Answers",
      description: "",
      image: "/people/sam.png",
      noindex: true,
    });
    expect(head.meta).toContainEqual({ name: "robots", content: "noindex" });
    expect(head.links.map((link) => link.rel)).toEqual(["alternate"]);
    expect(head.meta).toContainEqual({
      property: "og:image",
      content: "https://example.com/people/sam.png",
    });
  });
});

describe("answer markdown", () => {
  it("gives headings the ids the outline lists, and opens outside links in a new tab", () => {
    const body =
      "# Stray top\n\n## Set *up*\n\nSee [docs](https://docs.example).\n\n### Details\n\n## Set up\n\n| A | B |\n| - | - |\n| 1 | 2 |";
    const { container } = render(<AnswerMarkdown body={body} />);
    const ids = [...container.querySelectorAll("h2[id], h3[id]")].map(
      (node) => node.id,
    );
    expect(ids).toEqual(answerOutline(body).map((item) => item.id));
    expect(ids).toEqual(["set-up", "details", "set-up-1"]);
    // The question is the page's h1, so a # in the body is a section.
    expect(container.querySelector("h1")).toBeNull();
    expect(
      screen.getAllByRole("heading", { name: "Set up", level: 2 }),
    ).toHaveLength(2);
    const link = screen.getByRole("link", { name: "docs" });
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    expect(screen.getByRole("table")).toBeVisible();
  });

  it("drops raw HTML", () => {
    const { container } = render(
      <AnswerMarkdown
        body={'Hi <script>alert(1)</script><img src=x onerror="x">'}
      />,
    );
    expect(container.querySelector("script")).toBeNull();
    expect(container.querySelector("img")).toBeNull();
  });
});
