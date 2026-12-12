import { workshop } from "@repo/ui/workshop";
import { CopyBlock } from "./tokens";

export default {
  CopyBlock: workshop(CopyBlock, {
    states: {
      default: {
        value: "org_live_4f9b2c8d1e7a0f6b3c5d9e2a4f8b1c6d",
        label: "Copy API key",
      },
      multiline: {
        value:
          'curl -H "Authorization: Bearer org_live_4f9b2c8d" https://example.com/api/app/hello',
        label: "Copy command",
        multiline: true,
      },
      compact: {
        value: "whsec_org_a1b2c3d4e5f6",
        label: "Copy signing secret",
        compact: true,
      },
    },
  }),
};
