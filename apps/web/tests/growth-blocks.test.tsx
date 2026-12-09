/*
 * The growth blocks (PRD 95, part B) as visitors meet them: Social proof
 * says its real count or nothing; What's new shows the newest entry while
 * it's recent, linking to its day on the changelog; and the plan quiz
 * works out a plan from its answers, moving focus to the answer.
 */
import {
  type Changelog,
  latestChangeDefaults,
  type PageContent,
  planQuizDefaults,
  type SiteBlockName,
  type SocialProofCounts,
  socialProofDefaults,
  starterPageContent,
} from "@repo/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderToString } from "react-dom/server";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { preloadBlocks } from "../src/features/site/block-files";
import { SiteContext } from "../src/features/site/kit/editable";
import { Content } from "../src/features/site/page";

window.matchMedia = (query: string) =>
  ({
    matches: false,
    media: query,
    addEventListener() {},
    removeEventListener() {},
  }) as unknown as MediaQueryList;
window.IntersectionObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
  takeRecords() {
    return [];
  }
} as unknown as typeof IntersectionObserver;

afterEach(() => {
  document.body.innerHTML = "";
});

// A page's loader loads its blocks' code before it draws (loadSite).
beforeAll(() =>
  preloadBlocks(
    ["SocialProof", "LatestChange", "PlanQuiz"].map((name) => ({
      type: { resolvedName: name },
    })),
  ),
);

/** A page with these blocks in its hero, or between sections (`top`). */
function pageWith(
  blocks: [
    id: string,
    name: SiteBlockName,
    props: Record<string, unknown>,
    top?: boolean,
  ][],
) {
  const page: PageContent = starterPageContent("Growth");
  for (const [id, name, props, top] of blocks) {
    const parent = top ? "ROOT" : "hero";
    page[id] = {
      type: { resolvedName: name },
      isCanvas: false,
      props,
      displayName: name,
      custom: {},
      hidden: false,
      nodes: [],
      linkedNodes: {},
      parent,
    };
    page[parent]?.nodes.push(id);
  }
  return page;
}

const today = new Date().toISOString().slice(0, 10);
const changelogOn = (date: string): Changelog => ({
  days: [
    {
      date,
      entries: [
        {
          title: "Overlays can show the news",
          kind: "New",
          points: [
            "A **What's new** corner reads [the changelog](/changelog).",
          ],
          tryIt: null,
        },
      ],
    },
  ],
});

function serve(
  page: PageContent,
  data: { proof?: SocialProofCounts; changelog?: Changelog } = {},
) {
  const client = new QueryClient();
  if (data.proof) client.setQueryData(["social-proof"], data.proof);
  if (data.changelog) client.setQueryData(["changelog"], data.changelog);
  return renderToString(
    <QueryClientProvider client={client}>
      <SiteContext.Provider value={{ nav: "light", part: false }}>
        <Content content={page} />
      </SiteContext.Provider>
    </QueryClientProvider>,
  );
}

describe("Social proof", () => {
  const page = pageWith([
    ["people", "SocialProof", socialProofDefaults],
    [
      "teams",
      "SocialProof",
      {
        ...socialProofDefaults,
        metric: "customers",
        text: "Trusted by {count} teams",
      },
      true,
    ],
  ]);

  it("says the real count, rounded, read as at least", () => {
    const html = serve(page, { proof: { signups: 1_200, customers: 40 } });
    expect(html).toContain("Join 1,200+ people already using it.");
    expect(html).toContain("Trusted by 40+ teams");
    // Between sections it sits in the page's column.
    expect(html).toContain("site-growth-band");
  });

  it("says nothing below the floor, or without counts", () => {
    const html = serve(page, { proof: { signups: null, customers: 40 } });
    expect(html).not.toContain("people already using it");
    expect(html).toContain("Trusted by 40+ teams");
    expect(serve(page)).not.toContain("site-proof");
  });
});

describe("What's new", () => {
  it("shows the newest entry while it's recent, linking to its day", () => {
    const html = serve(
      pageWith([["news", "LatestChange", latestChangeDefaults]]),
      { changelog: changelogOn(today) },
    );
    expect(html).toContain("What&#x27;s new");
    expect(html).toContain(`dateTime="${today}"`);
    expect(html).toContain("Overlays can show the news");
    expect(html).toContain("A What&#x27;s new corner reads the changelog.");
    expect(html).toContain(`href="/changelog#${today}"`);
  });

  it("goes once the entry is older than its window, unless it has none", () => {
    const old = { changelog: changelogOn("2020-01-01") };
    expect(
      serve(pageWith([["news", "LatestChange", latestChangeDefaults]]), old),
    ).not.toContain("site-news");
    expect(
      serve(
        pageWith([
          ["news", "LatestChange", { ...latestChangeDefaults, within: "0" }],
        ]),
        old,
      ),
    ).toContain("Overlays can show the news");
  });
});

describe("Which plan is right for you?", () => {
  function quiz() {
    return render(
      <QueryClientProvider client={new QueryClient()}>
        <SiteContext.Provider value={{ nav: "light", part: false }}>
          <Content
            content={pageWith([["quiz", "PlanQuiz", planQuizDefaults]])}
          />
        </SiteContext.Provider>
      </QueryClientProvider>,
    );
  }

  it("asks its questions and recommends the plan that fits", async () => {
    const user = userEvent.setup();
    quiz();
    expect(
      screen.getByRole("heading", { name: "Which plan is right for you?" }),
    ).toBeTruthy();
    const people = screen.getByRole("group", {
      name: "How many people will use it?",
    });
    expect(people.querySelectorAll("input[type=radio]")).toHaveLength(4);
    await user.click(screen.getByLabelText("2 to 5"));
    await user.click(screen.getByLabelText("Up to 3"));
    await user.click(screen.getByLabelText("API access"));
    await user.click(screen.getByRole("button", { name: "Show my plan" }));
    const answer = screen.getByRole("heading", {
      name: "Pro is right for you",
    });
    expect(document.activeElement).toBe(answer);
    expect(screen.getByText("5 seats")).toBeTruthy();
    expect(screen.getByText("14-day free trial")).toBeTruthy();
    expect(
      screen
        .getByRole("link", { name: "Try Pro free for 14 days" })
        .getAttribute("href"),
    ).toBe("/sign-up");
    expect(
      screen
        .getByRole("link", { name: "Compare every plan" })
        .getAttribute("href"),
    ).toBe("/pricing");

    // Start again: the questions, empty, with focus on the first.
    await user.click(screen.getByRole("button", { name: "Start again" }));
    const first = screen.getByLabelText("Just me");
    expect(document.activeElement).toBe(first);
    expect((first as HTMLInputElement).checked).toBe(false);
  });

  it("points past the biggest plan to a conversation", async () => {
    const user = userEvent.setup();
    quiz();
    await user.click(screen.getByLabelText("More than 100"));
    await user.click(screen.getByLabelText("More than 25"));
    await user.click(screen.getByRole("button", { name: "Show my plan" }));
    expect(
      screen.getByRole("heading", { name: "Team comes closest" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "Talk to us" }).getAttribute("href"),
    ).toBe("/contact");
  });

  it("needs the people and projects answered first", async () => {
    const user = userEvent.setup();
    quiz();
    await user.click(screen.getByRole("button", { name: "Show my plan" }));
    expect(
      screen.queryByRole("heading", { name: /^\w+ is right for you$/ }),
    ).toBe(null);
    expect(screen.getByRole("button", { name: "Show my plan" })).toBeTruthy();
  });
});
