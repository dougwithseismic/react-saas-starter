import { useLandOnSetting } from "../admin-search/land";
import { CommandMenu } from "../shell/command-menu";

/** The admin's ⌘K and `?find=` on a full-window view outside the shell. */
export default function AdminSearch() {
  useLandOnSetting();
  return <CommandMenu />;
}
