// @vitest-environment node
/*
 * A translated page rendered on the server (PRD 54): its language on
 * <html>, its own canonical, hreflang for every language with x-default,
 * and the footer's language switcher, from the real render bundle with the
 * API answered in-process.
 */
import {
  siteTemplate,
  starterPageContent,
  templateContent,
} from "@repo/contracts";
import { describe, expect, it } from "vitest";
import { render } from "../src/entry-server";

const now = "2026-11-29T10:00:00.000Z";
const footer = siteTemplate.find((page) => page.slug === "site-footer");
const alternates = [
  { language: "en", path: "/pricing", isDefault: true },
  { language: "fr", path: "/fr/pricing", isDefault: false },
  { language: "pt-br", path: "/pt-br/pricing", isDefault: false },
];

function api(requested: string[]) {
  return async (path: string) => {
    requested.push(path);
    const url = new URL(path, "http://ssr.local");
    if (
      url.pathname === "/api/pages" &&
      url.searchParams.get("path") === "/fr/pricing"
    )
      return Response.json({
        page: {
          slug: "pricing",
          title: "Tarifs",
          description: "Nos formules",
          content: starterPageContent("Tarifs"),
          publishedAt: now,
        },
        header: null,
        footer: footer && {
          slug: "site-footer",
          title: "Footer",
          description: "",
          content: templateContent(footer),
          publishedAt: now,
        },
        experiments: [],
        personalised: false,
        language: "fr",
        path: "/fr/pricing",
        alternates,
      });
    return Response.json({ error: "Not found" }, { status: 404 });
  };
}

describe("a translated page's server render", () => {
  it("says its language and links every language", async () => {
    const requested: string[] = [];
    const result = await render({
      url: "/fr/pricing",
      origin: "https://example.com",
      fetch: api(requested),
    });
    expect(result.status).toBe(200);
    expect(result.lang).toBe("fr");
    expect(result.head.links).toEqual(
      expect.arrayContaining([
        { rel: "canonical", href: "https://example.com/fr/pricing" },
        {
          rel: "alternate",
          hrefLang: "en",
          href: "https://example.com/pricing",
        },
        {
          rel: "alternate",
          hrefLang: "fr",
          href: "https://example.com/fr/pricing",
        },
        {
          rel: "alternate",
          hrefLang: "pt-BR",
          href: "https://example.com/pt-br/pricing",
        },
        {
          rel: "alternate",
          hrefLang: "x-default",
          href: "https://example.com/pricing",
        },
      ]),
    );
    expect(
      result.head.meta.some(
        (entry) =>
          "property" in entry &&
          entry.property === "og:locale" &&
          entry.content === "fr_FR",
      ),
    ).toBe(true);
    expect(result.html).toContain("Tarifs");
    // The footer's switcher links each language, the current one marked.
    expect(result.html).toMatch(/<nav aria-label="Language"/);
    expect(result.html).toContain(
      '<a href="/fr/pricing" hrefLang="fr" lang="fr" aria-current="page"',
    );
    expect(result.html).toContain(
      '<a href="/pt-br/pricing" hrefLang="pt-BR" lang="pt-BR"',
    );
    expect(result.html).toContain(">Français</a>");
  });
});
