/*
 * Admin → Site settings → Site status (PRD 92): the switch between live,
 * coming soon and maintenance, with a launch time that takes the site live
 * by itself and a back-by time visitors are told. Switching a live site off
 * asks first. Below it, who still sees the real site (admins, and anyone
 * with a whole-site preview link) and the pages that stay open.
 */
import {
  type ClosedMode,
  isReadOnly,
  previewExpiryCopy,
  type SiteMode,
  type SitePreviewLinkCreated,
  type SiteStatus,
  type SiteStatusInput,
  siteModeCopy,
  siteModePhrase,
  sitePreviewLinkCreatedSchema,
  siteStatusInputSchema,
  siteStatusLimits,
  siteStatusSchema,
  siteTimeLabel,
  zonedPickerMoment,
  zonedPickerValue,
} from "@repo/contracts";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  Badge,
  Button,
  CopyField,
  Field,
  Input,
  RadioCards,
  SettingsCard,
  Skeleton,
  toast,
} from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  Construction,
  ExternalLink,
  Eye,
  Globe,
  Hourglass,
  Link2,
  PencilLine,
  TriangleAlert,
  X,
} from "lucide-react";
import { useId, useState } from "react";
import { Loading, QueryError } from "../../components/query-state";
import { post, remove } from "../../lib/api";
import { siteOrigin } from "../../lib/ssr";
import { relativeTime } from "../account/shared";
import { sessionOptions } from "../auth/queries";
import {
  publicSiteStatusOptions,
  sitePreviewLinksOptions,
  sitePreviewLinksPath,
  siteStatusOptions,
  visitorPath,
} from "../site-status/queries";

const icons: Record<SiteMode, React.ReactNode> = {
  live: <Globe />,
  "coming-soon": <Hourglass />,
  maintenance: <Construction />,
};

/** The soonest and latest a time can be picked, on the site's clock. */
const soonest = (zone: string) =>
  zonedPickerValue(new Date(Date.now() + 60_000), zone);
const latest = (zone: string) =>
  zonedPickerValue(
    new Date(Date.now() + siteStatusLimits.aheadDays * 86_400_000),
    zone,
  );

/** "That's 15:00 on Monday, 30 November where you are", off the site's clock. */
function yourTime(iso: string, zone: string) {
  const yours = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const sameClock = (other: string) =>
    zonedPickerValue(iso, other) === zonedPickerValue(iso, zone);
  if (!yours || yours === zone || sameClock(yours)) return null;
  const label = new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(new Date(iso));
  return `That's ${label.replace(/^(\w+ \d+ \w+),? /, "$1, ")} where you are.`;
}

/**
 * A launch or back-by time, picked on the site's clock (Site settings →
 * General → Time zone) and kept as ISO.
 */
function TimeField({
  label,
  hint,
  value,
  zone,
  error,
  disabled,
  onChange,
}: {
  label: string;
  hint: string;
  value: string | null;
  zone: string;
  error: string | null;
  disabled: boolean;
  onChange: (value: string | null) => void;
}) {
  const id = useId();
  const local = value ? yourTime(value, zone) : null;
  return (
    <Field
      label={label}
      htmlFor={id}
      optional
      hint={
        <>
          {hint}
          {local && <span className="block">{local}</span>}
        </>
      }
      error={error}
    >
      <span className="flex flex-wrap items-center gap-1.5">
        <Input
          id={id}
          type="datetime-local"
          value={value ? zonedPickerValue(value, zone) : ""}
          min={soonest(zone)}
          max={latest(zone)}
          disabled={disabled}
          className="max-w-60 tabular-nums"
          onChange={(event) =>
            onChange(
              event.target.value
                ? zonedPickerMoment(event.target.value, zone)
                : null,
            )
          }
        />
        <Link
          to="/admin/site"
          className="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
          title="The site's time zone: change it in Site settings → General"
        >
          {zone}
        </Link>
        {value && !disabled && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-label={`Clear the ${label.toLowerCase()}`}
            onClick={() => onChange(null)}
          >
            <X />
          </Button>
        )}
      </span>
    </Field>
  );
}

/** Where the site is now, and who put it there. */
function Current({ saved }: { saved: SiteStatus }) {
  const live = saved.mode === "live";
  return (
    <div
      role="status"
      data-mode={saved.mode}
      className="flex flex-wrap items-center gap-x-2.5 gap-y-1 rounded-lg border border-(--fr-card-border) bg-panel px-3 py-2.5"
    >
      <span
        aria-hidden
        className={
          live
            ? "size-2 shrink-0 rounded-full bg-(--fr-success)"
            : "size-2 shrink-0 animate-pulse rounded-full bg-(--fr-warning)"
        }
      />
      <span className="font-[550] text-foreground">
        {live
          ? "Your site is live"
          : `Your site is in ${siteModePhrase(saved.mode)}`}
      </span>
      {saved.mode === "coming-soon" && saved.launchAt && (
        <span className="text-muted-foreground">
          It goes live at {siteTimeLabel(saved.launchAt, saved.timeZone)}.
        </span>
      )}
      {saved.mode === "maintenance" && saved.backBy && (
        <span className="text-muted-foreground">
          Visitors are told it's back by{" "}
          {siteTimeLabel(saved.backBy, saved.timeZone)}.
        </span>
      )}
      {saved.changedAt && (
        <span className="ml-auto text-muted-foreground">
          {saved.changedBy ? `${saved.changedBy}, ` : ""}
          {relativeTime(saved.changedAt)}
        </span>
      )}
    </div>
  );
}

/** The system page for a mode: edit it, or see it as visitors do. */
function ModePage({ mode, saved }: { mode: ClosedMode; saved: SiteStatus }) {
  const pageId =
    mode === "coming-soon" ? saved.pages.comingSoon : saved.pages.maintenance;
  const name = siteModeCopy[mode].name.toLowerCase();
  return (
    <div className="flex flex-wrap items-center gap-2">
      {pageId ? (
        <Button asChild variant="secondary" size="sm">
          <Link to="/admin/pages/$pageId/edit" params={{ pageId }}>
            <PencilLine />
            Edit the {name} page
          </Link>
        </Button>
      ) : (
        <span className="text-muted-foreground">
          The {name} page is missing; visitors see the template's. Install
          missing pages from Admin → Pages to edit it.
        </span>
      )}
      {saved.mode === mode && (
        <Button asChild variant="ghost" size="sm">
          <a href={visitorPath()} target="_blank" rel="noreferrer">
            <Eye />
            See it as a visitor
          </a>
        </Button>
      )}
    </div>
  );
}

function StatusForm({
  saved,
  readOnly,
}: {
  saved: SiteStatus;
  readOnly: boolean;
}) {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<SiteStatusInput>({
    mode: saved.mode,
    launchAt: saved.launchAt,
    backBy: saved.backBy,
  });
  const [confirming, setConfirming] = useState(false);
  // Only the chosen mode's time is sent.
  const input: SiteStatusInput = {
    mode: draft.mode,
    launchAt: draft.mode === "coming-soon" ? (draft.launchAt ?? null) : null,
    backBy: draft.mode === "maintenance" ? (draft.backBy ?? null) : null,
  };
  const parsed = siteStatusInputSchema.safeParse(input);
  const issue = (key: "launchAt" | "backBy") =>
    parsed.success
      ? null
      : (parsed.error.issues.find((each) => each.path[0] === key)?.message ??
        null);
  const changed =
    input.mode !== saved.mode ||
    (input.launchAt ?? null) !==
      (saved.mode === "coming-soon" ? saved.launchAt : null) ||
    (input.backBy ?? null) !==
      (saved.mode === "maintenance" ? saved.backBy : null);
  const save = useMutation({
    mutationFn: (body: SiteStatusInput) =>
      post("/api/admin/site/status", siteStatusSchema, body, "PUT"),
    onSuccess: (next) => {
      queryClient.setQueryData(siteStatusOptions.queryKey, next);
      void queryClient.invalidateQueries({
        queryKey: publicSiteStatusOptions.queryKey,
      });
      // The pages admins see stay the same; visitors' change at once.
      void queryClient.invalidateQueries({ queryKey: ["site-page"] });
      setDraft({
        mode: next.mode,
        launchAt: next.launchAt,
        backBy: next.backBy,
      });
      toast.success(
        next.mode === "live"
          ? "Your site is live. Everyone sees it."
          : `Your site is in ${siteModePhrase(next.mode)}. Visitors see the ${siteModeCopy[next.mode].name.toLowerCase()} page.`,
      );
    },
    onError: (error) => toast.error(error.message),
  });
  const submit = () => {
    if (!parsed.success || !changed || readOnly) return;
    // Taking a live site off asks first.
    if (saved.mode === "live" && input.mode !== "live") setConfirming(true);
    else save.mutate(parsed.data);
  };
  const closing = input.mode === "live" ? null : input.mode;
  return (
    <form
      className="grid gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <Current saved={saved} />
      <RadioCards
        aria-label="Site status"
        columns={3}
        value={draft.mode}
        disabled={readOnly}
        onValueChange={(value) =>
          setDraft((current) => ({ ...current, mode: value as SiteMode }))
        }
        options={(["live", "coming-soon", "maintenance"] as const).map(
          (mode) => ({
            value: mode,
            label: siteModeCopy[mode].name,
            description: siteModeCopy[mode].text,
            icon: icons[mode],
            badge:
              saved.mode === mode ? <Badge variant="tint">Now</Badge> : null,
          }),
        )}
      />
      {draft.mode === "coming-soon" && (
        <div className="grid gap-3 rounded-lg border border-(--fr-card-border) border-dashed p-3">
          <TimeField
            label="Launch time"
            hint="The site goes live by itself at this time, and the coming soon page counts down to it. Leave it empty to launch by hand."
            value={draft.launchAt ?? null}
            zone={saved.timeZone}
            error={issue("launchAt")}
            disabled={readOnly}
            onChange={(launchAt) =>
              setDraft((current) => ({ ...current, launchAt }))
            }
          />
          <ModePage mode="coming-soon" saved={saved} />
        </div>
      )}
      {draft.mode === "maintenance" && (
        <div className="grid gap-3 rounded-lg border border-(--fr-card-border) border-dashed p-3">
          <TimeField
            label="Back by"
            hint="Visitors are told when to come back, and search engines when to try again. Without a time, they're asked to try again in an hour. The site doesn't go live by itself."
            value={draft.backBy ?? null}
            zone={saved.timeZone}
            error={issue("backBy")}
            disabled={readOnly}
            onChange={(backBy) =>
              setDraft((current) => ({ ...current, backBy }))
            }
          />
          <ModePage mode="maintenance" saved={saved} />
        </div>
      )}
      {!readOnly && (
        <div className="flex flex-wrap items-center gap-2.5">
          <Button
            type="submit"
            loading={save.isPending}
            disabled={!changed || !parsed.success}
          >
            {input.mode === saved.mode
              ? "Save"
              : input.mode === "live"
                ? "Go live"
                : `Switch to ${siteModeCopy[input.mode].name.toLowerCase()}`}
          </Button>
          {changed && (
            <Button
              type="button"
              variant="ghost"
              onClick={() =>
                setDraft({
                  mode: saved.mode,
                  launchAt: saved.launchAt,
                  backBy: saved.backBy,
                })
              }
            >
              Cancel
            </Button>
          )}
        </div>
      )}
      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogTitle>
            {closing === "maintenance"
              ? "Put your site in maintenance mode?"
              : "Put your site in coming soon mode?"}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {closing === "maintenance"
              ? "Visitors will see the maintenance page instead of your site, and search engines are asked to come back later."
              : "Visitors will see the coming soon page instead of your site, and search engines can list only your home page."}{" "}
            Your app, sign-in, legal pages and pages you keep open carry on as
            they are, and you and other admins still see the real site.
          </AlertDialogDescription>
          <div className="flex justify-end gap-2.5">
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (parsed.success) save.mutate(parsed.data);
              }}
            >
              {closing === "maintenance"
                ? "Switch to maintenance"
                : "Switch to coming soon"}
            </AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </form>
  );
}

/** Whole-site preview links: the real site for someone without an account. */
function PreviewLinks({ readOnly }: { readOnly: boolean }) {
  const queryClient = useQueryClient();
  const id = useId();
  const query = useQuery(sitePreviewLinksOptions);
  const [made, setMade] = useState<SitePreviewLinkCreated | null>(null);
  const [copied, setCopied] = useState(false);
  const refresh = () =>
    void queryClient.invalidateQueries({
      queryKey: sitePreviewLinksOptions.queryKey,
    });
  const create = useMutation({
    mutationFn: () => post(sitePreviewLinksPath, sitePreviewLinkCreatedSchema),
    onSuccess: async (result) => {
      setMade(result);
      setCopied(false);
      refresh();
      try {
        await navigator.clipboard.writeText(`${siteOrigin()}${result.path}`);
        setCopied(true);
        toast.success("Link copied");
      } catch {
        /* The copy button is there. */
      }
    },
    onError: (error) => toast.error(error.message),
  });
  const revoke = useMutation({
    mutationFn: (linkId: string) =>
      remove(`${sitePreviewLinksPath}/${encodeURIComponent(linkId)}`),
    onSuccess: (_, linkId) => {
      if (linkId === made?.id) setMade(null);
      queryClient.setQueryData(
        sitePreviewLinksOptions.queryKey,
        (current) =>
          current && {
            links: current.links.filter((link) => link.id !== linkId),
          },
      );
      refresh();
      toast.success("Link revoked. It no longer opens the site.");
    },
    onError: (error) => toast.error(error.message),
  });
  const links = query.data?.links ?? [];
  const full = links.length >= siteStatusLimits.previewLinks;
  return (
    <div className="grid gap-2.5">
      <p className="text-muted-foreground leading-[1.6]">
        Signed-in admins always see the real site. To show it to someone without
        an account, send them a preview link. It lasts{" "}
        {siteStatusLimits.previewDays} days, works in one browser at a time and
        can be revoked.
      </p>
      {!readOnly && (
        <div className="flex flex-wrap items-center gap-2.5">
          <Button
            variant="secondary"
            loading={create.isPending}
            disabled={full || query.isPending}
            onClick={() => create.mutate()}
          >
            <Link2 />
            Create preview link
          </Button>
          {full && (
            <span className="text-muted-foreground">
              {siteStatusLimits.previewLinks} links are live, the most at once.
              Revoke one to make another.
            </span>
          )}
        </div>
      )}
      {made && (
        <div
          className="grid gap-2 rounded-lg border border-(--fr-card-border) bg-panel p-2.5"
          aria-live="polite"
        >
          <CopyField
            value={`${siteOrigin()}${made.path}`}
            aria-label="Whole-site preview link"
          />
          <p className="text-muted-foreground leading-[1.5]">
            {copied ? "Copied. " : ""}It's shown only now, so copy it before you
            leave this page.
          </p>
        </div>
      )}
      <section aria-labelledby={`${id}-live`} className="grid gap-1">
        <h3
          id={`${id}-live`}
          className="m-0 font-[550] text-[12px] text-foreground"
        >
          Live links
        </h3>
        {query.isPending ? (
          <Skeleton className="h-10" />
        ) : query.isError ? (
          <QueryError error={query.error} retry={() => query.refetch()} />
        ) : links.length === 0 ? (
          <p className="text-muted-foreground leading-[1.6]">No live links.</p>
        ) : (
          <ul
            aria-label="Live whole-site preview links"
            className="m-0 -mx-1.5 grid list-none p-0"
          >
            {links.map((link) => (
              <li
                key={link.id}
                className="flex min-h-10 items-center gap-2.5 rounded-md py-1 pr-1 pl-1.5"
              >
                <Link2
                  aria-hidden
                  className="size-3 shrink-0 text-muted-foreground"
                />
                <span className="grid min-w-0 flex-1 gap-0.5">
                  <span className="flex items-center gap-1.5">
                    <span className="truncate font-[550] text-foreground">
                      {previewExpiryCopy(link.expiresAt)}
                    </span>
                    {link.id === made?.id && <Badge variant="tint">New</Badge>}
                  </span>
                  <span className="truncate text-muted-foreground">
                    {link.createdBy ?? "A former admin"},{" "}
                    {relativeTime(link.createdAt)}
                  </span>
                </span>
                {!readOnly && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-destructive hover:text-destructive"
                    loading={revoke.isPending && revoke.variables === link.id}
                    aria-label={`Revoke the link that ${previewExpiryCopy(link.expiresAt).toLowerCase()}`}
                    onClick={() => revoke.mutate(link.id)}
                  >
                    Revoke
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

/** What visitors can still open while the site isn't live. */
/**
 * Without server rendering the web service sends every page as the app
 * shell, 200 and indexable: visitors still see the system page once it
 * loads, but search engines never get the 503 or the noindex.
 */
function NotRendering() {
  return (
    <div
      role="note"
      data-site-status-rendering="off"
      className="flex gap-2.5 rounded-lg border border-(--fr-warning)/35 bg-(--fr-warning)/10 px-3 py-2.5"
    >
      <TriangleAlert
        aria-hidden
        className="mt-0.75 size-3.5 shrink-0 text-(--fr-warning)"
      />
      <p className="m-0 text-foreground leading-[1.6]">
        <span className="font-[550]">Search engines won't see the switch.</span>{" "}
        This server doesn't render pages, so visitors see the coming soon or
        maintenance page, but search engines get an ordinary page, without the
        503 or noindex that ask them to wait. Set{" "}
        <code className="font-mono">WEB_TEMPLATE_URL</code> on the server to
        render pages there.
      </p>
    </div>
  );
}

function OpenPages({ saved }: { saved: SiteStatus }) {
  return (
    <div className="grid gap-2">
      <p className="text-muted-foreground leading-[1.6]">
        Your app, sign-in, account pages and the API are never switched off.
        Neither are legal pages, or pages you keep open from their settings in
        the editor.
      </p>
      {saved.open.length === 0 ? (
        <p className="text-muted-foreground leading-[1.6]">
          No published legal pages or pages kept open.
        </p>
      ) : (
        <ul
          aria-label="Pages that stay open"
          className="m-0 grid list-none p-0"
        >
          {saved.open.map((page) => (
            <li
              key={page.id}
              className="flex min-h-9 items-center gap-2 border-(--fr-card-border) border-b py-1 last:border-b-0"
            >
              <span className="truncate font-[550] text-foreground">
                {page.title}
              </span>
              <span className="truncate text-muted-foreground">
                /{page.slug}
              </span>
              {page.legal ? (
                <Badge variant="label">Legal</Badge>
              ) : (
                <Badge variant="label">Kept open</Badge>
              )}
              <span className="ml-auto flex shrink-0 gap-1">
                <Button asChild variant="ghost" size="sm">
                  <a href={`/${page.slug}`} target="_blank" rel="noreferrer">
                    <ExternalLink />
                    <span className="sr-only">Open {page.title}</span>
                  </a>
                </Button>
                <Button asChild variant="ghost" size="sm">
                  <Link
                    to="/admin/pages/$pageId/edit"
                    params={{ pageId: page.id }}
                  >
                    Edit
                  </Link>
                </Button>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function SiteStatusCards() {
  const status = useQuery(siteStatusOptions);
  const session = useQuery(sessionOptions);
  const readOnly = isReadOnly(session.data?.user.role);
  if (status.isPending) return <Loading />;
  if (status.isError)
    return <QueryError error={status.error} retry={() => status.refetch()} />;
  return (
    <>
      <SettingsCard
        find="status.mode"
        title="Site status"
        description="Show visitors a coming soon or maintenance page instead of your site. You design both pages in the editor."
      >
        {!status.data.rendering && <NotRendering />}
        <StatusForm
          key={`${status.data.mode}-${status.data.changedAt ?? ""}`}
          saved={status.data}
          readOnly={readOnly}
        />
      </SettingsCard>
      <SettingsCard find="status.preview" title="Who sees the real site">
        <PreviewLinks readOnly={readOnly} />
      </SettingsCard>
      <SettingsCard find="status.open" title="Pages that stay open">
        <OpenPages saved={status.data} />
      </SettingsCard>
    </>
  );
}
