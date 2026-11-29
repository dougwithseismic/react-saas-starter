/*
 * Attaches Style panels to every block, for the two editors only: the page,
 * the layout primitives (layout-panel.tsx) and the site's section blocks
 * (generated from their fields). Blocks don't import their panels, so the
 * public site never downloads them.
 */
import type { UserComponent } from "@craftjs/core";
import { SchemaSettings } from "../site/kit/fields";
import type { BlockSchema } from "../site/kit/ui";
import { primitives } from "../site/primitives";
import { resolver } from "../site/resolver";
import { PrimitivePanel } from "./layout-panel";
import { PageSettingsPanel } from "./settings";

type Block = UserComponent<never> & { schema?: BlockSchema };

for (const [name, component] of Object.entries(resolver) as [string, Block][]) {
  const craft = component.craft ?? {};
  let settings: () => React.ReactNode;
  if (name === "Page") settings = PageSettingsPanel;
  else if (name in primitives) settings = () => <PrimitivePanel name={name} />;
  else if (component.schema) {
    const { label, fields, bound } = component.schema;
    settings = () => (
      <SchemaSettings title={label} fields={fields} bound={bound} />
    );
  } else continue;
  component.craft = { ...craft, related: { ...craft.related, settings } };
}

export { resolver };
