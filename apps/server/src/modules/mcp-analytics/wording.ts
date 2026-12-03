/*
 * Wording (PRD 113, part B): telling when two agents said the same thing
 * in other words, with no model. Text becomes its content words, lightly
 * stemmed ("Publishing the pricing pages" → publish, pric, pag); two texts
 * are alike when most of their words are shared (Jaccard). Intents are
 * clustered this way when they're read, capability requests are grouped
 * when they're stored, and request_capability finds the closest tools by
 * the words a tool's name, title and description share with the request.
 */
import type { McpIntentCluster } from "@repo/contracts";
import { busiest } from "./rollups.js";

// Words that say nothing about what someone's doing.
const stopWords = new Set(
  (
    "a an and any are as at be been but by can could do does for from get " +
    "got has have he her his how i if in into is it its just like me my no " +
    "not of on or our out over please she so some than that the their them " +
    "then there these they this those to too up us use using want was we about " +
    "were what when where which who will with would you your user users " +
    "person people help helping trying try tried need needs"
  ).split(" "),
);

const suffixes = ["ings", "ing", "ers", "er", "ed", "es", "s"];

/**
 * A word cut to its stem, so "pages", "paging" and "page" meet (as "pag"),
 * and "created" meets "create". Rough on purpose: it only has to cut two
 * forms of a word alike.
 */
export function stem(word: string) {
  if (word.length <= 3) return word;
  let base = word;
  if (/(ies|ied)$/.test(word) && word.length >= 6)
    base = `${word.slice(0, -3)}y`;
  else
    for (const suffix of suffixes) {
      if (!word.endsWith(suffix) || word.length - suffix.length < 3) continue;
      // "boxes" and "pushes" lose -es; "pages" only its -s; "access" none.
      if (suffix === "es" && !/(s|x|z|ch|sh)es$/.test(word)) continue;
      if (suffix === "s" && word.endsWith("ss")) break;
      base = word.slice(0, -suffix.length);
      break;
    }
  return base.length >= 4 && base.endsWith("e") ? base.slice(0, -1) : base;
}

/** The text's content words, stemmed: what it's about. */
export function wordsOf(text: string): Set<string> {
  const words = new Set<string>();
  for (const raw of text.toLowerCase().split(/[^\p{L}\p{N}]+/u)) {
    if (raw.length < 2 || stopWords.has(raw)) continue;
    words.add(stem(raw));
  }
  return words;
}

/** How alike two texts' words are, 0 to 1: shared over all. */
export function likeness(a: Set<string>, b: Set<string>) {
  if (a.size === 0 || b.size === 0) return 0;
  let shared = 0;
  for (const word of a) if (b.has(word)) shared++;
  return shared / (a.size + b.size - shared);
}

/** Two texts this alike say the same thing. */
export const alike = 0.5;

/**
 * Items whose texts are alike, together, in the order their first item
 * came: each joins the first cluster whose first text it's alike to, else
 * starts one. Text with no content words is its own cluster per wording.
 * A text is compared only with the clusters sharing a word with it, so
 * thousands of different wordings don't compare each with every other.
 */
export function clusterBy<T>(items: readonly T[], textOf: (item: T) => string) {
  type Cluster = { index: number; words: Set<string>; items: T[] };
  const clusters: Cluster[] = [];
  const byText = new Map<string, Cluster>();
  const byWord = new Map<string, Cluster[]>();
  for (const item of items) {
    const text = textOf(item);
    const exact = byText.get(text);
    if (exact) {
      exact.items.push(item);
      continue;
    }
    const words = wordsOf(text);
    let found: Cluster | undefined;
    const compared = new Set<Cluster>();
    for (const word of words)
      for (const cluster of byWord.get(word) ?? []) {
        if (compared.has(cluster)) continue;
        compared.add(cluster);
        if (
          (!found || cluster.index < found.index) &&
          likeness(cluster.words, words) >= alike
        )
          found = cluster;
      }
    if (found) {
      found.items.push(item);
      byText.set(text, found);
      continue;
    }
    const cluster = { index: clusters.length, words, items: [item] };
    clusters.push(cluster);
    byText.set(text, cluster);
    for (const word of words) {
      const holding = byWord.get(word);
      if (holding) holding.push(cluster);
      else byWord.set(word, [cluster]);
    }
  }
  return clusters.map((cluster) => cluster.items);
}

/** The text most items in a cluster gave, ties to the newest (first). */
export function commonest(texts: readonly string[]) {
  const counts = new Map<string, number>();
  for (const text of texts) counts.set(text, (counts.get(text) ?? 0) + 1);
  let best = texts[0] ?? "";
  for (const [text, count] of counts)
    if (count > (counts.get(best) ?? 0)) best = text;
  return best;
}

/**
 * The tools whose name, title and description share the most words with
 * the request, rarer words counting more (a word every tool has, like
 * "site", says little): at most `limit`, closest first, none sharing
 * nothing.
 */
export function closestTools<
  T extends { name: string; title: string; description: string },
>(tools: readonly T[], request: string, limit: number): T[] {
  const wanted = wordsOf(request);
  if (wanted.size === 0) return [];
  const described = tools.map((tool) => ({
    tool,
    // The name and title count twice: they say what it's for.
    name: wordsOf(`${tool.name.replaceAll("_", " ")} ${tool.title}`),
    words: wordsOf(
      `${tool.name.replaceAll("_", " ")} ${tool.title} ${tool.description}`,
    ),
  }));
  const holding = new Map<string, number>();
  for (const { words } of described)
    for (const word of words) holding.set(word, (holding.get(word) ?? 0) + 1);
  const weight = (word: string) =>
    Math.log(1 + described.length / (holding.get(word) ?? 1));
  return described
    .map(({ tool, name, words }) => {
      let score = 0;
      for (const word of wanted)
        if (words.has(word)) score += weight(word) * (name.has(word) ? 2 : 1);
      return { tool, score };
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.tool.name.localeCompare(b.tool.name))
    .slice(0, limit)
    .map((entry) => entry.tool);
}

/**
 * Calls' intents, worded alike, counted together (PRD 113, part B): most
 * sessions first, then most calls. `rows` come newest first, so each
 * cluster's wordings and sessions are its newest. The sample activity's
 * calls cluster apart from real ones, so a real agent's words never join a
 * cluster the demo login reads whole.
 */
export function intentClusters(
  rows: readonly {
    intent: string;
    tool: string;
    sessionKey: string | null;
    at: Date;
    sample?: boolean;
  }[],
  limit: number,
): McpIntentCluster[] {
  const sides = [
    rows.filter((row) => row.sample),
    rows.filter((row) => !row.sample),
  ];
  return sides
    .flatMap((side) => clusterBy(side, (row) => row.intent))
    .map((cluster) => {
      const intents = cluster.map((row) => row.intent);
      const label = commonest(intents);
      const tools = new Map<string, number>();
      for (const row of cluster)
        tools.set(row.tool, (tools.get(row.tool) ?? 0) + 1);
      const sessions = [
        ...new Set(cluster.flatMap((row) => row.sessionKey ?? [])),
      ];
      return {
        label,
        calls: cluster.length,
        sessions: sessions.length,
        tools: [...tools]
          .sort(busiest)
          .slice(0, 3)
          .map(([tool, calls]) => ({ tool, calls })),
        wordings: [...new Set(intents)]
          .filter((intent) => intent !== label)
          .slice(0, 3),
        sessionKeys: sessions.slice(0, 3),
        lastAt: new Date(
          Math.max(...cluster.map((row) => row.at.getTime())),
        ).toISOString(),
      };
    })
    .sort((a, b) => b.sessions - a.sessions || b.calls - a.calls)
    .slice(0, limit);
}
