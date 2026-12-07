/*
 * Admin → Site settings → Members' home (PRD 101, part A): the address of
 * each member's own page, and where a sign-in started on the site lands:
 * members' home, the app, or back on the page they came from. A sign-in
 * that came with a page to return to (a paywall, a lesson) always goes back
 * to it. The page itself is designed in Pages, like any system page.
 */
import {
  type MembersLanding,
  membersHomeSettingsAnswerSchema,
  membersHomeSettingsSchema,
} from "@repo/contracts";
import { Alert, Button, Field, Input, SettingsCard, toast } from "@repo/ui";
import {
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useId, useState } from "react";
import type { z } from "zod";
import { Loading, QueryError } from "../../components/query-state";
import { api, post } from "../../lib/api";
import { membersLandingOptions } from "../members/queries";

type Saved = z.infer<typeof membersHomeSettingsAnswerSchema>;

export const membersHomeAdminOptions = queryOptions({
  queryKey: ["admin-site-members-home"],
  queryFn: ({ signal }) =>
    api(
      "/api/admin/site/members-home",
      membersHomeSettingsAnswerSchema,
      signal,
    ),
});

const landings: { value: MembersLanding; title: string; text: string }[] = [
  {
    value: "home",
    title: "Members' home",
    text: "Their courses, downloads, orders and membership, on your site.",
  },
  {
    value: "app",
    title: "The app",
    text: "The dashboard, as for anyone signing in to the product.",
  },
  {
    value: "back",
    title: "The page they came from",
    text: "Back where they pressed Sign in.",
  },
];

function MembersHomeForm({ saved }: { saved: Saved }) {
  const queryClient = useQueryClient();
  const id = useId();
  const [path, setPath] = useState(saved.path);
  const [landing, setLanding] = useState<MembersLanding>(saved.landing);
  const parsed = membersHomeSettingsSchema.safeParse({ path, landing });
  const changed =
    parsed.success &&
    (parsed.data.path !== saved.path || parsed.data.landing !== saved.landing);
  const save = useMutation({
    mutationFn: (input: z.infer<typeof membersHomeSettingsSchema>) =>
      post(
        "/api/admin/site/members-home",
        membersHomeSettingsAnswerSchema,
        input,
        "PUT",
      ),
    onSuccess: (next) => {
      queryClient.setQueryData(membersHomeAdminOptions.queryKey, next);
      void queryClient.invalidateQueries({
        queryKey: membersLandingOptions.queryKey,
      });
      setPath(next.path);
      setLanding(next.landing);
      toast.success(`Members' home is at ${next.path}.`);
    },
    onError: (error) => toast.error(error.message),
  });
  const pathError = parsed.success
    ? null
    : (parsed.error.issues.find((issue) => issue.path[0] === "path")?.message ??
      null);
  return (
    <form
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (parsed.success && changed) save.mutate(parsed.data);
      }}
    >
      {!saved.ready && (
        <Alert tone="warning" title="Members' home isn't on your site yet">
          Its page isn't in Pages, or isn't published. Until it is, members land
          in the app, and {saved.path} shows what it did before. Add it with
          Install site template in Pages, then publish it.
        </Alert>
      )}
      <Field
        find="membersHome.path"
        label="Address"
        htmlFor={id}
        hint="Where each member finds their own page. A page or a language can't already use it."
        error={pathError}
      >
        <Input
          id={id}
          value={path}
          placeholder="/home"
          spellCheck={false}
          autoCapitalize="none"
          autoComplete="off"
          className="max-w-72 font-mono"
          onChange={(event) => setPath(event.target.value)}
        />
      </Field>
      <fieldset data-find="membersHome.landing" className="grid gap-2">
        <legend className="mb-1.5 font-[550] text-foreground">
          After signing in from the site, members go to
        </legend>
        {landings.map((choice) => (
          <label
            key={choice.value}
            className={`flex cursor-pointer items-start gap-3 rounded-(--fr-radius) border p-3 ${
              landing === choice.value
                ? "border-(--fr-input-border-active) bg-(--fr-input)"
                : "border-border hover:bg-(--fr-input)"
            }`}
          >
            <input
              type="radio"
              name={`${id}-landing`}
              value={choice.value}
              checked={landing === choice.value}
              onChange={() => setLanding(choice.value)}
              className="mt-1 size-3.5 shrink-0 accent-(--fr-tint)"
            />
            <span className="grid gap-0.5">
              <span className="font-[550] text-foreground">{choice.title}</span>
              <span className="text-(--fr-text-muted)">{choice.text}</span>
            </span>
          </label>
        ))}
        <p className="text-(--fr-text-muted) leading-[1.6]">
          A sign-in with a page to return to, like a paywall or a lesson, always
          goes back to it. Signing in from the app opens the app, and so does
          any sign-in by an admin or the demo account.
        </p>
      </fieldset>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="submit"
          variant="secondary"
          disabled={!changed}
          loading={save.isPending}
        >
          Save members' home
        </Button>
        <Button asChild variant="ghost">
          <Link to="/admin/pages">Design it in Pages</Link>
        </Button>
      </div>
    </form>
  );
}

export function MembersHomeCard() {
  const settings = useQuery(membersHomeAdminOptions);
  return (
    <div id="members-home" className="scroll-mt-4">
      <SettingsCard
        find="membersHome"
        title="Members' home"
        description="Each signed-in member's own page on your site: where to pick up their course, their downloads, orders, membership and newsletter."
      >
        {settings.isPending ? (
          <Loading />
        ) : settings.isError ? (
          <QueryError error={settings.error} retry={() => settings.refetch()} />
        ) : (
          <MembersHomeForm
            key={settings.data.updatedAt ?? "default"}
            saved={settings.data}
          />
        )}
      </SettingsCard>
    </div>
  );
}
