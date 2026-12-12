import {
  Combobox,
  type ComboboxOption,
  createDataTableColumnHelper,
  DataTable,
  KpiCard,
  KpiGrid,
  MultiCombobox,
} from "@repo/ui";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { beforeAll, describe, expect, it, vi } from "vitest";

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  Element.prototype.scrollIntoView ??= () => {};
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.releasePointerCapture ??= () => {};
});

type Row = {
  id: string;
  name: string;
  duration: number;
};

const helper = createDataTableColumnHelper<Row>();
const columns = [
  helper.accessor("name", { header: "Name" }),
  helper.accessor("duration", { header: "Duration" }),
];

const rows: Row[] = Array.from({ length: 23 }, (_, index) => ({
  id: `r-${index + 1}`,
  name: `Job ${String(index + 1).padStart(2, "0")}`,
  duration: (23 - index) * 10,
}));

describe("DataTable", () => {
  it("shows 10 rows per page by default and pages forward and back", () => {
    render(<DataTable data={rows} columns={columns} ariaLabel="Jobs" />);

    expect(screen.getByText("Showing 1–10 of 23")).toBeTruthy();
    expect(screen.getByText("Page 1 of 3")).toBeTruthy();
    expect(screen.getByText("Job 01")).toBeTruthy();
    expect(screen.getByText("Job 10")).toBeTruthy();
    expect(screen.queryByText("Job 11")).toBeNull();

    const prev = screen.getByRole("button", { name: "Previous page" });
    const next = screen.getByRole("button", { name: "Next page" });
    expect((prev as HTMLButtonElement).disabled).toBe(true);
    expect((next as HTMLButtonElement).disabled).toBe(false);

    fireEvent.click(next);
    expect(screen.getByText("Showing 11–20 of 23")).toBeTruthy();
    expect(screen.getByText("Job 11")).toBeTruthy();
    expect(screen.queryByText("Job 01")).toBeNull();

    fireEvent.click(next);
    expect(screen.getByText("Showing 21–23 of 23")).toBeTruthy();
    expect(screen.getByText("Job 23")).toBeTruthy();
    expect((next as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(prev);
    expect(screen.getByText("Page 2 of 3")).toBeTruthy();
  });

  it("sorts rows when clicking a sortable column header", () => {
    render(<DataTable data={rows} columns={columns} ariaLabel="Jobs" />);

    const durationButton = screen.getByRole("button", { name: /Duration/i });
    const headerCell = durationButton.closest("th");
    expect(headerCell?.getAttribute("aria-sort")).toBe("none");

    fireEvent.click(durationButton);
    expect(headerCell?.getAttribute("aria-sort")).toBe("descending");
    const firstDescRow = screen.getAllByRole("row")[1];
    expect(firstDescRow).toBeDefined();
    if (firstDescRow) {
      expect(within(firstDescRow).getByText("Job 01")).toBeTruthy();
    }

    fireEvent.click(durationButton);
    expect(headerCell?.getAttribute("aria-sort")).toBe("ascending");
    const firstAscRow = screen.getAllByRole("row")[1];
    expect(firstAscRow).toBeDefined();
    if (firstAscRow) {
      expect(within(firstAscRow).getByText("Job 23")).toBeTruthy();
    }

    const nameButton = screen.getByRole("button", { name: /Name/i });
    const nameHeader = nameButton.closest("th");
    fireEvent.click(nameButton);
    expect(nameHeader?.getAttribute("aria-sort")).toBe("ascending");
  });

  it("filters live via search and resets to page 1", () => {
    render(
      <DataTable
        data={rows}
        columns={columns}
        searchPlaceholder="Search jobs…"
        globalFilterFn={(row, query) => row.name.toLowerCase().includes(query)}
        emptyState="Nothing matched."
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Next page" }));
    expect(screen.getByText("Page 2 of 3")).toBeTruthy();

    const search = screen.getByPlaceholderText("Search jobs…");
    fireEvent.change(search, { target: { value: "Job 03" } });
    expect(screen.getByText("Showing 1–1 of 1")).toBeTruthy();
    expect(screen.getByText("Job 03")).toBeTruthy();

    fireEvent.change(search, { target: { value: "does-not-exist" } });
    expect(screen.getByText("Nothing matched.")).toBeTruthy();
  });

  it("fires onRowClick on click and keyboard Enter", () => {
    const onRowClick = vi.fn();
    render(
      <DataTable
        data={rows.slice(0, 2)}
        columns={columns}
        onRowClick={onRowClick}
      />,
    );
    const firstRow = screen.getByText("Job 01").closest("tr");
    expect(firstRow).not.toBeNull();
    if (firstRow) {
      fireEvent.click(firstRow);
      fireEvent.keyDown(firstRow, { key: "Enter" });
    }
    expect(onRowClick).toHaveBeenCalledTimes(2);
    expect(onRowClick).toHaveBeenCalledWith(rows[0]);
  });
});

const options: ComboboxOption[] = [
  { value: "home", label: "Home", description: "/", group: "Marketing" },
  {
    value: "pricing",
    label: "Pricing",
    description: "/pricing",
    group: "Marketing",
  },
  {
    value: "product",
    label: "Product page",
    description: "/products/…",
    group: "Designs",
    keywords: ["shop", "store"],
  },
];

describe("Combobox & MultiCombobox", () => {
  it("filters by label, description, or keywords and selects an option", () => {
    function Harness() {
      const [value, setValue] = useState("home");
      return (
        <Combobox
          options={options}
          value={value}
          onValueChange={setValue}
          searchPlaceholder="Find a page…"
          ariaLabel="Page"
        />
      );
    }

    render(<Harness />);
    const trigger = screen.getByRole("combobox", { name: "Page" });
    expect(trigger.textContent).toContain("Home");

    fireEvent.click(trigger);
    const input = screen.getByPlaceholderText("Find a page…");
    fireEvent.change(input, { target: { value: "store" } });
    expect(screen.getByText("Product page")).toBeTruthy();
    expect(screen.queryByText("Pricing")).toBeNull();

    fireEvent.click(screen.getByText("Product page"));
    expect(trigger.textContent).toContain("Product page");
  });

  it("selects and removes multiple options in MultiCombobox", () => {
    function Harness() {
      const [values, setValues] = useState<string[]>(["home"]);
      return (
        <MultiCombobox
          options={options}
          values={values}
          onValuesChange={setValues}
          searchPlaceholder="Find pages…"
          ariaLabel="Pages"
        />
      );
    }

    render(<Harness />);
    const trigger = screen.getByRole("combobox", { name: "Pages" });
    fireEvent.click(trigger);
    fireEvent.click(screen.getByText("Pricing"));

    expect(screen.getByRole("button", { name: "Remove Home" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Remove Pricing" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Remove Home" }));
    expect(screen.queryByRole("button", { name: "Remove Home" })).toBeNull();
    expect(screen.getByRole("button", { name: "Remove Pricing" })).toBeTruthy();
  });
});

describe("DataTable v2 (PRD 171 Part A) & KpiGrid", () => {
  it("supports server-side manualPagination and controlled search without client slicing", () => {
    const onPageChange = vi.fn();
    const onSearchChange = vi.fn();
    const page2Rows = rows.slice(10, 20);

    render(
      <DataTable
        data={page2Rows}
        columns={columns}
        searchPlaceholder="Search server…"
        searchValue="job"
        onSearchChange={onSearchChange}
        manualPagination={{
          page: 2,
          total: 23,
          pageSize: 10,
          onPageChange,
        }}
      />,
    );

    expect(screen.getByText("Showing 11–20 of 23")).toBeTruthy();
    expect(screen.getByText("Page 2 of 3")).toBeTruthy();
    expect(screen.getByText("Job 11")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Next page" }));
    expect(onPageChange).toHaveBeenCalledWith(3);

    fireEvent.click(screen.getByRole("button", { name: "Previous page" }));
    expect(onPageChange).toHaveBeenCalledWith(1);

    const search = screen.getByPlaceholderText("Search server…");
    fireEvent.change(search, { target: { value: "nightly" } });
    expect(onSearchChange).toHaveBeenCalledWith("nightly");
  });

  it("renders skeleton rows when loading with empty data and hides single-page footer when requested", () => {
    const { rerender, container } = render(
      <DataTable data={[]} columns={columns} loading loadingRows={4} />,
    );
    expect(container.querySelectorAll("tbody tr").length).toBe(4);
    expect(screen.queryByText("No matching rows.")).toBeNull();

    rerender(
      <DataTable
        data={rows.slice(0, 3)}
        columns={columns}
        hideFooterWhenSinglePage
      />,
    );
    expect(screen.queryByText(/Showing/)).toBeNull();
  });

  it("renders KpiGrid and KpiCard with tabular values and hints", () => {
    render(
      <KpiGrid columns={3}>
        <KpiCard label="Total users" value={42} hint="12 active today" />
        <KpiCard label="At risk" value={3} tone="warning" />
        <KpiCard label="Healthy" value="92%" tone="success" />
      </KpiGrid>,
    );
    expect(screen.getByText("Total users")).toBeTruthy();
    expect(screen.getByText("42")).toBeTruthy();
    expect(screen.getByText("12 active today")).toBeTruthy();
    expect(screen.getByText("92%")).toBeTruthy();
  });
});
