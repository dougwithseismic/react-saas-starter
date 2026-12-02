import { Inbox } from "lucide-react";
import { workshop } from "../workshop";
import { Button } from "./button";
import {
  EmptyState,
  Kbd,
  Progress,
  ProgressRing,
  Skeleton,
  Spinner,
} from "./feedback";

export default {
  Spinner: workshop(Spinner, {
    states: {
      default: {},
      large: { className: "size-6", label: "Loading" },
    },
  }),
  Skeleton: workshop(Skeleton, {
    states: {
      default: { className: "h-4 w-48" },
      card: { className: "h-24 w-full max-w-80 rounded-xl" },
    },
  }),
  Progress: workshop(Progress, {
    states: {
      default: { value: 40, label: "Uploading" },
      success: { value: 100, tone: "success", label: "Uploaded" },
      warning: { value: 85, tone: "warning", label: "Storage used" },
      error: { value: 98, tone: "destructive", label: "Storage used" },
      loading: { label: "Working" },
      empty: { value: 0, label: "Not started" },
    },
  }),
  ProgressRing: workshop(ProgressRing, {
    states: {
      default: { value: 60, label: "Profile complete" },
      label: { value: 60, size: 56, label: "Profile", children: "60%" },
      done: { value: 100, label: "Profile complete" },
      empty: { value: 0, label: "Profile complete" },
    },
  }),
  EmptyState: workshop(EmptyState, {
    states: {
      default: {
        icon: <Inbox />,
        title: "No messages yet",
        description: "When someone writes to you, it shows here.",
        action: <Button>Write one</Button>,
      },
      secondary: {
        icon: <Inbox />,
        title: "Nothing matches",
        description: "Try a shorter search.",
        action: <Button variant="secondary">Clear the search</Button>,
        secondary: <Button variant="link">Read the guide</Button>,
      },
      empty: { title: "Nothing here" },
    },
  }),
  Kbd: workshop(Kbd, {
    states: { default: { children: "⌘K" }, word: { children: "Esc" } },
  }),
};
