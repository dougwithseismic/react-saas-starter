/*
 * The answer editor's own controls: the short-answer word count, the search
 * result preview and the topic picker that creates a topic when you type a
 * new name.
 */
import {
  type AdminTopic,
  adminTopicSchema,
  answerLimits,
  answerPath,
  countWords,
  slugFrom,
  snippetOf,
  snippetWords,
} from "@repo/contracts";
import { Badge, cn } from "@repo/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, X } from "lucide-react";
import { useId, useState } from "react";
import { post } from "../../../lib/api";
import { adminTopicsOptions } from "./queries";

/** "47 words · aim for 40–60", green inside the range. */
export function WordCount({ text }: { text: string }) {
  const words = countWords(text);
  const good = words >= snippetWords.min && words <= snippetWords.max;
  const advice =
    words === 0
      ? `aim for ${snippetWords.min}–${snippetWords.max}`
      : words < snippetWords.min
        ? `${snippetWords.min - words} short of ${snippetWords.min}`
        : words > snippetWords.max
          ? `${words - snippetWords.max} over ${snippetWords.max}`
          : "a good length";
  return (
    <span
      data-testid="short-answer-words"
      className={cn(
        "text-[11px] tabular-nums",
        good ? "text-(--fr-success,#16a34a)" : "text-muted-foreground",
        words > snippetWords.max && "text-(--fr-warning,#d97706)",
      )}
    >
      {words} {words === 1 ? "word" : "words"} · {advice}
    </span>
  );
}

/** How the answer could look in a search result. */
export function SnippetPreview({
  question,
  slug,
  shortAnswer,
}: {
  question: string;
  slug: string;
  shortAnswer: string;
}) {
  // Admin only renders in the browser; the host is the site's.
  const host = typeof window === "undefined" ? "" : window.location.host;
  const title = question || "Your question";
  return (
    <figure
      aria-label="Search result preview"
      className="grid gap-1 rounded-md border border-border bg-white p-3.5 font-[arial,sans-serif] text-[#202124]"
    >
      <span className="truncate text-[12px] text-[#4d5156]">
        {host}
        {answerPath(slug || "your-question").replaceAll("/", " › ")}
      </span>
      <span className="line-clamp-2 text-[18px] text-[#1a0dab] leading-[1.3]">
        {title.length > 60 ? `${title.slice(0, 59)}…` : title}
      </span>
      <span className="line-clamp-2 text-[13px] text-[#4d5156] leading-[1.5]">
        {shortAnswer
          ? snippetOf(shortAnswer)
          : "The short answer shows here, cut at about 155 characters."}
      </span>
    </figure>
  );
}

/** Topics as removable chips; typing filters, Enter adds or creates. */
export function TopicPicker({
  topics,
  value,
  onChange,
}: {
  topics: AdminTopic[];
  value: string[];
  onChange: (topicIds: string[]) => void;
}) {
  const id = useId();
  const queryClient = useQueryClient();
  const [text, setText] = useState("");
  const create = useMutation({
    mutationFn: (name: string) =>
      post("/api/admin/topics", adminTopicSchema, {
        name,
        slug: slugFrom(name),
      }),
    onSuccess: (topic) => {
      queryClient.setQueryData<{ topics: AdminTopic[] }>(
        adminTopicsOptions.queryKey,
        (prev) => prev && { topics: [...prev.topics, topic] },
      );
      onChange([...value, topic.id]);
      setText("");
    },
  });
  const chosen = value
    .map((topicId) => topics.find((topic) => topic.id === topicId))
    .filter((topic): topic is AdminTopic => Boolean(topic));
  const term = text.trim().toLowerCase();
  const matches = topics.filter(
    (topic) =>
      !value.includes(topic.id) &&
      (!term || topic.name.toLowerCase().includes(term)),
  );
  const exact = topics.find((topic) => topic.name.toLowerCase() === term);
  const full = value.length >= answerLimits.topicsPerAnswer;
  const add = () => {
    if (!term || full) return;
    if (exact) {
      if (!value.includes(exact.id)) onChange([...value, exact.id]);
      setText("");
    } else create.mutate(text.trim());
  };
  return (
    <div className="grid gap-2">
      {chosen.length > 0 && (
        <ul className="flex flex-wrap gap-1.5" aria-label="Chosen topics">
          {chosen.map((topic) => (
            <li
              key={topic.id}
              className="flex h-6.5 items-center gap-1 rounded-md bg-muted pr-1 pl-2 text-foreground"
            >
              {topic.name}
              <button
                type="button"
                aria-label={`Remove ${topic.name}`}
                onClick={() =>
                  onChange(value.filter((topicId) => topicId !== topic.id))
                }
                className="flex size-4.5 items-center justify-center rounded text-muted-foreground hover:text-foreground"
              >
                <X className="size-3" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {!full && (
        <div className="grid gap-1.5">
          <label htmlFor={id} className="sr-only">
            Add a topic
          </label>
          <input
            id={id}
            value={text}
            placeholder="Add a topic, or type a new one"
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                add();
              }
            }}
            className="h-7.5 rounded-md bg-input px-2 text-(--fr-input-text) outline-none placeholder:text-(--fr-input-placeholder) focus-visible:ring-2 focus-visible:ring-ring"
          />
          {(matches.length > 0 || (term && !exact)) && (
            <div className="flex flex-wrap gap-1.5">
              {matches.slice(0, 8).map((topic) => (
                <button
                  key={topic.id}
                  type="button"
                  onClick={() => {
                    onChange([...value, topic.id]);
                    setText("");
                  }}
                  className="flex h-6.5 items-center gap-1 rounded-md border border-border px-2 text-muted-foreground hover:text-foreground"
                >
                  <Plus className="size-3" />
                  {topic.name}
                </button>
              ))}
              {term && !exact && (
                <button
                  type="button"
                  disabled={create.isPending}
                  onClick={add}
                  className="flex h-6.5 items-center gap-1 rounded-md border border-border border-dashed px-2 text-foreground"
                >
                  <Plus className="size-3" />
                  Create “{text.trim()}”
                </button>
              )}
            </div>
          )}
          {create.error && (
            <span role="alert" className="text-[11px] text-destructive">
              {create.error.message}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

/** An answer's state, in the list and the editor's top bar. */
export function AnswerStatus({ status }: { status: "draft" | "published" }) {
  return status === "published" ? (
    <Badge variant="tint">Published</Badge>
  ) : (
    <Badge variant="neutral">Draft</Badge>
  );
}
