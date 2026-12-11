/*
 * An item's Page design (PRD 155, part C; PRD 156, part A2), in the event
 * editor, the product editor and a category's dialog: which design its
 * page is drawn with, as a small live preview filled in with this item, a
 * select of the source's designs ("Default (…)" first), Edit design (the
 * page editor, previewing this item), Preview (its page) and All designs.
 * A choice is saved at once, on its own: it isn't part of the item's form.
 * A source can ask first (a series' date: which dates take it).
 */
import { designSources } from "@repo/contracts";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogTitle,
  Button,
  Field,
  SettingsCard,
  toast,
} from "@repo/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ExternalLink, LayoutTemplate, Pencil } from "lucide-react";
import { type ReactNode, useId, useState } from "react";
import { PagePreview } from "../design/preview";
import { selectClass } from "../events/admin/shared";
import { useReadOnly } from "../store/admin/shared";
import { designsLink } from "./link";
import {
  type Design,
  type DesignKind,
  type DesignUser,
  useRefreshDesigns,
} from "./queries";

/** The select's value for the default: no design of its own. */
const followDefault = "";

type Props<D extends Design, U extends DesignUser, Extra> = {
  kind: DesignKind<D, U, Extra>;
  /** Null for an item not saved yet: it starts on the default. */
  item: { id: string; slug: string | null; designId?: string | null } | null;
  /** What a choice takes besides the design: a date's which dates. */
  extra: Extra;
  /**
   * A line about a split test, shown beside the draft-design hint when both
   * apply, or in place of the default hint while a test is on: a product in
   * a test of its own page shows the Product page whatever it chose; a
   * course whose page is in a test leaves it with another design.
   */
  note?: string;
  /**
   * Given, a choice asks first, with this in the dialog: the choice's extra
   * and a way to change it.
   */
  ask?: (extra: Extra, change: (extra: Extra) => void) => ReactNode;
};

/** The Page design card, as the event and product editors show it. */
export function PageDesignCard<D extends Design, U extends DesignUser, Extra>(
  props: Props<D, U, Extra>,
) {
  const { one } = designSources[props.kind.source];
  return (
    <SettingsCard
      title="Page design"
      description={`How this ${one}'s page looks. Designs are made in the page editor with the ${one}'s fields.`}
    >
      <PageDesign {...props} />
    </SettingsCard>
  );
}

/** The card's insides, for a dialog's own field (a category's). */
export function PageDesign<D extends Design, U extends DesignUser, Extra>({
  kind,
  item,
  extra,
  note,
  ask,
}: Props<D, U, Extra>) {
  const id = useId();
  const readOnly = useReadOnly();
  const refresh = useRefreshDesigns(kind);
  const words = designSources[kind.source];
  const designs = useQuery(kind.api.options);
  const slug = item?.slug ?? undefined;
  const fill = kind.useFill(slug);
  // A choice that asks first waits for its answer.
  type Choice = { designId: string | null; extra: Extra };
  const [asking, setAsking] = useState<Choice | null>(null);
  const choose = useMutation({
    mutationFn: (choice: Choice) =>
      kind.choose(item?.id ?? "", choice.designId, choice.extra),
    onSuccess: (chosen) => {
      refresh();
      const name = nameOf(chosen.designId, "the design");
      toast.success(
        kind.chosenText?.(chosen, name) ?? `This ${words.one} uses ${name} now`,
      );
    },
    onError: (failure) => toast.error(failure.message),
  });

  const list = designs.data?.designs ?? [];
  const nameOf = (designId: string | null, unknown: string) =>
    designId
      ? (list.find((design) => design.id === designId)?.title ?? unknown)
      : "the default";
  const fallback = list.find((design) => design.isDefault);
  // Its own design while it's there; one deleted since reads as Default.
  const own = list.find((design) => design.id === item?.designId) ?? null;
  const value = choose.isPending
    ? (choose.variables.designId ?? followDefault)
    : (own?.id ?? followDefault);
  const picked = list.find((design) => design.id === value) ?? null;
  // What its page shows: a draft design's items show the default.
  const shown = picked?.published ? picked : fallback;
  // Edit design opens the one chosen, a draft too: finishing it is why.
  const editing = picked ?? fallback;
  const pick = (next: string) => {
    const designId = next || null;
    if (!item || designId === (own?.id ?? null)) return;
    if (ask) setAsking({ designId, extra });
    else choose.mutate({ designId, extra });
  };

  const draftHint =
    item && picked && !picked.published
      ? `${picked.title} is a draft: this ${words.one} shows ${fallback?.title ?? "the default"} until it's published.`
      : null;
  const defaultHint = !item
    ? `Save the ${words.one} first, then choose its design. It starts on the default.`
    : picked
      ? `Editing a design changes the page of every ${words.one} that uses it.`
      : "Follows the default, whichever design that is later.";
  const hint = !item ? (
    defaultHint
  ) : draftHint && note ? (
    <span className="grid gap-1">
      <span>{draftHint}</span>
      <span>{note}</span>
    </span>
  ) : (
    note || draftHint || defaultHint
  );

  return (
    <div
      {...{ [`data-${kind.source}-design-card`]: "" }}
      className="grid gap-3.5 sm:grid-cols-[176px_1fr] sm:items-start"
    >
      <div className="overflow-hidden rounded-(--fr-radius) border border-(--fr-card-border)">
        {shown ? (
          <PagePreview
            pageId={shown.id}
            title={shown.title}
            width={176}
            {...fill}
          />
        ) : (
          <div className="grid aspect-[16/10] place-content-center bg-muted text-(--fr-text-muted)">
            <LayoutTemplate aria-hidden className="size-5" />
          </div>
        )}
      </div>
      <div className="grid min-w-0 gap-3">
        <Field label="Design" htmlFor={id} hint={hint}>
          <select
            id={id}
            className={selectClass}
            value={value}
            disabled={!item || readOnly || choose.isPending || !designs.data}
            onChange={(change) => pick(change.target.value)}
          >
            <option value={followDefault}>
              Default ({fallback?.title ?? words.page})
            </option>
            {list
              // The source's own page isn't chosen by name: picked, it's
              // the default (the server stores it so), which offers it.
              .filter(
                (design) => design.slug !== words.base || design.id === own?.id,
              )
              .map((design) => (
                <option key={design.id} value={design.id}>
                  {design.title}
                  {design.published ? "" : " (draft)"}
                </option>
              ))}
          </select>
        </Field>
        <div className="flex flex-wrap gap-2">
          {editing && (
            <Button asChild variant="secondary" size="sm">
              <Link
                to="/admin/pages/$pageId/edit"
                params={{ pageId: editing.id }}
                search={slug ? kind.previewing(slug) : {}}
              >
                <Pencil />
                Edit design
              </Link>
            </Button>
          )}
          {slug && (
            <Button asChild variant="secondary" size="sm">
              <a href={kind.pathOf(slug)} target="_blank" rel="noreferrer">
                <ExternalLink />
                Preview
                <span className="sr-only">(opens in a new tab)</span>
              </a>
            </Button>
          )}
          <Button asChild variant="ghost" size="sm">
            {designsLink(kind.source, "All designs")}
          </Button>
        </div>
      </div>
      {ask && (
        <AlertDialog
          open={!!asking}
          onOpenChange={(open) => !open && setAsking(null)}
        >
          <AlertDialogContent>
            <AlertDialogTitle>
              Use {nameOf(asking?.designId ?? null, "this design")} for…
            </AlertDialogTitle>
            {asking &&
              ask(asking.extra, (next) =>
                setAsking({ ...asking, extra: next }),
              )}
            <div className="flex justify-end gap-2.5">
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction
                onClick={() => {
                  if (asking) choose.mutate(asking);
                  setAsking(null);
                }}
              >
                Use it
              </AlertDialogAction>
            </div>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </div>
  );
}
