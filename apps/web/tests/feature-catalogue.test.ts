// @vitest-environment node
/*
 * The feature catalogue (PRDs 91 and 104) against everything that hangs off
 * it. Every live feature has its own page carrying its clip, a public docs
 * page that plays the clip and a written recipe that records it; a feature
 * still being built (`status: "building"`) needs none of those yet, and
 * stays off the menu, the home page and /features. A clip is published
 * after its feature is deployed, so a live feature may not have one yet;
 * every clip that is published is a live feature's (or the montage's).
 * Every recipe is a feature's (or the montage's), and every template page
 * that sells a feature carries its clip slot. And the other way: every public docs page, and every guide,
 * use case, integration and comparison page, belongs to a feature (or the
 * montage) or is on a short list of pages that sell none, so a new one
 * can't go without its clip.
 */
import { readdirSync, readFileSync } from "node:fs";
import {
  alternativesPath,
  type CatalogueFeature,
  competitors,
  demoKeysIn,
  demosPublishedSchema,
  featureByKey,
  featureCatalogue,
  featureClipKeys,
  featureDocTitles,
  featureGroupInfo,
  featureGroups,
  featureHref,
  featureIndex,
  featurePageSlug,
  featuresIn,
  freeLessonPath,
  isLive,
  liveFeatures,
  liveGroups,
  montageClip,
  productPath,
  relatedFeatures,
  reservedPaths,
  showcaseOverlayNames,
  siteTemplate,
  summariesIn,
  templateContent,
  templateStore,
  versusPath,
} from "@repo/contracts";
import { describe, expect, it } from "vitest";
import { featureIcons } from "../src/features/site/kit/glyph";
import { lessonRecipes, recipes } from "./demos/recipes";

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
/** The clips production has (`pnpm demos:publish --apply` writes the file). */
const published = demosPublishedSchema.parse(
  JSON.parse(
    readFileSync(
      new URL("../../../demos/published.json", import.meta.url),
      "utf8",
    ),
  ),
);
/** Public docs pages that aren't a feature's, and why. */
const docsSellingNone: Record<string, string> = {
  "run-it-locally": "setting up, not a feature",
  "take-new-features": "keeping your copy current, not a feature",
  "connect-forms": "the forms feature's second page, on where answers go",
  "gift-memberships":
    "the billing feature's second page, on giving a plan as a gift",
  "video-analytics": "the analytics feature's second page, on videos",
  "license-keys":
    "the store feature's second page, on license keys for the software it sells",
  "abandoned-checkouts":
    "the store and automations features' page on emailing people who left a checkout unpaid",
  "verified-reviews":
    "the store, courses and community features' page on reviews from real buyers, students and members",
  comments:
    "the courses and newsletter features' page on comments under lessons and posts",
  "the-design-workspace":
    "where you and your agents change the product's look, not a feature it sells",
  "the-docs-and-the-handbook": "how these docs are kept, not a feature",
  "the-status-page":
    "the public status page that comes with running it, not a feature on the features page",
  "jobs-for-your-agent":
    "the agents and automations features' page on work left for the site's own agent",
  "customer-and-admin-api":
    "the developer API and org keys guide supporting the core platform",
  "mcp-security":
    "the MCP and API security guardrails guide supporting agent tools",
  "payment-providers":
    "the billing feature's second page on Stripe, Paddle, Lemon Squeezy and Whop",
  "leaving-lemon-squeezy":
    "the billing migration guide for teams switching Merchant of Record providers",
};
/** Template pages of the kinds that sell features but sell none, and why. */
const pagesSellingNone: Record<string, string> = {
  guides: "the list of guides",
  "use-cases": "the list of use cases",
  integrations: "the list of integrations",
  compare: "the list of comparisons",
  // A clip would sit between what anyone reads and what members read.
  "guides/know-your-numbers": "the members' guide: its paywall is the demo",
  // PRD 115 part B: each lists the platforms worth a look instead of one,
  // and links to their comparisons, which carry the clips.
  ...Object.fromEntries(
    competitors.map((entry) => [
      alternativesPath(entry.key).slice(1),
      `the list of alternatives to ${entry.name}`,
    ]),
  ),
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
const contentOf = (slug: string) => {
  const found = page(slug);
  return found ? JSON.stringify(templateContent(found)) : "";
};
const clipsOn = (slug: string) => new Set(demoKeysIn(contentOf(slug)));

/**
 * What a feature still lacks, a line each, naming where it goes. A feature
 * being built lacks nothing yet: it gets its page and clip when it ships.
 */
function missingFor(feature: CatalogueFeature): string[] {
  if (!isLive(feature)) return [];
  const missing: string[] = [];
  const slug = featurePageSlug(feature);
  if (!page(slug))
    missing.push(
      `a feature page: /${slug} isn't in the site template (it's made from the catalogue's live features)`,
    );
  else if (!clipsOn(slug).has(feature.clip))
    missing.push(
      `its clip on its page: /${slug} doesn't play "${feature.clip}"`,
    );
  if (!docFiles.has(feature.docs))
    missing.push(`a docs page: docs/public/NN-${feature.docs}.md`);
  else if (!docText(feature.docs).includes(`::video{demo="${feature.clip}"`))
    missing.push(
      `its clip on its docs page: ::video{demo="${feature.clip}"} in docs/public/${docFiles.get(feature.docs)}`,
    );
  const recipe = recipes.find((each) => each.feature === feature.clip);
  if (!recipe)
    missing.push(
      `a clip recipe: "${feature.clip}" in apps/web/tests/demos/recipes/`,
    );
  else if (recipe.stub)
    missing.push(
      `a written clip recipe: "${feature.clip}" is still a stub in apps/web/tests/demos/recipes/`,
    );
  return missing;
}

describe("the feature catalogue", () => {
  it("has unique keys, clips and pages, with a lead in every group shown", () => {
    const keys = featureCatalogue.map((feature) => feature.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(new Set(featureClipKeys).size).toBe(featureClipKeys.length);
    const slugs = featureCatalogue.map(featurePageSlug);
    expect(new Set(slugs).size).toBe(slugs.length);
    for (const key of keys) expect(key).toMatch(/^[a-z][a-z0-9-]*$/);
    for (const group of featureGroups)
      expect(featureGroupInfo[group].name, group).toBeTruthy();
    expect(liveGroups.length).toBeGreaterThan(0);
    for (const group of liveGroups)
      expect(
        featuresIn(group).some((feature) => feature.lead),
        group,
      ).toBe(true);
  });

  it("keeps its names in the index and its copy apart, for the same features in the same order", () => {
    expect(featureCatalogue.map((feature) => feature.key)).toEqual(
      featureIndex.map((feature) => feature.key),
    );
    for (const group of liveGroups)
      expect(summariesIn(group).map((feature) => feature.key)).toEqual(
        featuresIn(group).map((feature) => feature.key),
      );
  });

  it("lets the site's pages read only the index: the copy and the template load with the editor", () => {
    // The menu, the clip picker and every block take names and addresses
    // from the index; a page's copy comes with the page. Only the Insert
    // tab's starting content (template-props.ts) reads the template.
    const copy =
      /\b(featureCatalogue|liveFeatures|featuresIn|featureByKey|relatedFeatures|featureTryHref|CatalogueFeature|siteTemplate)\b/;
    const allowed = new Set(["features/site/template-props.ts"]);
    const files = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
        entry.isDirectory()
          ? files(`${dir}/${entry.name}`)
          : /\.tsx?$/.test(entry.name)
            ? [`${dir}/${entry.name}`]
            : [],
      );
    const root = new URL("../src", import.meta.url).pathname;
    const readers = files(root)
      .filter((file) => {
        const text = readFileSync(file, "utf8");
        const imports = text.match(
          /import\s*(?:type\s*)?\{[^}]*\}\s*from\s*"@repo\/contracts"/g,
        );
        return imports?.some((each) => copy.test(each));
      })
      .map((file) => file.slice(root.length + 1))
      .filter((file) => !allowed.has(file));
    expect(readers).toEqual([]);
  });

  it("gives every live feature its own icon, one the site can draw", () => {
    const icons = liveFeatures.map((feature) => feature.icon);
    for (const feature of liveFeatures)
      expect(feature.icon in featureIcons, feature.key).toBe(true);
    const shared = icons.filter((icon, index) => icons.indexOf(icon) !== index);
    expect(shared).toEqual([]);
  });

  it("gives every live feature a line, a few words, three or four points and three steps", () => {
    for (const feature of liveFeatures) {
      expect(feature.pitch.length, feature.key).toBeLessThanOrEqual(110);
      expect(feature.short.length, feature.key).toBeLessThanOrEqual(40);
      expect(feature.points.length, feature.key).toBeGreaterThanOrEqual(3);
      expect(feature.points.length, feature.key).toBeLessThanOrEqual(4);
      expect(feature.steps.length, feature.key).toBe(3);
      for (const step of feature.steps) {
        expect(step.title.length, feature.key).toBeLessThanOrEqual(40);
        expect(step.text.length, feature.key).toBeLessThanOrEqual(160);
      }
    }
  });

  it("relates every live feature to three others that are live", () => {
    for (const feature of liveFeatures) {
      expect(feature.related.length, feature.key).toBe(3);
      expect(new Set(feature.related).size, feature.key).toBe(3);
      expect(feature.related, feature.key).not.toContain(feature.key);
      for (const key of feature.related)
        expect(featureByKey(key), `${feature.key} → ${key}`).toBeDefined();
      expect(relatedFeatures(feature).length, feature.key).toBe(3);
    }
  });

  it("tries each feature on this site, or in the demo account", () => {
    for (const feature of featureCatalogue) {
      for (const link of [feature.tryIt, feature.tryHere])
        if (link)
          expect(link.label.length, feature.key).toBeLessThanOrEqual(40);
      if (feature.tryIt)
        expect(feature.tryIt.href, feature.key).toMatch(/^\/[^/]/);
      // The demo account is the app's: its screens are at the app's own
      // addresses, not the site's pages.
      if (feature.tryIt?.demo)
        expect(
          (reservedPaths as readonly string[]).includes(
            feature.tryIt.href.split("/")[1] ?? "",
          ),
          `${feature.key}: ${feature.tryIt.href}`,
        ).toBe(true);
    }
  });

  // PRD 106: a page the template installs, the sample shop's product or
  // course's free lesson, or an overlay only a link opens.
  it("tries a feature here with something the template installs", () => {
    const slugs = new Set(siteTemplate.map((page) => page.slug));
    const products = templateStore.products.map((product) =>
      productPath(product.input.slug),
    );
    const overlays: string[] = Object.values(showcaseOverlayNames);
    const tried = featureCatalogue.filter((feature) => feature.tryHere);
    expect(tried.length).toBeGreaterThan(0);
    for (const { key, tryHere } of tried) {
      const href = tryHere?.href ?? "";
      const overlay = /^#overlay-(.+)$/.exec(href)?.[1];
      if (overlay) expect(overlays, key).toContain(overlay);
      else if (href.startsWith("/products/"))
        expect(products, key).toContain(href);
      else if (href.startsWith("/courses/"))
        expect(href, key).toBe(freeLessonPath);
      else expect(slugs.has(href.slice(1)), `${key}: ${href}`).toBe(true);
    }
  });

  it("names nothing internal on the public pages", () => {
    const words = featureCatalogue.flatMap((feature) => [
      feature.name,
      feature.pitch,
      feature.short,
      ...feature.points,
      ...feature.steps.flatMap((step) => [step.title, step.text]),
    ]);
    for (const text of words) {
      expect(text).not.toMatch(/PRD|apps\/|packages\/|\.tsx?\b/);
      expect(text).not.toMatch(/\b(color|optimize|center)\b/i);
    }
  });
});

describe("each live feature", () => {
  it("has a page, a docs page and a written recipe", () => {
    const missing = featureCatalogue.flatMap((feature) =>
      missingFor(feature).map((what) => `${feature.key} is missing ${what}`),
    );
    expect(missing).toEqual([]);
  });

  it("is named for what it lacks, and a feature being built for nothing", () => {
    const sample = featureCatalogue[0] as CatalogueFeature;
    const unbuilt: CatalogueFeature = {
      ...sample,
      key: "not-yet",
      clip: "not-yet",
      docs: "not-yet",
    };
    const lacks = missingFor(unbuilt).join("\n");
    expect(lacks).toContain("a feature page: /features/not-yet");
    expect(lacks).toContain("a docs page: docs/public/NN-not-yet.md");
    expect(lacks).toContain('a clip recipe: "not-yet"');
    expect(missingFor({ ...unbuilt, status: "building" })).toEqual([]);
    expect(isLive({ ...unbuilt, status: "building" })).toBe(false);
  });

  it("links to its docs by the docs page's own title", () => {
    for (const [slug, title] of Object.entries(featureDocTitles)) {
      expect(docFiles.has(slug), slug).toBe(true);
      expect(docText(slug), slug).toMatch(
        new RegExp(
          `^title: "?${title.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}"?$`,
          "m",
        ),
      );
    }
    for (const feature of liveFeatures)
      expect(featureDocTitles[feature.docs], feature.key).toBeDefined();
  });
});

describe("each feature's docs and clip", () => {
  it("plays the montage on its docs page", () => {
    expect(docText(montageClip.docs)).toContain(
      `::video{demo="${montageClip.key}"`,
    );
  });

  it("publishes only a live feature's clip, the montage or a lesson's, under its docs page", () => {
    // Production gets a clip after its feature is deployed (pnpm demos:publish),
    // so the merge that ships a feature can't have one: until then the places
    // that play it show nothing.
    const lessonClips = new Set(lessonRecipes.map((recipe) => recipe.feature));
    for (const [key, clip] of Object.entries(published)) {
      if (key === montageClip.key) {
        expect(clip.docs, key).toBe(montageClip.docs);
        continue;
      }
      // The sample course's lesson clips play in its lessons, not on a docs page.
      if (lessonClips.has(key)) {
        expect(clip.docs, key).toBeNull();
        continue;
      }
      const feature = liveFeatures.find((each) => each.clip === key);
      expect(
        feature,
        `${key} is published, but no live feature's clip`,
      ).toBeDefined();
      expect(clip.docs, key).toBe(feature?.docs);
      expect(clip.duration, key).toBeGreaterThanOrEqual(10);
      expect(clip.duration, key).toBeLessThanOrEqual(25);
    }
  });

  it("has every recipe a feature's or the montage's", () => {
    const recipeKeys = recipes.map((recipe) => recipe.feature);
    expect(new Set(recipeKeys).size).toBe(recipeKeys.length);
    for (const key of recipeKeys)
      expect(featureClipKeys, `${key} is no feature's clip`).toContain(key);
    expect(recipeKeys).toContain(montageClip.key);
    for (const recipe of recipes) {
      // Only a feature still being built may wait on a stub.
      if (recipe.stub)
        expect(
          featureCatalogue.find((feature) => feature.clip === recipe.feature)
            ?.status,
          `${recipe.feature} is a stub`,
        ).toBe("building");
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
});

describe("the template pages that sell a feature", () => {
  it("each carry that feature's clip slot", () => {
    for (const feature of liveFeatures)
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
    // A comparison page (PRD 115) sells the features its entry names.
    for (const entry of competitors)
      for (const key of entry.clips)
        expect(
          clipsOn(versusPath(entry.key).slice(1)).has(
            featureByKey(key)?.clip ?? "",
          ),
          `${key} on ${versusPath(entry.key)}`,
        ).toBe(true);
  });

  it("include every guide, use case, integration and comparison, but the lists", () => {
    const owned = new Set([
      ...featureCatalogue.flatMap((feature) => feature.pages),
      ...montageClip.pages,
      ...competitors
        .filter((entry) => entry.clips.length)
        .map((entry) => versusPath(entry.key).slice(1)),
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

  it("put every live feature's clip on the home page, /features and /demos", () => {
    for (const slug of ["home", "features", "demos"]) {
      const clips = clipsOn(slug);
      for (const feature of liveFeatures)
        expect(clips.has(feature.clip), `${feature.key} on ${slug}`).toBe(true);
    }
  });

  it("link every live feature to its page from the home page, /features and /demos", () => {
    for (const slug of ["home", "features", "demos"]) {
      const json = contentOf(slug);
      for (const feature of liveFeatures)
        expect(json, `${feature.key} on ${slug}`).toContain(
          `"href":"${featureHref(feature)}"`,
        );
    }
  });

  it("link every group's lead features from the footer", () => {
    const json = contentOf("site-footer");
    expect(json).not.toBe("");
    for (const feature of liveFeatures.filter((each) => each.lead))
      expect(json, feature.key).toContain(`"href":"${featureHref(feature)}"`);
    for (const group of liveGroups)
      expect(
        featuresIn(group).some((feature) =>
          json.includes(`"href":"${featureHref(feature)}"`),
        ),
        group,
      ).toBe(true);
  });

  it("give every live feature its anchor on /features, and leave out any being built", () => {
    const json = contentOf("features");
    expect(json).not.toBe("");
    for (const feature of liveFeatures)
      expect(json, feature.key).toContain(`"key":"${feature.key}"`);
    for (const feature of featureCatalogue.filter((each) => !isLive(each))) {
      expect(json, feature.key).not.toContain(`"key":"${feature.key}"`);
      expect(page(featurePageSlug(feature)), feature.key).toBeUndefined();
      expect(contentOf("home"), feature.key).not.toContain(
        `"name":"${feature.name}"`,
      );
    }
  });
});

describe("a feature's page", () => {
  it("opens with its name and clip, then its points beside the clip, its steps with Try it, its related features and one call to action", () => {
    for (const feature of liveFeatures) {
      const found = page(featurePageSlug(feature));
      expect(found, feature.key).toBeDefined();
      if (!found) continue;
      expect(found.title, feature.key).toBe(feature.name);
      expect(found.description, feature.key).toBe(feature.pitch);
      expect(
        found.sections.map((section) => section.block),
        feature.key,
      ).toEqual([
        "PhotoHero",
        "FeatureSplit",
        "LaunchBand",
        "CardGroup",
        "PhotoBand",
      ]);
      const [hero, split, steps, cards] = found.sections.map(
        (section) => section.props as Record<string, unknown>,
      );
      expect(hero?.title, feature.key).toBe(feature.name);
      expect(hero?.demo, feature.key).toBe(feature.clip);
      // The breadcrumb names the feature's group, linked to its anchor.
      expect(hero?.crumbs, feature.key).toEqual([
        expect.objectContaining({ href: "/features" }),
        expect.objectContaining({ href: `/features#${feature.group}` }),
      ]);
      expect(split?.demo, feature.key).toBe(feature.clip);
      expect(
        (split?.points as unknown[] | undefined)?.length,
        feature.key,
      ).toBe(feature.points.length);
      expect((steps?.steps as unknown[] | undefined)?.length, feature.key).toBe(
        3,
      );
      expect(steps?.docs, feature.key).toEqual([
        expect.objectContaining({ href: `/docs/${feature.docs}` }),
      ]);
      if (feature.tryIt)
        expect(
          (steps?.primary as { label?: string } | undefined)?.label,
          feature.key,
        ).toBe(feature.tryIt.label);
      else expect(steps?.primary, feature.key).toBeUndefined();
      expect((cards?.cards as unknown[] | undefined)?.length, feature.key).toBe(
        3,
      );
    }
  });
});
