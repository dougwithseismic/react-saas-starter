/*
 * Admin → Links → a link (PRD 148): its short address and key, where it
 * goes with its UTM tags and the address people land on, when it expires
 * and where it goes then, changes scheduled for later, every change of
 * where it went (each one restorable) and its QR code. Part B adds its
 * share card, a destination per device and a rotation between several.
 * The fields save at once (⌘S); swaps, restores, archiving and picking a
 * rotation's winner apply straight away. An affiliate's link (part C2) is
 * read-only here: its address, numbers, whose it is and its QR code.
 */
import {
  type LinkAffiliate,
  type LinkChange,
  type LinkDetail,
  type LinkPin,
  type LinkPreview,
  type LinkRotation,
  type LinkTargetPins,
  type LinkUtmKey,
  linkDestinationSchema,
  linkDetailSchema,
  linkDevices,
  linkFinalUrl,
  linkLimits,
  linkOrigin,
  linkPinProblemText,
  linkSubjectLabels,
  linkUtmKeys,
  linkUtmLabels,
  type QrDesign,
  sameHost,
  sharedDomainOwner,
  type UpdateShortLink,
  updateShortLinkSchema,
} from "@repo/contracts";
import {
  Alert,
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  Button,
  Field,
  Input,
  PrefixedInput,
  SettingsCard,
  Switch,
  toast,
} from "@repo/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useBlocker, useParams } from "@tanstack/react-router";
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  ChartLine,
  ExternalLink,
  History,
  Trash2,
} from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Loading, QueryError } from "../../components/query-state";
import { post, remove } from "../../lib/api";
import { ApiError } from "../../lib/auth-client";
import { queryClient } from "../../lib/query-client";
import { count } from "../experiments/queries";
import { fromLocalInput, toLocalInput } from "../experiments/schedule";
import { TagInput } from "../store/admin/shared";
import { DestinationPicker } from "./destination";
import { type DeviceDraft, DeviceTargets, deviceDraftOf } from "./devices";
import { PreviewCard } from "./preview-card";
import { QrDesigner, QrDownloads } from "./qr-designer";
import { linkOptions, qrFile, refreshLinks } from "./queries";
import { RotationCard } from "./rotation";
import {
  AffiliateBadge,
  CopyIcon,
  keyPrefix,
  LinkState,
  linkName,
  shortDomainOf,
  shortText,
  useReadOnly,
} from "./shared";
import { pinAfter, VariantSelect } from "./variant";

type Draft = {
  key: string;
  title: string;
  destination: string;
  utm: Record<LinkUtmKey, string>;
  tags: string[];
  /** A datetime-local value, or empty for no end date. */
  expiresAt: string;
  /** Typed digits, or empty for no limit. */
  maxClicks: string;
  /** Empty for the home page. */
  fallback: string;
  qr: QrDesign;
  preview: LinkPreview;
  targets: DeviceDraft;
  rotation: LinkRotation;
  /** The variant of its page's test the destination opens (PRD 149). */
  pin: LinkPin | null;
  targetPins: LinkTargetPins;
};

/** An ISO time as a datetime-local field shows it, in the browser's zone. */
const toLocal = (iso: string | null) => (iso ? toLocalInput(iso) : "");
const fromLocal = (local: string) => (local ? fromLocalInput(local) : null);

/**
 * Where an imported link was before (part C), and whether that address
 * still opens it: a shared domain stays with its tool; the buyer's own
 * domain does once it's the short domain here and the key came across.
 */
function movedFromText(
  address: string,
  link: { key: string; url: string },
): string {
  const was = linkOrigin(address);
  if (!was) return `Moved here from ${address}.`;
  const owner = sharedDomainOwner(was.domain);
  if (owner)
    return `Moved here from ${address}. That address stays with ${owner} and doesn't open this link: share this one instead.`;
  if (was.key.toLowerCase() !== link.key)
    return `Moved here from ${address}, with a new key: that address doesn't open this link.`;
  const short = shortDomainOf(link.url);
  return short && sameHost(short, was.domain)
    ? `Moved here from ${address}, which opens this link: it's on your short domain.`
    : `Moved here from ${address}. That address opens this link once ${was.domain} is your short domain (Admin → Links → Short domain).`;
}

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

function draftOf(detail: LinkDetail): Draft {
  const { link } = detail;
  return {
    key: link.key,
    title: link.title,
    destination: link.destination,
    utm: Object.fromEntries(
      linkUtmKeys.map((key) => [key, link.utm[key] ?? ""]),
    ) as Record<LinkUtmKey, string>,
    tags: link.tags,
    expiresAt: toLocal(link.expiresAt),
    maxClicks: link.maxClicks === null ? "" : String(link.maxClicks),
    fallback: link.fallback ?? "",
    qr: link.qr,
    preview: link.preview,
    targets: deviceDraftOf(link.targets),
    rotation: link.rotation,
    pin: link.pin,
    targetPins: link.targetPins,
  };
}

/** The fields that changed, as the API takes them. */
function changesOf(saved: Draft, draft: Draft): UpdateShortLink {
  const patch: UpdateShortLink = {};
  if (draft.key !== saved.key) patch.key = draft.key.trim();
  if (draft.title !== saved.title) patch.title = draft.title.trim();
  if (draft.destination !== saved.destination)
    patch.destination = draft.destination;
  if (linkUtmKeys.some((key) => draft.utm[key] !== saved.utm[key]))
    patch.utm = Object.fromEntries(
      linkUtmKeys.map((key) => [key, draft.utm[key].trim()]),
    );
  if (draft.tags.join("\n") !== saved.tags.join("\n")) patch.tags = draft.tags;
  if (draft.expiresAt !== saved.expiresAt)
    patch.expiresAt = fromLocal(draft.expiresAt);
  if (draft.maxClicks !== saved.maxClicks)
    patch.maxClicks = draft.maxClicks ? Number(draft.maxClicks) : null;
  if (draft.fallback !== saved.fallback)
    patch.fallback = draft.fallback || null;
  if (JSON.stringify(draft.qr) !== JSON.stringify(saved.qr))
    patch.qr = draft.qr;
  if (JSON.stringify(draft.preview) !== JSON.stringify(saved.preview))
    patch.preview = draft.preview;
  if (
    linkDevices.some(
      (device) => draft.targets[device] !== saved.targets[device],
    )
  )
    patch.targets = draft.targets;
  if (JSON.stringify(draft.rotation) !== JSON.stringify(saved.rotation))
    patch.rotation = draft.rotation;
  if (JSON.stringify(draft.pin) !== JSON.stringify(saved.pin))
    patch.pin = draft.pin;
  if (JSON.stringify(draft.targetPins) !== JSON.stringify(saved.targetPins))
    patch.targetPins = draft.targetPins;
  return patch;
}

/** The saved draft, with the fields changed since `sent` went kept as typed. */
function keepTyped(fresh: Draft, current: Draft, sent: Draft): Draft {
  const kept = { ...fresh } as Record<keyof Draft, unknown>;
  for (const key of Object.keys(fresh) as (keyof Draft)[])
    if (JSON.stringify(current[key]) !== JSON.stringify(sent[key]))
      kept[key] = current[key];
  return kept as Draft;
}

const changeText = (change: LinkChange) =>
  change.source === "created"
    ? "Made, going to"
    : change.source === "restore"
      ? "Restored to"
      : change.source === "schedule"
        ? "Scheduled change to"
        : change.source === "follow"
          ? "Followed its move to"
          : change.source === "winner"
            ? "Winner took everyone:"
            : "Changed to";

const fieldIds = [
  "key",
  "title",
  "destination",
  "destinationHint",
  "tags",
  "expiring",
  "expiresAt",
  "maxClicks",
  "fallback",
  "swapAt",
  "swapTo",
  "swapPin",
  "pin",
  "utm",
] as const;

/** `saved` is the cached detail: a save, swap or restore puts the new one there. */
function LinkForm({ saved }: { saved: LinkDetail }) {
  const readOnly = useReadOnly();
  const [base, setBase] = useState(() => draftOf(saved));
  const [draft, setDraft] = useState(base);
  const [attempted, setAttempted] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [swapAt, setSwapAt] = useState("");
  const [swapTo, setSwapTo] = useState("");
  const [swapPin, setSwapPin] = useState<LinkPin | null>(null);
  const [archiving, setArchiving] = useState(false);
  const id = useId();
  const ids = Object.fromEntries(
    fieldIds.map((name) => [name, `${id}-${name}`]),
  ) as Record<(typeof fieldIds)[number], string>;
  const { link } = saved;
  // The share card shows the short link's own domain; a destination on
  // this site is on the site's origin, which is where the editor is open.
  const origin = new URL(link.url).origin;
  const siteOrigin = window.location.origin;
  const keyLocked = link.total > 0;
  const linkUrl = (...parts: string[]) =>
    ["/api/admin/links", ...[link.id, ...parts].map(encodeURIComponent)].join(
      "/",
    );

  const patch = useMemo(() => changesOf(base, draft), [base, draft]);
  const dirty = Object.keys(patch).length > 0;
  const parsed = updateShortLinkSchema.safeParse(patch);
  const issue = (...path: string[]) =>
    attempted && !parsed.success
      ? (parsed.error.issues.find((each) =>
          path.every((part, at) => each.path[at] === part),
        )?.message ?? null)
      : null;
  const finalUrl = linkFinalUrl(
    {
      key: draft.key,
      destination: linkDestinationSchema.safeParse(draft.destination).success
        ? draft.destination
        : link.destination,
      utm: Object.fromEntries(
        linkUtmKeys
          .filter((key) => draft.utm[key].trim())
          .map((key) => [key, draft.utm[key].trim()]),
      ),
    },
    siteOrigin,
  );

  const apply = (next: LinkDetail, message?: string) => {
    queryClient.setQueryData(linkOptions(next.link.id).queryKey, next);
    void refreshLinks(next.link.id);
    if (message) toast.success(message);
  };
  const sentRef = useRef<Draft | null>(null);
  const save = useMutation({
    mutationFn: (body: UpdateShortLink) =>
      post(linkUrl(), linkDetailSchema, body, "PATCH"),
    onSuccess: (next) => {
      apply(next, "Saved");
      const fresh = draftOf(next);
      const sent = sentRef.current;
      setBase(fresh);
      // What was typed while it saved stays, still unsaved.
      setDraft((current) => (sent ? keepTyped(fresh, current, sent) : fresh));
      setAttempted(false);
      setServerError(null);
    },
    onError: (error) =>
      error instanceof ApiError &&
      (error.status === 409 || error.status === 422)
        ? setServerError(error.message)
        : toast.error(error.message),
  });
  const submit = () => {
    if (readOnly || save.isPending || !dirty) return;
    setAttempted(true);
    if (!parsed.success) {
      toast.error("Check the marked fields before saving.");
      return;
    }
    sentRef.current = draft;
    save.mutate(patch);
  };
  const submitRef = useRef(submit);
  submitRef.current = submit;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        submitRef.current();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const guard = useRef(dirty);
  guard.current = dirty && !readOnly;
  const blocker = useBlocker({
    shouldBlockFn: () => guard.current,
    enableBeforeUnload: () => guard.current,
    withResolver: true,
  });

  const restore = useMutation({
    mutationFn: (change: LinkChange) =>
      post(linkUrl("history", change.id, "restore"), linkDetailSchema),
    onSuccess: (next) => {
      apply(next, `Goes to ${next.link.destination} again`);
      const fresh = draftOf(next);
      const take = (current: Draft) => ({
        ...current,
        destination: fresh.destination,
        pin: fresh.pin,
      });
      setBase(take);
      setDraft(take);
    },
    onError: (error) => toast.error(error.message),
  });
  /** A rotation's winner took everyone: the link goes there, not rotating. */
  const picked = (next: LinkDetail) => {
    apply(next);
    const fresh = draftOf(next);
    const take = (current: Draft) => ({
      ...current,
      destination: fresh.destination,
      rotation: fresh.rotation,
      pin: fresh.pin,
    });
    setBase(take);
    setDraft(take);
  };
  const schedule = useMutation({
    mutationFn: () =>
      post(linkUrl("swaps"), linkDetailSchema, {
        at: fromLocal(swapAt),
        destination: swapTo,
        pin: swapPin,
      }),
    onSuccess: (next) => {
      apply(next, "Change scheduled");
      setSwapAt("");
      setSwapTo("");
      setSwapPin(null);
    },
    onError: (error) => toast.error(error.message),
  });
  // The Variant field follows its destination: a new page drops the pin.
  const setDestination = (destination: string) =>
    setDraft((current) => ({
      ...current,
      destination,
      pin: pinAfter(current.pin, current.destination, destination),
    }));
  const unschedule = useMutation({
    mutationFn: (swapId: string) =>
      remove(linkUrl("swaps", swapId), linkDetailSchema),
    onSuccess: (next) => apply(next, "Scheduled change removed"),
    onError: (error) => toast.error(error.message),
  });
  const archive = useMutation({
    mutationFn: (archived: boolean) =>
      post(linkUrl(), linkDetailSchema, { archived }, "PATCH"),
    onSuccess: (next) => {
      setArchiving(false);
      apply(
        next,
        next.link.archived
          ? "Archived. It still works for anyone who has it."
          : "Back in the list",
      );
    },
    onError: (error) => toast.error(error.message),
  });

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) =>
    setDraft((current) => ({ ...current, [key]: value }));
  const swapProblem =
    swapAt && new Date(swapAt).getTime() <= Date.now()
      ? "Pick a time in the future."
      : null;
  const expiring = draft.expiresAt !== "" || draft.maxClicks !== "";

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex h-12.75 shrink-0 items-center gap-2 border-border border-b px-2.5">
        <Button asChild variant="ghost" size="icon" aria-label="All links">
          <Link to="/admin/links">
            <ArrowLeft />
          </Link>
        </Button>
        <h1 className="truncate font-[550] text-[12px] text-foreground">
          {linkName(link)}
        </h1>
        <LinkState link={link} />
        <span className="flex-1" />
        <Button asChild variant="ghost" size="sm">
          <Link to="/admin/links/$linkId/stats" params={{ linkId: link.id }}>
            <ChartLine />
            <span className="max-sm:hidden">Stats</span>
          </Link>
        </Button>
        <Button asChild variant="ghost" size="sm">
          <a href={link.url} target="_blank" rel="noreferrer">
            <ExternalLink />
            <span className="max-sm:hidden">Open</span>
            <span className="sr-only">(opens in a new tab)</span>
          </a>
        </Button>
        {!readOnly && (
          <Button
            variant="ghost"
            size="icon"
            aria-label={link.archived ? "Unarchive link" : "Archive link"}
            title={link.archived ? "Unarchive" : "Archive"}
            onClick={() =>
              link.archived ? archive.mutate(false) : setArchiving(true)
            }
          >
            {link.archived ? <ArchiveRestore /> : <Archive />}
          </Button>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <form
          data-link-form
          noValidate
          className="mx-auto grid w-full max-w-215 gap-7.5 px-5 pt-8 pb-10 max-sm:px-3"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          {link.health.state === "broken" && (
            <Alert tone="danger" title="It goes somewhere broken">
              {link.health.reason === "Not published"
                ? "Its page isn't published."
                : `${link.health.reason}.`}{" "}
              {link.health.checkedAt
                ? `Checked ${when(link.health.checkedAt)}. `
                : ""}
              Change where it goes; its printed codes follow.
            </Alert>
          )}
          {link.pinProblem && (
            <Alert tone="warning" title="It opens the page as published">
              {linkPinProblemText[link.pinProblem]}. Pick another variant, or
              “Whatever the test shows”.
            </Alert>
          )}
          {link.expired && (
            <Alert tone="warning" title="Expired">
              It goes to {link.fallback ?? "the home page"} now. Clear or move
              its end to send people to its page again.
            </Alert>
          )}
          {serverError && (
            <Alert tone="danger" title="Not saved">
              {serverError}
            </Alert>
          )}
          <fieldset disabled={readOnly} className="contents">
            <legend className="sr-only">{linkName(link)}</legend>
            <SettingsCard title="Link">
              <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 rounded-md bg-(--fr-input) px-3 py-2.5">
                <span className="min-w-0 truncate font-[550] font-mono text-[13px] text-foreground">
                  {shortText(link.url)}
                </span>
                <CopyIcon text={link.url} label="Copy the short link" />
                <span className="ml-auto text-(--fr-text-muted) tabular-nums">
                  {link.total === 1
                    ? "1 click or scan ever"
                    : `${count(link.total)} clicks and scans ever`}
                </span>
              </div>
              {link.importedFrom && (
                <p
                  data-moved-from=""
                  className="text-(--fr-text-muted) text-xs [overflow-wrap:anywhere]"
                >
                  {movedFromText(link.importedFrom, link)}
                </p>
              )}
              <Field
                label="Short link"
                htmlFor={ids.key}
                hint={
                  keyLocked
                    ? "Fixed once it's been used: printed codes hold it."
                    : "Letters, digits and -. It can't change once it's used."
                }
                error={issue("key")}
              >
                <PrefixedInput
                  id={ids.key}
                  prefix={keyPrefix(shortDomainOf(link.url))}
                  value={draft.key}
                  disabled={keyLocked || readOnly}
                  autoCapitalize="none"
                  spellCheck={false}
                  aria-invalid={!!issue("key") || undefined}
                  onChange={(event) =>
                    set("key", event.target.value.toLowerCase())
                  }
                />
              </Field>
              <Field
                label="Name"
                htmlFor={ids.title}
                hint="Only you see it."
                error={issue("title")}
              >
                <Input
                  id={ids.title}
                  value={draft.title}
                  maxLength={linkLimits.title}
                  placeholder="Table cards, spring"
                  onChange={(event) => set("title", event.target.value)}
                />
              </Field>
              <Field label="Tags" htmlFor={ids.tags} error={issue("tags")}>
                <TagInput
                  id={ids.tags}
                  values={draft.tags}
                  onChange={(tags) => set("tags", tags)}
                  label="tag"
                  placeholder="Print, Spring"
                  max={linkLimits.tags}
                  maxLength={linkLimits.tag}
                  disabled={readOnly}
                />
              </Field>
            </SettingsCard>

            <SettingsCard
              title="Where it goes"
              description="Changing where it goes never changes the printed code."
            >
              {link.follows && draft.destination === base.destination && (
                <p data-link-follows="" className="text-muted-foreground">
                  {link.follows.path
                    ? `Follows the ${linkSubjectLabels[link.follows.kind]} ${link.follows.title}: when its address changes, the link goes to the new one.`
                    : `Made for the ${linkSubjectLabels[link.follows.kind]} ${link.follows.title}, which is gone.`}
                </p>
              )}
              <Field
                label="Destination"
                htmlFor={ids.destination}
                error={issue("destination")}
              >
                <DestinationPicker
                  id={ids.destination}
                  value={draft.destination}
                  invalid={!!issue("destination")}
                  disabled={readOnly}
                  onChange={setDestination}
                />
              </Field>
              <VariantSelect
                id={ids.pin}
                destination={draft.destination}
                pin={draft.pin}
                onChange={(pin) => set("pin", pin)}
                disabled={readOnly}
                problem={
                  JSON.stringify(draft.pin) === JSON.stringify(base.pin)
                    ? link.pinProblem
                    : null
                }
              />
              <fieldset className="grid gap-2.5">
                <legend className="mb-1.5 text-foreground">UTM tags</legend>
                <div className="grid grid-cols-3 gap-2.5 max-md:grid-cols-2">
                  {linkUtmKeys.map((key) => (
                    <Field
                      key={key}
                      label={linkUtmLabels[key]}
                      htmlFor={`${ids.utm}-${key}`}
                    >
                      <Input
                        id={`${ids.utm}-${key}`}
                        value={draft.utm[key]}
                        maxLength={linkLimits.utm}
                        placeholder={
                          key === "source"
                            ? "link or qr"
                            : key === "medium"
                              ? "short-link or qr"
                              : key === "campaign"
                                ? draft.key
                                : undefined
                        }
                        spellCheck={false}
                        onChange={(event) =>
                          set("utm", {
                            ...draft.utm,
                            [key]: event.target.value,
                          })
                        }
                      />
                    </Field>
                  ))}
                </div>
                {issue("utm") && (
                  <p className="text-destructive">{issue("utm")}</p>
                )}
              </fieldset>
              <div className="grid gap-1">
                <span className="text-foreground">People land on</span>
                <span className="flex min-w-0 items-start gap-1 rounded-md bg-(--fr-input) px-2.5 py-2">
                  <span
                    data-final-url=""
                    className="min-w-0 flex-1 break-all font-mono text-[11px] text-muted-foreground"
                  >
                    {finalUrl}
                  </span>
                  <CopyIcon text={finalUrl} label="Copy the address" />
                </span>
                <span className="text-(--fr-text-muted)">
                  On this site, empty tags say the visit came from this link (or
                  its QR code), so Analytics shows it. Addresses elsewhere get
                  only the tags you set.
                </span>
              </div>
            </SettingsCard>

            <SettingsCard
              title="Expiry"
              description="After a date or a number of clicks and scans, the link sends people somewhere else."
            >
              <label
                htmlFor={ids.expiring}
                className="flex items-center gap-2.5 text-foreground"
              >
                <Switch
                  id={ids.expiring}
                  checked={expiring}
                  disabled={readOnly}
                  onCheckedChange={(on) =>
                    setDraft((current) => ({
                      ...current,
                      // A month from now to start from; the number is optional.
                      expiresAt: on
                        ? toLocal(
                            new Date(
                              Date.now() + 30 * 86_400_000,
                            ).toISOString(),
                          )
                        : "",
                      maxClicks: on ? current.maxClicks : "",
                    }))
                  }
                />
                Stop sending people to its page
              </label>
              {expiring && (
                <>
                  <div className="grid grid-cols-2 gap-2.5 max-sm:grid-cols-1">
                    <Field
                      label="On"
                      htmlFor={ids.expiresAt}
                      optional
                      error={issue("expiresAt")}
                    >
                      <Input
                        id={ids.expiresAt}
                        type="datetime-local"
                        value={draft.expiresAt}
                        onChange={(event) =>
                          set("expiresAt", event.target.value)
                        }
                      />
                    </Field>
                    <Field
                      label="After"
                      htmlFor={ids.maxClicks}
                      optional
                      hint="Clicks and scans, counting from the first."
                      error={issue("maxClicks")}
                    >
                      <Input
                        id={ids.maxClicks}
                        inputMode="numeric"
                        value={draft.maxClicks}
                        placeholder="500"
                        onChange={(event) =>
                          set(
                            "maxClicks",
                            event.target.value.replace(/\D/g, "").slice(0, 10),
                          )
                        }
                      />
                    </Field>
                  </div>
                  <Field
                    label="Then it goes to"
                    htmlFor={ids.fallback}
                    error={issue("fallback")}
                  >
                    <DestinationPicker
                      id={ids.fallback}
                      value={draft.fallback}
                      allowEmpty="The home page"
                      disabled={readOnly}
                      onChange={(value) => set("fallback", value)}
                    />
                  </Field>
                </>
              )}
            </SettingsCard>

            <SettingsCard
              title="Share card"
              description="What social apps and chats show when the link is pasted."
            >
              <PreviewCard
                preview={draft.preview}
                onChange={(preview) => set("preview", preview)}
                destination={draft.destination}
                origin={origin}
                readOnly={readOnly}
                error={(field) => issue("preview", field)}
              />
            </SettingsCard>

            <SettingsCard
              title="Devices"
              description="Send phones somewhere of their own, like the App Store and Google Play."
            >
              <DeviceTargets
                targets={draft.targets}
                pins={draft.targetPins}
                onChange={(targets, targetPins) =>
                  setDraft((current) => ({ ...current, targets, targetPins }))
                }
                readOnly={readOnly}
                error={(device) => issue("targets", device)}
              />
            </SettingsCard>

            <SettingsCard
              title="Rotation"
              description="Split people between destinations, or let the best one win."
            >
              <RotationCard
                linkId={link.id}
                rotation={draft.rotation}
                onChange={(rotation) => set("rotation", rotation)}
                destination={draft.destination}
                rotating={link.rotation.on}
                readOnly={readOnly}
                error={issue("rotation")}
                onPicked={picked}
              />
            </SettingsCard>
          </fieldset>

          <SettingsCard
            title="Scheduled changes"
            description="Send it somewhere new at a set time: a menu that changes at 5pm, a sale that starts on Friday."
          >
            {saved.swaps.length > 0 && (
              <ul className="grid gap-1.5">
                {saved.swaps.map((swap) => (
                  <li
                    key={swap.id}
                    className="flex min-w-0 items-center gap-2 rounded-md bg-(--fr-input) px-2.5 py-1.5"
                  >
                    <span className="shrink-0 tabular-nums">
                      {when(swap.at)}
                    </span>
                    <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-muted-foreground">
                      → {swap.to}
                      {swap.pin
                        ? ` · variant ${swap.pin.variantKey.toUpperCase()}`
                        : ""}
                    </span>
                    {!readOnly && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Remove the change at ${when(swap.at)}`}
                        onClick={() => unschedule.mutate(swap.id)}
                      >
                        <Trash2 />
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {!readOnly && (
              <div className="grid grid-cols-[12rem_minmax(0,1fr)_auto] items-end gap-2.5 max-md:grid-cols-1">
                <Field label="At" htmlFor={ids.swapAt} error={swapProblem}>
                  <Input
                    id={ids.swapAt}
                    type="datetime-local"
                    value={swapAt}
                    onChange={(event) => setSwapAt(event.target.value)}
                  />
                </Field>
                <Field label="Goes to" htmlFor={ids.swapTo}>
                  <DestinationPicker
                    id={ids.swapTo}
                    value={swapTo}
                    onChange={(value) => {
                      setSwapPin((pin) => pinAfter(pin, swapTo, value));
                      setSwapTo(value);
                    }}
                  />
                </Field>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={!swapAt || !swapTo || !!swapProblem}
                  loading={schedule.isPending}
                  onClick={() => schedule.mutate()}
                >
                  Schedule
                </Button>
                <div className="col-span-full">
                  <VariantSelect
                    id={ids.swapPin}
                    label="Opens"
                    destination={swapTo}
                    pin={swapPin}
                    onChange={setSwapPin}
                  />
                </div>
              </div>
            )}
            {readOnly && saved.swaps.length === 0 && (
              <p className="text-muted-foreground">Nothing scheduled.</p>
            )}
          </SettingsCard>

          <SettingsCard
            title="History"
            description="Every change of where it goes. Restore one to send people there again."
          >
            <ol className="grid gap-1.5" aria-label="History">
              {saved.history.map((change) => (
                <li
                  key={change.id}
                  className="flex min-w-0 items-center gap-2 rounded-md px-2.5 py-1.5 even:bg-(--fr-input)/50"
                >
                  <History
                    aria-hidden
                    className="size-3.5 shrink-0 text-(--fr-text-muted)"
                  />
                  <span className="grid min-w-0 flex-1 gap-0.5">
                    <span className="flex min-w-0 items-baseline gap-1.5">
                      <span className="shrink-0">{changeText(change)}</span>
                      <span className="min-w-0 truncate font-mono text-[11px] text-foreground">
                        {change.to}
                      </span>
                    </span>
                    <span className="text-(--fr-text-muted)">
                      {when(change.at)}
                      {change.by ? ` · ${change.by.name}` : ""}
                    </span>
                  </span>
                  {!readOnly && change.to !== link.destination && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      loading={
                        restore.isPending && restore.variables?.id === change.id
                      }
                      onClick={() => restore.mutate(change)}
                    >
                      Restore
                    </Button>
                  )}
                </li>
              ))}
            </ol>
          </SettingsCard>

          <SettingsCard
            title="QR code"
            description="It holds the short link, so it keeps working wherever the link goes. Scans are counted apart from clicks."
          >
            <QrDesigner
              linkId={link.id}
              linkKey={link.key}
              design={draft.qr}
              onChange={(qr) => set("qr", qr)}
              unsaved={JSON.stringify(draft.qr) !== JSON.stringify(base.qr)}
              readOnly={readOnly}
            />
          </SettingsCard>

          {!readOnly && (
            <div className="sticky bottom-4 z-10 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-(--fr-card-border) bg-panel px-3.25 py-2.5 shadow-card">
              <span className="text-muted-foreground" aria-live="polite">
                {dirty ? "You have unsaved changes." : "All changes saved."}
              </span>
              <span className="flex gap-2">
                {dirty && (
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => {
                      setDraft(base);
                      setAttempted(false);
                      setServerError(null);
                    }}
                  >
                    Discard
                  </Button>
                )}
                <Button
                  type="submit"
                  loading={save.isPending}
                  disabled={!dirty}
                  aria-keyshortcuts="Meta+S"
                >
                  Save
                </Button>
              </span>
            </div>
          )}
        </form>
      </div>
      <AlertDialog open={archiving} onOpenChange={setArchiving}>
        <AlertDialogContent>
          <AlertDialogTitle>Archive {linkName(link)}?</AlertDialogTitle>
          <AlertDialogDescription>
            It leaves the list but keeps working: printed codes and shared links
            still go where it goes now. Unarchive it any time.
          </AlertDialogDescription>
          <div className="flex justify-end gap-2.5">
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => archive.mutate(true)}>
              Archive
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
            Your changes to this link haven't been saved.
          </AlertDialogDescription>
          <div className="flex justify-end gap-2.5">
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

/**
 * An affiliate's link (part C2), to read: its address and numbers, where it
 * goes, whose it is and its QR code. It changes in Admin → Affiliates.
 */
function AffiliateLinkView({
  link,
  affiliate,
}: {
  link: LinkDetail["link"];
  affiliate: LinkAffiliate;
}) {
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex h-12.75 shrink-0 items-center gap-2 border-border border-b px-2.5">
        <Button asChild variant="ghost" size="icon" aria-label="All links">
          <Link to="/admin/links">
            <ArrowLeft />
          </Link>
        </Button>
        <h1 className="truncate font-[550] text-[12px] text-foreground">
          {linkName(link)}
        </h1>
        <AffiliateBadge link={link} />
        <LinkState link={link} />
        <span className="flex-1" />
        <Button asChild variant="ghost" size="sm">
          <Link
            to="/admin/links/$linkId/stats"
            params={{ linkId: link.id }}
            aria-label="Stats"
          >
            <ChartLine />
            <span className="max-sm:hidden">Stats</span>
          </Link>
        </Button>
        <Button asChild variant="ghost" size="sm">
          <a
            href={link.url}
            target="_blank"
            rel="noreferrer"
            aria-label="Open (opens in a new tab)"
          >
            <ExternalLink />
            <span className="max-sm:hidden">Open</span>
          </a>
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div
          data-affiliate-link=""
          className="mx-auto grid w-full max-w-215 gap-7.5 px-5 pt-8 pb-10 max-sm:px-3"
        >
          {link.archived && (
            <Alert tone="warning" title="It doesn't work now">
              It sends people to the home page, as {affiliate.name} isn't an
              approved affiliate now or the link was deleted. Its numbers stay
              here.
            </Alert>
          )}
          <SettingsCard
            title="Link"
            description={`${affiliate.main ? "The main link" : "A named link"} of an affiliate. Visits count for them, as always; it changes in Admin → Affiliates.`}
          >
            <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 rounded-md bg-(--fr-input) px-3 py-2.5">
              <span className="min-w-0 truncate font-[550] font-mono text-[13px] text-foreground">
                {shortText(link.url)}
              </span>
              <CopyIcon text={link.url} label="Copy the link" />
              <span className="ml-auto text-(--fr-text-muted) tabular-nums">
                {link.total === 1
                  ? "1 click or scan ever"
                  : `${count(link.total)} clicks and scans ever`}
              </span>
            </div>
            <dl className="grid grid-cols-[8rem_minmax(0,1fr)] gap-x-4 gap-y-2 max-sm:grid-cols-1">
              <dt className="text-muted-foreground">Goes to</dt>
              <dd className="min-w-0 truncate font-mono text-[11px] text-foreground">
                {link.destination}
              </dd>
              <dt className="text-muted-foreground">Affiliate</dt>
              <dd className="min-w-0">
                {affiliate.id ? (
                  <Link
                    to="/admin/affiliates"
                    search={{ tab: "affiliates", selected: affiliate.id }}
                    className="text-foreground underline underline-offset-2"
                  >
                    {affiliate.name}
                  </Link>
                ) : (
                  affiliate.name
                )}
              </dd>
            </dl>
          </SettingsCard>
          <SettingsCard
            title="QR code"
            description="It holds the affiliate's link, so scans count for them too. Scans are counted apart from clicks."
          >
            <div className="grid grid-cols-[minmax(0,15rem)_minmax(0,1fr)] items-start gap-6 max-md:grid-cols-1">
              <figure
                aria-label="QR code"
                className="grid aspect-square place-items-center overflow-hidden rounded-(--fr-radius-card) border border-(--fr-card-border) bg-white p-3 max-md:mx-auto max-md:w-60"
              >
                <img
                  data-qr-code=""
                  src={qrFile(link.id, "qr.svg", { v: link.updatedAt })}
                  alt={`QR code for ${shortText(link.url)}`}
                  className="size-full object-contain"
                />
              </figure>
              <QrDownloads linkId={link.id} />
            </div>
          </SettingsCard>
        </div>
      </div>
    </div>
  );
}

export default function AdminLinkPage() {
  const { linkId } = useParams({ from: "/admin/links/$linkId" });
  const detail = useQuery({
    ...linkOptions(linkId),
    // The form holds its own copy; a refetch mustn't reset unsaved edits.
    refetchOnWindowFocus: false,
  });
  if (detail.isError)
    return (
      <div className="p-5">
        <QueryError error={detail.error} retry={() => detail.refetch()} />
      </div>
    );
  if (!detail.data)
    return (
      <div className="p-5">
        <Loading />
      </div>
    );
  const { link } = detail.data;
  if (link.affiliate)
    return <AffiliateLinkView link={link} affiliate={link.affiliate} />;
  return <LinkForm key={link.id} saved={detail.data} />;
}
