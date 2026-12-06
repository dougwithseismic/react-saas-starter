/*
 * Replace everywhere (PRD 131, part B): give one file's uses to another
 * file of the same kind. Pick the other file, see every place that will
 * change, the places to change by hand and anything that refuses it, then
 * confirm. The server does it in one step.
 */
import {
  type MediaAsset,
  mediaReplacePlanSchema,
  mediaReplaceUsesResultSchema,
} from "@repo/contracts";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  toast,
} from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Replace } from "lucide-react";
import { useState } from "react";
import { api, post } from "../../lib/api";
import { plural } from "../experiments/queries";
import { MediaPicker } from "./picker";
import { mediaKey } from "./queries";
import { UsageList } from "./usage";

export function ReplaceEverywhere({ asset }: { asset: MediaAsset }) {
  const queryClient = useQueryClient();
  const [picking, setPicking] = useState(false);
  const [other, setOther] = useState<MediaAsset | null>(null);
  const address = `/api/admin/media/${encodeURIComponent(asset.id)}/uses/replace`;
  const plan = useQuery({
    queryKey: [...mediaKey, "replace-plan", asset.id, other?.id],
    queryFn: ({ signal }) =>
      api(
        `${address}?with=${encodeURIComponent(other?.id ?? "")}`,
        mediaReplacePlanSchema,
        signal,
      ),
    enabled: other !== null,
    // Asked each time the dialog opens.
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });
  const replace = useMutation({
    mutationFn: () =>
      post(address, mediaReplaceUsesResultSchema, { with: other?.id }),
    onSuccess: ({ changed, left }) => {
      toast.success(
        `Replaced in ${plural(changed.length, "place")}${left.length ? `. ${plural(left.length, "place")} still ${left.length === 1 ? "uses" : "use"} ${asset.filename}` : ""}`,
      );
      setOther(null);
      void queryClient.invalidateQueries({ queryKey: mediaKey });
    },
    onError: (error) => toast.error(error.message),
  });
  const data = plan.data;
  const blocked = (data?.blocked.length ?? 0) > 0;
  const changes = data?.rewritten.length ?? 0;
  // Changed, and still naming the file another way: in both lists.
  const partly = new Set(
    (data?.rewritten ?? [])
      .map((usage) => `${usage.type}:${usage.id}`)
      .filter((key) =>
        data?.manual.some((usage) => `${usage.type}:${usage.id}` === key),
      ),
  );
  return (
    <>
      <Button variant="secondary" onClick={() => setPicking(true)}>
        <Replace />
        Replace everywhere…
      </Button>
      <p className="text-[11px] text-muted-foreground">
        Puts another library file in every place this one is used.
      </p>
      <MediaPicker
        open={picking}
        onOpenChange={setPicking}
        kind={asset.kind}
        // Not itself, and not a private file (a member's own): a page can't
        // show one.
        offer={(each) => each.id !== asset.id && each.visibility === "public"}
        onPick={(picked) => {
          setPicking(false);
          if (picked.id === asset.id)
            toast.error("Pick a different file to replace it with");
          else setOther(picked);
        }}
      />
      {other && (
        <Dialog open onOpenChange={(open) => !open && setOther(null)}>
          <DialogContent>
            <div className="grid gap-1">
              <DialogTitle>
                Replace {asset.filename} with {other.filename}?
              </DialogTitle>
              <DialogDescription>
                Every place under "Will change" shows {other.filename} instead,
                straight away, on drafts and published pages alike.{" "}
                {asset.filename} stays in the library. A page, component, form,
                answer, glossary term, course, newsletter post, product or
                category (or a translation of one) that's open in an editor
                elsewhere is refused its next save until it's reloaded, so it
                can't put the old file back. Nothing else checks: reload any
                other admin tab you have open before you save there. An older
                version of a page restored later shows {other.filename} too.
                There's no undo: replacing the other way round would also move
                the places that already used {other.filename}.
              </DialogDescription>
            </div>
            {plan.isPending ? (
              <p className="text-muted-foreground">Checking where it's used…</p>
            ) : plan.isError ? (
              <p role="alert" className="text-destructive">
                Couldn't check where it's used, so nothing can be replaced yet.{" "}
                {plan.error.message}
              </p>
            ) : (
              data && (
                <div className="-mx-1 grid max-h-[50vh] gap-3 overflow-y-auto px-1">
                  {blocked && (
                    <section className="grid gap-1">
                      <h3 className="font-[550] text-destructive">
                        Waiting for review
                      </h3>
                      <p className="text-muted-foreground">
                        An agent's change is waiting on a place this file is
                        used. Approve or dismiss it first, then replace.
                      </p>
                      <UsageList
                        label="Waiting for review"
                        usages={data.blocked}
                      />
                    </section>
                  )}
                  <section className="grid gap-1">
                    <h3 className="font-[550] text-foreground">
                      {changes
                        ? `Will change (${changes})`
                        : "Nothing to change"}
                    </h3>
                    {changes ? (
                      <UsageList
                        label="Places that will change"
                        usages={data.rewritten.map((usage) =>
                          partly.has(`${usage.type}:${usage.id}`)
                            ? { ...usage, title: `${usage.title} (in part)` }
                            : usage,
                        )}
                      />
                    ) : (
                      <p className="text-muted-foreground">
                        No place uses {asset.filename} by an address that can be
                        replaced.
                      </p>
                    )}
                  </section>
                  {data.manual.length > 0 && (
                    <section className="grid gap-1">
                      <h3 className="font-[550] text-foreground">
                        Change these by hand ({data.manual.length})
                      </h3>
                      <p className="text-muted-foreground">
                        These keep the file in a way that isn't replaced for
                        you: someone's own post, a record of an order or a send,
                        a file kept by id, or the docs. A place that changes in
                        part is in both lists, for what's left.
                      </p>
                      <UsageList
                        label="Places to change by hand"
                        usages={data.manual}
                      />
                    </section>
                  )}
                </div>
              )
            )}
            <DialogFooter>
              <Button variant="secondary" onClick={() => setOther(null)}>
                Cancel
              </Button>
              <Button
                loading={replace.isPending}
                disabled={!data || blocked || changes === 0}
                onClick={() => replace.mutate()}
              >
                {changes ? `Replace in ${plural(changes, "place")}` : "Replace"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
