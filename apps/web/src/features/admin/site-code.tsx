/*
 * Admin → Site settings → Custom code (PRD 80): analytics, chat widgets and
 * verification tags for every page of the live site. Never the app, the
 * admin, the editor or a preview.
 */
import {
  isReadOnly,
  type SiteCode,
  type SiteCodeInput,
  siteCodeLimits,
  siteCodeSchema,
} from "@repo/contracts";
import {
  Alert,
  Button,
  cn,
  Field,
  SettingsCard,
  Textarea,
  toast,
} from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { Loading, QueryError } from "../../components/query-state";
import { post } from "../../lib/api";
import { sessionOptions } from "../auth/queries";
import { count } from "../experiments/queries";
import { siteCodeOptions } from "./queries";

const slots = [
  {
    key: "headCode",
    label: "In the head",
    hint: "Analytics, fonts, meta tags and verification. Runs before the page draws.",
    placeholder: '<script defer data-domain="example.com" src="…"></script>',
  },
  {
    key: "bodyEndCode",
    label: "End of the body",
    hint: "Chat widgets and scripts that need the page in place.",
    placeholder: '<script src="https://widget.example.com/chat.js"></script>',
  },
] as const;

/** How much of the limit a box uses, amber near the end. */
export function CodeCount({
  value,
  className,
}: {
  value: string;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "tabular-nums",
        value.length > siteCodeLimits.code * 0.9
          ? "text-warning"
          : "text-(--fr-text-muted)",
        className,
      )}
    >
      {count(value.length)} / {count(siteCodeLimits.code)}
    </span>
  );
}

const pick = (code: SiteCodeInput): SiteCodeInput => ({
  headCode: code.headCode,
  bodyEndCode: code.bodyEndCode,
});

function CodeForm({ saved, readOnly }: { saved: SiteCode; readOnly: boolean }) {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState(() => pick(saved));
  const ids = { headCode: useId(), bodyEndCode: useId() };
  const changed = slots.some(({ key }) => draft[key] !== saved[key]);
  const over = (key: keyof SiteCodeInput) =>
    draft[key].length > siteCodeLimits.code;
  const tooLong = slots.some(({ key }) => over(key));
  // Saving gives the code a new updatedAt, which draws a fresh form.
  const save = useMutation({
    mutationFn: (input: SiteCodeInput) =>
      post("/api/admin/site/code", siteCodeSchema, input, "PUT"),
    onSuccess: (next) => {
      queryClient.setQueryData(siteCodeOptions.queryKey, next);
      toast.success("Custom code saved. Live pages carry it now.");
    },
    onError: (error) => toast.error(error.message),
  });
  return (
    <form
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (changed && !tooLong) save.mutate(draft);
      }}
    >
      {slots.map((slot) => (
        <Field
          key={slot.key}
          label={slot.label}
          htmlFor={ids[slot.key]}
          hint={slot.hint}
          optional
          labelAction={<CodeCount value={draft[slot.key]} />}
          error={
            over(slot.key)
              ? "That's more than this box holds. Load long scripts from a file instead."
              : null
          }
        >
          <Textarea
            id={ids[slot.key]}
            value={draft[slot.key]}
            placeholder={slot.placeholder}
            rows={5}
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            readOnly={readOnly}
            className="font-mono text-[12px] leading-relaxed"
            onChange={(event) =>
              setDraft((current) => ({
                ...current,
                [slot.key]: event.target.value,
              }))
            }
          />
        </Field>
      ))}
      <Alert tone="warning" title="Code here runs for every visitor">
        Paste only code from a provider you trust. A broken tag can break your
        pages, so open the live site after saving. Each page can add its own
        head code in its settings in the editor.
      </Alert>
      {!readOnly && (
        <div className="flex items-center justify-end gap-2">
          {changed && (
            <Button
              type="button"
              variant="ghost"
              onClick={() => setDraft(pick(saved))}
            >
              Discard
            </Button>
          )}
          <Button
            type="submit"
            disabled={!changed || tooLong}
            loading={save.isPending}
          >
            Save code
          </Button>
        </div>
      )}
    </form>
  );
}

export function CodeCard() {
  const code = useQuery(siteCodeOptions);
  const session = useQuery(sessionOptions);
  const readOnly = isReadOnly(session.data?.user.role);
  return (
    <div id="custom-code" className="scroll-mt-4">
      <SettingsCard
        title="Custom code"
        description="Add analytics, a chat widget or a verification tag to every page of your live site. It never runs in the app, the admin or the editor."
      >
        {code.isPending ? (
          <Loading />
        ) : code.isError ? (
          <QueryError error={code.error} retry={() => code.refetch()} />
        ) : (
          <CodeForm
            key={code.data.updatedAt ?? "empty"}
            saved={code.data}
            readOnly={readOnly}
          />
        )}
      </SettingsCard>
    </div>
  );
}
