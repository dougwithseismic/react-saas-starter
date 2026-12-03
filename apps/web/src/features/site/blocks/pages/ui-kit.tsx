/*
 * UiKit (PRD 108, part C2): the app's UI kit, live, on a site page (/ui-kit
 * in the template). The gallery (ui-kit-gallery.tsx) loads on its own, with
 * the workshop's entries, so no other page pays for them: the server and
 * the first paint draw a placeholder, and the gallery replaces it once the
 * page is running. Only the labels around the components are editable.
 */
import { lazy, Suspense } from "react";
import { useHydrated } from "../../../../lib/ssr";
import { useEditing } from "../../kit/editable";
import { defineBlock } from "../../kit/ui";
import { cx, PAD_Y, Section, WRAP } from "./shared";

const Gallery = lazy(() => import("./ui-kit-gallery"));

export type UiKitProps = {
  light?: string;
  dark?: string;
  jump?: string;
  /** In the editor, where the components don't draw. */
  drawing?: string;
};

function UiKitView({
  light = "Light",
  dark = "Dark",
  jump = "Jump to",
  drawing = "",
}: UiKitProps) {
  const editing = useEditing();
  const hydrated = useHydrated();
  const waiting = <div className="min-h-[60vh]" aria-busy="true" />;
  return (
    <Section className={cx("bg-white", PAD_Y)}>
      <div className={WRAP} style={{ color: "var(--dark-text)" }}>
        {hydrated ? (
          <Suspense fallback={waiting}>
            <Gallery
              labels={{ light, dark, jump, drawing }}
              editing={editing}
            />
          </Suspense>
        ) : (
          waiting
        )}
      </div>
    </Section>
  );
}

export const UiKit = defineBlock(UiKitView, {
  label: "UI kit",
  fields: [
    { type: "text", key: "light", label: "Light theme button" },
    { type: "text", key: "dark", label: "Dark theme button" },
    { type: "text", key: "jump", label: "Before the groups' links" },
    { type: "text", key: "drawing", label: "In the editor, under each name" },
  ],
});
