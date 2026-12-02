import { workshop } from "../workshop";
import { Separator } from "./separator";

export default {
  Separator: workshop(Separator, {
    frame: (children, state) =>
      state === "vertical" ? (
        <div className="flex h-8 items-center gap-3">
          <span>Pages</span>
          {children}
          <span>Files</span>
        </div>
      ) : (
        <div className="grid gap-3">
          <span>Above</span>
          {children}
          <span>Below</span>
        </div>
      ),
    states: {
      default: {},
      vertical: { orientation: "vertical" },
    },
  }),
};
