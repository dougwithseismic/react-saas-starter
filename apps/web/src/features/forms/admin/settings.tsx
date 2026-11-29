/*
 * A form's Settings tab: its slug, button words, what happens after sending,
 * how much it takes in a day, spam protection and the pages showing it.
 * Settings are part of the draft, so they go live with Publish like fields.
 */
import {
  type FormDefinition,
  type FormDetail,
  type FormSettings,
  type FormUpdate,
  formLimits,
  formSlugSchema,
} from "@repo/contracts";
import {
  Field,
  Input,
  Segmented,
  SegmentedItem,
  SettingsCard,
  SettingsPage,
  Switch,
  Textarea,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { FileText, ShieldCheck } from "lucide-react";
import { useEffect, useState } from "react";
import { publicFormOptions } from "../api";
import type { Problem } from "./draft";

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
              <SegmentedItem value="bar" className="px-3">
                Bar
              </SegmentedItem>
              <SegmentedItem value="steps" className="px-3">
                Numbered steps
              </SegmentedItem>
              <SegmentedItem value="none" className="px-3">
                None
              </SegmentedItem>
            </Segmented>
          </Field>
        </SettingsCard>

        <SettingsCard
          title="After sending"
          description="What the visitor sees once their answers are in."
        >
          <label
            htmlFor="form-redirect-on"
            className="flex items-center justify-between gap-3"
          >
            <span className="text-foreground">
              Send them to another page instead
            </span>
            <Switch
              id="form-redirect-on"
              checked={redirect}
              onCheckedChange={(checked) => {
                setRedirect(checked);
                if (!checked) set({ redirectUrl: undefined }, "redirect");
              }}
            />
          </label>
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
            <>
              <Field label="Heading" htmlFor="form-success-title">
                <Input
                  id="form-success-title"
                  value={settings.successTitle}
                  maxLength={formLimits.label}
                  onChange={(event) =>
                    set({ successTitle: event.target.value }, "successTitle")
                  }
                />
              </Field>
              <Field label="Message" htmlFor="form-success-message">
                <Textarea
                  id="form-success-message"
                  rows={3}
                  value={settings.successMessage}
                  maxLength={formLimits.help}
                  onChange={(event) =>
                    set(
                      { successMessage: event.target.value },
                      "successMessage",
                    )
                  }
                />
              </Field>
            </>
          )}
        </SettingsCard>

        <SettingsCard title="Taking answers">
          <Field
            label="Most answers a day"
            htmlFor="form-cap"
            error={problemAt("dailyCap")}
            hint="Past this, new answers are still kept, but filed under Spam, so a flood can't bury real ones."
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
          <Field
            label="When the form is closed"
            htmlFor="form-closed"
            hint="Shown instead of the form after you close it from the menu."
          >
            <Textarea
              id="form-closed"
              rows={2}
              value={settings.closedMessage}
              maxLength={formLimits.help}
              onChange={(event) =>
                set({ closedMessage: event.target.value }, "closed")
              }
            />
          </Field>
        </SettingsCard>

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
