/*
 * Admin → Site settings (PRD 33): the site's name and summary, how its links
 * look when shared, what search engines are told, the languages it's served
 * in (PRD 54), and the old addresses of renamed pages.
 */
import {
  type PageRedirect,
  type SiteSettings,
  type SiteSettingsInput,
  siteSettingsInputSchema,
  siteSettingsSchema,
} from "@repo/contracts";
import {
  Button,
  Field,
  Input,
  SettingsCard,
  SettingsPage,
  Textarea,
  toast,
} from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, ExternalLink, Images, Trash2 } from "lucide-react";
import { type CSSProperties, useId, useState } from "react";
import { Loading, QueryError } from "../../components/query-state";
import { post, remove } from "../../lib/api";
import { formatDate } from "../billing/copy";
import { MediaPicker } from "../media/picker";
import { redirectsOptions, siteKey, siteSettingsOptions } from "./queries";
import { CountryCard } from "./site-country";
import { LanguagesCard } from "./site-languages";

const fields = [
  "name",
  "summary",
  "shareImage",
  "robots",
  "googleVerification",
] as const;
const pick = (settings: SiteSettings): SiteSettingsInput =>
  Object.fromEntries(fields.map((key) => [key, settings[key]])) as never;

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
  // The server's card (seo/og.ts) at a 24.5px em: near-black, the orange
  // mark and button, Tanker capitals over Inter.
  const display: CSSProperties = {
    fontFamily: '"Tanker", "Arial", sans-serif',
    textTransform: "uppercase",
  };
  const size = title.length > 44 ? 2.9 : title.length > 24 ? 3.6 : 4.5;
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
          className="flex aspect-[1200/630] w-full flex-col justify-between rounded-lg bg-[#111111] px-[4.67%] py-[4%] text-[#fefefe] text-[clamp(6px,1.6vw,9px)]"
        >
          <span className="flex items-center gap-[0.65em]">
            <span className="grid size-[1.8em] place-items-center rounded-full bg-[#ff5600]">
              <span className="size-[0.6em] bg-[#1e1e1e]" />
            </span>
            <span style={display} className="text-[1.4em] leading-none">
              {name}
            </span>
          </span>
          <span className="grid gap-[1em]">
            <span
              style={{ ...display, fontSize: `${size}em` }}
              className="leading-[0.95]"
            >
              {title}
            </span>
            <span className="line-clamp-2 text-[#a3a3a3] text-[1.15em] leading-[1.4]">
              {description}
            </span>
          </span>
          <span className="flex items-center justify-between rounded-[0.33em] bg-[#1e1e1e] py-[0.65em] pr-[0.65em] pl-[1em] text-[#b7b7b7]">
            {window.location.host}
            <span
              style={display}
              className="rounded-[0.16em] bg-[#ff5600] px-[1.45em] py-[0.55em] text-[#fefefe] text-[0.9em] leading-none"
            >
              Read more
            </span>
          </span>
        </div>
      )}
    </figure>
  );
}

function SettingsForm({ saved }: { saved: SiteSettings }) {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState(() => pick(saved));
  const ids = { name: useId(), summary: useId(), image: useId() };
  const searchIds = { token: useId(), robots: useId() };
  const [picking, setPicking] = useState(false);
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
        <Field
          label="Share image"
          htmlFor={ids.image}
          optional
          hint="Empty draws a card for each page from its title and description, as above. Set one to use the same image everywhere; 1200×630 works best."
          error={issue("shareImage")}
          labelAction={
            <Button size="sm" variant="ghost" onClick={() => setPicking(true)}>
              <Images />
              Choose from library
            </Button>
          }
        >
          <Input
            id={ids.image}
            value={draft.shareImage}
            placeholder="https://… or /share.png"
            onChange={(event) => set("shareImage")(event.target.value)}
          />
        </Field>
        <MediaPicker
          open={picking}
          onOpenChange={setPicking}
          onPick={(asset) => set("shareImage")(asset.url)}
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
function Redirects() {
  const queryClient = useQueryClient();
  const list = useQuery(redirectsOptions);
  const drop = useMutation({
    mutationFn: (redirect: PageRedirect) =>
      remove(
        `/api/admin/site/redirects?from=${encodeURIComponent(redirect.from)}`,
      ),
    onSuccess: (_, redirect) => {
      void queryClient.invalidateQueries({ queryKey: siteKey });
      toast.success(`${redirect.from} no longer redirects`);
    },
    onError: (error) => toast.error(error.message),
  });
  return (
    <SettingsCard
      title="Redirects"
      description="When you change a published page's address, its old address sends visitors and search engines to the new one, so links keep working."
      className="gap-0 p-0"
    >
      {list.isPending ? (
        <div className="p-3.25">
          <Loading />
        </div>
      ) : list.isError ? (
        <div className="p-3.25">
          <QueryError error={list.error} retry={() => list.refetch()} />
        </div>
      ) : list.data.length === 0 ? (
        <p className="p-3.25 text-muted-foreground">
          No redirects yet. Rename a published page in the editor and its old
          address appears here.
        </p>
      ) : (
        <ul className="m-0 grid list-none p-0">
          {list.data.map((redirect) => (
            <li
              key={redirect.from}
              className="flex items-center gap-3 border-(--fr-card-border) border-b px-3.25 py-2.5 last:border-b-0"
            >
              <span className="grid min-w-0 flex-1 gap-0.5">
                <span className="flex min-w-0 items-center gap-2 font-mono text-[12px]">
                  <span className="truncate text-muted-foreground line-through decoration-(--fr-text-muted)">
                    {redirect.from}
                  </span>
                  <ArrowRight className="size-3 shrink-0 text-(--fr-text-muted)" />
                  <a
                    href={redirect.to}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex min-w-0 items-center gap-1 truncate"
                  >
                    {redirect.to}
                    <ExternalLink className="size-3 shrink-0" />
                  </a>
                </span>
                <span className="text-(--fr-text-muted)">
                  {redirect.title} · since {formatDate(redirect.createdAt)}
                </span>
              </span>
              <Button
                size="sm"
                variant="ghost"
                aria-label={`Stop redirecting ${redirect.from}`}
                loading={
                  drop.isPending && drop.variables?.from === redirect.from
                }
                onClick={() => drop.mutate(redirect)}
              >
                <Trash2 className="size-3.5" />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </SettingsCard>
  );
}

export default function AdminSiteSettingsPage() {
  const settings = useQuery(siteSettingsOptions);
  return (
    <div className="flex-1 overflow-y-auto">
      <SettingsPage
        title="Site settings"
        description="How your public site introduces itself to search engines, AI assistants and the people your links are shared with."
      >
        {settings.isPending ? (
          <Loading />
        ) : settings.isError ? (
          <QueryError error={settings.error} retry={() => settings.refetch()} />
        ) : (
          <SettingsForm
            key={settings.data.updatedAt ?? "defaults"}
            saved={settings.data}
          />
        )}
        <LanguagesCard />
        <CountryCard />
        <Redirects />
      </SettingsPage>
    </div>
  );
}
