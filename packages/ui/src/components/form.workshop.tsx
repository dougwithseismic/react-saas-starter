import { Building2, Mail, User } from "lucide-react";
import { workshop } from "../workshop";
import { Button } from "./button";
import {
  Checkbox,
  CheckboxField,
  Field,
  Input,
  InputGroup,
  Label,
  OtpInput,
  PasswordInput,
  PasswordStrength,
  PrefixedInput,
  RadioCards,
  Switch,
  Textarea,
} from "./form";

const email = { placeholder: "you@example.com", "aria-label": "Email" };
const plans = [
  {
    value: "personal",
    label: "Personal",
    description: "Just you, on one site.",
    icon: <User />,
  },
  {
    value: "team",
    label: "Team",
    description: "Up to ten people.",
    icon: <Building2 />,
    badge: "Popular",
  },
];

export default {
  Input: workshop(Input, {
    states: {
      default: email,
      hover: email,
      focus: email,
      filled: { ...email, defaultValue: "ada@example.com" },
      disabled: { ...email, disabled: true },
      error: { ...email, defaultValue: "ada@", "aria-invalid": true },
      large: { ...email, inputSize: "lg" },
      "large-focus": { ...email, inputSize: "lg" },
    },
    force: { "large-focus": ["focus"] },
  }),
  InputGroup: workshop(InputGroup, {
    states: {
      default: { ...email, leading: <Mail /> },
      focus: { ...email, leading: <Mail /> },
      trailing: { ...email, trailing: <span>@example.com</span> },
      large: { ...email, leading: <Mail />, inputSize: "lg" },
    },
  }),
  PasswordInput: workshop(PasswordInput, {
    states: {
      default: { "aria-label": "Password", defaultValue: "correct horse" },
      focus: { "aria-label": "Password", defaultValue: "correct horse" },
      empty: { "aria-label": "Password", placeholder: "Password" },
      large: { "aria-label": "Password", inputSize: "lg" },
    },
  }),
  PasswordStrength: workshop(PasswordStrength, {
    states: {
      default: { password: "correct horse battery" },
      weak: { password: "abc" },
      empty: { password: "" },
    },
  }),
  Textarea: workshop(Textarea, {
    states: {
      default: { placeholder: "Tell us more…", "aria-label": "Message" },
      focus: { placeholder: "Tell us more…", "aria-label": "Message" },
      filled: {
        "aria-label": "Message",
        defaultValue: "We'd like to move our site over before March.",
      },
      disabled: { "aria-label": "Message", disabled: true },
    },
  }),
  Label: workshop(Label, {
    states: { default: { children: "Email address" } },
  }),
  Field: workshop(Field, {
    states: {
      default: {
        label: "Email",
        hint: "We never share it.",
        children: <Input {...email} />,
      },
      error: {
        label: "Email",
        error: "That isn't an email address.",
        children: <Input {...email} defaultValue="ada@" aria-invalid />,
      },
      optional: {
        label: "Company",
        optional: true,
        labelAction: (
          <Button variant="link" size="sm">
            Why?
          </Button>
        ),
        children: <Input aria-label="Company" />,
      },
    },
  }),
  Switch: workshop(Switch, {
    states: {
      default: { "aria-label": "Email me" },
      on: { "aria-label": "Email me", defaultChecked: true },
      focus: { "aria-label": "Email me" },
      disabled: { "aria-label": "Email me", disabled: true },
    },
  }),
  Checkbox: workshop(Checkbox, {
    states: {
      default: { "aria-label": "Remember me" },
      checked: { "aria-label": "Remember me", defaultChecked: true },
      mixed: { "aria-label": "Select all", checked: "indeterminate" },
      focus: { "aria-label": "Remember me" },
      disabled: { "aria-label": "Remember me", disabled: true },
    },
  }),
  CheckboxField: workshop(CheckboxField, {
    states: {
      default: { label: "Send me product news" },
      description: {
        label: "Weekly summary",
        description: "Every Monday, what changed on your site.",
        defaultChecked: true,
      },
      disabled: { label: "Send me product news", disabled: true },
    },
  }),
  RadioCards: workshop(RadioCards, {
    parts: ["RadioGroup"],
    states: {
      default: { options: plans, defaultValue: "team", "aria-label": "Plan" },
      empty: { options: plans, "aria-label": "Plan" },
      focus: { options: plans, defaultValue: "team", "aria-label": "Plan" },
      single: {
        options: plans,
        columns: 1,
        defaultValue: "personal",
        "aria-label": "Plan",
      },
      disabled: {
        options: plans,
        disabled: true,
        defaultValue: "team",
        "aria-label": "Plan",
      },
    },
  }),
  OtpInput: workshop(OtpInput, {
    states: {
      default: { "aria-label": "Code" },
      filled: { "aria-label": "Code", defaultValue: "123456" },
      short: { "aria-label": "Code", length: 4 },
    },
  }),
  PrefixedInput: workshop(PrefixedInput, {
    states: {
      default: { prefix: "example.com/", "aria-label": "Address" },
      focus: { prefix: "example.com/", "aria-label": "Address" },
      filled: {
        prefix: "example.com/",
        defaultValue: "pricing",
        "aria-label": "Address",
      },
      trailing: {
        prefix: "https://",
        trailing: <span>.example.com</span>,
        "aria-label": "Subdomain",
      },
    },
  }),
};
