import { workshop } from "../workshop";
import {
  Segmented,
  SegmentedItem,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "./tabs";

const panels = (
  <>
    <TabsList>
      <TabsTrigger value="general">General</TabsTrigger>
      <TabsTrigger value="members">Members</TabsTrigger>
      <TabsTrigger value="billing" disabled>
        Billing
      </TabsTrigger>
    </TabsList>
    <TabsContent value="general">
      Your workspace's name and address.
    </TabsContent>
    <TabsContent value="members">Everyone who can sign in.</TabsContent>
  </>
);

const periods = (
  <>
    <SegmentedItem value="day">Day</SegmentedItem>
    <SegmentedItem value="week">Week</SegmentedItem>
    <SegmentedItem value="month">Month</SegmentedItem>
  </>
);

export default {
  Tabs: workshop(Tabs, {
    parts: ["TabsList", "TabsTrigger", "TabsContent"],
    states: {
      default: { defaultValue: "general", children: panels },
      second: { defaultValue: "members", children: panels },
      hover: { defaultValue: "general", children: panels },
      focus: { defaultValue: "general", children: panels },
    },
  }),
  Segmented: workshop(Segmented, {
    parts: ["SegmentedItem"],
    states: {
      default: {
        type: "single",
        defaultValue: "week",
        "aria-label": "Period",
        className: "w-64",
        children: periods,
      },
      hover: {
        type: "single",
        defaultValue: "week",
        "aria-label": "Period",
        className: "w-64",
        children: periods,
      },
      focus: {
        type: "single",
        defaultValue: "week",
        "aria-label": "Period",
        className: "w-64",
        children: periods,
      },
      disabled: {
        type: "single",
        defaultValue: "week",
        disabled: true,
        "aria-label": "Period",
        className: "w-64",
        children: periods,
      },
    },
  }),
};
