/*
 * Admin → Site settings (PRD 33), one page per part: General (the site's
 * name and summary, how its links look when shared, what search engines are
 * told, and its time zone for overlay rules (PRD 88, part B)), the languages it's served in (PRD 54), custom code and redirects
 * (PRD 80), the cookie banner (PRD 80, part D), countries, headers and files,
 * the old addresses of renamed pages beside the redirects, and the site's
 * status: live, coming soon or maintenance (PRD 92).
 */
import {
  type SiteSettings,
  type SiteSettingsInput,
  siteSettingsInputSchema,
  siteSettingsSchema,
  timeZoneOptions,
} from "@repo/contracts";
import {
  Button,
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
  Field,
  Input,
  Popover,
  PopoverContent,
  PopoverTrigger,
  SettingsCard,
  SettingsPage,
  Textarea,
  toast,
} from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { Check, ChevronDown, Images } from "lucide-react";
import { type ReactNode, useEffect, useId, useMemo, useState } from "react";
import { Loading, QueryError } from "../../components/query-state";
import { post } from "../../lib/api";
import { formatDate } from "../billing/copy";
import { CommunityAddressCard } from "../community/admin/address";
import { MediaPicker } from "../media/picker";
import { siteSettingsPages } from "./nav";
import { siteSettingsOptions } from "./queries";
import { CodeCard } from "./site-code";
import { CookieBannerCard } from "./site-consent";
import { CountryCard } from "./site-country";
import { FilesCard } from "./site-files";
import { HeadersCard } from "./site-headers";
import { LanguagesCard } from "./site-languages";
import { MembersHomeCard } from "./site-members";
import { RedirectsCard, RenamedPagesCard } from "./site-redirects";
import { SiteStatusCards } from "./site-status";

const fields = [
  "name",
  "summary",
  "shareImage",
  "favicon",
  "appIcon",
  "robots",
  "googleVerification",
  "timeZone",
] as const;
type Draft = Required<SiteSettingsInput>;
const pick = (settings: SiteSettings): Draft =>
  Object.fromEntries(fields.map((key) => [key, settings[key]])) as never;

/** An image's address, typed or chosen from the media library. */
function ImageField({
  label,
  hint,
  value,
  error,
  onChange,
  preview,
  find,
}: {
  label: string;
  hint: string;
  find?: string;
  value: string;
  error: string | null;
  onChange: (value: string) => void;
  /** A small square of the chosen image, beside the field. */
  preview?: boolean;
}) {
  const id = useId();
  const [picking, setPicking] = useState(false);
  const [broken, setBroken] = useState<string | null>(null);
  const shown = !error && value.trim();
  return (
    <Field
      find={find}
      label={label}
      htmlFor={id}
      optional
      hint={hint}
      error={error}
      labelAction={
        <Button size="sm" variant="ghost" onClick={() => setPicking(true)}>
          <Images />
          Choose from library
        </Button>
      }
    >
      <span className="flex items-center gap-2.5">
        {preview && (
          <span className="grid size-9 shrink-0 place-items-center overflow-hidden rounded-md border border-(--fr-card-border) bg-muted">
            {shown && broken !== shown && (
              <img
                src={shown}
                alt=""
                onError={() => setBroken(shown)}
                className="size-full object-contain"
              />
            )}
          </span>
        )}
        <Input
          id={id}
          value={value}
          placeholder="https://… or /icon.png"
          onChange={(event) => onChange(event.target.value)}
        />
      </span>
      <MediaPicker
        open={picking}
        onOpenChange={setPicking}
        onPick={(asset) => onChange(asset.url)}
      />
    </Field>
  );
}

/** A link preview as chat apps draw one, updated as you type. */
function SharePreview({
  name,
  title,
  description,
  image,
}: {
  name: string;
  title: string;
  description: string;
  image: string;
}) {
  // The server's card (seo/og.ts) at a 24.5px em: ink on the footer's
  // white-to-yellow-to-blue wash, Tanker over Geist, a yellow pill.
  const size = title.length > 44 ? 2.9 : title.length > 24 ? 3.6 : 4.25;
  return (
    <figure className="m-0 grid max-w-110 gap-2 border-(--fr-card-border) border-l-[3px] pl-3">
      <figcaption className="grid gap-0.5">
        <span className="font-[550] text-foreground">{name}</span>
        <span className="font-[550] text-(--fr-link,var(--color-primary))">
          {title}
        </span>
        <span className="line-clamp-2 text-muted-foreground leading-[1.5]">
          {description}
        </span>
      </figcaption>
      {image ? (
        <img
          src={image}
          alt=""
          className="aspect-[1200/630] w-full rounded-lg border border-(--fr-card-border) object-cover"
        />
      ) : (
        <div
          aria-hidden
          className="flex aspect-[1200/630] w-full flex-col justify-between rounded-lg border border-(--fr-card-border) bg-[linear-gradient(180deg,#ffffff_42%,#fffdf0_64%,#fff0a8_81%,#8db8ff_100%)] px-[4.67%] py-[4%] font-[Geist_Variable,Geist,system-ui,sans-serif] text-[#141b33] text-[clamp(6px,1.6vw,9px)]"
        >
          <span className="flex items-center gap-[0.57em]">
            <span className="grid size-[1.47em] place-items-center rounded-full bg-[#141b33]">
              <span className="size-[0.53em] rounded-[0.12em] bg-white" />
            </span>
            <span className="font-medium text-[1.22em] leading-none tracking-[-0.02em]">
              {name}
            </span>
          </span>
          <span className="grid gap-[1em]">
            <span
              style={{ fontSize: `${size}em` }}
              className="font-[Tanker,Arial_Black,sans-serif] leading-none"
            >
              {title}
            </span>
            <span className="line-clamp-2 text-[#141b33b8] text-[1.14em] leading-[1.4]">
              {description}
            </span>
          </span>
          <span className="flex items-center justify-between text-[0.98em]">
            {window.location.host}
            <span className="rounded-full bg-[#ffe270] px-[1.14em] py-[0.57em] font-medium text-[0.9em] leading-none">
              Read more
            </span>
          </span>
        </div>
      )}
    </figure>
  );
}

/** The time now in a zone, as "14:05", to tell zones apart. */
function zoneClock(zone: string) {
  try {
    return new Intl.DateTimeFormat("en-GB", {
      timeZone: zone,
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date());
  } catch {
    return "";
  }
}

/** A search over the time zones the browser knows, UTC first. */
function TimeZonePicker({
  id,
  value,
  onChange,
}: {
  id: string;
  value: string;
  onChange: (zone: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const zones = useMemo(timeZoneOptions, []);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          id={id}
          type="button"
          role="combobox"
          aria-expanded={open}
          aria-haspopup="listbox"
          className="flex h-9 w-full max-w-80 items-center justify-between gap-2 rounded-md bg-input px-3 text-left text-(--fr-input-text) outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="truncate">{value.replaceAll("_", " ")}</span>
          <span className="flex items-center gap-2 text-muted-foreground">
            <span className="tabular-nums">{zoneClock(value)}</span>
            <ChevronDown className="size-3" />
          </span>
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 overflow-hidden p-0">
        <Command>
          <CommandInput
            placeholder="Search cities or zones"
            aria-label="Search time zones"
          />
          <CommandList className="max-h-[min(320px,50vh)]">
            <CommandEmpty>No time zone matches.</CommandEmpty>
            {zones.map((zone) => (
              <CommandItem
                key={zone}
                value={zone.replaceAll("_", " ")}
                onSelect={() => {
                  onChange(zone);
                  setOpen(false);
                }}
              >
                <span className="min-w-0 flex-1 truncate">
                  {zone.replaceAll("_", " ")}
                </span>
                {zone === value && <Check aria-hidden />}
              </CommandItem>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

function SettingsForm({ saved }: { saved: SiteSettings }) {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState(() => pick(saved));
  const ids = { name: useId(), summary: useId(), zone: useId() };
  const searchIds = { token: useId(), robots: useId() };
  const set = (key: keyof SiteSettingsInput) => (value: string) =>
    setDraft((current) => ({ ...current, [key]: value }));
  const parsed = siteSettingsInputSchema.safeParse(draft);
  const issue = (key: keyof SiteSettingsInput) =>
    parsed.success
      ? null
      : (parsed.error.issues.find((item) => item.path[0] === key)?.message ??
        null);
  const changed = fields.some((key) => draft[key] !== saved[key]);
  const save = useMutation({
    mutationFn: (input: SiteSettingsInput) =>
      post("/api/admin/site/settings", siteSettingsSchema, input, "PUT"),
    onSuccess: (next) => {
      queryClient.setQueryData(siteSettingsOptions.queryKey, next);
      setDraft(pick(next));
      toast.success("Site settings saved. Public pages show them now.");
    },
    onError: (error) => toast.error(error.message),
  });
  const name = draft.name.trim() || saved.defaults.name;
  return (
    <form
      className="grid gap-7.5"
      onSubmit={(event) => {
        event.preventDefault();
        if (parsed.success && changed) save.mutate(parsed.data);
      }}
    >
      <SettingsCard
        title="Your site"
        description="Used by search results, assistants that read your llms.txt, and link previews."
      >
        <Field
          find="site.name"
          label="Site name"
          htmlFor={ids.name}
          hint="Empty uses your home page's title."
          error={issue("name")}
        >
          <Input
            id={ids.name}
            value={draft.name}
            placeholder={saved.defaults.name}
            maxLength={80}
            onChange={(event) => set("name")(event.target.value)}
          />
        </Field>
        <Field
          find="site.summary"
          label="Summary"
          htmlFor={ids.summary}
          hint="One line on what the site is. Empty uses your home page's description."
          error={issue("summary")}
        >
          <Textarea
            id={ids.summary}
            value={draft.summary}
            placeholder={saved.defaults.summary}
            maxLength={300}
            rows={2}
            onChange={(event) => set("summary")(event.target.value)}
          />
        </Field>
      </SettingsCard>

      <SettingsCard
        title="Time zone"
        description="Overlays that show only on some dates, days or hours, and the coming soon and maintenance pages' times, follow the site's clock, wherever the visitor is."
      >
        <Field
          find="site.timeZone"
          label="The site's time zone"
          htmlFor={ids.zone}
          error={issue("timeZone")}
        >
          <TimeZonePicker
            id={ids.zone}
            value={draft.timeZone}
            onChange={set("timeZone")}
          />
        </Field>
      </SettingsCard>

      <SettingsCard
        title="Link previews"
        description="What people see when a link to your site is pasted into Slack, LinkedIn, X or iMessage."
        className="gap-5"
      >
        <SharePreview
          name={name}
          title={saved.defaults.name}
          description={draft.summary.trim() || saved.defaults.summary}
          image={issue("shareImage") ? "" : draft.shareImage.trim()}
        />
        <ImageField
          find="site.shareImage"
          label="Share image"
          hint="Empty draws a card for each page from its title and description, as above. Set one to use the same image everywhere; 1200×630 works best. A page can set its own in the editor."
          value={draft.shareImage}
          error={issue("shareImage")}
          onChange={set("shareImage")}
        />
      </SettingsCard>

      <SettingsCard
        title="Icons"
        description="The icon in the browser tab and bookmarks, and the one phones show when someone adds your site to their home screen. On your site and in the app."
        className="gap-5"
      >
        <ImageField
          find="site.favicon"
          label="Favicon"
          hint="A square PNG or SVG, 48×48 or larger."
          value={draft.favicon}
          error={issue("favicon")}
          onChange={set("favicon")}
          preview
        />
        <ImageField
          find="site.appIcon"
          label="App icon"
          hint="A square PNG from the media library, 512×512, without transparency: phones round its corners, and the installed app uses it."
          value={draft.appIcon}
          error={issue("appIcon")}
          onChange={set("appIcon")}
          preview
        />
      </SettingsCard>

      <SettingsCard
        title="Search engines"
        description={
          <>
            Your{" "}
            <a href="/robots.txt" target="_blank" rel="noreferrer">
              robots.txt
            </a>{" "}
            already welcomes search and AI crawlers, keeps them out of the app
            and points at your{" "}
            <a href="/sitemap.xml" target="_blank" rel="noreferrer">
              sitemap
            </a>
            .
          </>
        }
      >
        <Field
          find="site.googleVerification"
          label="Google Search Console"
          htmlFor={searchIds.token}
          optional
          hint="Choose the HTML tag method in Search Console and paste the tag or its token."
          error={issue("googleVerification")}
        >
          <Input
            id={searchIds.token}
            value={draft.googleVerification}
            placeholder='<meta name="google-site-verification" content="…">'
            spellCheck={false}
            onChange={(event) => set("googleVerification")(event.target.value)}
          />
        </Field>
        <Field
          find="site.robots"
          label="Extra robots.txt lines"
          htmlFor={searchIds.robots}
          optional
          hint="Added after the standard rules, for example to keep one crawler out."
          error={issue("robots")}
        >
          <Textarea
            id={searchIds.robots}
            value={draft.robots}
            placeholder={"User-agent: ExampleBot\nDisallow: /"}
            rows={3}
            spellCheck={false}
            className="font-mono"
            onChange={(event) => set("robots")(event.target.value)}
          />
        </Field>
      </SettingsCard>

      <div className="sticky bottom-4 z-10 flex items-center justify-between gap-3 rounded-xl border border-(--fr-card-border) bg-card px-3.25 py-2.5 shadow-card">
        <span className="text-muted-foreground">
          {changed
            ? "You have unsaved changes."
            : saved.updatedAt
              ? `Saved ${formatDate(saved.updatedAt)}.`
              : "Using the defaults."}
        </span>
        <span className="flex gap-2">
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
            loading={save.isPending}
            disabled={!changed || !parsed.success}
          >
            Save
          </Button>
        </span>
      </div>
    </form>
  );
}
function General() {
  const settings = useQuery(siteSettingsOptions);
  if (settings.isPending) return <Loading />;
  if (settings.isError)
    return (
      <QueryError error={settings.error} retry={() => settings.refetch()} />
    );
  return (
    <SettingsForm
      key={settings.data.updatedAt ?? "defaults"}
      saved={settings.data}
    />
  );
}

const parts: Record<(typeof siteSettingsPages)[number]["to"], ReactNode> = {
  "/admin/site": <General />,
  "/admin/site/code": <CodeCard />,
  "/admin/site/cookies": <CookieBannerCard />,
  "/admin/site/languages": <LanguagesCard />,
  "/admin/site/countries": <CountryCard />,
  "/admin/site/redirects": (
    <>
      <RedirectsCard />
      <RenamedPagesCard />
    </>
  ),
  "/admin/site/headers": <HeadersCard />,
  "/admin/site/files": <FilesCard />,
  "/admin/site/status": <SiteStatusCards />,
  "/admin/site/members": <MembersHomeCard />,
  "/admin/site/community": <CommunityAddressCard />,
};

export default function AdminSiteSettingsPage() {
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const hash = useRouterState({ select: (s) => s.location.hash });
  const page =
    siteSettingsPages.find((each) => each.to === pathname) ??
    siteSettingsPages[0];
  // Links from when site settings was one long page (/admin/site#redirects)
  // land on that part's own page.
  const moved = page.hash
    ? undefined
    : siteSettingsPages.find((each) => each.hash && each.hash === hash);
  useEffect(() => {
    if (moved) void navigate({ to: moved.to, replace: true });
  }, [moved, navigate]);
  return (
    <div key={page.to} className="flex-1 overflow-y-auto">
      <SettingsPage
        title="Site settings"
        description={
          page.hash
            ? undefined
            : "How your public site introduces itself to search engines, AI assistants and the people your links are shared with."
        }
      >
        {moved ? <Loading /> : parts[page.to]}
      </SettingsPage>
    </div>
  );
}
