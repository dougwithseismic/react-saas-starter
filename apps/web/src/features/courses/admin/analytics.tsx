/*
 * A course's Analytics tab in Admin → Courses (PRD 99, part B2): the
 * completion funnel (enrolled, started, each lesson, finished) for the
 * people who enrolled in the window, the lesson most of them stop at,
 * certificates given, and what the course brought in. Since PRD 135 the
 * revenue counts the course's store sales less refunds, which of its
 * subscriptions were cancelled or renewed, and beside each step how many
 * stopped there and left; Download CSV has the revenue row by row. Every
 * number comes from the server; the browser only lays them out. The window
 * is in the address (?days=), all time when it's left out.
 */
import {
  type AdminCourse,
  type AnalyticsWindow,
  analyticsWindows,
  type CourseFunnel,
  type CourseFunnelStep,
  courseRevenueCsvPath,
  planCurrency,
} from "@repo/contracts";
import { Alert, Segmented, SegmentedItem } from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { Download, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import { Loading, QueryError } from "../../../components/query-state";
import { ExportLink } from "../../admin/export-link";
import { Tile } from "../../admin/list";
import { formatDate, formatMoney } from "../../billing/copy";
import { count, percent, plural } from "../../experiments/queries";
import { courseFunnelOptions } from "../queries";

const share = (part: number, whole: number) =>
  whole ? percent(part / whole, 0) : "—";

function Window({ days }: { days: AnalyticsWindow | undefined }) {
  const navigate = useNavigate({ from: "/admin/courses/$courseId" });
  return (
    <Segmented
      type="single"
      aria-label="Window"
      value={days ? String(days) : "all"}
      className="w-auto"
      onValueChange={(value) =>
        value &&
        void navigate({
          search: (prev) => ({
            ...prev,
            days:
              value === "all" ? undefined : (Number(value) as AnalyticsWindow),
          }),
          replace: true,
        })
      }
    >
      <SegmentedItem value="all" className="px-2.5">
        All time
      </SegmentedItem>
      {analyticsWindows.map((window) => (
        <SegmentedItem key={window} value={String(window)} className="px-2.5">
          {window} days
        </SegmentedItem>
      ))}
    </Segmented>
  );
}

function Section({
  title,
  hint,
  action,
  children,
}: {
  title: string;
  hint?: ReactNode;
  // A control at the heading's end.
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section aria-label={title} className="grid gap-2.5">
      <div className="flex flex-wrap items-baseline gap-2.5">
        <h2 className="font-[550] text-foreground">{title}</h2>
        {hint && <span className="text-(--fr-text-muted)">{hint}</span>}
        {action && <span className="ml-auto self-center">{action}</span>}
      </div>
      {children}
    </section>
  );
}

/** One step's row: its bar is its share of everyone enrolled. */
function StepRow({
  step,
  before,
  worst,
}: {
  step: CourseFunnelStep;
  before: number | null;
  worst: boolean;
}) {
  const width = Math.max(step.people ? 1.5 : 0, step.share * 100);
  return (
    <li
      className={`grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1.5 rounded-(--fr-radius) px-3 py-2.5 ${
        worst ? "bg-warning-dimmed" : "bg-(--fr-input)"
      }`}
      data-worst={worst || undefined}
    >
      <span className="flex min-w-0 items-center gap-1.5">
        {worst && (
          <TriangleAlert
            aria-hidden="true"
            className="size-3.5 shrink-0 text-warning"
          />
        )}
        <span className="truncate text-foreground">{step.label}</span>
        {worst && <span className="sr-only">(where most people stop)</span>}
      </span>
      <span className="flex items-baseline gap-2 tabular-nums">
        <span className="font-[550] text-foreground">{count(step.people)}</span>
        <span className="w-10 text-right text-(--fr-text-muted)">
          {percent(step.share, 0)}
        </span>
      </span>
      <span
        aria-hidden="true"
        className="h-1.5 overflow-hidden rounded-full bg-muted"
      >
        <span
          className={`block h-full rounded-full transition-[width] duration-500 ${
            worst ? "bg-warning" : "bg-tint"
          }`}
          style={{ width: `${width}%` }}
        />
      </span>
      <span
        className={`text-right text-[11px] tabular-nums ${
          worst ? "text-warning" : "text-(--fr-text-muted)"
        }`}
      >
        {before !== null && step.dropped > 0
          ? `−${count(step.dropped)} (${share(step.dropped, before)})`
          : " "}
      </span>
      {step.stopped > 0 && (
        <span
          className="col-span-2 text-[11px] text-(--fr-text-muted) tabular-nums"
          data-stopped
        >
          {step.kind === "completed"
            ? `${count(step.stopped)} finished`
            : `${count(step.stopped)} stopped here`}
          {step.left > 0 && (
            <>
              {" · "}
              <span className="font-[550] text-foreground">
                {count(step.left)} left
              </span>{" "}
              (cancelled or refunded)
            </>
          )}
        </span>
      )}
    </li>
  );
}

function Funnel({ data }: { data: CourseFunnel }) {
  const lessonSteps = data.steps.filter((step) => step.kind === "lesson");
  return (
    <ol aria-label="From enrolling to finishing" className="grid gap-1.5">
      {data.steps.map((step, index) => (
        <StepRow
          key={step.lessonId ?? step.kind}
          step={step}
          before={index ? (data.steps[index - 1]?.people ?? 0) : null}
          worst={
            !!data.dropOff &&
            step.kind === "lesson" &&
            step.lessonId === data.dropOff.lessonId
          }
        />
      ))}
      {lessonSteps.length === 0 && (
        <li className="px-3 py-2.5 text-(--fr-text-muted)">
          No published lessons yet: each one gets its own step here.
        </li>
      )}
    </ol>
  );
}

/** Amounts in each currency, joined: "£98.00 + $19.00", or none. */
const amounts = (list: { currency: string; amount: number }[]) =>
  list.length
    ? list.map((one) => formatMoney(one.amount, one.currency)).join(" + ")
    : formatMoney(0, planCurrency);

function Revenue({ data }: { data: CourseFunnel }) {
  const { revenue } = data;
  const { students, store } = revenue;
  const mrr = amounts(revenue.mrr);
  const paid = revenue.subscriptions - revenue.trials;
  const net = amounts(
    store.amounts.map((one) => ({ currency: one.currency, amount: one.net })),
  );
  const refunds = store.amounts.filter((one) => one.refunded > 0);
  const known = revenue.subscriptions - revenue.unlinked;
  return (
    <div className="grid grid-cols-3 gap-2.5 max-lg:grid-cols-1">
      <Tile
        label="Subscriptions from the course"
        value={count(revenue.subscriptions)}
        hint={
          revenue.trials
            ? `${count(paid)} paid, ${plural(revenue.trials, "trial")}`
            : "Started at its offer: the course page or a lesson"
        }
      />
      <Tile
        label="New monthly revenue"
        value={mrr}
        hint="From those subscriptions; a trial adds none until it's paid"
      />
      <Tile
        label="Cancelled"
        value={count(revenue.cancelled)}
        hint={
          revenue.subscriptions === 0
            ? "None started yet"
            : [
                known
                  ? `${count(revenue.renewed)} of ${count(known)} renewed at least once`
                  : "",
                revenue.unlinked
                  ? `${count(revenue.unlinked)} from before these were tracked`
                  : "",
              ]
                .filter(Boolean)
                .join(" · ")
        }
      />
      <Tile
        label="Store sales, less refunds"
        value={net}
        hint={
          store.orders
            ? `${plural(store.orders, "order")} for the course on its own`
            : "None in this window"
        }
      />
      <Tile
        label="Refunded"
        value={count(store.refunded)}
        hint={
          refunds.length
            ? `${amounts(
                refunds.map((one) => ({
                  currency: one.currency,
                  amount: one.refunded,
                })),
              )} back, in full or in part`
            : "No sales refunded"
        }
      />
      <Tile
        label="How students got in"
        value={plural(
          students.plan +
            students.free +
            students.email +
            students.admin +
            students.purchase,
          "student",
        )}
        hint={[
          students.plan ? `${count(students.plan)} with a plan` : "",
          students.free ? `${count(students.free)} free` : "",
          students.email ? `${count(students.email)} by email` : "",
          students.admin ? `${count(students.admin)} added by you` : "",
          students.purchase ? `${count(students.purchase)} bought it` : "",
        ]
          .filter(Boolean)
          .join(" · ")}
      />
    </div>
  );
}

export function CourseAnalyticsTab({ course }: { course: AdminCourse }) {
  const search = useSearch({ from: "/admin/courses/$courseId" });
  const days = search.days;
  const funnel = useQuery(courseFunnelOptions(course.id, { days }));
  const data = funnel.data;
  const enrolled = data?.steps[0]?.people ?? 0;
  const started = data?.steps[1]?.people ?? 0;
  const finished = data?.steps.at(-1)?.people ?? 0;
  // The people who reached the step before the lesson most of them stop at.
  const stopAt = data?.dropOff
    ? data.steps.findIndex((step) => step.lessonId === data.dropOff?.lessonId)
    : -1;
  const reached = stopAt > 0 ? (data?.steps[stopAt - 1]?.people ?? 0) : 0;
  return (
    <div className="grid gap-7.5">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <p className="text-(--fr-text-muted)">
          {data?.since
            ? `People who enrolled since ${formatDate(data.since)}, and how far they got.`
            : "Everyone who has enrolled, and how far they got."}
        </p>
        <Window days={days} />
      </div>
      {funnel.isError ? (
        <QueryError error={funnel.error} retry={() => funnel.refetch()} />
      ) : !data ? (
        <Loading />
      ) : (
        <>
          <div className="grid grid-cols-4 gap-2.5 max-lg:grid-cols-2 max-sm:grid-cols-1">
            <Tile
              label="Enrolled"
              value={count(enrolled)}
              hint="Your team isn't counted"
            />
            <Tile
              label="Started"
              value={count(started)}
              hint={
                enrolled
                  ? `${share(started, enrolled)} opened a lesson`
                  : "No one yet"
              }
            />
            <Tile
              label="Finished"
              value={count(finished)}
              hint={
                enrolled
                  ? `${percent(data.completion, 0)} of those who enrolled`
                  : "No one yet"
              }
            />
            <Tile
              label="Certificates"
              value={count(data.certificates)}
              hint={
                course.certificates
                  ? "Given to people who finished"
                  : "Turned off in Details"
              }
            />
          </div>
          {data.dropOff && (
            <Alert
              tone="warning"
              title={`Most people stop at ${data.dropOff.label}`}
            >
              {count(data.dropOff.dropped)} of the {count(reached)} people who
              reached it didn't complete it. Watch it as a new student would: it
              may run long, or ask for something the lessons before it don't
              cover.
            </Alert>
          )}
          <Section
            title="Completion funnel"
            hint="Each step counts a person once, the first time they got there"
          >
            {enrolled === 0 ? (
              <p className="rounded-(--fr-radius) bg-(--fr-input) px-3 py-2.5 text-(--fr-text-muted)">
                {days
                  ? `No one enrolled in the last ${days} days. Try a longer window.`
                  : "No one has enrolled yet. The funnel fills in as students join."}
              </p>
            ) : (
              <Funnel data={data} />
            )}
          </Section>
          <Section
            title="Revenue"
            action={
              <ExportLink href={courseRevenueCsvPath(course.id, days)}>
                <Download />
                Download CSV
              </ExportLink>
            }
          >
            <Revenue data={data} />
            <p className="text-(--fr-text-muted) leading-[1.6]">
              Counted from what this site records, your team's own left out:
              subscriptions started at this course's offer (its page or a
              lesson's, in any language and under an old address) with their new
              monthly revenue, and which were cancelled or renewed; the course
              sold on its own in the store, its share of each order less
              refunds; and how the people enrolled in the window got in. A plan
              that includes many courses isn't split between them. The CSV has a
              row for each subscription, sale, refund and cancellation, with how
              far the buyer got, and no names or email addresses.
            </p>
          </Section>
        </>
      )}
    </div>
  );
}
