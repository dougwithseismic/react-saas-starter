/*
 * A course's Analytics tab (PRD 135): beside each funnel step, how many
 * stopped there and how many of those left; the revenue's cancellations,
 * renewals, store sales less refunds and refunds; and Download CSV for the
 * window, a download for the read-only viewer too (it names no one). The
 * router and the session are stubbed; the funnel comes from a stubbed
 * query, as the server sends it.
 */
import type { AdminCourse, CourseFunnel } from "@repo/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CourseAnalyticsTab } from "../src/features/courses/admin/analytics";

let days: number | undefined;
let funnel: CourseFunnel;
let role = "admin";
vi.mock("@tanstack/react-router", () => ({
  useSearch: () => ({ days }),
  useNavigate: () => vi.fn(),
}));
vi.mock("../src/features/courses/queries", () => ({
  courseFunnelOptions: (id: string, query: { days?: number }) => ({
    queryKey: ["funnel", id, query.days ?? null],
    queryFn: async () => funnel,
  }),
}));
vi.mock("../src/features/auth/queries", () => ({
  sessionOptions: {
    queryKey: ["test-session"],
    queryFn: async () => ({ session: { id: "s" }, user: { id: "u", role } }),
  },
}));

const course = { id: "course_1", certificates: true } as AdminCourse;

const step = (
  kind: CourseFunnel["steps"][number]["kind"],
  label: string,
  people: number,
  dropped: number,
  stopped: number,
  left: number,
  lessonId: string | null = null,
) => ({
  kind,
  lessonId,
  label,
  people,
  share: people / 10,
  dropped,
  stopped,
  left,
});

function funnelOf(): CourseFunnel {
  return {
    courseId: course.id,
    days: days ?? null,
    since: days ? "2026-11-10T00:00:00.000Z" : null,
    steps: [
      step("enrolled", "Enrolled", 10, 0, 2, 0),
      step("started", "Started", 8, 2, 1, 0),
      step("lesson", "Pick the customer", 7, 1, 4, 2, "lesson_1"),
      step("lesson", "Price on value", 3, 4, 0, 0, "lesson_2"),
      step("completed", "Completed", 3, 0, 3, 1),
    ],
    dropOff: {
      lessonId: "lesson_2",
      label: "Price on value",
      dropped: 4,
      share: 4 / 7,
    },
    completion: 0.3,
    certificates: 2,
    revenue: {
      subscriptions: 5,
      trials: 1,
      mrr: [{ currency: "usd", amount: 7600 }],
      cancelled: 2,
      renewed: 1,
      unlinked: 1,
      store: {
        orders: 3,
        refunded: 1,
        amounts: [{ currency: "gbp", paid: 14700, refunded: 2000, net: 12700 }],
      },
      students: { plan: 4, free: 0, email: 0, admin: 3, purchase: 3 },
    },
  };
}

function draw() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <CourseAnalyticsTab course={course} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  days = undefined;
  role = "admin";
  funnel = funnelOf();
});

describe("a course's Analytics tab", () => {
  it("says beside each step how many stopped there and left", async () => {
    draw();
    const list = await screen.findByRole("list", {
      name: "From enrolling to finishing",
    });
    const rows = within(list).getAllByRole("listitem");
    expect(rows).toHaveLength(5);
    expect(rows[0]).toHaveTextContent("2 stopped here");
    expect(rows[0]).not.toHaveTextContent("left");
    expect(rows[2]).toHaveTextContent(
      "4 stopped here · 2 left (cancelled or refunded)",
    );
    // No one stopped at the second lesson: nothing said.
    expect(rows[3]).not.toHaveTextContent("stopped here");
    expect(rows[4]).toHaveTextContent(
      "3 finished · 1 left (cancelled or refunded)",
    );
  });

  it("shows cancellations, renewals, store sales less refunds and refunds", async () => {
    draw();
    const revenue = await screen.findByRole("region", { name: "Revenue" });
    const cancelled = within(revenue).getByText("Cancelled")
      .parentElement as HTMLElement;
    expect(within(cancelled).getByText("2")).toBeInTheDocument();
    expect(
      within(revenue).getByText(
        "1 of 4 renewed at least once · 1 from before these were tracked",
      ),
    ).toBeInTheDocument();
    expect(within(revenue).getByText("£127.00")).toBeInTheDocument();
    expect(
      within(revenue).getByText("3 orders for the course on its own"),
    ).toBeInTheDocument();
    expect(
      within(revenue).getByText("£20.00 back, in full or in part"),
    ).toBeInTheDocument();
  });

  it("says when nothing was sold or started", async () => {
    funnel = {
      ...funnel,
      revenue: {
        ...funnel.revenue,
        subscriptions: 0,
        trials: 0,
        mrr: [],
        cancelled: 0,
        renewed: 0,
        unlinked: 0,
        store: { orders: 0, refunded: 0, amounts: [] },
      },
    };
    draw();
    expect(await screen.findByText("None started yet")).toBeInTheDocument();
    expect(screen.getByText("None in this window")).toBeInTheDocument();
    expect(screen.getByText("No sales refunded")).toBeInTheDocument();
  });

  it("downloads the window's CSV, for the read-only viewer too", async () => {
    days = 30;
    role = "viewer";
    funnel = funnelOf();
    draw();
    const link = await screen.findByRole("link", { name: "Download CSV" });
    expect(link).toHaveAttribute(
      "href",
      "/api/admin/courses/course_1/funnel/export?days=30",
    );
    expect(link).toHaveAttribute("download");
  });
});
