import { ConfirmAction, Feedback, Panel } from "./index";
import { workshop } from "./workshop";

const keep = () => {};

export default {
  Panel: workshop(Panel, {
    states: {
      default: {
        title: "Profile",
        children: <p>Your name and photo, as your team sees them.</p>,
      },
      empty: { title: "Profile", children: null },
    },
  }),
  Feedback: workshop(Feedback, {
    states: {
      default: { notice: "Saved. Everyone sees the change now." },
      error: { error: "That email is already in use." },
      empty: {},
    },
  }),
  ConfirmAction: workshop(ConfirmAction, {
    states: {
      default: {
        title: "Delete account?",
        description: "This permanently removes your account.",
        onConfirm: keep,
        children: "Delete account",
      },
      hover: {
        title: "Delete account?",
        description: "This permanently removes your account.",
        onConfirm: keep,
        children: "Delete account",
      },
      disabled: {
        title: "Delete account?",
        description: "This permanently removes your account.",
        onConfirm: keep,
        disabled: true,
        children: "Delete account",
      },
      small: {
        title: "Remove member?",
        description: "They lose access at once.",
        onConfirm: keep,
        size: "sm",
        children: "Remove",
      },
    },
  }),
};
