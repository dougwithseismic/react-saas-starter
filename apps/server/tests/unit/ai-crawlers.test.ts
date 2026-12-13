import assert from "node:assert/strict";
import test from "node:test";
import {
  buildAiRobotsPolicy,
  classifyAiResource,
  detectAiRobotsPolicy,
  identifyAiCrawler,
  identifyAiReferrer,
  parseRobotsAllowance,
} from "@repo/contracts";
import { aiAgentsTools } from "../../src/modules/agent-tools/ai-agents-tools.js";
import {
  normalizeAiPath,
  sampleAiAgentsReport,
  shouldTrackAiPath,
} from "../../src/modules/analytics/ai-crawlers.js";

test("identifyAiCrawler matches specific AI user-agents before generic tokens", () => {
  assert.equal(
    identifyAiCrawler(
      "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; ChatGPT-User/1.0; +https://openai.com/bot",
    )?.id,
    "chatgpt-user",
  );
  assert.equal(
    identifyAiCrawler(
      "Mozilla/5.0 (compatible; OAI-SearchBot/1.0; +https://openai.com/searchbot)",
    )?.id,
    "oai-searchbot",
  );
  assert.equal(
    identifyAiCrawler(
      "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.2; +https://openai.com/gptbot)",
    )?.id,
    "gptbot",
  );
  assert.equal(
    identifyAiCrawler(
      "Mozilla/5.0 (compatible; Claude-SearchBot/1.0; +https://www.anthropic.com)",
    )?.id,
    "claude-searchbot",
  );
  assert.equal(
    identifyAiCrawler("Claude-User/1.0 (+https://www.anthropic.com)")?.id,
    "claude-user",
  );
  assert.equal(
    identifyAiCrawler(
      "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; ClaudeBot/1.0; +claudebot@anthropic.com)",
    )?.id,
    "claudebot",
  );
  assert.equal(
    identifyAiCrawler(
      "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Perplexity-User/1.0)",
    )?.id,
    "perplexity-user",
  );
  assert.equal(
    identifyAiCrawler(
      "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; PerplexityBot/1.0)",
    )?.id,
    "perplexitybot",
  );
  assert.equal(
    identifyAiCrawler("Mozilla/5.0 (compatible; Applebot-Extended/0.1)")?.id,
    "applebot-extended",
  );
  assert.equal(
    identifyAiCrawler(
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_5) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/13.1.1 Safari/605.1.15 (Applebot/0.1)",
    )?.id,
    "applebot",
  );
  // Human browsers & non-AI bots return null.
  assert.equal(
    identifyAiCrawler(
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36",
    ),
    null,
  );
  assert.equal(
    identifyAiCrawler(
      "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
    ),
    null,
  );
  assert.equal(identifyAiCrawler(null), null);
});

test("identifyAiReferrer maps AI chat hosts to provider families", () => {
  assert.equal(identifyAiReferrer("chatgpt.com"), "openai");
  assert.equal(identifyAiReferrer("www.chatgpt.com"), "openai");
  assert.equal(identifyAiReferrer("perplexity.ai"), "perplexity");
  assert.equal(identifyAiReferrer("claude.ai"), "anthropic");
  assert.equal(identifyAiReferrer("gemini.google.com"), "google");
  assert.equal(identifyAiReferrer("copilot.microsoft.com"), "microsoft");
  assert.equal(identifyAiReferrer("google.com"), null);
  assert.equal(identifyAiReferrer(null), null);
});

test("classifyAiResource and path filters distinguish public pages, llms.txt, and internal routes", () => {
  assert.equal(classifyAiResource("/llms.txt"), "llms_txt");
  assert.equal(classifyAiResource("/llms-full.txt"), "llms_txt");
  assert.equal(classifyAiResource("/sitemap.xml"), "sitemap");
  assert.equal(classifyAiResource("/robots.txt"), "robots");
  assert.equal(classifyAiResource("/answers/rss.xml"), "feed");
  assert.equal(classifyAiResource("/pricing"), "page");

  assert.equal(normalizeAiPath("/pricing/?ref=ai#top"), "/pricing");
  assert.equal(
    normalizeAiPath("///docs//take-new-features/"),
    "/docs/take-new-features",
  );
  assert.equal(normalizeAiPath("/"), "/");

  assert.equal(shouldTrackAiPath("/"), true);
  assert.equal(shouldTrackAiPath("/pricing"), true);
  assert.equal(shouldTrackAiPath("/llms.txt"), true);
  assert.equal(shouldTrackAiPath("/llms-full.txt"), true);
  assert.equal(shouldTrackAiPath("/robots.txt"), true);
  assert.equal(shouldTrackAiPath("/sitemap.xml"), true);
  assert.equal(shouldTrackAiPath("/answers/rss.xml"), true);
  assert.equal(shouldTrackAiPath("/api/pages"), false);
  assert.equal(shouldTrackAiPath("/admin/analytics"), false);
  assert.equal(shouldTrackAiPath("/healthz"), false);
  assert.equal(shouldTrackAiPath("/og/home.png"), false);
  assert.equal(shouldTrackAiPath("/assets/index.js"), false);
});

test("robots.txt allowance parser and managed AI crawler policy builder preserve custom rules", () => {
  const defaultRobots = "User-agent: *\nAllow: /\nDisallow: /admin/\n";
  assert.equal(parseRobotsAllowance(defaultRobots, "GPTBot"), "allowed");
  assert.equal(parseRobotsAllowance(defaultRobots, "ClaudeBot"), "allowed");
  assert.equal(detectAiRobotsPolicy(defaultRobots), "welcome_all");

  const existing = "User-agent: BadScraper\nDisallow: /";
  const searchOnly = buildAiRobotsPolicy("search_only", existing);
  assert.ok(searchOnly.includes("User-agent: BadScraper"));
  const combinedSearchOnly = `${defaultRobots}\n${searchOnly}`;
  assert.equal(parseRobotsAllowance(combinedSearchOnly, "GPTBot"), "blocked");
  assert.equal(
    parseRobotsAllowance(combinedSearchOnly, "ClaudeBot"),
    "blocked",
  );
  assert.equal(
    parseRobotsAllowance(combinedSearchOnly, "OAI-SearchBot"),
    "allowed",
  );
  assert.equal(
    parseRobotsAllowance(combinedSearchOnly, "ChatGPT-User"),
    "allowed",
  );
  assert.equal(
    parseRobotsAllowance(combinedSearchOnly, "PerplexityBot"),
    "allowed",
  );
  assert.equal(detectAiRobotsPolicy(combinedSearchOnly), "search_only");

  const blockAll = buildAiRobotsPolicy("block_all", searchOnly);
  assert.ok(blockAll.includes("User-agent: BadScraper"));
  const combinedBlockAll = `${defaultRobots}\n${blockAll}`;
  assert.equal(
    parseRobotsAllowance(combinedBlockAll, "OAI-SearchBot"),
    "blocked",
  );
  assert.equal(
    parseRobotsAllowance(combinedBlockAll, "Perplexity-User"),
    "blocked",
  );
  assert.equal(detectAiRobotsPolicy(combinedBlockAll), "block_all");

  const backToWelcome = buildAiRobotsPolicy("welcome_all", blockAll);
  assert.equal(backToWelcome, existing);
});

test("sampleAiAgentsReport generates deterministic demo data honoring filters", () => {
  const fixedNow = new Date("2026-12-13T12:00:00.000Z");
  const full = sampleAiAgentsReport({ days: 30 }, { now: fixedNow });
  assert.equal(full.sample, true);
  assert.equal(full.daily.length, 30);
  assert.ok(full.totals.hits > 0);
  assert.ok(full.totals.userFetchHits > 0);
  assert.ok(full.totals.llmsTxtHits > 0);
  assert.ok(full.totals.humanReferrals > 0);
  assert.ok(full.bots.length > 0);
  assert.ok(full.pages.length > 0);

  const onlyUserFetch = sampleAiAgentsReport(
    { days: 30, intent: "user_fetch" },
    { now: fixedNow },
  );
  assert.equal(onlyUserFetch.totals.searchHits, 0);
  assert.equal(onlyUserFetch.totals.trainingHits, 0);
  assert.ok(onlyUserFetch.totals.userFetchHits > 0);
  assert.ok(onlyUserFetch.bots.every((b) => b.intent === "user_fetch"));
});

test("analytics_ai_agents MCP tool is read-only admin and returns filtered report", async () => {
  const fixedNow = new Date("2026-12-13T12:00:00.000Z");
  const tools = aiAgentsTools({
    aiAgents: async (query) => sampleAiAgentsReport(query, { now: fixedNow }),
  });
  assert.equal(tools.length, 1);
  const tool = tools[0];
  assert.ok(tool);
  assert.equal(tool.name, "analytics_ai_agents");
  assert.equal(tool.audience, "admin");
  assert.equal(tool.annotations.readOnlyHint, true);
  assert.equal(tool.annotations.destructiveHint, false);

  const result = (await tool.handler(
    { days: 7, intent: "user_fetch" },
    {} as never,
  )) as ReturnType<typeof sampleAiAgentsReport>;
  assert.equal(result.days, 7);
  assert.equal(result.totals.searchHits, 0);
  assert.ok(result.totals.userFetchHits > 0);
});
