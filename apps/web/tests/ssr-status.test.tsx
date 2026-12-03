// @vitest-environment node
/*
 * The status page in the server render (PRD 72): the overall line, each
 * component's 90 bars and the incidents arrive in the HTML, the head points
 * feed readers at the incidents, and the footer's link to /status carries
 * a dot only while something is wrong.
 */
import {
  type Incident,
  type Status,
  type StatusSummary,
  siteTemplate,
  statusComponentIds,
  statusComponentInfo,
  templateContent,
} from "@repo/contracts";
import { describe, expect, it } from "vitest";
import { render } from "../src/entry-server";

function stored(slug: string) {
  const page = siteTemplate.find((entry) => entry.slug === slug);
  if (!page) throw new Error(`No template page ${slug}`);
  return {
    slug: page.slug,
    title: page.title,
    description: page.description,
    content: templateContent(page),
    publishedAt: "2026-11-30T10:00:00.000Z",
  };
}

const days = Array.from({ length: 90 }, (_, index) => ({
  date: new Date(Date.UTC(2026, 8, 5 + index)).toISOString().slice(0, 10),
  uptime: index < 30 ? null : index === 80 ? 0.97 : 1,
}));
const incident: Incident = {
  id: "inc-1",
  title: "Sign-in emails are slow",
  impact: "minor",
  status: "identified",
  components: ["email"],
  createdAt: "2026-12-03T09:00:00.000Z",
  updatedAt: "2026-12-03T09:30:00.000Z",
  resolvedAt: null,
  updates: [
    {
      id: "u2",
      status: "identified",
      message: "A provider is queueing mail.",
      createdAt: "2026-12-03T09:30:00.000Z",
    },
    {
      id: "u1",
      status: "investigating",
      message: "Some emails arrive late.",
      createdAt: "2026-12-03T09:00:00.000Z",
    },
  ],
};
const allUp: Status = {
  overall: { state: "operational", text: "All systems operational" },
  components: statusComponentIds.map((id) => ({
    id,
    name: statusComponentInfo[id].name,
    description: statusComponentInfo[id].description,
    state: "up",
    since: "2026-12-01T00:00:00.000Z",
    uptime: 0.9995,
    days,
  })),
  incidents: { open: [], recent: [] },
  checkedAt: "2026-12-03T10:00:00.000Z",
};
const degraded: Status = {
  ...allUp,
  overall: { state: "degraded", text: "We're looking into an issue" },
  components: allUp.components.map((component) =>
    component.id === "web" ? { ...component, state: "degraded" } : component,
  ),
  incidents: { open: [incident], recent: [] },
};

async function renderAt(
  url: string,
  slug: string,
  status: Status,
  summary: StatusSummary = status.overall,
) {
  const asked: string[] = [];
  const result = await render({
    url,
    origin: "https://example.com",
    fetch: async (address: string) => {
      const parsed = new URL(address, "http://ssr.local");
      asked.push(parsed.pathname);
      if (parsed.pathname === "/api/pages")
        return Response.json({
          page: stored(slug),
          header: stored("site-header"),
          footer: stored("site-footer"),
          experiments: [],
          personalised: false,
        });
      if (parsed.pathname === "/api/status") return Response.json(status);
      if (parsed.pathname === "/api/status/summary")
        return Response.json(summary);
      return Response.json({ error: "Not found" }, { status: 404 });
    },
  });
  expect(result.status).toBe(200);
  return { ...result, asked };
}

describe("the status page, server-rendered", () => {
  it("says all is well, with 90 bars per component and the feed in the head", async () => {
    const { html, head, asked } = await renderAt("/status", "status", allUp);
    expect(asked).toContain("/api/status");
    // The board's read gives the footer's dot its line.
    expect(asked).not.toContain("/api/status/summary");
    expect(html).toContain("All systems operational");
    for (const id of statusComponentIds)
      expect(html).toContain(statusComponentInfo[id].name);
    expect(html.match(/class="status-bar"/g)?.length).toBe(
      90 * statusComponentIds.length,
    );
    expect(html).toContain("99.95%");
    expect(html).toContain("Last checked 3 Dec, 10:00 UTC");
    expect(html).not.toContain('aria-busy="true"');
    expect(html).toContain('href="/status/rss.xml"');
    expect(
      head.links.some(
        (link) =>
          link.rel === "alternate" &&
          link.href === "https://example.com/status/rss.xml",
      ),
    ).toBe(true);
    // All up: no dot beside the footer's link.
    expect(html).toContain('href="/status"');
    expect(html).not.toContain("site-footer-status");
  });

  it("shows a degraded component and the open incident's updates, newest first", async () => {
    const { html } = await renderAt("/status", "status", degraded);
    expect(html).toContain("We&#x27;re looking into an issue");
    expect(html).toContain("Degraded");
    expect(html).toContain('id="incident-inc-1"');
    expect(html).toContain("Sign-in emails are slow");
    expect(html.indexOf("A provider is queueing mail.")).toBeLessThan(
      html.indexOf("Some emails arrive late."),
    );
    // The footer's dot says why.
    expect(html).toMatch(
      /class="site-footer-status"[^>]*data-state="degraded"|data-state="degraded"[^>]*class="site-footer-status"/,
    );
  });

  it("shows the footer's dot on any page while something is wrong", async () => {
    const { html, asked } = await renderAt(
      "/pricing",
      "pricing",
      allUp,
      degraded.overall,
    );
    expect(asked).toContain("/api/status/summary");
    expect(asked).not.toContain("/api/status");
    expect(html).toContain("site-footer-status");
    expect(html).toContain('aria-label="We&#x27;re looking into an issue"');
  });
});
