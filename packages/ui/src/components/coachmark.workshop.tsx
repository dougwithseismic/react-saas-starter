import { workshop } from "../workshop";
import { Button } from "./button";
import { Coachmark, CoachmarkProgress } from "./coachmark";

const footer = (
  <>
    <Button variant="ghost" size="sm">
      Skip
    </Button>
    <Button size="sm">Next</Button>
  </>
);

export default {
  Coachmark: workshop(Coachmark, {
    states: {
      default: {
        title: "Publish when you're ready",
        step: { number: 2, total: 5 },
        footer,
        children: "Changes stay in your draft until you publish them.",
      },
      centered: {
        layout: "centered",
        title: "Welcome to your workspace",
        footer,
        children: "A two-minute tour of what's where.",
      },
      sheet: {
        layout: "sheet",
        title: "Swipe to see more",
        step: { number: 1, total: 3 },
        footer,
        children: "Each card is one of your projects.",
      },
      actions: {
        title: "Connect your domain",
        footer,
        actions: (
          <Button variant="link" size="sm">
            Read the guide
          </Button>
        ),
        children: "Your site goes live on your own address.",
      },
    },
  }),
  CoachmarkProgress: workshop(CoachmarkProgress, {
    states: {
      default: { number: 2, total: 5 },
      first: { number: 1, total: 3 },
      last: { number: 5, total: 5 },
    },
  }),
};
