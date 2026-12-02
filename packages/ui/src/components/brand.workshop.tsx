import { workshop } from "../workshop";
import { CopyField, GitHubIcon, GoogleIcon, PasskeyIcon } from "./brand";

const invite = "https://example.com/invite/7f3a9c";

export default {
  GoogleIcon: workshop(GoogleIcon, {
    states: { default: {}, large: { className: "size-8" } },
  }),
  GitHubIcon: workshop(GitHubIcon, {
    states: { default: {}, large: { className: "size-8" } },
  }),
  PasskeyIcon: workshop(PasskeyIcon, {
    states: { default: {}, large: { className: "size-8" } },
  }),
  CopyField: workshop(CopyField, {
    states: {
      default: { value: invite },
      hover: { value: invite },
      focus: { value: invite },
      label: { value: "sk_test_example_key", label: "Copy key" },
    },
  }),
};
