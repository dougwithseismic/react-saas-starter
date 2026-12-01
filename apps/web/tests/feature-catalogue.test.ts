// @vitest-environment node
/*
 * The feature catalogue (PRD 91) against everything that hangs off it: each
 * feature has a public docs page that plays its clip and a recipe that
 * records it, every recipe is a feature's (or the montage's), and every
 * template page that sells a feature carries its clip slot. And the other
 * way: every public docs page, and every guide, use case, integration and
 * comparison page, belongs to a feature (or the montage) or is on a short
 * list of pages that sell none, so a new one can't go without its clip.
 */
import { readdirSync, readFileSync } from "node:fs";
import {
  demoKeysIn,
  featureCatalogue,
  featureClipKeys,
  featureGroups,
  featuresIn,
  montageClip,
  siteTemplate,
  templateContent,
} from "@repo/contracts";
import { describe, expect, it } from "vitest";
import { featureIcons } from "../src/features/site/kit/glyph";
import { recipes } from "./demos/recipes";

const docsDir = new URL("../../../docs/public/", import.meta.url);
const docFiles = new Map(
  readdirSync(docsDir)
    .filter((file) => file.endsWith(".md"))
    .map((file) => [file.replace(/^\d+-/, "").replace(/\.md$/, ""), file]),
);
const docText = (slug: string) => {
  const file = docFiles.get(slug);
  return file ? readFileSync(new URL(file, docsDir), "utf8") : "";
};
/** Public docs pages that aren't a feature's, and why. */
const docsSellingNone: Record<string, string> = {
  "run-it-locally": "setting up, not a feature",
  "connect-forms": "the forms feature's second page, on where answers go",
  "writing-formatted-text":
    "how to write in the text fields of answers, articles and the store",
};
/** Template pages of the kinds that sell features but sell none, and why. */
const pagesSellingNone: Record<string, string> = {
  guides: "the list of guides",
  "use-cases": "the list of use cases",
  integrations: "the list of integrations",
};
/** The template pages that sell features: one clip slot each at least. */
const sellingKinds = [
  "solutions",
  "use-cases",
  "integrations",
  "compare",
  "alternatives",
  "guides",
];
const isSelling = (slug: string) =>
  sellingKinds.some((kind) => slug === kind || slug.startsWith(`${kind}/`));

const page = (slug: string) =>
  siteTemplate.find((entry) => entry.slug === slug);
const clipsOn = (slug: string) => {
  const found = page(slug);
  return found ? new Set(demoKeysIn(templateContent(found))) : new Set();
};

describe("the feature catalogue", () => {
  it("has unique keys and clips, in every group", () => {
    const keys = featureCatalogue.map((feature) => feature.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(new Set(featureClipKeys).size).toBe(featureClipKeys.length);
    for (const key of keys) expect(key).toMatch(/^[a-z][a-z0-9-]*$/);
    for (const group of featureGroups) {
      const features = featuresIn(group);
      expect(features.length).toBeGreaterThan(0);
      expect(features.some((feature) => feature.lead)).toBe(true);
    }
  });

  it("gives every feature its own icon, one the site can draw", () => {
    const icons = featureCatalogue.map((feature) => feature.icon);
    for (const feature of featureCatalogue)
      expect(feature.icon in featureIcons, feature.key).toBe(true);
    const shared = icons.filter((icon, index) => icons.indexOf(icon) !== index);
    expect(shared).toEqual([]);
  });

  it("gives every feature a line and three or four points", () => {
    for (const feature of featureCatalogue) {
      expect(feature.pitch.length, feature.key).toBeLessThanOrEqual(110);
      expect(feature.points.length, feature.key).toBeGreaterThanOrEqual(3);
      expect(feature.points.length, feature.key).toBeLessThanOrEqual(4);
    }
  });

  it("names nothing internal on the public pages", () => {
    const words = featureCatalogue.flatMap((feature) => [
      feature.name,
      feature.pitch,
      ...feature.points,
    ]);
    for (const text of words) {
      expect(text).not.toMatch(/PRD|apps\/|packages\/|\.tsx?\b/);
      expect(text).not.toMatch(/\b(color|optimize|center)\b/i);
    }
  });
});

describe("each feature's docs and clip", () => {
  it("has a public docs page that plays its clip", () => {
    for (const feature of featureCatalogue) {
      expect(
        docFiles.has(feature.docs),
        `docs/public/*-${feature.docs}.md`,
      ).toBe(true);
      expect(docText(feature.docs), feature.key).toContain(
        `::video{demo="${feature.clip}"`,
      );
    }
    expect(docText(montageClip.docs)).toContain(
      `::video{demo="${montageClip.key}"`,
    );
  });

  it("has a recipe, and every recipe is a feature's", () => {
    const recipeKeys = recipes.map((recipe) => recipe.feature);
    expect(new Set(recipeKeys).size).toBe(recipeKeys.length);
    expect([...recipeKeys].sort()).toEqual([...featureClipKeys].sort());
    for (const recipe of recipes) {
      if (!recipe.docs) continue;
      expect(docFiles.has(recipe.docs), recipe.feature).toBe(true);
      expect(docText(recipe.docs), recipe.feature).toContain(
        `::video{demo="${recipe.feature}"`,
      );
    }
  });

  it("covers every public docs page, but for a few that sell nothing", () => {
    const owned = new Set([
      ...featureCatalogue.map((feature) => feature.docs),
      montageClip.docs,
    ]);
    for (const slug of docFiles.keys())
      expect(
        owned.has(slug) || slug in docsSellingNone,
        `docs/public/${docFiles.get(slug)} is no feature's docs: give it to one, or list it in docsSellingNone`,
      ).toBe(true);
    // The list stays short: nothing on it is gone, or a feature's after all.
    for (const slug of Object.keys(docsSellingNone)) {
      expect(docFiles.has(slug), slug).toBe(true);
      expect(owned.has(slug), slug).toBe(false);
    }
  });

  it("has its own page only where one exists", () => {
    for (const feature of featureCatalogue) {
      if (!feature.page) continue;
      expect(feature.page.startsWith("/")).toBe(true);
      expect(page(feature.page.slice(1)), feature.key).toBeDefined();
    }
  });
});

describe("the template pages that sell a feature", () => {
  it("each carry that feature's clip slot", () => {
    for (const feature of featureCatalogue)
      for (const slug of feature.pages) {
        expect(page(slug), `${feature.key}: ${slug}`).toBeDefined();
        expect(
          clipsOn(slug).has(feature.clip),
          `${feature.key} on ${slug}`,
        ).toBe(true);
      }
    for (const slug of montageClip.pages) {
      expect(page(slug), slug).toBeDefined();
      expect(clipsOn(slug).has(montageClip.key), `montage on ${slug}`).toBe(
        true,
      );
    }
  });

  it("include every guide, use case, integration and comparison, but the lists", () => {
    const owned = new Set([
      ...featureCatalogue.flatMap((feature) => feature.pages),
      ...montageClip.pages,
    ]);
    const selling = siteTemplate.filter((entry) => isSelling(entry.slug));
    expect(selling.length).toBeGreaterThan(10);
    for (const { slug } of selling)
      expect(
        owned.has(slug) || slug in pagesSellingNone,
        `/${slug} sells no feature: add it to a feature's pages (with its clip), or list it in pagesSellingNone`,
      ).toBe(true);
    for (const slug of Object.keys(pagesSellingNone)) {
      expect(page(slug), slug).toBeDefined();
      expect(owned.has(slug), slug).toBe(false);
    }
  });

  it("put every feature's clip on the home page and /features", () => {
    for (const slug of ["home", "features"]) {
      const clips = clipsOn(slug);
      for (const feature of featureCatalogue)
        expect(clips.has(feature.clip), `${feature.key} on ${slug}`).toBe(true);
    }
  });

  it("give every feature its anchor on /features", () => {
    const features = page("features");
    expect(features).toBeDefined();
    const json = JSON.stringify(templateContent(features as never));
    for (const feature of featureCatalogue)
      expect(json, feature.key).toContain(`"key":"${feature.key}"`);
  });
});
