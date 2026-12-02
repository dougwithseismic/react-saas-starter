/*
 * What moving, renaming or deleting pages does to the folder passwords they
 * ask for (PRD 80, part H): the dialogs say so before anything changes.
 */
import type { PageSummary } from "@repo/contracts";
import { describe, expect, it } from "vitest";
import {
  deleteWarning,
  pageGroups,
  pagesInFolder,
  passwordChanges,
  sharedGroup,
} from "../src/features/admin/page-folders";

const page = (slug: string, extra: Partial<PageSummary> = {}): PageSummary => ({
  id: `page-${slug}`,
  slug,
  title: slug,
  status: "published",
  hasUnpublishedChanges: false,
  publishedAt: "2026-11-01T00:00:00.000Z",
  updatedAt: "2026-11-01T00:00:00.000Z",
  updatedBy: null,
  draftedByAgent: false,
  passwordProtected: false,
  passwordFolder: null,
  importedFrom: null,
  ...extra,
});

const move = (item: PageSummary, slug: string) => ({
  id: item.id,
  from: item.slug,
  slug,
});

describe("passwordChanges", () => {
  const launch = page("blog/launch", { passwordFolder: "blog" });
  const recap = page("blog/2026/recap", { passwordFolder: "blog/2026" });
  const own = page("blog/secret", {
    passwordProtected: true,
    passwordFolder: "blog",
  });
  const pricing = page("pricing");
  const site = {
    pages: [launch, recap, own, pricing],
    folderPasswords: ["blog", "blog/2026"],
  };
  const slugs = (items: { page: PageSummary; folder: string }[]) =>
    items.map((item) => `${item.page.slug}:${item.folder}`);

  it("says a page moved out of a folder stops asking for its password", () => {
    const { stops, starts, opened } = passwordChanges(
      [move(launch, "launch")],
      site,
    );
    expect(slugs(stops)).toEqual(["blog/launch:blog"]);
    expect(slugs(opened)).toEqual(["blog/launch:blog"]);
    expect(starts).toEqual([]);
  });

  it("says a page moved into a folder starts asking, and the deepest wins", () => {
    const { stops, starts } = passwordChanges(
      [move(pricing, "blog/2026/pricing"), move(launch, "blog/2026/launch")],
      site,
    );
    expect(slugs(starts)).toEqual([
      "blog/launch:blog/2026",
      "pricing:blog/2026",
    ]);
    expect(slugs(stops)).toEqual(["blog/launch:blog"]);
  });

  it("says nothing for a page with its own password, or a move within a folder", () => {
    const { stops, starts } = passwordChanges(
      [move(own, "secret"), move(launch, "blog/launch-day")],
      site,
    );
    expect(stops).toEqual([]);
    expect(starts).toEqual([]);
  });

  it("says nothing when a renamed folder's password goes with it", () => {
    const rename = { from: "blog", to: "news" };
    const moves = [launch, recap, own].map((item) =>
      move(item, item.slug.replace(/^blog/, "news")),
    );
    const { stops, starts } = passwordChanges(moves, site, rename);
    expect(stops).toEqual([]);
    expect(starts).toEqual([]);
  });

  it("doesn't call a page open when it lands in another folder with a password", () => {
    const members = page("members/plans", { passwordFolder: "members" });
    const { stops, starts, opened } = passwordChanges(
      [move(launch, "members/launch")],
      { pages: [launch, members], folderPasswords: ["blog", "members"] },
    );
    expect(slugs(stops)).toEqual(["blog/launch:blog"]);
    expect(slugs(starts)).toEqual(["blog/launch:members"]);
    expect(opened).toEqual([]);
  });

  it("says the folder's own page stops asking when the last page inside leaves", () => {
    const home = page("blog", { passwordFolder: "blog" });
    const inside = page("blog/launch", { passwordFolder: "blog" });
    const { stops, opened } = passwordChanges([move(inside, "launch")], {
      pages: [home, inside],
      folderPasswords: ["blog"],
    });
    expect(slugs(stops)).toEqual(["blog:blog", "blog/launch:blog"]);
    expect(slugs(opened)).toEqual(["blog:blog", "blog/launch:blog"]);
  });
});

describe("deleteWarning", () => {
  const home = page("blog", { passwordFolder: "blog" });
  const first = page("blog/launch", { passwordFolder: "blog" });
  const second = page("blog/recap", { passwordFolder: "blog" });
  const site = { pages: [home, first, second], folderPasswords: ["blog"] };

  it("warns the folder's own page opens when the last page inside is deleted", () => {
    expect(deleteWarning([first.id, second.id], site)).toBe(
      " /blog stops asking for a password, since its folder's password goes with the last page in it. Anyone can see it.",
    );
  });

  it("counts the pages that open when there are several", () => {
    const docs = page("docs", { passwordFolder: "docs" });
    const guide = page("docs/guide", { passwordFolder: "docs" });
    expect(
      deleteWarning([first.id, second.id, guide.id], {
        pages: [home, first, second, docs, guide],
        folderPasswords: ["blog", "docs"],
      }),
    ).toBe(
      " 2 published pages stop asking for a password, since a folder's password goes with the last page in it. Anyone can see them.",
    );
  });

  it("says nothing while a page is still inside, for a draft, or for its own password", () => {
    expect(deleteWarning([first.id], site)).toBe("");
    const draft = {
      ...site,
      pages: [{ ...home, status: "draft" as const }, first],
    };
    expect(deleteWarning([first.id], draft)).toBe("");
    const own = {
      ...site,
      pages: [{ ...home, passwordProtected: true }, first],
    };
    expect(deleteWarning([first.id], own)).toBe("");
  });
});

describe("the pages grid's groups (PRD 107, part B)", () => {
  const pages = [
    page("pricing"),
    page("blog/launch"),
    page("site-header"),
    page("home"),
    page("about"),
    page("blog/2026/recap"),
    page("blog"),
  ];

  it("puts the pages in no folder first, home leading, then each folder, then shared pages", () => {
    expect(
      pageGroups(pages).map((group) => [
        group.folder,
        group.pages.map((each) => each.slug),
      ]),
    ).toEqual([
      ["", ["home", "about", "blog", "pricing"]],
      ["blog", ["blog/launch"]],
      ["blog/2026", ["blog/2026/recap"]],
      [sharedGroup, ["site-header"]],
    ]);
  });

  it("shows a folder alone with its own page and everything inside it", () => {
    expect(pagesInFolder(pages, "blog").map((each) => each.slug)).toEqual([
      "blog/launch",
      "blog/2026/recap",
      "blog",
    ]);
    expect(pagesInFolder(pages, undefined)).toHaveLength(pages.length);
    expect(pagesInFolder(pages, "blo")).toEqual([]);
  });
});
