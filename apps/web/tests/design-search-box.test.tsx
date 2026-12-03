import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { designSearch } from "../src/features/design/search";
import { useSearchBox } from "../src/features/design/shell";

// The box stays drawn across the navigation, as a view is until the next
// page replaces it.
function Box() {
  const [query, setQuery] = useSearchBox(undefined);
  return (
    <input
      aria-label="Search"
      value={query}
      onChange={(event) => setQuery(event.target.value)}
    />
  );
}

async function draw(at: string) {
  const root = createRootRoute({
    component: () => (
      <>
        <Box />
        <Outlet />
      </>
    ),
  });
  const design = createRoute({
    getParentRoute: () => root,
    path: "admin/design",
    validateSearch: (search) => designSearch.parse(search),
  });
  const component = createRoute({
    getParentRoute: () => root,
    path: "admin/design/c/$id",
  });
  const router = createRouter({
    routeTree: root.addChildren([design, component]),
    history: createMemoryHistory({ initialEntries: [at] }),
  });
  render(<RouterProvider router={router} />);
  await act(() => router.load());
  return router;
}

const pause = () => act(() => new Promise((done) => setTimeout(done, 400)));

describe("Design's search box", () => {
  it("puts what's typed in the address after a pause", {
    timeout: 10_000,
  }, async () => {
    const router = await draw("/admin/design?view=map");
    fireEvent.change(screen.getByLabelText("Search"), {
      target: { value: "pricing" },
    });
    // After the pause, however long a busy run takes to get there.
    await waitFor(
      () =>
        expect(router.state.location.search).toMatchObject({
          view: "map",
          q: "pricing",
        }),
      { timeout: 5000 },
    );
    expect(router.state.location.pathname).toBe("/admin/design");
  });

  it("drops a search still waiting when the admin has left Design", async () => {
    const router = await draw("/admin/design?view=map");
    fireEvent.change(screen.getByLabelText("Search"), {
      target: { value: "pricing" },
    });
    await act(() =>
      router.navigate({
        to: "/admin/design/c/$id",
        params: { id: "block:PricingPlans" },
      }),
    );
    await pause();
    expect(router.state.location.pathname).toMatch(
      /^\/admin\/design\/c\/block(%3A|:)PricingPlans$/,
    );
  });
});
