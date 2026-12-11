/*
 * Admin → Developers — Guards (PRD 105, part A; PRD 157).
 */
import { type DevelopersOverview, hookLimits } from "@repo/contracts";
import { Badge, SettingsCard } from "@repo/ui";
import { ShieldCheck } from "lucide-react";
import { relativeTime } from "../account/shared";
import { seconds } from "./developers-shared";

export function GuardsCard({ overview }: { overview: DevelopersOverview }) {
  return (
    <SettingsCard
      title="Guards"
      description={`Your code, asked before the change. It can say no with a message the person sees. A guard that throws or takes over ${seconds(hookLimits.guardTimeoutMs)} says no too, with a plain "try again shortly": a broken gate stays shut.`}
    >
      <ul aria-label="Guards" className="grid">
        {overview.guards.map((guard) => (
          <li
            key={guard.name}
            aria-label={guard.label}
            className="grid gap-1.5 border-(--fr-card-border) border-b py-3 first:pt-0.5 last:border-b-0 last:pb-0.5"
          >
            <div className="flex flex-wrap items-start gap-x-3 gap-y-1">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-(--fr-input) text-muted-foreground [&_svg]:size-4">
                <ShieldCheck aria-hidden />
              </span>
              <div className="grid min-w-0 flex-1 gap-0.5">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="font-[550] text-foreground">
                    {guard.label}
                  </span>
                  <code className="font-mono text-(--fr-text-muted) text-[12px]">
                    {guard.name}
                  </code>
                  <Badge variant={guard.registered ? "success" : "neutral"}>
                    {guard.registered ? "On" : "None"}
                  </Badge>
                </span>
                <span className="text-(--fr-text-muted)">
                  Given{" "}
                  <code className="font-mono text-[12px]">{`{ ${guard.input} }`}</code>
                </span>
                {(guard.registered ||
                  guard.refusals > 0 ||
                  guard.failures > 0) && (
                  <span className="text-(--fr-text-muted)">
                    In the last {hookLimits.failureWindowDays} days:{" "}
                    {guard.refusals} refused
                    {guard.failures ? (
                      <span className="text-destructive">
                        , {guard.failures} failed
                      </span>
                    ) : null}
                  </span>
                )}
              </div>
            </div>
            {guard.recent.length > 0 && (
              <details className="sm:pl-11">
                <summary className="cursor-pointer text-(--fr-text-muted) hover:text-foreground">
                  Latest refusals
                </summary>
                <ol className="mt-1 grid divide-y divide-(--fr-card-border)">
                  {guard.recent.map((refusal) => (
                    <li key={refusal.id} className="grid gap-0.5 py-1.5">
                      <span className="flex flex-wrap items-center gap-2">
                        <Badge
                          variant={
                            refusal.outcome === "failed"
                              ? "destructive"
                              : "neutral"
                          }
                        >
                          {refusal.outcome === "failed" ? "Failed" : "Refused"}
                        </Badge>
                        <span className="text-foreground">
                          “{refusal.message}”
                        </span>
                        <span className="text-(--fr-text-muted)">
                          {relativeTime(refusal.createdAt)} ·{" "}
                          {refusal.durationMs} ms
                        </span>
                      </span>
                      {refusal.error && (
                        <span className="text-destructive">
                          {refusal.error}
                        </span>
                      )}
                      {refusal.input && (
                        <code className="block truncate text-(--fr-text-muted) text-[12px]">
                          {JSON.stringify(refusal.input)}
                        </code>
                      )}
                    </li>
                  ))}
                </ol>
              </details>
            )}
          </li>
        ))}
      </ul>
    </SettingsCard>
  );
}
