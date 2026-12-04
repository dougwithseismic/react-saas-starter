/*
 * A post's podcast episode (PRD 122, part A): audio from the media library
 * makes the post an episode, with a player on its page and a place in the
 * show's feeds. Its length is read from the file when it's chosen; Apple's
 * numbering, type and explicit flag sit beside it, and "Members only" puts
 * it under the post's paywall break.
 */
import {
  type Episode,
  type EpisodeType,
  episodeLength,
  episodeTypeLabels,
  episodeTypes,
  podcastLimits,
} from "@repo/contracts";
import {
  Button,
  CheckboxField,
  Field,
  Input,
  Segmented,
  SegmentedItem,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { AudioLines, X } from "lucide-react";
import { useId, useState } from "react";
import { MediaPicker } from "../../media/picker";
import { mediaAssetOptions } from "../../media/queries";

const originalOf = (id: string) =>
  `/api/admin/media/${encodeURIComponent(id)}/original`;

/** Reads an audio file's length in whole seconds, or 0 if it can't. */
function readLength(src: string) {
  return new Promise<number>((resolve) => {
    const audio = new Audio();
    audio.preload = "metadata";
    const done = (seconds: number) => {
      audio.removeAttribute("src");
      audio.load();
      resolve(seconds);
    };
    audio.onloadedmetadata = () =>
      done(Number.isFinite(audio.duration) ? Math.round(audio.duration) : 0);
    audio.onerror = () => done(0);
    audio.src = src;
  });
}

const whole = (text: string, max: number) => {
  const value = Number.parseInt(text, 10);
  return Number.isFinite(value) && value >= 1 ? Math.min(value, max) : null;
};

export function EpisodeField({
  value,
  onChange,
  locked,
  onMembersOnly,
  disabled,
  error,
}: {
  value: Episode | null;
  onChange: (episode: Episode | null) => void;
  /** Whether the post has a paywall break. */
  locked: boolean;
  /** Adds the paywall break, for a members-only episode on a free post. */
  onMembersOnly: () => void;
  disabled?: boolean;
  error?: string | null;
}) {
  const ids = {
    audio: useId(),
    number: useId(),
    season: useId(),
    minutes: useId(),
  };
  const [picking, setPicking] = useState(false);
  const [reading, setReading] = useState(false);
  const asset = useQuery({
    ...mediaAssetOptions(value?.audioId ?? ""),
    enabled: !!value?.audioId,
  });
  const set = (patch: Partial<Episode>) =>
    value && onChange({ ...value, ...patch });

  const pick = async (audioId: string) => {
    setReading(true);
    const duration = await readLength(originalOf(audioId));
    setReading(false);
    onChange({
      number: null,
      season: null,
      type: "full",
      explicit: false,
      paid: false,
      ...value,
      audioId,
      duration,
    });
  };

  return (
    <div className="grid gap-3">
      <Field
        label="Podcast episode"
        htmlFor={ids.audio}
        optional
        hint={
          value
            ? undefined
            : "Add audio and this post is an episode: a player on its page, and a place in your podcast's feed."
        }
        error={error}
        labelAction={
          !disabled && (
            <Button size="sm" variant="ghost" onClick={() => setPicking(true)}>
              <AudioLines />
              {value ? "Replace audio" : "Choose audio"}
            </Button>
          )
        }
      >
        {value ? (
          <span className="grid gap-2">
            <span className="flex items-center gap-2.5">
              <span className="grid size-9 shrink-0 place-items-center rounded-md border border-(--fr-card-border) bg-muted">
                <AudioLines className="size-4" aria-hidden />
              </span>
              <span id={ids.audio} className="grid min-w-0 flex-1">
                <span className="truncate">
                  {asset.data?.filename ?? (asset.isError ? "Audio file" : "…")}
                </span>
                <span className="text-muted-foreground text-xs">
                  {reading
                    ? "Reading its length…"
                    : value.duration
                      ? episodeLength(value.duration)
                      : "Its length couldn't be read: give it below."}
                </span>
              </span>
              {!disabled && (
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label="Remove the episode's audio"
                  onClick={() => onChange(null)}
                >
                  <X />
                </Button>
              )}
            </span>
            {/* biome-ignore lint/a11y/useMediaCaption: the episode's own audio, previewed by its editor */}
            <audio
              src={originalOf(value.audioId)}
              controls
              preload="none"
              className="w-full"
            />
          </span>
        ) : (
          <span id={ids.audio} className="sr-only">
            No audio
          </span>
        )}
      </Field>

      {value && (
        <>
          {!value.duration && !reading && (
            <Field label="Length in minutes" htmlFor={ids.minutes}>
              <Input
                id={ids.minutes}
                type="number"
                inputMode="numeric"
                min={1}
                max={podcastLimits.duration / 60}
                disabled={disabled}
                onChange={(event) => {
                  const minutes = whole(
                    event.target.value,
                    podcastLimits.duration / 60,
                  );
                  set({ duration: minutes ? minutes * 60 : 0 });
                }}
              />
            </Field>
          )}
          <div className="grid grid-cols-2 gap-3">
            <Field label="Episode" htmlFor={ids.number} optional>
              <Input
                id={ids.number}
                type="number"
                inputMode="numeric"
                min={1}
                max={podcastLimits.episodeNumber}
                value={value.number ?? ""}
                disabled={disabled}
                onChange={(event) =>
                  set({
                    number: whole(
                      event.target.value,
                      podcastLimits.episodeNumber,
                    ),
                  })
                }
              />
            </Field>
            <Field label="Season" htmlFor={ids.season} optional>
              <Input
                id={ids.season}
                type="number"
                inputMode="numeric"
                min={1}
                max={podcastLimits.season}
                value={value.season ?? ""}
                disabled={disabled}
                onChange={(event) =>
                  set({
                    season: whole(event.target.value, podcastLimits.season),
                  })
                }
              />
            </Field>
          </div>
          <Segmented
            type="single"
            aria-label="Episode type"
            value={value.type}
            disabled={disabled}
            onValueChange={(type) => type && set({ type: type as EpisodeType })}
          >
            {episodeTypes.map((type) => (
              <SegmentedItem key={type} value={type}>
                {episodeTypeLabels[type]}
              </SegmentedItem>
            ))}
          </Segmented>
          <CheckboxField
            label="Members only"
            description={
              locked
                ? "Only readers past the paywall break hear it, on the site and in their private feed."
                : "Adds a paywall break: only the readers you choose hear it, on the site and in their private feed."
            }
            checked={value.paid}
            disabled={disabled}
            onCheckedChange={(checked) => {
              const paid = checked === true;
              if (paid && !locked) onMembersOnly();
              set({ paid });
            }}
          />
          <CheckboxField
            label="Explicit"
            description="Podcast apps mark it, and may hide it from listeners who've turned explicit episodes off."
            checked={value.explicit}
            disabled={disabled}
            onCheckedChange={(checked) => set({ explicit: checked === true })}
          />
          <p className="text-muted-foreground text-xs leading-[1.5]">
            The show's name, artwork and category are in{" "}
            <Link to="/admin/newsletter/podcast" className="underline">
              Podcast settings
            </Link>
            .
          </p>
        </>
      )}

      <MediaPicker
        open={picking}
        onOpenChange={setPicking}
        kind="audio"
        onPick={(picked) => void pick(picked.id)}
      />
    </div>
  );
}
