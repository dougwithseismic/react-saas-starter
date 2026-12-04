/*
 * Admin → Newsletter → Podcast (PRD 122, part A): the show both feeds
 * describe (its name, description, artwork, Apple's category, the owner
 * Spotify checks), what Apple and Spotify still need, the public feed's
 * address to submit, and counts: episodes, and members with a private
 * feed (never who). Episodes themselves are posts with audio.
 */
import {
  type PodcastAdmin,
  type PodcastShow,
  type PodcastShowType,
  podcastAdminSchema,
  podcastCategories,
  podcastLimits,
  podcastShowSchema,
  podcastShowTypeLabels,
  podcastShowTypes,
} from "@repo/contracts";
import {
  Badge,
  Button,
  CopyField,
  Field,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SettingsCard,
  Switch,
  Textarea,
  toast,
} from "@repo/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Check, CircleAlert, Images, X } from "lucide-react";
import { useId, useMemo, useState } from "react";
import { Loading, QueryError } from "../../../components/query-state";
import { post } from "../../../lib/api";
import { queryClient } from "../../../lib/query-client";
import { ListToolbar } from "../../admin/list";
import { MediaPicker } from "../../media/picker";
import { podcastOptions, refreshNewsletter } from "../queries";
import { NewsletterTabs, useReadOnly } from "./shared";

const none = "none";

function Checks({ data }: { data: PodcastAdmin }) {
  return (
    <SettingsCard
      title={
        <span className="flex items-center gap-2">
          Apple Podcasts and Spotify
          <Badge variant={data.ready ? "success" : "warning"}>
            {data.ready ? "Ready to submit" : "Not ready yet"}
          </Badge>
        </span>
      }
      description="Submit the public feed once, in Apple Podcasts Connect and Spotify for Creators; new free episodes reach both on their own. Paid episodes are only in members' private feeds."
    >
      <ul className="grid gap-2" aria-label="What they need">
        {data.checks.map((check) => (
          <li key={check.id} className="flex items-start gap-2.5">
            {check.ok ? (
              <Check
                className="mt-0.5 size-4 shrink-0 text-success"
                aria-label="Done"
              />
            ) : (
              <CircleAlert
                className="mt-0.5 size-4 shrink-0 text-(--fr-warning)"
                aria-label={check.required ? "Needed" : "Recommended"}
              />
            )}
            <span className="grid gap-0.5">
              <span className="text-foreground">
                {check.label}
                {!check.required && (
                  <span className="text-muted-foreground"> (recommended)</span>
                )}
              </span>
              <span className="text-muted-foreground leading-[1.5]">
                {check.detail}
              </span>
            </span>
          </li>
        ))}
      </ul>
      <div className="grid gap-1.5">
        <span className="font-medium text-foreground">Public feed</span>
        <CopyField value={data.feedUrl} aria-label="Public feed" />
        <span className="text-muted-foreground leading-[1.5]">
          Submit it at{" "}
          <a
            href="https://podcastsconnect.apple.com"
            target="_blank"
            rel="noreferrer"
            className="underline"
          >
            Apple Podcasts Connect
          </a>{" "}
          and{" "}
          <a
            href="https://creators.spotify.com"
            target="_blank"
            rel="noreferrer"
            className="underline"
          >
            Spotify for Creators
          </a>
          , then paste the show's pages below so posts link to them.
        </span>
      </div>
      <p className="text-muted-foreground">
        {data.episodes.free} free and {data.episodes.paid} members'{" "}
        {data.episodes.free + data.episodes.paid === 1 ? "episode" : "episodes"}{" "}
        published. {data.privateFeeds}{" "}
        {data.privateFeeds === 1 ? "member has" : "members have"} a private
        feed. Add an episode by giving a{" "}
        <Link to="/admin/newsletter" className="underline">
          post
        </Link>{" "}
        audio.
      </p>
    </SettingsCard>
  );
}

function ShowForm({ data }: { data: PodcastAdmin }) {
  const readOnly = useReadOnly();
  const ids = {
    title: useId(),
    description: useId(),
    author: useId(),
    artwork: useId(),
    category: useId(),
    subcategory: useId(),
    language: useId(),
    type: useId(),
    explicit: useId(),
    ownerName: useId(),
    ownerEmail: useId(),
    copyright: useId(),
    apple: useId(),
    spotify: useId(),
  };
  const [draft, setDraft] = useState<PodcastShow>(data.show);
  const [picked, setPicked] = useState<{
    id: string;
    thumb: string;
    filename: string;
  } | null>(null);
  // The draft's artwork: one just picked, or the saved one.
  const artwork =
    picked && picked.id === draft.artworkId
      ? picked
      : draft.artworkId && draft.artworkId === data.show.artworkId
        ? data.artwork
        : null;
  const [picking, setPicking] = useState(false);
  const [tried, setTried] = useState(false);
  const set = <K extends keyof PodcastShow>(key: K, value: PodcastShow[K]) =>
    setDraft((current) => ({ ...current, [key]: value }));
  const parsed = useMemo(() => podcastShowSchema.safeParse(draft), [draft]);
  const issue = (key: keyof PodcastShow) =>
    tried && !parsed.success
      ? (parsed.error.issues.find((each) => each.path[0] === key)?.message ??
        null)
      : null;
  const dirty = JSON.stringify(draft) !== JSON.stringify(data.show);
  const save = useMutation({
    mutationFn: (show: PodcastShow) =>
      post("/api/admin/newsletter/podcast", podcastAdminSchema, show, "PUT"),
    onSuccess: (next) => {
      queryClient.setQueryData(podcastOptions.queryKey, next);
      setDraft(next.show);
      setTried(false);
      refreshNewsletter();
      toast.success("Saved");
    },
    onError: (error) => toast.error(error.message),
  });
  const subcategories = podcastCategories[draft.category] ?? [];

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        setTried(true);
        if (parsed.success) save.mutate(parsed.data);
        else toast.error("Check the marked fields before saving.");
      }}
    >
      <fieldset disabled={readOnly} className="grid gap-7.5">
        <SettingsCard
          title="The show"
          description="How Apple Podcasts, Spotify and other apps list it. Both feeds describe the same show."
        >
          <Field
            label="Name"
            htmlFor={ids.title}
            optional
            hint={`Blank uses the site's name: “${data.title}”.`}
            error={issue("title")}
          >
            <Input
              id={ids.title}
              value={draft.title}
              maxLength={podcastLimits.title}
              placeholder={data.title}
              onChange={(event) => set("title", event.target.value)}
            />
          </Field>
          <Field
            label="Description"
            htmlFor={ids.description}
            hint="What the show is about, in a few sentences. Apple refuses a feed without one."
            error={issue("description")}
          >
            <Textarea
              id={ids.description}
              rows={4}
              value={draft.description}
              maxLength={podcastLimits.description}
              onChange={(event) => set("description", event.target.value)}
            />
          </Field>
          <Field
            label="Host or author"
            htmlFor={ids.author}
            optional
            hint="Blank uses the show's name."
            error={issue("author")}
          >
            <Input
              id={ids.author}
              value={draft.author}
              maxLength={podcastLimits.author}
              onChange={(event) => set("author", event.target.value)}
            />
          </Field>
          <Field
            label="Artwork"
            htmlFor={ids.artwork}
            hint={`A square image of at least ${podcastLimits.artworkMin} × ${podcastLimits.artworkMin} pixels. Feeds get a JPEG cut square around its focal point.`}
            error={issue("artworkId")}
            labelAction={
              !readOnly && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setPicking(true)}
                >
                  <Images />
                  Choose from library
                </Button>
              )
            }
          >
            <span id={ids.artwork} className="flex items-center gap-2.5">
              <span className="grid size-16 shrink-0 place-items-center overflow-hidden rounded-md border border-(--fr-card-border) bg-muted">
                {artwork && (
                  <img
                    src={artwork.thumb}
                    alt=""
                    className="size-full object-cover"
                  />
                )}
              </span>
              <span className="min-w-0 flex-1 truncate text-muted-foreground">
                {artwork ? artwork.filename : "No artwork"}
              </span>
              {draft.artworkId && !readOnly && (
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label="Remove the artwork"
                  onClick={() => set("artworkId", null)}
                >
                  <X />
                </Button>
              )}
            </span>
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              label="Category"
              htmlFor={ids.category}
              error={issue("category")}
            >
              <Select
                value={draft.category || none}
                onValueChange={(next) =>
                  setDraft((current) => ({
                    ...current,
                    category: next === none ? "" : next,
                    subcategory: "",
                  }))
                }
              >
                <SelectTrigger id={ids.category}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={none}>Choose a category</SelectItem>
                  {Object.keys(podcastCategories).map((category) => (
                    <SelectItem key={category} value={category}>
                      {category}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field
              label="Subcategory"
              htmlFor={ids.subcategory}
              optional
              error={issue("subcategory")}
            >
              <Select
                value={draft.subcategory || none}
                disabled={!subcategories.length}
                onValueChange={(next) =>
                  set("subcategory", next === none ? "" : next)
                }
              >
                <SelectTrigger id={ids.subcategory}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={none}>None</SelectItem>
                  {subcategories.map((subcategory) => (
                    <SelectItem key={subcategory} value={subcategory}>
                      {subcategory}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field
              label="Language"
              htmlFor={ids.language}
              hint="A code like en, en-GB or de."
              error={issue("language")}
            >
              <Input
                id={ids.language}
                value={draft.language}
                maxLength={10}
                onChange={(event) => set("language", event.target.value)}
              />
            </Field>
            <Field label="Order" htmlFor={ids.type} error={issue("type")}>
              <Select
                value={draft.type}
                onValueChange={(next) => set("type", next as PodcastShowType)}
              >
                <SelectTrigger id={ids.type}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {podcastShowTypes.map((type) => (
                    <SelectItem key={type} value={type}>
                      {podcastShowTypeLabels[type]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          </div>
          <div className="flex items-start gap-2.5">
            <Switch
              id={ids.explicit}
              className="mt-px"
              checked={draft.explicit}
              onCheckedChange={(on) => set("explicit", on)}
            />
            <label htmlFor={ids.explicit} className="grid gap-0.5">
              <span className="text-foreground">Explicit</span>
              <span className="text-muted-foreground leading-[1.5]">
                The whole show. Each episode can be marked on its own too.
              </span>
            </label>
          </div>
        </SettingsCard>

        <SettingsCard
          title="Owner and links"
          description="The owner's name and email are in the public feed, where Spotify and Apple read them: use an address you don't mind being public."
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              label="Owner's name"
              htmlFor={ids.ownerName}
              optional
              error={issue("ownerName")}
            >
              <Input
                id={ids.ownerName}
                value={draft.ownerName}
                maxLength={podcastLimits.ownerName}
                onChange={(event) => set("ownerName", event.target.value)}
              />
            </Field>
            <Field
              label="Owner's email"
              htmlFor={ids.ownerEmail}
              optional
              error={issue("ownerEmail")}
            >
              <Input
                id={ids.ownerEmail}
                type="email"
                value={draft.ownerEmail}
                onChange={(event) => set("ownerEmail", event.target.value)}
              />
            </Field>
          </div>
          <Field
            label="Copyright"
            htmlFor={ids.copyright}
            optional
            error={issue("copyright")}
          >
            <Input
              id={ids.copyright}
              value={draft.copyright}
              maxLength={podcastLimits.copyright}
              placeholder={`© ${new Date().getFullYear()} ${data.title}`}
              onChange={(event) => set("copyright", event.target.value)}
            />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              label="Apple Podcasts page"
              htmlFor={ids.apple}
              optional
              hint="Once Apple lists the show."
              error={issue("appleUrl")}
            >
              <Input
                id={ids.apple}
                type="url"
                value={draft.appleUrl}
                placeholder="https://podcasts.apple.com/…"
                onChange={(event) => set("appleUrl", event.target.value)}
              />
            </Field>
            <Field
              label="Spotify page"
              htmlFor={ids.spotify}
              optional
              hint="Once Spotify lists the show."
              error={issue("spotifyUrl")}
            >
              <Input
                id={ids.spotify}
                type="url"
                value={draft.spotifyUrl}
                placeholder="https://open.spotify.com/show/…"
                onChange={(event) => set("spotifyUrl", event.target.value)}
              />
            </Field>
          </div>
        </SettingsCard>

        {!readOnly && (
          <div className="flex justify-end gap-2">
            {dirty && (
              <Button
                variant="ghost"
                onClick={() => {
                  setDraft(data.show);
                  setTried(false);
                }}
              >
                Discard changes
              </Button>
            )}
            <Button type="submit" disabled={!dirty || save.isPending}>
              {save.isPending ? "Saving…" : "Save"}
            </Button>
          </div>
        )}
      </fieldset>
      <MediaPicker
        open={picking}
        onOpenChange={setPicking}
        onPick={(asset) => {
          set("artworkId", asset.id);
          setPicked({
            id: asset.id,
            thumb: asset.thumb,
            filename: asset.filename,
          });
        }}
      />
    </form>
  );
}

export default function AdminNewsletterPodcastPage() {
  const podcast = useQuery(podcastOptions);
  const data = podcast.data;
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <ListToolbar title="Newsletter" titleOnPhones={false}>
        <NewsletterTabs current="/admin/newsletter/podcast" />
      </ListToolbar>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {podcast.isError && !data ? (
          <div className="p-5">
            <QueryError error={podcast.error} retry={() => podcast.refetch()} />
          </div>
        ) : !data ? (
          <div className="p-5">
            <Loading />
          </div>
        ) : (
          <div className="mx-auto grid w-full max-w-215 gap-7.5 px-5 pt-6 pb-10">
            <Checks data={data} />
            <ShowForm key={data.updatedAt ?? "new"} data={data} />
          </div>
        )}
      </div>
    </div>
  );
}
