/*
 * Admin → Emails → Design (PRD 145, part A): the one design every email is
 * drawn in. Logo, colours, fonts with an email-safe stack after them, the
 * button's shape and the footer, prefilled from the site's styles beside a
 * preview the server redraws as it changes, light, dark or with images
 * off. A colour that fails contrast says why, and isn't saved. The demo
 * login reads only.
 */
import {
  type EmailButtonShape,
  type EmailCatalogId,
  type EmailDesign,
  type EmailDesignSave,
  type EmailDesignState,
  type EmailFont,
  type EmailFontFallback,
  type EmailSocialNetwork,
  emailButtonShapeLabels,
  emailButtonShapes,
  emailDesignLimits,
  emailDesignProblems,
  emailDesignSchema,
  emailDesignStateSchema,
  emailFontFallbacks,
  emailRenderedSchema,
  emailSocialNetworks,
  solidHex,
} from "@repo/contracts";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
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
  Textarea,
  toast,
} from "@repo/ui";
import { keepPreviousData, useMutation, useQuery } from "@tanstack/react-query";
import { useBlocker } from "@tanstack/react-router";
import { Plus, RotateCcw, X } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { Loading, QueryError } from "../../../components/query-state";
import { post } from "../../../lib/api";
import { queryClient } from "../../../lib/query-client";
import { relativeTime } from "../../account/shared";
import { useReadOnly } from "../../admin/export-link";
import { ListToolbar } from "../../admin/list";
import { useSettled } from "../../newsletter/admin/shared";
import { ImageField } from "../../store/admin/shared";
import {
  emailDesignApi,
  emailDesignOptions,
  refreshEmailRenders,
} from "../queries";
import { EmailTabs, framed } from "./shared";

export default function AdminEmailDesignPage() {
  const state = useQuery(emailDesignOptions);
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <ListToolbar title="Emails" titleOnPhones={false}>
        <EmailTabs current="/admin/email/design" />
      </ListToolbar>
      {state.isError && !state.data ? (
        <div className="p-5">
          <QueryError error={state.error} retry={() => state.refetch()} />
        </div>
      ) : !state.data ? (
        <div className="p-5">
          <Loading />
        </div>
      ) : (
        <DesignEditor state={state.data} />
      )}
    </div>
  );
}

const same = (a: EmailDesign, b: EmailDesign) =>
  JSON.stringify(a) === JSON.stringify(b);

function DesignEditor({ state }: { state: EmailDesignState }) {
  const readOnly = useReadOnly();
  const [draft, setDraft] = useState(state.design);
  // A save or a reset elsewhere is what the form shows next.
  useEffect(() => setDraft(state.design), [state.design]);
  const dirty = !same(draft, state.design);
  const problems = emailDesignProblems(draft);
  const parsed = emailDesignSchema.safeParse(draft);
  const problemFor = (field: keyof EmailDesign["colors"]) =>
    problems.find((problem) => problem.field === field)?.message ?? null;
  const change = (next: (design: EmailDesign) => EmailDesign) =>
    setDraft((current) => next(current));

  const saved = (next: EmailDesignState) => {
    queryClient.setQueryData(emailDesignOptions.queryKey, next);
    refreshEmailRenders();
  };
  const save = useMutation({
    // The postal address is the newsletter's too: it goes only when changed
    // here, so an edit on Newsletter → Sending meanwhile isn't put back.
    mutationFn: ({ footer, ...design }: EmailDesign) => {
      const { postalAddress, ...rest } = footer;
      const body: EmailDesignSave = {
        ...design,
        footer:
          postalAddress === state.design.footer.postalAddress ? rest : footer,
      };
      return post(emailDesignApi, emailDesignStateSchema, body, "PUT");
    },
    onSuccess: (next) => {
      saved(next);
      toast.success("Saved: every email from now on is drawn in it");
    },
    onError: (error) => toast.error(error.message),
  });
  const reset = useMutation({
    mutationFn: () => post(`${emailDesignApi}/reset`, emailDesignStateSchema),
    onSuccess: (next) => {
      saved(next);
      toast.success("Back to your site's styles");
    },
    onError: (error) => toast.error(error.message),
  });
  const [resetting, setResetting] = useState(false);
  const busy = save.isPending || reset.isPending;
  const canSave = dirty && !readOnly && !busy && problems.length === 0;
  const submit = () => {
    if (!canSave) return;
    if (!parsed.success) {
      toast.error(parsed.error.issues[0]?.message ?? "Check the fields");
      return;
    }
    save.mutate(parsed.data);
  };

  const blocker = useBlocker({
    shouldBlockFn: ({ current, next }) =>
      dirty && !readOnly && current.pathname !== next.pathname,
    enableBeforeUnload: () => dirty && !readOnly,
    withResolver: true,
  });

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto grid w-full max-w-300 gap-6 px-5 pt-5 pb-10 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
        <form
          aria-label="Email design"
          className="grid content-start gap-6"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <div className="grid gap-1">
            <p className="text-muted-foreground leading-[1.5]">
              Every email is drawn in this: account emails, newsletter posts,
              journeys and reports.{" "}
              {state.saved
                ? `Changed ${state.updatedAt ? relativeTime(state.updatedAt) : ""}${state.updatedBy ? ` by ${state.updatedBy}` : ""}.`
                : "It follows your site's styles until you save a change."}
            </p>
          </div>

          <fieldset disabled={readOnly} className="grid gap-4">
            <legend className="mb-3 font-[600] text-foreground">Logo</legend>
            <ImageField
              label="Logo"
              hint="Shown at the top. Without one, or where images are off, the site's name is."
              value={draft.logo.src}
              disabled={readOnly}
              onChange={(src) =>
                change((design) => ({
                  ...design,
                  logo: { ...design.logo, src },
                }))
              }
            />
            <NumberField
              label="Logo width"
              hint={`In pixels, ${emailDesignLimits.logoWidth.min} to ${emailDesignLimits.logoWidth.max}; its height follows.`}
              value={draft.logo.width}
              min={emailDesignLimits.logoWidth.min}
              max={emailDesignLimits.logoWidth.max}
              onChange={(width) =>
                change((design) => ({
                  ...design,
                  logo: { ...design.logo, width },
                }))
              }
            />
          </fieldset>

          <fieldset disabled={readOnly} className="grid gap-4">
            <legend className="mb-3 font-[600] text-foreground">Colours</legend>
            {(
              [
                ["accent", "Accent", "Buttons, and links where it reads."],
                [
                  "background",
                  "Background",
                  "Around the card, and the footer.",
                ],
                ["card", "Card", "Behind the words."],
                ["text", "Text", "The words. Dark mode uses its own."],
              ] as const
            ).map(([field, label, hint]) => (
              <ColorField
                key={field}
                label={label}
                hint={hint}
                value={draft.colors[field]}
                error={problemFor(field)}
                onChange={(value) =>
                  change((design) => ({
                    ...design,
                    colors: { ...design.colors, [field]: value },
                  }))
                }
              />
            ))}
          </fieldset>

          <fieldset disabled={readOnly} className="grid gap-4">
            <legend className="mb-3 font-[600] text-foreground">Fonts</legend>
            {(
              [
                ["heading", "Headings"],
                ["body", "Body text"],
              ] as const
            ).map(([role, label]) => (
              <FontField
                key={role}
                label={label}
                value={draft.fonts[role]}
                fromSite={state.fromSite.fonts[role]}
                disabled={readOnly}
                onChange={(font) =>
                  change((design) => ({
                    ...design,
                    fonts: { ...design.fonts, [role]: font },
                  }))
                }
              />
            ))}
          </fieldset>

          <fieldset disabled={readOnly} className="grid gap-2">
            <legend className="mb-1 font-[600] text-foreground">Buttons</legend>
            <Segmented
              type="single"
              aria-label="Button shape"
              value={draft.button}
              disabled={readOnly}
              onValueChange={(value) =>
                value &&
                change((design) => ({
                  ...design,
                  button: value as EmailButtonShape,
                }))
              }
            >
              {emailButtonShapes.map((shape) => (
                <SegmentedItem key={shape} value={shape}>
                  {emailButtonShapeLabels[shape]}
                </SegmentedItem>
              ))}
            </Segmented>
          </fieldset>

          <fieldset disabled={readOnly} className="grid gap-4">
            <legend className="mb-3 font-[600] text-foreground">Footer</legend>
            <AddressField
              value={draft.footer.postalAddress}
              disabled={readOnly}
              onChange={(postalAddress) =>
                change((design) => ({
                  ...design,
                  footer: { ...design.footer, postalAddress },
                }))
              }
            />
            <Socials
              value={draft.footer.socials}
              disabled={readOnly}
              onChange={(socials) =>
                change((design) => ({
                  ...design,
                  footer: { ...design.footer, socials },
                }))
              }
            />
          </fieldset>

          {!readOnly && (
            <div className="sticky bottom-0 flex flex-wrap items-center gap-2 border-border border-t bg-background py-3">
              <Button type="submit" disabled={!canSave}>
                Save
              </Button>
              {dirty && (
                <Button
                  type="button"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => setDraft(state.design)}
                >
                  Discard
                </Button>
              )}
              <div className="flex-1" />
              {(state.saved || !same(draft, state.fromSite)) && (
                <Button
                  type="button"
                  variant="ghost"
                  disabled={busy}
                  onClick={() =>
                    state.saved ? setResetting(true) : setDraft(state.fromSite)
                  }
                >
                  <RotateCcw />
                  Use the site's styles
                </Button>
              )}
              {problems.length > 0 && (
                <p role="status" className="basis-full text-destructive">
                  Fix the colours above to save.
                </p>
              )}
            </div>
          )}
        </form>

        <DesignPreview design={parsed.success ? parsed.data : null} />
      </div>

      <AlertDialog open={resetting} onOpenChange={setResetting}>
        <AlertDialogContent>
          <AlertDialogTitle>Go back to the site's styles?</AlertDialogTitle>
          <AlertDialogDescription>
            Every email will be drawn from your site's logo, colours and fonts
            again, and follow them when they change. The postal address stays.
          </AlertDialogDescription>
          <div className="flex justify-end gap-2">
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => reset.mutate()}>
              Use the site's styles
            </AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={blocker.status === "blocked"}
        onOpenChange={(open) => !open && blocker.reset?.()}
      >
        <AlertDialogContent>
          <AlertDialogTitle>Leave without saving?</AlertDialogTitle>
          <AlertDialogDescription>
            Your changes to the email design haven't been saved.
          </AlertDialogDescription>
          <div className="flex justify-end gap-2">
            <AlertDialogCancel onClick={() => blocker.reset?.()}>
              Stay
            </AlertDialogCancel>
            <AlertDialogAction onClick={() => blocker.proceed?.()}>
              Leave
            </AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

/* The preview -------------------------------------------------------- */

const samples: { id: EmailCatalogId; label: string }[] = [
  { id: "account.magicLink", label: "Sign-in link" },
  { id: "account.order", label: "Order receipt" },
  { id: "newsletter.post", label: "Newsletter post" },
  { id: "automations.email", label: "Journey email" },
  { id: "reports.weekly-report", label: "Weekly report" },
];
type View = "light" | "dark" | "images-off";

/** What an email client with images off shows: each image's alt text. */
const imagesOff = (html: string) =>
  html.replace(/<img\b[^>]*>/g, (tag) => {
    const alt = /\balt="([^"]*)"/.exec(tag)?.[1] ?? "";
    return alt ? `<span>${alt}</span>` : "";
  });

function DesignPreview({ design }: { design: EmailDesign | null }) {
  const [sample, setSample] = useState<EmailCatalogId>("account.magicLink");
  const [view, setView] = useState<View>("light");
  const settled = useSettled(design);
  const preview = useQuery({
    queryKey: [...emailDesignOptions.queryKey, "preview", sample, settled],
    queryFn: () =>
      post(`${emailDesignApi}/preview`, emailRenderedSchema, {
        design: settled,
        sample,
      }),
    enabled: settled !== null,
    placeholderData: keepPreviousData,
    staleTime: 60_000,
  });
  const html = preview.data
    ? framed(
        view === "images-off"
          ? imagesOff(preview.data.html)
          : preview.data.html,
      )
    : "";
  const sampleId = useId();
  return (
    <section
      aria-label="Preview"
      className="grid content-start gap-3 lg:sticky lg:top-5 lg:self-start"
    >
      <div className="flex flex-wrap items-center gap-2">
        <Select
          value={sample}
          onValueChange={(value) => setSample(value as EmailCatalogId)}
        >
          <SelectTrigger
            id={sampleId}
            aria-label="Which email"
            className="w-48"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {samples.map((item) => (
              <SelectItem key={item.id} value={item.id}>
                {item.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Segmented
          type="single"
          aria-label="Seen"
          value={view}
          onValueChange={(value) => value && setView(value as View)}
        >
          <SegmentedItem value="light">Light</SegmentedItem>
          <SegmentedItem value="dark">Dark</SegmentedItem>
          <SegmentedItem value="images-off">Images off</SegmentedItem>
        </Segmented>
      </div>
      {preview.isError && !preview.data ? (
        <QueryError error={preview.error} retry={() => preview.refetch()} />
      ) : (
        <iframe
          title="The email in this design, with sample values"
          srcDoc={html}
          aria-busy={preview.isFetching}
          sandbox="allow-popups allow-popups-to-escape-sandbox"
          // The frame's colour scheme is what the email's dark-mode
          // styles answer to.
          style={{ colorScheme: view === "dark" ? "dark" : "light" }}
          className="h-[680px] w-full rounded-md border border-(--fr-card-border) bg-white"
        />
      )}
      <p className="text-muted-foreground leading-[1.5]">
        {view === "dark"
          ? "Clients that support dark mode draw it in dark colours that pass contrast; the accent and logo stay."
          : view === "images-off"
            ? "With images off, the logo's alt text, your site's name, takes its place."
            : "Drawn by the server with sample values, as it arrives."}
      </p>
    </section>
  );
}

/* Fields ------------------------------------------------------------- */

function ColorField({
  label,
  hint,
  value,
  error,
  onChange,
}: {
  label: string;
  hint: string;
  value: string;
  error: string | null;
  onChange: (value: string) => void;
}) {
  const id = useId();
  const [text, setText] = useState(value);
  const [invalid, setInvalid] = useState(false);
  useEffect(() => setText(value), [value]);
  const commit = (typed: string) => {
    const next = typed.trim().toLowerCase();
    const hex = next.startsWith("#") ? next : `#${next}`;
    if (/^#[0-9a-f]{6}$/.test(hex)) {
      setInvalid(false);
      if (hex !== value) onChange(hex);
    } else if (/^#[0-9a-f]{3}$/.test(hex)) {
      setInvalid(false);
      onChange(solidHex(hex));
    } else setInvalid(true);
  };
  return (
    <Field
      label={label}
      htmlFor={id}
      hint={hint}
      error={invalid ? "Use a six-digit hex colour, like #1a2b3c" : error}
    >
      <span className="relative flex items-center">
        <input
          type="color"
          aria-label={`Pick the ${label.toLowerCase()} colour`}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className="absolute left-1.5 size-6 cursor-pointer appearance-none rounded-sm border-0 bg-transparent p-0 [&::-moz-color-swatch]:rounded-sm [&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:rounded-sm [&::-webkit-color-swatch]:border-0"
        />
        <Input
          id={id}
          value={text}
          aria-invalid={invalid || Boolean(error) || undefined}
          onChange={(event) => setText(event.target.value)}
          onBlur={(event) => commit(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              commit(event.currentTarget.value);
            }
          }}
          className="pl-9 font-mono"
        />
      </span>
    </Field>
  );
}

function NumberField({
  label,
  hint,
  value,
  min,
  max,
  onChange,
}: {
  label: string;
  hint: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
}) {
  const id = useId();
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const number = Number(text);
  const valid = Number.isInteger(number) && number >= min && number <= max;
  return (
    <Field
      label={label}
      htmlFor={id}
      hint={hint}
      error={valid ? null : `Use a whole number from ${min} to ${max}`}
    >
      <Input
        id={id}
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        value={text}
        className="w-28"
        onChange={(event) => {
          setText(event.target.value);
          const next = Number(event.target.value);
          if (Number.isInteger(next) && next >= min && next <= max)
            onChange(next);
        }}
      />
    </Field>
  );
}

const fallbackIds = Object.keys(emailFontFallbacks) as EmailFontFallback[];

function FontField({
  label,
  value,
  fromSite,
  disabled,
  onChange,
}: {
  label: string;
  value: EmailFont;
  fromSite: EmailFont;
  disabled: boolean;
  onChange: (font: EmailFont) => void;
}) {
  const ids = { family: useId(), fallback: useId() };
  const invalid = value.family !== "" && !/^[A-Za-z0-9 ]+$/.test(value.family);
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field
        label={`${label}: font`}
        htmlFor={ids.family}
        optional
        hint="Where the client loads web fonts."
        error={invalid ? "Use letters, digits and spaces" : null}
      >
        <Input
          id={ids.family}
          value={value.family}
          placeholder="None"
          onChange={(event) => {
            const family = event.target.value;
            // The site's file belongs to the site's family only.
            onChange({
              ...value,
              family,
              src: family === fromSite.family ? fromSite.src : "",
            });
          }}
        />
      </Field>
      <Field
        label={`${label}: otherwise`}
        htmlFor={ids.fallback}
        hint="What every other client shows."
      >
        <Select
          value={value.fallback}
          disabled={disabled}
          onValueChange={(fallback) =>
            onChange({ ...value, fallback: fallback as EmailFontFallback })
          }
        >
          <SelectTrigger id={ids.fallback}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {fallbackIds.map((id) => (
              <SelectItem key={id} value={id}>
                <span style={{ fontFamily: emailFontFallbacks[id].stack }}>
                  {emailFontFallbacks[id].label}
                </span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
    </div>
  );
}

function AddressField({
  value,
  disabled,
  onChange,
}: {
  value: string;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  const id = useId();
  return (
    <Field
      label="Postal address"
      htmlFor={id}
      hint="Under every email; the law asks for one in marketing email. It's the newsletter's too, so Newsletter → Sending shows the same."
      error={
        value.length > emailDesignLimits.postalAddress
          ? `Keep it under ${emailDesignLimits.postalAddress} characters`
          : null
      }
    >
      <Textarea
        id={id}
        value={value}
        rows={2}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      />
    </Field>
  );
}

type Social = EmailDesign["footer"]["socials"][number];
const networks = Object.keys(emailSocialNetworks) as EmailSocialNetwork[];

function Socials({
  value,
  disabled,
  onChange,
}: {
  value: Social[];
  disabled: boolean;
  onChange: (socials: Social[]) => void;
}) {
  const set = (index: number, social: Social) =>
    onChange(value.map((item, at) => (at === index ? social : item)));
  return (
    <div className="grid gap-2">
      <span className="font-[550] text-foreground">Social links</span>
      {value.length === 0 && (
        <p className="text-muted-foreground">
          None yet. Each shows as a link under the address.
        </p>
      )}
      {value.map((social, index) => {
        const bad = social.url !== "" && !/^https:\/\/\S+$/.test(social.url);
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: rows have no ids, and only grow or shrink at the user's hand
          <div key={index} className="grid gap-1">
            <div className="flex items-center gap-2">
              <Select
                value={social.network}
                disabled={disabled}
                onValueChange={(network) =>
                  set(index, {
                    ...social,
                    network: network as EmailSocialNetwork,
                  })
                }
              >
                <SelectTrigger
                  aria-label={`Link ${index + 1}: network`}
                  className="w-32 shrink-0"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {networks.map((network) => (
                    <SelectItem key={network} value={network}>
                      {emailSocialNetworks[network]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Input
                aria-label={`Link ${index + 1}: address`}
                value={social.url}
                placeholder="https://"
                aria-invalid={bad || undefined}
                onChange={(event) =>
                  set(index, { ...social, url: event.target.value })
                }
              />
              {!disabled && (
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  aria-label={`Remove link ${index + 1}`}
                  onClick={() =>
                    onChange(value.filter((_, at) => at !== index))
                  }
                >
                  <X />
                </Button>
              )}
            </div>
            {bad && (
              <p className="text-destructive text-[12px]">
                Use an https:// address
              </p>
            )}
          </div>
        );
      })}
      {!disabled && value.length < emailDesignLimits.socials && (
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="justify-self-start"
          onClick={() =>
            onChange([
              ...value,
              {
                network:
                  networks.find(
                    (network) =>
                      !value.some((item) => item.network === network),
                  ) ?? "website",
                url: "",
              },
            ])
          }
        >
          <Plus />
          Add a link
        </Button>
      )}
    </div>
  );
}
