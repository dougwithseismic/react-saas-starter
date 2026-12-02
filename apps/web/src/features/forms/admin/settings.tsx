/*
 * A form's Settings tab: its slug, button words, what happens after sending,
 * how much it takes in a day, spam protection and the pages showing it.
 * Settings are part of the draft, so they go live with Publish like fields.
 * What visitors read after sending, on a failure and while closed is
 * designed on Build's screens (PRD 87, part A); this links there. Quiz
 * mode (PRD 99, part B1) is set here too: its card is in ./quiz.
 */
import {
  type FormDefinition,
  type FormDetail,
  type FormRoute,
  type FormScreenKind,
  type FormSettings,
  type FormUpdate,
  formFields,
  formFieldTypeInfo,
  formKeepsAnswersOnly,
  formLimits,
  formScreenLabels,
  formSlugSchema,
  newFormId,
} from "@repo/contracts";
import {
  Button,
  Field,
  Input,
  Segmented,
  SegmentedItem,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SettingsCard,
  SettingsPage,
  Switch,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArrowRight, FileText, Plus, ShieldCheck, X } from "lucide-react";
import { useEffect, useState } from "react";
import { publicFormOptions } from "../api";
import type { Problem } from "./draft";
import { QuizSettingsCard } from "./quiz";

/** A line about one of the form's screens, with the way to design it. */
function ScreenLink({
  formId,
  kind,
  text,
}: {
  formId: string;
  kind: FormScreenKind;
  text: string;
}) {
  return (
    <div className="flex items-start justify-between gap-3 leading-[1.6]">
      <span className="text-muted-foreground">{text}</span>
      <Link
        to="/admin/forms/$formId"
        params={{ formId }}
        search={{ screen: kind }}
        className="inline-flex flex-none items-center gap-1 font-[550] text-foreground hover:underline"
      >
        Design {formScreenLabels[kind]}
        <ArrowRight className="size-3.5" aria-hidden="true" />
      </Link>
    </div>
  );
}

/**
 * Pages to send visitors to by an answer (PRD 106): "if What are you
 * building? is A shop, go to /features/store". A route made elsewhere
 * with a longer rule (by an agent, say) keeps it, and says so.
 */
function RoutesField({
  definition,
  routes,
  problemAt,
  onChange,
}: {
  definition: FormDefinition;
  routes: FormRoute[];
  problemAt: (key: string) => string | undefined;
  onChange: (routes: FormRoute[] | undefined) => void;
}) {
  const choices = formFields(definition).filter(
    (field) => formFieldTypeInfo[field.type].choices && field.options?.length,
  );
  const set = (index: number, route: FormRoute) =>
    onChange(routes.map((item, at) => (at === index ? route : item)));
  // "Is" a question's first answer, as a new route or question starts.
  const firstAnswer = (fieldId: string): FormRoute["when"] => ({
    match: "all",
    conditions: [
      {
        field: fieldId,
        op: "equals",
        value: choices.find((item) => item.id === fieldId)?.options?.[0]?.value,
      },
    ],
  });
  const add = () => {
    const field = choices[0];
    if (!field) return;
    onChange([
      ...routes,
      {
        id: newFormId(
          routes.map((route) => route.id),
          "r",
        ),
        when: firstAnswer(field.id),
        to: "",
      },
    ]);
  };
  return (
    <div className="grid gap-2">
      <span className="font-[550]">By their answer</span>
      <span className="text-muted-foreground leading-[1.6]">
        {choices.length
          ? "Send people to the page that fits what they chose. The first that matches wins; anyone else gets what's set above."
          : "Add a choice question to send people to a page by their answer."}
      </span>
      {routes.length > 0 && (
        <ul className="grid gap-2">
          {routes.map((route, index) => {
            const [condition] = route.when.conditions;
            const simple =
              route.when.conditions.length === 1 && condition?.op === "equals";
            const field = choices.find((item) => item.id === condition?.field);
            const problem =
              problemAt(`routes.${index}.to`) ??
              problemAt(`routes.${index}.when.conditions.0.field`);
            return (
              <li key={route.id} className="grid gap-1.5 rounded-md border p-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {simple && condition ? (
                    <>
                      <span className="text-muted-foreground">If</span>
                      <Select
                        value={field ? condition.field : ""}
                        onValueChange={(next) =>
                          set(index, { ...route, when: firstAnswer(next) })
                        }
                      >
                        <SelectTrigger
                          aria-label="Question"
                          className="min-w-0 flex-1"
                        >
                          <SelectValue placeholder="A question" />
                        </SelectTrigger>
                        <SelectContent>
                          {choices.map((item) => (
                            <SelectItem key={item.id} value={item.id}>
                              {item.label || item.key}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <span className="text-muted-foreground">is</span>
                      <Select
                        value={condition.value ?? ""}
                        onValueChange={(value) =>
                          set(index, {
                            ...route,
                            when: {
                              match: "all",
                              conditions: [{ ...condition, value }],
                            },
                          })
                        }
                      >
                        <SelectTrigger
                          aria-label="Answer"
                          className="min-w-0 flex-1"
                        >
                          <SelectValue placeholder="Choose" />
                        </SelectTrigger>
                        <SelectContent>
                          {field?.options?.map((option) => (
                            <SelectItem key={option.value} value={option.value}>
                              {option.label || option.value}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </>
                  ) : (
                    <span className="flex-1 text-muted-foreground">
                      When its rule of {route.when.conditions.length} conditions
                      holds
                    </span>
                  )}
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Remove this page"
                    onClick={() => {
                      const rest = routes.filter((_, at) => at !== index);
                      onChange(rest.length ? rest : undefined);
                    }}
                  >
                    <X />
                  </Button>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="text-muted-foreground">go to</span>
                  <Input
                    aria-label="Page"
                    value={route.to}
                    maxLength={500}
                    placeholder="/features/store"
                    onChange={(event) =>
                      set(index, { ...route, to: event.target.value })
                    }
                  />
                </div>
                {problem && <span className="text-destructive">{problem}</span>}
              </li>
            );
          })}
        </ul>
      )}
      {choices.length > 0 && routes.length < formLimits.routes && (
        <Button
          variant="outline"
          size="sm"
          className="justify-self-start"
          onClick={add}
        >
          <Plus aria-hidden="true" />
          Add a page
        </Button>
      )}
    </div>
  );
}

export function FormSettingsTab({
  form,
  definition,
  problems,
  onChange,
  onSave,
  saveError,
}: {
  form: FormDetail;
  definition: FormDefinition;
  problems: Problem[];
  onChange: (definition: FormDefinition, coalesce?: string) => void;
  onSave: (patch: FormUpdate, delay?: number) => void;
  saveError: string | null;
}) {
  const settings = definition.settings;
  const set = (change: Partial<FormSettings>, key: string) =>
    onChange(
      { ...definition, settings: { ...settings, ...change } },
      `settings:${key}`,
    );
  const problemAt = (key: string) =>
    problems.find((problem) => problem.path === `settings.${key}`)?.message;
  const [slug, setSlug] = useState(form.slug);
  useEffect(() => setSlug(form.slug), [form.slug]);
  const slugCheck = formSlugSchema.safeParse(slug);
  const slugError = slugCheck.success
    ? saveError?.includes("slug")
      ? saveError
      : null
    : slugCheck.error.issues[0]?.message;
  const live = useQuery({ ...publicFormOptions(form.id), retry: false });
  const [redirect, setRedirect] = useState(Boolean(settings.redirectUrl));
  const quizOn = Boolean(form.quiz?.enabled);
  return (
    <div className="min-h-0 flex-1 overflow-auto">
      <SettingsPage
        title="Settings"
        description="Changes here go live with the form's next Publish, like its fields."
      >
        <SettingsCard title="Address">
          <Field
            label="Slug"
            htmlFor="form-slug"
            error={slugError}
            hint={`Other sites and scripts can post to /api/forms/${form.slug}/submissions. Changing it breaks those links; Form blocks keep working.`}
          >
            <Input
              id="form-slug"
              className="font-mono"
              value={slug}
              maxLength={60}
              onChange={(event) =>
                setSlug(
                  event.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "-"),
                )
              }
              onBlur={() => {
                if (
                  slug !== form.slug &&
                  formSlugSchema.safeParse(slug).success
                )
                  onSave({ slug }, 0);
              }}
            />
          </Field>
        </SettingsCard>

        <SettingsCard title="Buttons">
          <div className="grid grid-cols-3 gap-3 max-sm:grid-cols-1">
            <Field
              label="Send"
              htmlFor="form-submit"
              error={problemAt("submitLabel")}
            >
              <Input
                id="form-submit"
                value={settings.submitLabel}
                maxLength={60}
                onChange={(event) =>
                  set({ submitLabel: event.target.value }, "submit")
                }
              />
            </Field>
            <Field
              label="Next step"
              htmlFor="form-next"
              error={problemAt("nextLabel")}
            >
              <Input
                id="form-next"
                value={settings.nextLabel}
                maxLength={60}
                onChange={(event) =>
                  set({ nextLabel: event.target.value }, "next")
                }
              />
            </Field>
            <Field
              label="Back"
              htmlFor="form-back"
              error={problemAt("backLabel")}
            >
              <Input
                id="form-back"
                value={settings.backLabel}
                maxLength={60}
                onChange={(event) =>
                  set({ backLabel: event.target.value }, "back")
                }
              />
            </Field>
          </div>
          <Field
            label="Progress"
            hint="Shown above forms with more than one step."
          >
            <Segmented
              type="single"
              aria-label="Progress"
              value={settings.progress}
              className="w-auto justify-self-start"
              onValueChange={(progress) =>
                progress &&
                set(
                  { progress: progress as FormSettings["progress"] },
                  "progress",
                )
              }
            >
              <SegmentedItem value="bar" className="whitespace-nowrap px-3">
                Bar
              </SegmentedItem>
              <SegmentedItem value="steps" className="whitespace-nowrap px-3">
                Numbered steps
              </SegmentedItem>
              <SegmentedItem value="none" className="whitespace-nowrap px-3">
                None
              </SegmentedItem>
            </Segmented>
          </Field>
        </SettingsCard>

        <SettingsCard
          title="After sending"
          description="What the visitor sees once their answers are in."
        >
          <Segmented
            type="single"
            aria-label="After sending"
            value={redirect ? "page" : "screen"}
            className="w-auto justify-self-start"
            onValueChange={(value) => {
              if (!value) return;
              setRedirect(value === "page");
              if (value === "screen")
                set({ redirectUrl: undefined }, "redirect");
            }}
          >
            <SegmentedItem value="screen" className="whitespace-nowrap px-3">
              Show the Thank you screen
            </SegmentedItem>
            <SegmentedItem value="page" className="whitespace-nowrap px-3">
              Go to a page
            </SegmentedItem>
          </Segmented>
          {redirect ? (
            <Field
              label="Address"
              htmlFor="form-redirect"
              error={problemAt("redirectUrl")}
              hint="A page on this site, like /thanks, or a full web address."
            >
              <Input
                id="form-redirect"
                value={settings.redirectUrl ?? ""}
                maxLength={500}
                placeholder="/thanks"
                onChange={(event) =>
                  set(
                    { redirectUrl: event.target.value || undefined },
                    "redirect",
                  )
                }
              />
            </Field>
          ) : (
            <ScreenLink
              formId={form.id}
              kind="success"
              text="What they see is a screen you design like a page, with any blocks."
            />
          )}
          <RoutesField
            definition={definition}
            routes={settings.routes ?? []}
            problemAt={problemAt}
            onChange={(routes) => set({ routes }, "routes")}
          />
          <ScreenLink
            formId={form.id}
            kind="error"
            text="If sending fails, they see the Error screen, with their answers kept."
          />
        </SettingsCard>

        <SettingsCard title="Taking answers">
          <Field
            label="Most answers a day"
            htmlFor="form-cap"
            error={problemAt("dailyCap")}
            hint="Past this, the form shows its Closed screen until the day's count drops. Anything still sent is kept, but filed under Spam, so a flood can't bury real ones."
          >
            <Input
              id="form-cap"
              type="number"
              inputMode="numeric"
              className="w-32"
              min={1}
              max={formLimits.maxDailyCap}
              value={settings.dailyCap}
              onChange={(event) => {
                const value = Number(event.target.value);
                if (Number.isFinite(value) && value >= 1)
                  set(
                    {
                      dailyCap: Math.min(
                        Math.round(value),
                        formLimits.maxDailyCap,
                      ),
                    },
                    "cap",
                  );
              }}
            />
          </Field>
          <ScreenLink
            formId={form.id}
            kind="closed"
            text="When you close the form from its menu, or it's had its most answers for the day, visitors see the Closed screen."
          />
          <span className="flex items-center justify-between gap-3">
            <label htmlFor="form-answers-only" className="grid gap-0.5">
              <span className="text-foreground">Keep only its answers</span>
              <span className="text-muted-foreground leading-[1.5]">
                {settings.sandbox
                  ? "A sandbox always does: each answer keeps the page it was sent from, and nothing about who sent it."
                  : quizOn
                    ? "A quiz knows who takes it, as it counts each person's tries."
                    : "Each answer keeps the page it was sent from, and nothing about who sent it: not their account, where they came from, their device or their country."}
              </span>
            </label>
            <Switch
              id="form-answers-only"
              checked={!quizOn && formKeepsAnswersOnly(settings)}
              disabled={Boolean(settings.sandbox) || quizOn}
              onCheckedChange={(answersOnly) =>
                set({ answersOnly }, "answersOnly")
              }
            />
          </span>
        </SettingsCard>

        <QuizSettingsCard
          key={form.id}
          form={form}
          definition={definition}
          onSave={onSave}
        />

        <SettingsCard title="Spam protection">
          <div className="flex gap-2.5">
            <ShieldCheck
              className="mt-0.5 size-4 flex-none text-success"
              aria-hidden="true"
            />
            <div className="grid gap-1 leading-[1.6]">
              <span className="text-foreground">Always on</span>
              <span className="text-muted-foreground">
                A hidden field only bots fill in, and a check that the form
                wasn't sent faster than a person could. Suspect answers are kept
                under Spam rather than thrown away.
              </span>
              <span className="text-muted-foreground">
                {live.data?.turnstileSiteKey
                  ? "Cloudflare Turnstile is on: visitors pass an invisible check before sending."
                  : "Cloudflare Turnstile is off. Set TURNSTILE_SITE_KEY and TURNSTILE_SECRET_KEY on the server to add its invisible check."}
              </span>
            </div>
          </div>
        </SettingsCard>

        <SettingsCard
          title="Where it's used"
          description="Pages with a Form block showing this form."
        >
          {form.pages.length ? (
            <ul className="grid gap-1">
              {form.pages.map((page) => (
                <li key={page.id} className="flex items-center gap-2">
                  <FileText
                    className="size-3.5 text-(--fr-text-muted)"
                    aria-hidden="true"
                  />
                  <Link
                    to="/admin/pages/$pageId/edit"
                    params={{ pageId: page.id }}
                    className="text-foreground hover:underline"
                  >
                    {page.title}
                  </Link>
                  <span className="text-(--fr-text-muted)">{page.path}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground leading-[1.6]">
              Not on a page yet. In the page editor, insert a Form block and
              choose “{form.name}” in its settings.
            </p>
          )}
        </SettingsCard>
      </SettingsPage>
    </div>
  );
}
