import { workshop } from "../workshop";
import { Button } from "./button";
import { Checklist, type ChecklistItem, Steps } from "./steps";

const steps = ["Account", "Workspace", "Invite", "Done"];
const items: ChecklistItem[] = [
  { id: "account", title: "Make an account", done: true },
  {
    id: "domain",
    title: "Connect your domain",
    description: "Your site goes live on your own address.",
    done: false,
    action: (
      <Button size="sm" variant="secondary">
        Connect
      </Button>
    ),
  },
  { id: "invite", title: "Invite your team", done: false },
];

export default {
  Steps: workshop(Steps, {
    states: {
      default: { steps, current: 1 },
      first: { steps, current: 0 },
      done: { steps, current: steps.length - 1 },
    },
  }),
  Checklist: workshop(Checklist, {
    states: {
      default: {
        title: "Get started",
        description: "A few things to set up first.",
        items,
      },
      done: {
        title: "Get started",
        items: items.map((item) => ({ ...item, done: true })),
      },
      empty: { title: "Get started", items: [] },
    },
  }),
};
