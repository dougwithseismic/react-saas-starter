/*
 * The email editor's Styles tab (PRD 146): the email brand every email is
 * drawn in (logo, colours, fonts, button shape, footer), with the controls
 * the site's Styles tab has. The canvas redraws as each one changes; Save
 * puts it on every email from then on.
 */
import {
  type EmailButtonShape,
  type EmailDesign,
  type EmailDesignSave,
  type EmailDesignState,
  type EmailFontFallback,
  type EmailSocialNetwork,
  emailButtonShapeLabels,
  emailButtonShapes,
  emailDesignLimits,
  emailDesignProblems,
  emailDesignSchema,
  emailDesignStateSchema,
  emailFontFallbacks,
  emailFontSchema,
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
  Input,
  PanelSection,
  PropertyRow,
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
import { useMutation } from "@tanstack/react-query";
import { useBlocker } from "@tanstack/react-router";
import { ImageIcon, Plus, RotateCcw, X } from "lucide-react";
import {
  createContext,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { post } from "../../lib/api";
import { queryClient } from "../../lib/query-client";
import {
  emailDesignApi,
  emailDesignOptions,
  refreshEmailRenders,
} from "../email/queries";
import { MediaPicker } from "../media/picker";
import { HexRow, StyleListRow, Swatch } from "../site-styles/styles-tab";

/** The brand as it's being styled, shared by the canvas and this tab. */
export type EmailBrand = {
  state: EmailDesignState;
  draft: EmailDesign;
  setDraft: (next: (design: EmailDesign) => EmailDesign) => void;
  readOnly: boolean;
};
export const EmailBrandContext = createContext<EmailBrand | null>(null);
const useBrand = () => useContext(EmailBrandContext) as EmailBrand;

const same = (a: EmailDesign, b: EmailDesign) =>
  JSON.stringify(a) === JSON.stringify(b);

/** The top bar's "Saved", which isn't so while Styles has changes. */
export function EmailSaved() {
  const { state, draft, readOnly } = useBrand();
  return !readOnly && !same(draft, state.design) ? "Styles not saved" : "Saved";
}

/**
 * Styles changed and not saved: leaving the email, or the page, asks
 * first. It's mounted with the editor, so it holds on any tab.
 */
export function EmailStylesGuard() {
  const { state, draft, readOnly } = useBrand();
  const dirty = !readOnly && !same(draft, state.design);
  const blocker = useBlocker({
    shouldBlockFn: ({ current, next }) =>
      dirty && current.pathname !== next.pathname,
    enableBeforeUnload: () => dirty,
    withResolver: true,
  });
  return (
    <AlertDialog
      open={blocker.status === "blocked"}
      onOpenChange={(open) => !open && blocker.reset?.()}
    >
      <AlertDialogContent>
        <AlertDialogTitle>Leave without saving your styles?</AlertDialogTitle>
        <AlertDialogDescription>
          Your changes to the email styles haven't been saved. Save styles puts
          them on every email.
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
  );
}

const colours = [
  ["accent", "Accent", "Buttons. Links too, where it's dark enough to read"],
  ["background", "Background", "Around the card, and the footer"],
  ["card", "Card", "Behind the words"],
  ["text", "Text", "The words; dark mode uses its own"],
] as const;

const fallbackIds = Object.keys(emailFontFallbacks) as EmailFontFallback[];
const networks = Object.keys(emailSocialNetworks) as EmailSocialNetwork[];

/**
 * After a change that takes away or shuts the control with the focus (Save,
 * Discard, Remove): the next place to stand, so the focus isn't lost.
 */
function refocus(next: () => HTMLElement | null | undefined) {
  setTimeout(() => {
    const now = document.activeElement as HTMLButtonElement | null;
    if (now && now !== document.body && !now.disabled && now.checkVisibility())
      return;
    next()?.focus();
  });
}
const byLabel = (label: string) =>
  document.querySelector<HTMLElement>(`[aria-label="${label}"]`);

const familyRule = "Use letters, digits and spaces";
const familyBad = (family: string) =>
  !emailFontSchema.shape.family.safeParse(family).success;

/** Where the first value Save can't take is, in the panel's words. */
function fixWhere(path: PropertyKey[]) {
  const [section, part, index] = path;
  if (section === "fonts")
    return part === "heading" ? "the headings font" : "the body text font";
  if (section === "footer" && part === "socials")
    return `social link ${Number(index) + 1}`;
  if (section === "footer") return "the address";
  if (section === "logo") return "the logo";
  return "the styles";
}

/**
 * The logo's width: typed freely, and shown on the canvas once it's a whole
 * number in range. Leaving the field or Enter brings it into range.
 */
function WidthField({
  id,
  value,
  onChange,
}: {
  id: string;
  value: number;
  onChange: (width: number) => void;
}) {
  const { min, max } = emailDesignLimits.logoWidth;
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const commit = () => {
    const width = Math.round(Number(text));
    if (text.trim() === "" || !Number.isFinite(width)) {
      setText(String(value));
      return;
    }
    const next = Math.min(max, Math.max(min, width));
    setText(String(next));
    if (next !== value) onChange(next);
  };
  return (
    <Input
      id={id}
      type="number"
      inputMode="numeric"
      min={min}
      max={max}
      value={text}
      onChange={(event) => {
        setText(event.target.value);
        const width = Number(event.target.value);
        if (Number.isInteger(width) && width >= min && width <= max)
          onChange(width);
      }}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter") commit();
      }}
    />
  );
}

export function EmailStylesTab() {
  const { state, draft, setDraft, readOnly } = useBrand();
  const [open, setOpen] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [resetting, setResetting] = useState(false);
  const ids = { width: useId(), address: useId() };
  const toggle = (key: string) => setOpen(open === key ? null : key);
  const dirty = !same(draft, state.design);
  const problems = emailDesignProblems(draft);
  const parsed = emailDesignSchema.safeParse(draft);

  const adopt = (next: EmailDesignState) => {
    queryClient.setQueryData(emailDesignOptions.queryKey, next);
    setDraft(() => next.design);
    refreshEmailRenders();
  };
  const save = useMutation({
    // The postal address is the newsletter's too: sent only when changed.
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
      adopt(next);
      toast.success("Saved: every email from now on is drawn in it");
    },
    onError: (error) => toast.error(error.message),
  });
  const reset = useMutation({
    mutationFn: () => post(`${emailDesignApi}/reset`, emailDesignStateSchema),
    onSuccess: (next) => {
      adopt(next);
      toast.success("Back to your site's styles");
    },
    onError: (error) => toast.error(error.message),
  });
  const busy = save.isPending || reset.isPending;
  // The footer's words: where the focus goes when Save or Discard shuts.
  const status = useRef<HTMLParagraphElement>(null);
  const addLink = useRef<HTMLButtonElement>(null);
  const set = (next: (design: EmailDesign) => EmailDesign) => {
    if (!readOnly) setDraft(next);
  };

  return (
    <fieldset
      disabled={readOnly}
      // What takes focus scrolls clear of the sticky Save footer (116px at
      // its tallest, with a problem named under the buttons).
      className="min-w-0 [&_:is(button,input,textarea):not([data-styles-footer]_*)]:scroll-mb-32"
    >
      <legend className="sr-only">Email styles</legend>
      <p className="px-2.5 pt-1 pb-3 text-(--fr-text-muted) text-[11px] leading-snug">
        Every email is drawn in these: account emails, newsletter posts,
        automations and campaigns.
        {state.saved ? "" : " They follow your site's styles until you save."}
      </p>

      <PanelSection title="Colours">
        {colours.map(([field, label, hint]) => {
          return (
            <StyleListRow
              key={field}
              label={label}
              leading={<Swatch color={draft.colors[field]} />}
              trailing={draft.colors[field]}
              open={open === field}
              onToggle={() => toggle(field)}
            >
              <HexRow
                label={label}
                value={draft.colors[field]}
                onChange={(value) =>
                  set((design) => ({
                    ...design,
                    colors: { ...design.colors, [field]: solidHex(value) },
                  }))
                }
              />
              <p className="px-2.5 pb-1 text-(--fr-text-muted) text-[11px]">
                {hint}
              </p>
            </StyleListRow>
          );
        })}
        {problems.map((problem) => (
          <p
            key={problem.field}
            role="status"
            className="px-2.5 pt-1.5 text-[#d58a00] text-[11px] leading-[1.5]"
          >
            {problem.message}
          </p>
        ))}
      </PanelSection>

      <PanelSection title="Fonts">
        {(
          [
            ["heading", "Headings"],
            ["body", "Body text"],
          ] as const
        ).map(([role, label]) => {
          const font = draft.fonts[role];
          return (
            <StyleListRow
              key={role}
              label={label}
              trailing={font.family || emailFontFallbacks[font.fallback].label}
              open={open === role}
              onToggle={() => toggle(role)}
            >
              <PropertyRow label="Font">
                <Input
                  aria-label={`${label}: web font`}
                  value={font.family}
                  placeholder="None"
                  aria-invalid={familyBad(font.family) || undefined}
                  onChange={(event) => {
                    const family = event.target.value;
                    const site = state.fromSite.fonts[role];
                    set((design) => ({
                      ...design,
                      fonts: {
                        ...design.fonts,
                        // The site's file belongs to the site's family only.
                        [role]: {
                          ...font,
                          family,
                          src: family === site.family ? site.src : "",
                        },
                      },
                    }));
                  }}
                />
              </PropertyRow>
              <PropertyRow label="Backup">
                <Select
                  value={font.fallback}
                  disabled={readOnly}
                  onValueChange={(fallback) =>
                    set((design) => ({
                      ...design,
                      fonts: {
                        ...design.fonts,
                        [role]: {
                          ...font,
                          fallback: fallback as EmailFontFallback,
                        },
                      },
                    }))
                  }
                >
                  <SelectTrigger aria-label={`${label}: backup font`}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {fallbackIds.map((id) => (
                      <SelectItem key={id} value={id}>
                        <span
                          style={{ fontFamily: emailFontFallbacks[id].stack }}
                        >
                          {emailFontFallbacks[id].label}
                        </span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </PropertyRow>
              {familyBad(font.family) && (
                <p className="px-2.5 pb-1 text-destructive text-[11px]">
                  {familyRule}
                </p>
              )}
              <p className="px-2.5 pb-1 text-(--fr-text-muted) text-[11px]">
                Mail apps that can't load web fonts show the backup.
              </p>
            </StyleListRow>
          );
        })}
      </PanelSection>

      <PanelSection title="Logo">
        <PropertyRow label="Logo">
          <div className="flex w-full min-w-0 gap-1">
            <button
              type="button"
              aria-label={
                draft.logo.src ? "Logo: choose another" : "Choose a logo"
              }
              onClick={() => setPicking(true)}
              className="flex h-7.5 min-w-0 flex-1 items-center gap-1.5 rounded-md bg-input pr-2 pl-1 text-left text-(--fr-input-text) outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span
                aria-hidden
                className="flex size-5.5 shrink-0 items-center justify-center overflow-hidden rounded-sm bg-[repeating-conic-gradient(#9993_0_25%,transparent_0_50%)] bg-[length:8px_8px]"
              >
                {draft.logo.src ? (
                  <img
                    src={draft.logo.src}
                    alt=""
                    className="size-full object-contain"
                  />
                ) : (
                  <ImageIcon className="size-3 text-muted-foreground" />
                )}
              </span>
              <span className="min-w-0 flex-1 truncate">
                {draft.logo.src ? "From the library" : "Site name in text"}
              </span>
            </button>
            {draft.logo.src && (
              <button
                type="button"
                aria-label="Remove the logo"
                onClick={() =>
                  set((design) => ({
                    ...design,
                    logo: { ...design.logo, src: "" },
                  }))
                }
                className="flex size-7.5 shrink-0 items-center justify-center rounded-lg bg-button text-muted-foreground hover:text-foreground"
              >
                <X className="size-3.5" />
              </button>
            )}
          </div>
        </PropertyRow>
        <PropertyRow label="Width" htmlFor={ids.width}>
          <WidthField
            id={ids.width}
            value={draft.logo.width}
            onChange={(width) =>
              set((design) => ({
                ...design,
                logo: { ...design.logo, width },
              }))
            }
          />
        </PropertyRow>
        <MediaPicker
          open={picking}
          onOpenChange={setPicking}
          onPick={(asset) =>
            set((design) => ({
              ...design,
              logo: { ...design.logo, src: asset.url },
            }))
          }
        />
      </PanelSection>

      <PanelSection title="Buttons">
        {/* Three words don't fit the usual value column: as Pages stacks a
            wide control, it goes under its label at the panel's width. */}
        <div className="grid gap-1.5 py-1.25 pl-2.5">
          <span aria-hidden="true" className="text-label">
            Shape
          </span>
          <Segmented
            type="single"
            aria-label="Button shape"
            value={draft.button}
            disabled={readOnly}
            onValueChange={(value) =>
              value &&
              set((design) => ({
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
        </div>
      </PanelSection>

      <PanelSection title="Footer">
        {/* Stacked, as Shape is: a field of two lines under its label. */}
        <div className="grid gap-1.5 py-1.25 pl-2.5">
          <label htmlFor={ids.address} className="text-label">
            Address
          </label>
          <Textarea
            id={ids.address}
            rows={2}
            value={draft.footer.postalAddress}
            maxLength={emailDesignLimits.postalAddress}
            placeholder="Your postal address"
            onChange={(event) =>
              set((design) => ({
                ...design,
                footer: { ...design.footer, postalAddress: event.target.value },
              }))
            }
          />
        </div>
        <p className="px-2.5 pb-1 text-(--fr-text-muted) text-[11px] leading-[1.5]">
          Under every email; the law asks for one in marketing email. Newsletter
          → Sending shows the same.
        </p>
        <h4 className="pt-2 pb-1 pl-2.5 text-label">Social links</h4>
        {draft.footer.socials.map((social, index) => {
          const bad = social.url !== "" && !/^https:\/\/\S+$/.test(social.url);
          const change = (next: typeof social) =>
            set((design) => ({
              ...design,
              footer: {
                ...design.footer,
                socials: design.footer.socials.map((item, at) =>
                  at === index ? next : item,
                ),
              },
            }));
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: rows have no ids, and change only at the user's hand
            <div key={index} className="grid gap-1 px-2.5 pb-1.5">
              <div className="flex items-center gap-1">
                <Select
                  value={social.network}
                  disabled={readOnly}
                  onValueChange={(network) =>
                    change({
                      ...social,
                      network: network as EmailSocialNetwork,
                    })
                  }
                >
                  <SelectTrigger
                    aria-label={`Link ${index + 1}: network`}
                    className="w-26 shrink-0"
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
                    change({ ...social, url: event.target.value })
                  }
                />
                {!readOnly && (
                  <button
                    type="button"
                    aria-label={`Remove link ${index + 1}`}
                    onClick={() => {
                      set((design) => ({
                        ...design,
                        footer: {
                          ...design.footer,
                          socials: design.footer.socials.filter(
                            (_, at) => at !== index,
                          ),
                        },
                      }));
                      // The next link's row, else Add a link.
                      refocus(
                        () =>
                          byLabel(`Link ${index + 1}: network`) ??
                          byLabel(`Link ${index}: network`) ??
                          addLink.current,
                      );
                    }}
                    className="flex size-7.5 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:text-foreground"
                  >
                    <X className="size-3.5" />
                  </button>
                )}
              </div>
              {bad && (
                <p className="text-destructive text-[11px]">
                  Use an https:// address
                </p>
              )}
            </div>
          );
        })}
        {!readOnly &&
          draft.footer.socials.length < emailDesignLimits.socials && (
            <Button
              ref={addLink}
              type="button"
              size="sm"
              variant="ghost"
              className="ml-1"
              onClick={() => {
                set((design) => ({
                  ...design,
                  footer: {
                    ...design.footer,
                    socials: [
                      ...design.footer.socials,
                      {
                        network:
                          networks.find(
                            (network) =>
                              !design.footer.socials.some(
                                (item) => item.network === network,
                              ),
                          ) ?? "website",
                        url: "",
                      },
                    ],
                  },
                }));
                // The new link's network, to fill it in.
                const at = draft.footer.socials.length + 1;
                setTimeout(() => byLabel(`Link ${at}: network`)?.focus());
              }}
            >
              <Plus />
              Add a link
            </Button>
          )}
      </PanelSection>

      {!readOnly && (
        <div
          data-styles-footer=""
          className="sticky bottom-0 grid gap-2 border-border border-t bg-panel px-2.5 py-2.5"
        >
          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              size="sm"
              disabled={
                !dirty || busy || problems.length > 0 || !parsed.success
              }
              onClick={() => {
                if (!parsed.success) {
                  toast.error(
                    parsed.error.issues[0]?.message ?? "Check the styles",
                  );
                  return;
                }
                save.mutate(parsed.data);
                refocus(() => status.current);
              }}
            >
              Save styles
            </Button>
            {dirty && (
              <Button
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={() => {
                  setDraft(() => state.design);
                  refocus(() => status.current);
                }}
              >
                Discard
              </Button>
            )}
            <div className="flex-1" />
            {(state.saved || !same(draft, state.fromSite)) && (
              <Button
                size="sm"
                variant="ghost"
                disabled={busy}
                aria-label="Use the site's styles"
                onClick={() =>
                  state.saved
                    ? setResetting(true)
                    : setDraft(() => state.fromSite)
                }
              >
                <RotateCcw />
                Use site's styles
              </Button>
            )}
          </div>
          <p
            ref={status}
            tabIndex={-1}
            className="text-(--fr-text-muted) text-[11px] leading-[1.5] outline-none"
          >
            {problems.length
              ? "Fix the colours above to save."
              : !parsed.success
                ? `Fix ${fixWhere(parsed.error.issues[0]?.path ?? [])} above to save.`
                : dirty
                  ? "Saving changes every email, not only this one."
                  : state.saved
                    ? "Saved."
                    : "Following your site's styles."}
          </p>
        </div>
      )}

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
    </fieldset>
  );
}
