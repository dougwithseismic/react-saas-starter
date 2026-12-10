import { describe, expect, it } from "vitest";
import { linksSearch } from "../src/features/admin/search";
import {
  linkName,
  linkPath,
  shortDomainOf,
} from "../src/features/links/shared";

// PRD 148 part C2: affiliates' links sit among the short links, at /r/.
describe("affiliates' links in Admin → Links", () => {
  const affiliate = { id: "aff_1", name: "Margot Quill", main: true };

  it("names one by its affiliate and gives its /r/ address", () => {
    expect(linkPath({ key: "menu", title: "" })).toBe("/go/menu");
    expect(linkPath({ key: "margot-1a2b3c", title: "", affiliate })).toBe(
      "/r/margot-1a2b3c",
    );
    expect(linkName({ key: "margot-1a2b3c", title: "", affiliate })).toBe(
      "Margot Quill",
    );
    expect(linkName({ key: "menu", title: "" })).toBe("/go/menu");
    expect(linkName({ key: "menu", title: "Table cards" })).toBe("Table cards");
  });

  it("reads /r/ on the site as no short domain", () => {
    expect(shortDomainOf("https://shop.example.com/r/margot-1a2b3c")).toBe(
      null,
    );
    expect(shortDomainOf("https://shop.example.com/go/menu")).toBe(null);
    expect(shortDomainOf("https://go.example.com/menu")).toBe("go.example.com");
  });

  it("keeps the kind filter in the address, dropping a bad one", () => {
    expect(linksSearch.parse({ kind: "affiliates" }).kind).toBe("affiliates");
    expect(linksSearch.parse({ kind: "links" }).kind).toBe("links");
    expect(linksSearch.parse({ kind: "partners" }).kind).toBeUndefined();
  });
});
