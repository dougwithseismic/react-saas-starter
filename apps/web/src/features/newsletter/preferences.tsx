/*
 * What a subscriber gets from the newsletter (PRD 100, part A), at
 * /email/preferences?token=… from every issue's "Manage what you get" link:
 * every issue, or only some topics. No sign-in: the token in the link
 * proves the address, as it does for unsubscribing (it's the same token).
 * One calm card in the site's look, like the other email links' pages.
 */
import "../site/kit/site.css";
import "../audience/audience.css";
import {
  type NewsletterPreferences,
  newsletterPreferencesSchema,
} from "@repo/contracts";
import {
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { Link, useRouterState } from "@tanstack/react-router";
import { Check, Link2Off, Mail, MailX } from "lucide-react";
import { type FormEvent, useId, useState } from "react";
import { api, post } from "../../lib/api";
import { ApiError } from "../../lib/auth-client";
import { problem, resubscribe } from "../audience/api";
import { Spinner } from "../audience/fields";
import {
  Address,
  Mark,
  Shell,
  Text,
  Title,
  Working,
} from "../audience/landing-kit";

const preferencesPath = "/api/newsletter/preferences";

const preferencesOptions = (token: string) =>
  queryOptions({
    queryKey: ["newsletter-site", "preferences", token],
    queryFn: ({ signal }) =>
      api(
        `${preferencesPath}?token=${encodeURIComponent(token)}`,
        newsletterPreferencesSchema,
        signal,
      ),
    // Someone else (another tab, the email's unsubscribe link) may change it.
    staleTime: 0,
  });

/** A link that doesn't work: mistyped, cut short, or from an old email. */
function Broken({ error }: { error: unknown }) {
  const invalid =
    !error ||
    (error instanceof ApiError &&
      (error.status === 404 || error.status === 400));
  return (
    <>
      <Mark icon={<Link2Off size={18} />} fill="var(--pink)" />
      <Title>
        {invalid ? "This link isn't valid" : "Something went wrong"}
      </Title>
      <Text>
        {invalid
          ? "It may have been cut short when you copied it, or come from an old email. Open the newest issue and use its “Manage what you get” link."
          : problem(error)}
      </Text>
      <Link to="/" className="site-btn mt-2" data-variant="outline-dark">
        Go to the site
      </Link>
    </>
  );
}

const unsubscribeHref = (token: string) =>
  `/email/unsubscribe?token=${encodeURIComponent(token)}`;

/**
 * A note on what the address's status means for what it gets, and, for an
 * unsubscribed one, the way back (the link proves the address).
 */
function StatusNote({
  token,
  status,
}: {
  token: string;
  status: NewsletterPreferences["status"];
}) {
  const client = useQueryClient();
  const back = useMutation({
    mutationFn: () => resubscribe(token),
    onSuccess: () =>
      client.invalidateQueries({
        queryKey: preferencesOptions(token).queryKey,
      }),
  });
  if (status === "confirmed") return null;
  return (
    <div
      className="t-sm grid gap-2 rounded-[4px] px-3 py-2"
      style={{ background: "#fffaeb", color: "#93370d" }}
    >
      <p>
        {status === "pending"
          ? "This address isn't confirmed yet. Use the link in the first email we sent to start getting issues; what you choose here applies from then."
          : "This address is unsubscribed, so it gets nothing for now. What you choose here applies if you subscribe again."}
      </p>
      {status === "unsubscribed" && (
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => back.mutate()}
            disabled={back.isPending}
            aria-busy={back.isPending || undefined}
            className="site-btn"
            data-variant="outline-dark"
          >
            {back.isPending ? (
              <>
                <Spinner />
                <span>Subscribing…</span>
              </>
            ) : (
              "Subscribe again"
            )}
          </button>
          {back.isError && (
            <span role="alert" style={{ color: "#b42318" }}>
              {problem(back.error)}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

function PreferencesForm({
  token,
  preferences,
}: {
  token: string;
  preferences: NewsletterPreferences;
}) {
  const client = useQueryClient();
  const id = useId();
  const { available } = preferences;
  // No topics left (every one chosen was deleted) reads as every issue.
  const [mode, setMode] = useState<"all" | "some">(
    !preferences.topics?.length || available.length === 0 ? "all" : "some",
  );
  const [chosen, setChosen] = useState<string[]>(preferences.topics ?? []);
  const [missing, setMissing] = useState(false);
  const save = useMutation({
    mutationFn: (topics: string[] | null) =>
      post(
        preferencesPath,
        newsletterPreferencesSchema,
        { token, topics },
        "PUT",
      ),
    onSuccess: (saved) =>
      client.setQueryData(preferencesOptions(token).queryKey, saved),
  });
  const toggle = (topicId: string, on: boolean) => {
    setMissing(false);
    save.reset();
    setChosen((current) =>
      on
        ? [...current.filter((each) => each !== topicId), topicId]
        : current.filter((each) => each !== topicId),
    );
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (mode === "some" && chosen.length === 0) {
      setMissing(true);
      return;
    }
    save.mutate(mode === "all" ? null : chosen);
  };
  const savedTopics = save.data?.topics;
  const savedNames =
    savedTopics &&
    available
      .filter((topic) => savedTopics.includes(topic.id))
      .map((topic) => topic.name);
  return (
    <form className="flex w-full flex-col gap-5" onSubmit={submit} noValidate>
      <fieldset className="flex flex-col gap-3">
        <legend className="t-h6 mb-3" style={{ color: "var(--neutral)" }}>
          What you get
        </legend>
        <label className="t-body flex items-start gap-3">
          <input
            type="radio"
            name={`${id}-mode`}
            value="all"
            checked={mode === "all"}
            onChange={() => {
              setMode("all");
              setMissing(false);
              save.reset();
            }}
            className="mt-1 size-4 flex-none accent-(--primary)"
          />
          <span>
            <span className="font-medium" style={{ color: "var(--neutral)" }}>
              Every issue
            </span>
            <span className="block t-sm" style={{ color: "var(--grey)" }}>
              Everything we publish, including topics added later.
            </span>
          </span>
        </label>
        {available.length > 0 && (
          <label className="t-body flex items-start gap-3">
            <input
              type="radio"
              name={`${id}-mode`}
              value="some"
              checked={mode === "some"}
              onChange={() => {
                setMode("some");
                save.reset();
              }}
              className="mt-1 size-4 flex-none accent-(--primary)"
            />
            <span>
              <span className="font-medium" style={{ color: "var(--neutral)" }}>
                Only some topics
              </span>
              <span className="block t-sm" style={{ color: "var(--grey)" }}>
                Issues about the topics you tick.
              </span>
            </span>
          </label>
        )}
      </fieldset>
      {mode === "some" && available.length > 0 && (
        <fieldset
          className="flex flex-col gap-2 rounded-[4px] bg-white p-4"
          aria-describedby={missing ? `${id}-missing` : undefined}
        >
          <legend className="sr-only">Topics</legend>
          {available.map((topic) => (
            <label key={topic.id} className="t-body flex items-center gap-3">
              <input
                type="checkbox"
                checked={chosen.includes(topic.id)}
                onChange={(event) => toggle(topic.id, event.target.checked)}
                className="size-4 flex-none accent-(--primary)"
              />
              {topic.name}
            </label>
          ))}
        </fieldset>
      )}
      {missing && (
        <p
          id={`${id}-missing`}
          role="alert"
          className="t-sm"
          style={{ color: "#b42318" }}
        >
          Tick at least one topic, or choose every issue.
        </p>
      )}
      {save.isError && (
        <p role="alert" className="t-sm" style={{ color: "#b42318" }}>
          {save.error instanceof ApiError && save.error.status === 404
            ? "This link isn't valid any more. Use the link in the newest issue."
            : problem(save.error)}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          className="site-btn"
          data-variant="accent"
          disabled={save.isPending}
          aria-busy={save.isPending || undefined}
        >
          {save.isPending ? (
            <>
              <Spinner />
              <span>Saving…</span>
            </>
          ) : (
            "Save"
          )}
        </button>
        <p
          role="status"
          className="t-sm inline-flex items-center gap-1.5"
          style={{ color: "var(--dark-text)" }}
        >
          {save.isSuccess && (
            <>
              <Check size={16} aria-hidden="true" />
              {savedNames
                ? `Saved: ${savedNames.join(", ")}.`
                : "Saved: every issue."}
            </>
          )}
        </p>
      </div>
    </form>
  );
}

export default function NewsletterPreferencesPage() {
  // Read as typed: a parsed search could turn a token of digits into a number.
  const search = useRouterState({
    select: (state) => state.location.searchStr,
  });
  const token = new URLSearchParams(search).get("token")?.trim() ?? "";
  const valid = token.length >= 16 && token.length <= 200;
  const preferences = useQuery({
    ...preferencesOptions(token),
    enabled: valid,
  });
  if (!valid || (preferences.isError && !preferences.data))
    return (
      <Shell>
        <Broken error={preferences.error} />
      </Shell>
    );
  if (!preferences.data)
    return (
      <Shell>
        <Working>Loading what you get…</Working>
      </Shell>
    );
  const { email, status } = preferences.data;
  return (
    <Shell live={false}>
      <Mark icon={<Mail size={18} />} fill="var(--sky)" />
      <Title>Choose what you get</Title>
      <Text>
        The newsletter for <Address>{email}</Address>. Change it whenever you
        like, from the link in any issue.
      </Text>
      <StatusNote token={token} status={status} />
      <PreferencesForm token={token} preferences={preferences.data} />
      {status !== "unsubscribed" && (
        <p
          className="t-sm flex items-center gap-2 border-t pt-4"
          style={{ borderColor: "var(--stroke)", color: "var(--grey)" }}
        >
          <MailX size={15} aria-hidden="true" />
          <span>
            Rather not hear from us?{" "}
            <a
              href={unsubscribeHref(token)}
              className="underline decoration-1 underline-offset-4 transition-colors hover:text-(--primary)"
              style={{ color: "var(--neutral)" }}
            >
              Unsubscribe from every email
            </a>
          </span>
        </p>
      )}
    </Shell>
  );
}
