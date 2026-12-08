/*
 * Who's asking, beside a support conversation (PRD 140): their name and
 * email, signed in or a visitor, and for an account its workspaces and
 * plans, orders and spend, courses and progress, community profile and a
 * link to Admin → Users; their other conversations; and where this one
 * started. The read-only demo gets them masked from the server.
 */
import {
  formatPrice,
  type SupportCustomerPanel,
  type SupportListItem,
  supportStatusLabels,
} from "@repo/contracts";
import { Avatar, Badge, cn } from "@repo/ui";
import { Link } from "@tanstack/react-router";
import { ArrowUpRight } from "lucide-react";
import type { ReactNode } from "react";
import { shortTime } from "../../support/format";
import { customerKind, customerName, percent, surfaceLabels } from "./format";

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="grid gap-2 border-border border-t px-4 py-3.5">
      <h3 className="font-[550] text-[11px] text-muted-foreground">{title}</h3>
      {children}
    </section>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[88px_1fr] items-baseline gap-2">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words text-foreground">{children}</dd>
    </div>
  );
}

const statusVariants = {
  open: "tint",
  waiting: "warning",
  snoozed: "neutral",
  resolved: "neutral",
} as const;

const linkClass =
  "inline-flex items-center gap-0.5 text-tint underline-offset-2 hover:underline";

export function CustomerPanel({
  panel,
  conversation,
}: {
  panel: SupportCustomerPanel;
  conversation: SupportListItem;
}) {
  const { customer, account, others } = panel;
  const name = customerName(customer);
  return (
    <div className="grid content-start pb-6">
      <div className="flex items-center gap-3 px-4 pt-4 pb-3.5">
        <Avatar name={name} size="lg" />
        <div className="grid min-w-0 gap-0.5">
          <span className="truncate font-[550] text-[13px] text-foreground">
            {name}
          </span>
          {customer.email && customer.email !== name && (
            <a
              href={`mailto:${customer.email}`}
              className="truncate text-muted-foreground hover:text-foreground"
            >
              {customer.email}
            </a>
          )}
          <span className="flex flex-wrap gap-1 pt-0.5">
            <Badge variant={customer.userId ? "success" : "neutral"}>
              {customerKind(customer)}
            </Badge>
            {customer.blocked && <Badge variant="destructive">Blocked</Badge>}
          </span>
        </div>
      </div>

      <Section title="This conversation">
        <dl className="grid gap-1.5">
          <Fact label="Started on">
            {conversation.startedPath ? (
              <a
                href={conversation.startedPath}
                target="_blank"
                rel="noreferrer"
                className={cn(linkClass, "break-all")}
              >
                {conversation.startedPath}
              </a>
            ) : (
              <span className="text-muted-foreground">Not known</span>
            )}
          </Fact>
          <Fact label="From">
            {conversation.surface === "app" ? "The app" : "The site"}
            <Badge variant="outline" className="ml-1.5 align-middle">
              {surfaceLabels[conversation.surface]}
            </Badge>
          </Fact>
          <Fact label="Started">
            {new Date(conversation.createdAt).toLocaleString(undefined, {
              dateStyle: "medium",
              timeStyle: "short",
            })}
          </Fact>
        </dl>
      </Section>

      {account ? (
        <Section title="Account">
          <dl className="grid gap-1.5">
            <Fact label="Joined">
              {new Date(account.createdAt).toLocaleDateString(undefined, {
                dateStyle: "medium",
              })}
            </Fact>
            <Fact label="Workspaces">
              {account.workspaces.length === 0 ? (
                <span className="text-muted-foreground">None</span>
              ) : (
                <ul className="grid gap-1">
                  {account.workspaces.map((workspace) => (
                    <li
                      key={workspace.id}
                      className="flex min-w-0 items-center gap-1.5"
                    >
                      <span className="truncate">{workspace.name}</span>
                      <Badge variant={workspace.plan ? "tint" : "neutral"}>
                        {workspace.plan ?? "Free"}
                      </Badge>
                    </li>
                  ))}
                </ul>
              )}
            </Fact>
            <Fact label="Orders">
              {account.orders.count === 0 ? (
                <span className="text-muted-foreground">None</span>
              ) : (
                <>
                  {account.orders.count === 1
                    ? "1 order"
                    : `${account.orders.count} orders`}
                  {account.orders.totals.length > 0 && (
                    <span className="text-muted-foreground">
                      {" · "}
                      {account.orders.totals
                        .map((total) =>
                          formatPrice(total.amount, total.currency),
                        )
                        .join(", ")}
                    </span>
                  )}
                </>
              )}
            </Fact>
            <Fact label="Courses">
              {account.courses.length === 0 ? (
                <span className="text-muted-foreground">None</span>
              ) : (
                <ul className="grid gap-2">
                  {account.courses.map((course) => {
                    const done = percent(course.progress);
                    return (
                      <li key={course.title} className="grid gap-1">
                        <span className="flex items-baseline justify-between gap-2">
                          <span className="min-w-0 truncate">
                            {course.title}
                          </span>
                          <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">
                            {done}%
                          </span>
                        </span>
                        <span
                          role="progressbar"
                          aria-label={`${course.title} progress`}
                          aria-valuenow={done}
                          aria-valuemin={0}
                          aria-valuemax={100}
                          className="h-1 overflow-hidden rounded-full bg-muted"
                        >
                          <span
                            className="block h-full rounded-full bg-tint"
                            style={{ width: `${done}%` }}
                          />
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Fact>
            {account.profilePath && (
              <Fact label="Community">
                <a
                  href={account.profilePath}
                  target="_blank"
                  rel="noreferrer"
                  className={linkClass}
                >
                  Their profile
                  <ArrowUpRight aria-hidden className="size-3" />
                </a>
              </Fact>
            )}
          </dl>
          <Link
            to="/admin/users"
            search={{ selected: account.userId }}
            className={cn(linkClass, "justify-self-start pt-1")}
          >
            Open in Users
          </Link>
        </Section>
      ) : (
        <Section title="Account">
          <p className="text-muted-foreground leading-[1.5]">
            A visitor without an account. If they sign in or sign up in the same
            browser, this conversation moves to their account.
          </p>
        </Section>
      )}

      <Section title="Other conversations">
        {others.length === 0 ? (
          <p className="text-muted-foreground">None yet.</p>
        ) : (
          <ul className="-mx-1.5 grid">
            {others.map((other) => (
              <li key={other.id}>
                <Link
                  to="/admin/support/$conversationId"
                  params={{ conversationId: other.id }}
                  search={(prev) => ({ ...prev, panel: undefined })}
                  className="grid gap-0.5 rounded-md px-1.5 py-1.5 outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className="truncate text-foreground">
                    {other.subject}
                  </span>
                  <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                    <Badge variant={statusVariants[other.status]}>
                      {supportStatusLabels[other.status]}
                    </Badge>
                    {shortTime(other.lastMessageAt)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
}
