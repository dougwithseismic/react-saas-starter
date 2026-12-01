/*
 * A paywall's Design part in the Overlay tab (PRD 94). A paywall opens
 * where a lock asks for it, so it has none of a popup's opening, audience,
 * frequency or closing: only how it shows (in place of what's locked, or
 * over the page), its fade and width, the backdrop over the page, and
 * whether it's the paywall locks show when they don't choose one.
 */
import {
  type OverlaySettings,
  type PaywallDisplay,
  paywallDisplayLabels,
  paywallDisplays,
} from "@repo/contracts";
import { toast } from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import {
  paywallsOptions,
  standInWords,
  useSetDefaultPaywall,
} from "../paywalls/queries";
import { Note } from "./effects-panel";
import { Choice, NumberField, Problem, Toggle } from "./overlay-fields";

const displayOptions = paywallDisplays.map(
  (display) => [display, paywallDisplayLabels[display]] as const,
);

/** Whether this paywall is the site's default, and making it so. */
function DefaultToggle({ id, readOnly }: { id: string; readOnly: boolean }) {
  const list = useQuery(paywallsOptions);
  const setDefault = useSetDefaultPaywall();
  const mine = list.data?.paywalls.find((paywall) => paywall.id === id);
  const isDefault = mine?.isDefault ?? false;
  if (!list.data) return null;
  return (
    <>
      <Toggle
        label="The site's default"
        checked={isDefault}
        onChange={(on) => {
          if (readOnly || setDefault.isPending) return;
          setDefault.mutate(on ? id : null, {
            onSuccess: () =>
              toast.success(
                on
                  ? "Locks without their own paywall show this one"
                  : "Locks without their own paywall show the first published one",
              ),
            onError: (error) => toast.error(error.message),
          });
        }}
      />
      <Note>
        {mine?.status === "draft"
          ? `Draft: visitors see ${standInWords(list.data.paywalls, id)} until you publish.`
          : isDefault
            ? "Every lock that doesn't choose a paywall shows this one."
            : "Locks show it when they choose it in their settings."}{" "}
        Takes effect at once, without publishing.
      </Note>
    </>
  );
}

export function PaywallDesign({
  id,
  settings,
  readOnly,
  set,
  setWidth,
  problem,
  backdrop,
}: {
  /** The paywall's page id. */
  id: string;
  settings: OverlaySettings;
  readOnly: boolean;
  set: (paywall: OverlaySettings["paywall"]) => void;
  setWidth: (width: number) => void;
  problem: (path: string) => string | undefined;
  /** The backdrop's rows, drawn by the Overlay tab. */
  backdrop: ReactNode;
}) {
  const { paywall } = settings;
  return (
    <>
      <Choice<PaywallDisplay>
        label="Shows"
        value={paywall.display}
        options={displayOptions}
        onChange={(display) => set({ ...paywall, display })}
      />
      <Note>
        {paywall.display === "inline"
          ? "In place of what's locked, in the page's flow."
          : "Over the page, which stays faded behind it. It can't be closed; it goes when the visitor has access."}
      </Note>
      {paywall.display === "inline" && (
        <Toggle
          label="Fade what's above it"
          checked={paywall.fade}
          onChange={(fade) => set({ ...paywall, fade })}
        />
      )}
      <Problem>{problem("paywall")}</Problem>
      <NumberField
        label="Width"
        unit="px"
        value={settings.width}
        onCommit={setWidth}
      />
      <Problem>{problem("width")}</Problem>
      {paywall.display === "page" && backdrop}
      <h4 className="px-2.5 pt-2.5 pb-1 font-[550] text-[11px] text-(--fr-text-muted)">
        Where it shows
      </h4>
      <DefaultToggle id={id} readOnly={readOnly} />
      <Note>
        Lock a page in its Page settings, a folder from Admin → Pages, or a
        section with the Locked block.{" "}
        <Link
          to="/admin/overlays/$overlayId"
          params={{ overlayId: id }}
          className="underline underline-offset-2"
        >
          See its results
        </Link>
      </Note>
    </>
  );
}
