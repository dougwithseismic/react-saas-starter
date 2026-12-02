import { File, Folder, Plus, Settings } from "lucide-react";
import { workshop } from "../workshop";
import { Button } from "./button";
import {
  FloatingToolbar,
  PanelBlock,
  PanelRow,
  PanelSection,
  PropertyRow,
  SearchField,
  SettingsCard,
  SettingsPage,
  SidePanel,
  TopBar,
} from "./chrome";
import { Input, Switch } from "./form";

const add = () => {};
const rows = (
  <>
    <PanelRow icon={<Folder />} label="Pages" expandable expanded />
    <PanelRow icon={<File />} label="Home" depth={1} selected />
    <PanelRow icon={<File />} label="Pricing" depth={1} />
  </>
);

export default {
  TopBar: workshop(TopBar, {
    states: {
      default: {
        start: <strong>Acme</strong>,
        center: <span>Home page</span>,
        end: <Button size="sm">Publish</Button>,
      },
      stacked: {
        stack: true,
        start: <strong>Acme</strong>,
        end: (
          <>
            <Button size="sm" variant="secondary">
              Preview
            </Button>
            <Button size="sm">Publish</Button>
          </>
        ),
      },
    },
  }),
  SidePanel: workshop(SidePanel, {
    parts: ["PanelBlock"],
    frame: (children) => <div className="flex h-80">{children}</div>,
    states: {
      default: {
        children: (
          <PanelSection title="Layers">
            <PanelBlock>{rows}</PanelBlock>
          </PanelSection>
        ),
      },
      right: {
        side: "right",
        children: (
          <PanelSection title="Properties">
            <PropertyRow label="Width">
              <Input defaultValue="1200" />
            </PropertyRow>
          </PanelSection>
        ),
      },
    },
  }),
  SearchField: workshop(SearchField, {
    states: {
      default: { placeholder: "Search…", "aria-label": "Search" },
      focus: { placeholder: "Search…", "aria-label": "Search" },
      filled: { defaultValue: "Pricing", "aria-label": "Search" },
      disabled: {
        placeholder: "Search…",
        "aria-label": "Search",
        disabled: true,
      },
    },
  }),
  PanelSection: workshop(PanelSection, {
    states: {
      default: { title: "Pages", children: rows },
      action: {
        title: "Pages",
        action: <Plus />,
        actionLabel: "Add a page",
        onAction: add,
        children: rows,
      },
      empty: { title: "Components" },
    },
  }),
  PanelRow: workshop(PanelRow, {
    states: {
      default: { icon: <File />, label: "Home" },
      hover: { icon: <File />, label: "Home" },
      focus: { icon: <File />, label: "Home" },
      active: { icon: <File />, label: "Home", active: true },
      selected: { icon: <File />, label: "Home", selected: true },
      nested: {
        icon: <Folder />,
        label: "Blog",
        depth: 1,
        expandable: true,
        expanded: false,
        trailing: <span>12</span>,
      },
      disabled: { icon: <Settings />, label: "Settings", disabled: true },
    },
  }),
  PropertyRow: workshop(PropertyRow, {
    states: {
      default: { label: "Width", children: <Input defaultValue="1200" /> },
      toggle: { label: "Visible", children: <Switch defaultChecked /> },
    },
  }),
  FloatingToolbar: workshop(FloatingToolbar, {
    frame: (children) => <div className="relative h-24">{children}</div>,
    states: {
      default: {
        children: (
          <>
            <Button size="sm" variant="ghost">
              Undo
            </Button>
            <Button size="sm">Save</Button>
          </>
        ),
      },
    },
  }),
  SettingsPage: workshop(SettingsPage, {
    parts: ["SettingsCard"],
    states: {
      default: {
        title: "Workspace",
        description: "Your workspace's name and address.",
        actions: <Button size="sm">Save</Button>,
        children: (
          <SettingsCard
            title="General"
            description="Shown to everyone you invite."
          >
            <PropertyRow label="Name">
              <Input defaultValue="Acme" />
            </PropertyRow>
          </SettingsCard>
        ),
      },
      empty: { title: "Workspace" },
    },
  }),
};
