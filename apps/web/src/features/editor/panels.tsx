/*
 * Attaches Style panels to every block, for the two editors only: the page,
 * the layout primitives (layout-panel.tsx), the site's section blocks
 * (generated from their fields), components' instances (PRD 78) and the
 * buyer's blocks from code (PRD 105, part C2, from their schemas). Blocks
 * don't import their panels, so the public site never downloads them.
 */
import type { UserComponent } from "@craftjs/core";
import {
  appBlockName,
  componentInstanceBlock,
  siteBlockNames,
} from "@repo/contracts";
import { SchemaSettings } from "../site/kit/fields";
import type { BlockSchema } from "../site/kit/ui";
import { primitives } from "../site/primitives";
import { resolver } from "../site/resolver";
import { AppBlockPanel } from "./app-block-panel";
import { InstancePanel } from "./components/panel";
import { PrimitivePanel, SectionLayoutPanel } from "./layout-panel";
import { PageSettingsPanel } from "./settings";

type Block = UserComponent<never> & { schema?: BlockSchema };
// Site sections get their own layout at each breakpoint (PRD 77, part B).
const sections = new Set<string>(siteBlockNames);

for (const [name, component] of Object.entries(resolver) as [string, Block][]) {
  const craft = component.craft ?? {};
  let settings: () => React.ReactNode;
  if (name === "Page") settings = PageSettingsPanel;
  // A component's instance (PRD 78): its variant, props and overrides.
  else if (name === componentInstanceBlock) settings = InstancePanel;
  // A block from code (PRD 105, part C2): made from its props' schema.
  else if (name === appBlockName) settings = AppBlockPanel;
  else if (name in primitives) settings = () => <PrimitivePanel name={name} />;
  else if (component.schema) {
    const { label, fields, bound } = component.schema;
    const layout = sections.has(name);
    settings = () => (
      <>
        <SchemaSettings title={label} fields={fields} bound={bound} />
        {layout && <SectionLayoutPanel />}
      </>
    );
  } else continue;
  component.craft = { ...craft, related: { ...craft.related, settings } };
}

export { resolver };
