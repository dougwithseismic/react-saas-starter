/*
 * Who can read an answer (PRD 94, part B), in the answer editor: Everyone,
 * or one of the page rules, with the paywall the others meet and its
 * lead-ins (free reads, early access). The question and short answer stay
 * public (what search and assistants quote); the explanation is cut out on
 * the server for anyone the rule doesn't pass. Saved at once, without
 * publishing or updating the answer, like a page's access.
 */
import {
  type AccessRule,
  type AdminAnswer,
  type AnswerAccess,
  accessRuleKind,
  accessRuleKindLabels,
  accessRuleKinds,
  accessRuleOf,
  answerAccessSchema,
  isReadOnly,
  ruleSentence,
} from "@repo/contracts";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  Feedback,
  Field,
  PanelSection,
  RadioCards,
  toast,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { LockKeyhole, LockKeyholeOpen } from "lucide-react";
import { useId, useState } from "react";
import { sessionOptions } from "../auth/queries";
import {
  accessWords,
  PaywallSelect,
  RuleFields,
  ruleDescriptions,
} from "./access";
import {
  LeadIns,
  type LeadInValues,
  leadInWords,
  useSiteZone,
} from "./lead-ins";
import { useSetAnswerAccess } from "./queries";

type Choice = "everyone" | ReturnType<typeof accessRuleKind>;

function AnswerAccessDialog({
  answer,
  onClose,
}: {
  answer: Pick<AdminAnswer, "id" | "slug" | "access">;
  onClose: () => void;
}) {
  const paywallId = useId();
  const current = answer.access;
  const [choice, setChoice] = useState<Choice>(
    current ? accessRuleKind(current.rule) : "everyone",
  );
  const [rule, setRule] = useState<AccessRule>(current?.rule ?? { paid: true });
  const [paywall, setPaywall] = useState<string | null>(
    current?.paywall ?? null,
  );
  const [leadIns, setLeadIns] = useState<LeadInValues>({
    meter: current?.meter === true,
    opensAt: current?.opensAt ?? null,
  });
  const [problem, setProblem] = useState<string | null>(null);
  const save = useSetAnswerAccess(answer.id);
  const next = (): AnswerAccess | null | "invalid" => {
    if (choice === "everyone") return null;
    const parsed = answerAccessSchema.safeParse({
      rule,
      paywall,
      ...(leadIns.meter ? { meter: true } : {}),
      ...(leadIns.opensAt ? { opensAt: leadIns.opensAt } : {}),
    });
    if (parsed.success) return parsed.data;
    setProblem(parsed.error.issues[0]?.message ?? "Check the settings.");
    return "invalid";
  };
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-[560px]">
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            const access = next();
            if (access === "invalid") return;
            save.mutate(access, {
              onSuccess: () => {
                toast.success(
                  access
                    ? `The answer is members-only: ${accessWords(access)}`
                    : "Anyone can read the answer",
                  {
                    description: access
                      ? "The question and short answer stay public. Everyone else sees the paywall in place of the rest."
                      : undefined,
                  },
                );
                onClose();
              },
              onError: (error) => setProblem(error.message),
            });
          }}
        >
          <div className="grid gap-1">
            <DialogTitle>Who can read this answer</DialogTitle>
            <DialogDescription>
              The question and short answer always show, to search and
              assistants too. The explanation never reaches the browser of a
              visitor without access.
            </DialogDescription>
          </div>
          <RadioCards
            aria-label="Who can read it"
            columns={2}
            value={choice}
            onValueChange={(value) => {
              setProblem(null);
              setChoice(value as Choice);
              if (value !== "everyone")
                setRule(
                  accessRuleOf(value as Exclude<Choice, "everyone">, rule),
                );
            }}
            options={[
              {
                value: "everyone",
                label: "Everyone",
                description: "Anyone with the link.",
              },
              ...accessRuleKinds.map((kind) => ({
                value: kind,
                label: accessRuleKindLabels[kind],
                description: ruleDescriptions[kind],
              })),
            ]}
          />
          {choice !== "everyone" && (
            <>
              <RuleFields
                rule={rule}
                onChange={(value) => {
                  setProblem(null);
                  setRule(value);
                }}
              />
              <p className="text-muted-foreground leading-[1.5]">
                {ruleSentence(rule)}
              </p>
              <Field label="Paywall" htmlFor={paywallId}>
                <PaywallSelect
                  id={paywallId}
                  value={paywall}
                  onChange={setPaywall}
                  rule={rule}
                />
              </Field>
              <LeadIns
                value={leadIns}
                onChange={(value) => {
                  setProblem(null);
                  setLeadIns(value);
                }}
                what="answer"
              />
            </>
          )}
          <Feedback error={problem} />
          <p className="text-(--fr-text-muted) text-[12px] leading-[1.5]">
            Takes effect at once, without updating the answer. Admins always see
            the whole answer.
          </p>
          <DialogFooter>
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={save.isPending}>
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** The answer editor's Access section. */
export function AnswerAccessSection({
  answer,
}: {
  answer: Pick<AdminAnswer, "id" | "slug" | "access">;
}) {
  const [open, setOpen] = useState(false);
  const session = useQuery(sessionOptions);
  const readOnly = isReadOnly(session.data?.user.role);
  const zone = useSiteZone();
  const access = answer.access;
  const Icon = access ? LockKeyhole : LockKeyholeOpen;
  return (
    <PanelSection title="Access">
      <div className="grid gap-2.5 py-1.25 pl-2.5">
        <span className="grid gap-1">
          <span className="flex items-center gap-1.5 text-label">
            <Icon className="size-3.5 shrink-0" aria-hidden="true" />
            {access
              ? `Members only: ${accessWords(access)}`
              : "Everyone can read it"}
          </span>
          <span className="text-(--fr-text-muted) leading-[1.5]">
            {access
              ? "The question and short answer show to everyone; the rest is behind the paywall."
              : "Lock the explanation to members; the question and short answer stay public."}
          </span>
          {leadInWords(access, zone).map((line) => (
            <span key={line} className="text-(--fr-text-muted) leading-[1.5]">
              {line}.
            </span>
          ))}
        </span>
        <span>
          <Button
            size="sm"
            variant="secondary"
            disabled={readOnly}
            onClick={() => setOpen(true)}
          >
            {access ? "Change who can read it" : "Make it members-only"}
          </Button>
        </span>
      </div>
      {open && (
        <AnswerAccessDialog answer={answer} onClose={() => setOpen(false)} />
      )}
    </PanelSection>
  );
}
