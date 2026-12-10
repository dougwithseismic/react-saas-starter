/*
 * The email's checks (PRD 146): what the server's pre-send check holds an
 * email on, read live from the canvas, with the subject, the preview text,
 * the brand's contrast and Gmail's clip. A row picks the block it's about;
 * Schedule and Send refuse while an error stands, naming it.
 */
import { ROOT_NODE, useEditor } from "@craftjs/core";
import {
  type EmailDesign,
  type EmailTree,
  type EmailTreeSlots,
  emailDesignProblems,
  emailEnvelopeProblems,
  emailTreeProblems,
  newsletterLimits,
} from "@repo/contracts";
import { PanelSection } from "@repo/ui";
import { CircleAlert, CircleCheck, TriangleAlert } from "lucide-react";
import { useMemo } from "react";
import type { VariantChrome } from "../editor/editor";
import { revealLayer } from "../editor/layer-actions";

export type EmailCheck = {
  id: string;
  level: "error" | "warning";
  message: string;
  /** The block it's about, chosen when the row is. */
  nodeId?: string;
  /** Or the field: the subject or the preview text, focused. */
  field?: "subject" | "preheader" | "styles";
};

/** The design on the canvas, as it would save. */
export function useCanvasTree(): EmailTree {
  const { nodes } = useEditor((state) => ({ nodes: state.nodes }));
  const { query } = useEditor();
  // biome-ignore lint/correctness/useExhaustiveDependencies: redrawn as the nodes change
  return useMemo(
    () => query.getSerializedNodes() as unknown as EmailTree,
    [nodes, query],
  );
}

export const subjectFieldId = "email-editor-subject";
export const preheaderFieldId = "email-editor-preheader";

/** Every check the email fails now, errors first. */
export function emailChecks({
  tree,
  subject,
  preheader,
  design,
  bytes,
  needsSubject,
  slots,
}: {
  tree: EmailTree;
  subject: string;
  preheader: string;
  design: EmailDesign;
  /** The email's size as the server draws it; null till it's drawn. */
  bytes: number | null;
  needsSubject: boolean;
  /** What an account email needs to send: its action link, its message. */
  slots?: EmailTreeSlots;
}): EmailCheck[] {
  const checks: EmailCheck[] = [];
  if (needsSubject && !subject.trim())
    checks.push({
      id: "subject",
      level: "error",
      message: "It has no subject: inboxes show it first.",
      field: "subject",
    });
  if (!preheader.trim())
    checks.push({
      id: "preheader",
      level: "warning",
      message:
        "It has no preview text, so inboxes show its first words after the subject.",
      field: "preheader",
    });
  // A value its subject or preview text names that it isn't given: the
  // field is focused (account mail, an event's messages).
  emailEnvelopeProblems({ subject, preheader }, slots).forEach(
    (problem, index) => {
      checks.push({
        id: `envelope-${index}`,
        level: problem.level,
        message: problem.message,
        field: problem.field,
      });
    },
  );
  emailTreeProblems(tree, slots).forEach((problem, index) => {
    checks.push({
      id: `tree-${index}`,
      level: problem.level,
      message: problem.message,
      nodeId: problem.nodeId,
    });
  });
  for (const problem of emailDesignProblems(design))
    checks.push({
      id: `contrast-${problem.field}`,
      level: "warning",
      message: problem.message,
      field: "styles",
    });
  if (bytes !== null && bytes > newsletterLimits.clipBytes)
    checks.push({
      id: "clip",
      level: "warning",
      message: `It's ${Math.round(bytes / 1000)} KB, so Gmail cuts it off after ${Math.round(newsletterLimits.clipBytes / 1000)} KB behind a “View entire message” link. Take some blocks out.`,
    });
  else if (bytes !== null && bytes > newsletterLimits.clipWarnBytes)
    checks.push({
      id: "clip",
      level: "warning",
      message: `It's ${Math.round(bytes / 1000)} KB, close to the ${Math.round(newsletterLimits.clipBytes / 1000)} KB where Gmail cuts emails off.`,
    });
  return checks.sort((a, b) =>
    a.level === b.level ? 0 : a.level === "error" ? -1 : 1,
  );
}

/** Goes to what a check is about: its block, its field or the brand. */
export function useJumpToCheck(
  chrome: Pick<VariantChrome, "setTab" | "sheet">,
) {
  const { actions, query } = useEditor();
  return (check: EmailCheck) => {
    // On a phone the block's panel comes up, ready to fix it.
    if (check.nodeId && query.getNodes()[check.nodeId]) {
      const id = check.nodeId;
      actions.selectNode(id);
      revealLayer(() => query.node(id).get()?.dom);
      chrome.sheet("right");
      return;
    }
    if (check.field === "styles") {
      chrome.setTab("styles");
      chrome.sheet("left");
      return;
    }
    chrome.sheet(null);
    if (check.field) {
      const id = check.field === "subject" ? subjectFieldId : preheaderFieldId;
      const field = document.getElementById(id);
      // Hidden in the bar below 1024: its popover opens instead.
      if (field?.offsetParent) field.focus();
      else window.dispatchEvent(new CustomEvent("email-editor:subject"));
      return;
    }
    actions.selectNode(ROOT_NODE);
    chrome.sheet("right");
  };
}

export function ChecksTab({
  checks,
  drawing,
  jump,
}: {
  checks: EmailCheck[];
  /** The email is being drawn to measure it. */
  drawing: boolean;
  jump: (check: EmailCheck) => void;
}) {
  const errors = checks.filter((check) => check.level === "error");
  const warnings = checks.filter((check) => check.level === "warning");
  return (
    <>
      <div className="px-2.5 pt-3 pb-1">
        {errors.length ? (
          <p className="flex items-center gap-2 font-[550] text-destructive">
            <CircleAlert aria-hidden className="size-4" />
            {errors.length === 1
              ? "1 thing to fix before it can go"
              : `${errors.length} things to fix before it can go`}
          </p>
        ) : (
          <p className="flex items-center gap-2 font-[550] text-foreground">
            <CircleCheck aria-hidden className="size-4 text-[#14ae5c]" />
            Nothing to fix
          </p>
        )}
        <p className="pt-1 text-(--fr-text-muted) leading-[1.6]">
          Checked as you build, and again when you publish or send.
          {drawing ? " Measuring its size…" : ""}
        </p>
      </div>
      {errors.length > 0 && (
        <PanelSection title="To fix">
          <ul className="grid gap-0.5" aria-label="To fix">
            {errors.map((check) => (
              <CheckRow key={check.id} check={check} jump={jump} />
            ))}
          </ul>
        </PanelSection>
      )}
      {warnings.length > 0 && (
        <PanelSection title="Worth a look">
          <ul className="grid gap-0.5" aria-label="Worth a look">
            {warnings.map((check) => (
              <CheckRow key={check.id} check={check} jump={jump} />
            ))}
          </ul>
        </PanelSection>
      )}
    </>
  );
}

function CheckRow({
  check,
  jump,
}: {
  check: EmailCheck;
  jump: (check: EmailCheck) => void;
}) {
  const Icon = check.level === "error" ? CircleAlert : TriangleAlert;
  const target = check.nodeId || check.field;
  return (
    <li>
      <button
        type="button"
        data-check={check.id}
        disabled={!target}
        onClick={() => jump(check)}
        className="flex w-full items-start gap-2 rounded-md px-2.5 py-1.5 text-left text-muted-foreground leading-[1.5] outline-none enabled:hover:bg-muted enabled:hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Icon
          aria-hidden
          className={
            check.level === "error"
              ? "mt-0.5 size-3.5 shrink-0 text-destructive"
              : "mt-0.5 size-3.5 shrink-0 text-[#d58a00]"
          }
        />
        <span className="min-w-0 flex-1">{check.message}</span>
      </button>
    </li>
  );
}
