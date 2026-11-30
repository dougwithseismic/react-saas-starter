/*
 * An overlay's verdict in plain words (PRD 88, part B): the answer, then
 * each part of its rule with what's true here. Shown by the editor's
 * "Would it show?" checker and the Preview on page bar.
 */
import type { OverlayReason, OverlayVerdict } from "@repo/contracts";
import { Check, CircleHelp, X } from "lucide-react";

const partLabels: Record<OverlayReason["part"], string> = {
  rule: "Who sees it",
  phone: "Phones",
  often: "How often",
  quiet: "Quiet time",
};

function Mark({ ok }: { ok: OverlayReason["ok"] }) {
  if (ok === null)
    return (
      <CircleHelp
        className="mt-px size-3.5 shrink-0 text-(--fr-text-muted)"
        aria-label="Not known yet"
      />
    );
  return ok ? (
    <Check className="mt-px size-3.5 shrink-0 text-success" aria-label="True" />
  ) : (
    <X
      className="mt-px size-3.5 shrink-0 text-destructive"
      aria-label="Not true"
    />
  );
}

export function VerdictList({
  verdict,
  heading,
}: {
  verdict: OverlayVerdict;
  /** Says whose facts these are. */
  heading?: string;
}) {
  const parts = [...new Set(verdict.reasons.map((reason) => reason.part))];
  return (
    <div className="grid gap-2 text-xs" data-verdict={verdict.verdict}>
      {heading && <p className="text-(--fr-text-muted)">{heading}</p>}
      <p
        className="flex items-start gap-1.5 font-medium"
        role="status"
        aria-live="polite"
      >
        <Mark
          ok={verdict.verdict === "maybe" ? null : verdict.verdict === "yes"}
        />
        <span>{verdict.summary}</span>
      </p>
      {parts.map((part) => (
        <div key={part} className="grid gap-1">
          <p className="font-medium text-(--fr-text-muted) text-[0.6875rem] uppercase tracking-wide">
            {partLabels[part]}
          </p>
          <ul className="grid gap-1">
            {verdict.reasons
              .filter((reason) => reason.part === part)
              .map((reason, index) => (
                <li
                  // biome-ignore lint/suspicious/noArrayIndexKey: the list is rebuilt whole each time
                  key={`${reason.conditionId ?? reason.rule}-${index}`}
                  className={`flex items-start gap-1.5 ${reason.depth ? "pl-4" : ""}`}
                >
                  <Mark ok={reason.ok} />
                  <span>
                    {reason.rule}
                    <span className="block text-(--fr-text-muted)">
                      {reason.why}
                    </span>
                  </span>
                </li>
              ))}
          </ul>
        </div>
      ))}
      {!verdict.reasons.length && (
        <p className="text-(--fr-text-muted)">
          No rule, no limits: its triggers open it for everyone.
        </p>
      )}
    </div>
  );
}
