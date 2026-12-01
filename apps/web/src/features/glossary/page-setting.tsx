/*
 * Page settings → Search and sharing (PRD 96): whether the page's text links
 * glossary terms, and the terms it doesn't. Both live on the page's root, so
 * they save and publish with the page and undo like any other change.
 */
import { useEditor } from "@craftjs/core";
import { pageTermLinkSettings } from "@repo/contracts";
import { TermLinkSettings } from "./admin/term-links";

export function PageTermLinks() {
  const { settings, actions } = useEditor((state) => ({
    settings: pageTermLinkSettings(
      state.nodes.ROOT?.data.props as Record<string, unknown> | undefined,
    ),
  }));
  return (
    <div className="grid gap-1.5 py-1.25 pl-1.25">
      <TermLinkSettings
        section={false}
        what="page"
        on={settings.termLinks !== false}
        skips={settings.termLinkSkips ?? []}
        update={(on, skips) =>
          actions.setProp("ROOT", (props: Record<string, unknown>) => {
            props.termLinks = on;
            props.termLinkSkips = skips;
          })
        }
      />
    </div>
  );
}
