/*
 * What the site's clips (PRD 104, the Build group) need that the site
 * template and the sample data don't give: search in the header, a
 * teammate who's an admin with a comment on the pricing page, a few
 * publishes of the use-cases page to look back through, and a published
 * contact form on the contact page. demos-stage.ts runs it after the
 * sample data. Everything's dated relative to now, so the clips read the
 * same whenever they're recorded.
 */
import {
  componentInstanceBlock,
  pageContentSchema,
  pageVersionDiff,
  sampleComponentIds,
  versionChanges,
} from "@repo/contracts";
import { type Database, eq, schema } from "@repo/db";
import { createForms } from "../src/modules/forms/service.js";

type Content = typeof schema.pages.$inferSelect.content;
type Snapshot = NonNullable<typeof schema.pages.$inferSelect.published>;
type Node = {
  type?: { resolvedName?: string };
  props?: Record<string, unknown>;
  nodes?: string[];
  parent?: string | null;
};

export const day = 24 * 60 * 60 * 1000;
export const ago = (ms: number) => new Date(Date.now() - ms);
const copy = <T>(value: T): T => structuredClone(value);
const nodesOf = (content: Content) =>
  content as unknown as Record<string, Node>;

async function page(db: Database, slug: string) {
  const [found] = await db
    .select()
    .from(schema.pages)
    .where(eq(schema.pages.slug, slug));
  if (!found?.published) throw new Error(`The site template has no ${slug}`);
  return { ...found, published: found.published };
}

/** Sets a page's draft and live content to the same thing. */
async function setContent(db: Database, id: string, content: Content) {
  const parsed = pageContentSchema.parse(content) as Content;
  const [row] = await db
    .select({ published: schema.pages.published })
    .from(schema.pages)
    .where(eq(schema.pages.id, id));
  await db
    .update(schema.pages)
    .set({
      content: parsed,
      published: row?.published
        ? { ...row.published, content: parsed }
        : row?.published,
    })
    .where(eq(schema.pages.id, id));
}

/** The page's h1 and the line under it, by their Text nodes' ids. */
function hero(content: Content) {
  const nodes = nodesOf(content);
  const texts = Object.entries(nodes).filter(
    ([, node]) => node.type?.resolvedName === "Text",
  );
  const title = texts.find(([, node]) => node.props?.tag === "h1")?.[0];
  const intro = texts.find(([, node]) => node.props?.tag === "p")?.[0];
  if (!title || !intro) throw new Error("No hero title and intro to change");
  return { title, intro };
}

/**
 * Where to pin a comment on the page's heading: its h1, or the plain hero
 * holding it, which the template writes as an instance of the sample Page
 * hero (PRD 78, part B3), at the title's right end.
 */
function heading(content: Content) {
  const nodes = Object.entries(nodesOf(content));
  const instance = nodes.find(
    ([, node]) =>
      node.type?.resolvedName === componentInstanceBlock &&
      node.props?.component === sampleComponentIds.pageHero,
  )?.[0];
  if (instance) return { nodeId: instance, x: 0.78, y: 0.42 };
  return { nodeId: hero(content).title, x: 0.94, y: 0.3 };
}

function withText(content: Content, id: string, text: string): Content {
  const next = copy(content);
  const node = nodesOf(next)[id];
  if (node?.props) node.props.text = text;
  return next;
}

/** Without one of ROOT's sections that has no children of its own. */
function without(content: Content, id: string): Content {
  const next = copy(content);
  const nodes = nodesOf(next);
  const root = nodes.ROOT;
  if (root?.nodes) root.nodes = root.nodes.filter((each) => each !== id);
  delete nodes[id];
  return next;
}

export async function stageSite(db: Database, adminId: string) {
  // Search in the header, for the site-search clip.
  const header = await page(db, "site-header");
  const nav = Object.entries(nodesOf(header.content)).find(
    ([, node]) => node.type?.resolvedName === "SiteNav",
  );
  if (!nav?.[1].props) throw new Error("The header has no navigation");
  nav[1].props.search = true;
  await setContent(db, header.id, header.content);

  // Priya Shah, Northwind's admin, is a site admin too: someone to mention.
  const [priya] = await db
    .update(schema.user)
    .set({ role: "admin" })
    .where(eq(schema.user.email, "priya@northwind.example"))
    .returning({ id: schema.user.id });
  if (!priya) throw new Error("The sample data has no Priya Shah");

  // Her comment on the pricing page's heading, from this morning.
  const pricing = await page(db, "pricing");
  const thread = crypto.randomUUID();
  const asked = ago(3 * 60 * 60 * 1000);
  await db.insert(schema.pageCommentThreads).values({
    id: thread,
    pageId: pricing.id,
    ...heading(pricing.content),
    pageX: 1060,
    pageY: 330,
    breakpoint: "desktop",
    createdAt: asked,
    lastActivityAt: asked,
  });
  await db.insert(schema.pageComments).values({
    id: crypto.randomUUID(),
    threadId: thread,
    authorId: priya.id,
    body: `<@${adminId}> Should the heading say prices are per organisation? Two people asked on calls this week.`,
    createdAt: asked,
  });

  // The use-cases page, published three times over a week and a half: a
  // first version, a new heading, then a new intro and a section added.
  const useCases = await page(db, "use-cases");
  const { title, intro } = hero(useCases.content);
  const sections = nodesOf(useCases.content).ROOT?.nodes ?? [];
  const added = [...sections]
    .reverse()
    .find((id) => !nodesOf(useCases.content)[id]?.nodes?.length);
  if (!added) throw new Error("No section to add in the use-cases history");
  const live = useCases.published;
  const second: Snapshot = {
    ...live,
    content: without(
      withText(
        live.content,
        intro,
        "Four ways teams put the starter to work, from a first launch to a growing programme.",
      ),
      added,
    ),
  };
  const first: Snapshot = {
    ...second,
    title: "What people build",
    content: withText(second.content, title, "What People\nBuild With It"),
  };
  const publishes = [
    { snapshot: first, by: priya.id, at: ago(11 * day + 4 * 60 * 60 * 1000) },
    { snapshot: second, by: adminId, at: ago(5 * day + 2 * 60 * 60 * 1000) },
    { snapshot: live, by: priya.id, at: ago(day + 5 * 60 * 60 * 1000) },
  ];
  await db.insert(schema.pageVersions).values(
    publishes.map((publish, index) => {
      const before = publishes[index - 1]?.snapshot;
      return {
        id: crypto.randomUUID(),
        pageId: useCases.id,
        number: index + 1,
        slug: useCases.slug,
        snapshot: publish.snapshot,
        changes: before
          ? versionChanges(pageVersionDiff(before, publish.snapshot))
          : {
              added: 0,
              changed: 0,
              removed: 0,
              moved: 0,
              fields: [],
              first: true as const,
            },
        publishedBy: publish.by,
        createdAt: publish.at,
      };
    }),
  );
  await db
    .update(schema.pages)
    .set({ publishedAt: publishes.at(-1)?.at, updatedAt: publishes.at(-1)?.at })
    .where(eq(schema.pages.id, useCases.id));

  // A published contact form, on the contact page in place of the
  // template's enquiry form, so the page has the one form.
  const forms = createForms(db);
  const form = await forms.create(
    { name: "Contact", template: "contact" },
    adminId,
  );
  await forms.publish(form.id);
  const contact = await page(db, "contact");
  const content = copy(contact.content);
  const nodes = nodesOf(content);
  const root = nodes.ROOT?.nodes ?? [];
  const at = root.indexOf("contactintro-1");
  if (at < 0) throw new Error("The contact page has no enquiry form");
  nodes["form-1"] = {
    type: { resolvedName: "Form" },
    isCanvas: false,
    props: {
      formId: form.id,
      layout: "split",
      tone: "light",
      kicker: "Write to us",
      title: "Send us a message",
      text: "Questions about the starter, a plan or a feature? Ask here.",
    },
    displayName: "Form",
    custom: {},
    hidden: false,
    nodes: [],
    linkedNodes: {},
    parent: "ROOT",
  } as Node;
  root.splice(at, 1, "form-1");
  delete nodes["contactintro-1"];
  await setContent(db, contact.id, content);
}
