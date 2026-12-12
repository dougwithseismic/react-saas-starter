import { workshop } from "../workshop";
import { Badge } from "./badge";
import { createDataTableColumnHelper, DataTable } from "./data-table";

type JobRow = {
  id: string;
  job: string;
  status: "succeeded" | "failed" | "running";
  durationMs: number;
};

const helper = createDataTableColumnHelper<JobRow>();
const columns = [
  helper.accessor("job", {
    header: "Job",
    cell: (info) => (
      <code className="font-mono text-[12px]">{info.getValue()}</code>
    ),
  }),
  helper.accessor("status", {
    header: "Status",
    cell: (info) => {
      const value = info.getValue();
      const variant =
        value === "succeeded"
          ? "success"
          : value === "failed"
            ? "destructive"
            : "tint";
      return <Badge variant={variant}>{value}</Badge>;
    },
  }),
  helper.accessor("durationMs", {
    header: "Duration",
    cell: (info) => `${info.getValue()} ms`,
  }),
];

const rows: JobRow[] = Array.from({ length: 14 }, (_, index) => ({
  id: `run-${index + 1}`,
  job: index % 2 === 0 ? "nightlyCleanup" : "weeklyDigest",
  status: index === 2 ? "failed" : index === 0 ? "running" : "succeeded",
  durationMs: 120 + index * 35,
}));

export default {
  DataTable: workshop(DataTable<JobRow>, {
    parts: [],
    states: {
      default: {
        data: rows,
        columns,
        pageSize: 10,
        searchPlaceholder: "Search runs…",
        ariaLabel: "Job runs",
      },
      dense: {
        data: rows.slice(0, 5),
        columns,
        dense: true,
        ariaLabel: "Dense runs",
      },
      empty: {
        data: [],
        columns,
        emptyState: "No job runs yet.",
        ariaLabel: "Empty runs",
      },
      loading: {
        data: [],
        columns,
        loading: true,
        loadingRows: 5,
        ariaLabel: "Loading runs",
      },
    },
  }),
};
