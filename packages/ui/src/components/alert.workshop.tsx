import { workshop } from "../workshop";
import { Alert, Banner } from "./alert";
import { Button } from "./button";

const dismiss = () => {};

export default {
  Alert: workshop(Alert, {
    states: {
      default: {
        title: "Your trial ends in 3 days",
        children: "Add a payment method to keep your projects.",
      },
      success: {
        tone: "success",
        title: "Changes saved",
        children: "Everyone on the team sees them now.",
      },
      warning: {
        tone: "warning",
        title: "Your card expires this month",
        children: "Update it before the next invoice.",
        action: (
          <Button size="sm" variant="secondary">
            Update card
          </Button>
        ),
      },
      error: {
        tone: "danger",
        title: "The payment failed",
        children: "Your bank declined it. Try another card.",
        onDismiss: dismiss,
      },
      neutral: {
        tone: "neutral",
        children: "Nothing has changed since Monday.",
      },
      promo: {
        tone: "promo",
        title: "New: scheduled publishing",
        children: "Pick a date and the page goes live on its own.",
      },
    },
  }),
  Banner: workshop(Banner, {
    states: {
      default: {
        children: "Your trial ends in 3 days.",
        action: <a href="#billing">Add a card</a>,
        onDismiss: dismiss,
      },
      warning: { tone: "warning", children: "Scheduled maintenance tonight." },
      error: { tone: "danger", children: "Your last payment failed." },
      promo: { tone: "promo", children: "Scheduled publishing is here." },
    },
  }),
};
