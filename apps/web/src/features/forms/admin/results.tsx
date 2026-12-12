/*
 * A form's Results tab (PRD 73): how many saw it, started it and sent it in
 * the last 7, 30 or 90 days, its scored questions' scores (PRD 95), where
 * people gave up between steps, each day's views and answers, and which
 * sources the answers came from.
 */
import type { FormDefinition, FormDetail } from "@repo/contracts";
import {
  createDataTableColumnHelper,
  DataTable,
  Segmented,
  SegmentedItem,
  TrendChart,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { BarChart3 } from "lucide-react";
import { useMemo } from "react";
import { Loading, QueryError } from "../../../components/query-state";
import { Tile } from "../../admin/list";
import { count, percent, shortDay } from "../../experiments/queries";
import { resultsOptions } from "../api";
import { FormScoresSection } from "./scores";

const windows = [7, 30, 90] as const;

const share = (part: number, whole: number) => (whole > 0 ? part / whole : 0);
/** A rate, or a dash when there is nothing to divide by yet. */
const rate = (part: number, whole: number) =>
  whole > 0 ? percent(part / whole) : "—";

const sourceCol = createDataTableColumnHelper<{
  source: string;
  submissions: number;
}>();

export function FormResults({
  form,
  definition,
}: {
  form: FormDetail;
  definition: FormDefinition;
}) {
  const search = useSearch({ from: "/admin/forms/$formId" });
  const navigate = useNavigate({ from: "/admin/forms/$formId" });
  const days = search.days ?? 30;
  const query = useQuery(resultsOptions(form.id, days));
  const data = query.data;
  const multiStep = definition.steps.length > 1;
  const totalSubmissions = data?.submissions ?? 0;

  const sourceColumns = useMemo(
    () => [
      sourceCol.accessor("source", {
        header: "Source",
        cell: (info) => (
          <span className="block max-w-80 truncate font-[550] text-foreground">
            {info.getValue()}
          </span>
        ),
      }),
      sourceCol.accessor("submissions", {
        header: "Answers",
        cell: (info) => (
          <span className="block text-right tabular-nums">
            {count(info.getValue())}
          </span>
        ),
      }),
      sourceCol.accessor((row) => share(row.submissions, totalSubmissions), {
        id: "share",
        header: "Share",
        cell: (info) => (
          <span className="block text-right text-muted-foreground tabular-nums">
            {percent(info.getValue(), 0)}
          </span>
        ),
      }),
    ],
    [totalSubmissions],
  );

  return (
    <div className="min-h-0 flex-1 overflow-auto">
      <div className="mx-auto grid max-w-[960px] gap-5 px-5 py-6 max-sm:px-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="grid gap-0.5">
            <h2 className="font-[550] text-[15px] text-foreground">Results</h2>
            <p className="text-muted-foreground">
              Visitors counted once each. Answers filed as spam are left out.
            </p>
          </div>
          <span className="flex-1" />
          <Segmented
            type="single"
            aria-label="Period"
            value={String(days)}
            className="w-auto"
            onValueChange={(value) =>
              value &&
              void navigate({
                search: (prev) => ({
                  ...prev,
                  days: value === "30" ? undefined : (Number(value) as 7 | 90),
                }),
                replace: true,
              })
            }
          >
            {windows.map((item) => (
              <SegmentedItem
                key={item}
                value={String(item)}
                className="whitespace-nowrap px-3"
              >
                {item} days
              </SegmentedItem>
            ))}
          </Segmented>
        </div>

        {query.isError ? (
          <QueryError error={query.error} retry={() => query.refetch()} />
        ) : query.isPending || !data ? (
          <Loading />
        ) : data.views === 0 && data.submissions === 0 ? (
          <div className="grid justify-items-center gap-3 rounded-(--fr-radius) bg-(--fr-input) px-5 py-14 text-center">
            <BarChart3
              className="size-5 text-(--fr-component)"
              aria-hidden="true"
            />
            <h3 className="font-[550] text-foreground">
              Nothing in the last {days} days
            </h3>
            <p className="max-w-[420px] text-muted-foreground leading-[1.6]">
              {form.status === "draft"
                ? "Publish the form and put it on a page. Views, starts and answers show here as visitors arrive."
                : form.pages.length
                  ? "Views count when the form scrolls into sight, starts when someone types their first answer."
                  : "Add a Form block to a page and choose this form to start collecting."}
            </p>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-5 gap-2.5 max-lg:grid-cols-3 max-sm:grid-cols-2">
              <Tile
                label="Saw it"
                value={count(data.views)}
                hint={
                  data.closedViews
                    ? `${count(data.closedViews)} while it was closed`
                    : undefined
                }
              />
              <Tile
                label="Started"
                value={count(data.starts)}
                hint={
                  data.views
                    ? `${percent(share(data.starts, data.views), 0)} of views`
                    : undefined
                }
              />
              <Tile label="Sent" value={count(data.submissions)} />
              <Tile
                label="Conversion"
                value={rate(data.sentAfterView, data.views)}
                hint="Of visitors who saw it"
              />
              <Tile
                label="Finished"
                value={rate(data.sentAfterStart, data.starts)}
                hint="Of visitors who started"
              />
            </div>

            <FormScoresSection formId={form.id} days={days} />

            <section className="grid gap-2.5">
              <h3 className="font-[550] text-foreground">Each day</h3>
              <TrendChart
                label={`Views and answers each day, last ${data.days} days`}
                format={count}
                height={200}
                series={[
                  {
                    id: "views",
                    name: "Saw it",
                    index: 0,
                    points: data.daily.map((day) => ({
                      x: shortDay(day.day),
                      y: day.views,
                    })),
                  },
                  {
                    id: "submissions",
                    name: "Sent",
                    index: 1,
                    points: data.daily.map((day) => ({
                      x: shortDay(day.day),
                      y: day.submissions,
                    })),
                  },
                ]}
              />
            </section>

            {multiStep && (
              <section className="grid gap-2.5">
                <div className="grid gap-0.5">
                  <h3 className="font-[550] text-foreground">
                    Where people stop
                  </h3>
                  <p className="text-muted-foreground">
                    Of those who started, how many got past each step.
                  </p>
                </div>
                <ol className="grid gap-2">
                  {data.steps.map((step, index) => {
                    const before =
                      index === 0
                        ? data.starts
                        : (data.steps[index - 1]?.completed ?? 0);
                    const width = share(step.completed, data.starts);
                    const lost = Math.max(before - step.completed, 0);
                    return (
                      <li
                        key={step.id}
                        className="grid grid-cols-[minmax(0,180px)_1fr_auto] items-center gap-3 max-sm:grid-cols-[1fr_auto]"
                      >
                        <span
                          className="truncate text-foreground"
                          title={step.title}
                        >
                          {index + 1}. {step.title}
                        </span>
                        <span className="relative h-6 overflow-hidden rounded-[4px] bg-(--fr-input) max-sm:col-span-2 max-sm:row-start-2">
                          <span
                            className="absolute inset-y-0 left-0 rounded-[4px] bg-tint/70 transition-[width] duration-300"
                            style={{ width: `${Math.min(width, 1) * 100}%` }}
                          />
                        </span>
                        <span className="whitespace-nowrap text-right tabular-nums">
                          <span className="text-foreground">
                            {count(step.completed)}
                          </span>
                          {lost > 0 && (
                            <span className="ml-2 text-(--fr-text-muted)">
                              −{count(lost)}
                            </span>
                          )}
                        </span>
                      </li>
                    );
                  })}
                </ol>
              </section>
            )}

            <section className="grid gap-2.5">
              <h3 className="font-[550] text-foreground">
                Where answers came from
              </h3>
              <DataTable
                data={data.sources}
                columns={sourceColumns}
                getRowId={(source) => source.source}
                ariaLabel="Where answers came from"
                pageSize={10}
                hideFooterWhenSinglePage
                dense
                emptyState="No answers in this period."
              />
            </section>
          </>
        )}
      </div>
    </div>
  );
}
