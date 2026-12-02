import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@repo/ui";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useEffect, useState } from "react";
import { describe, expect, it } from "vitest";
import { openLayer, shortcutsWait } from "../src/lib/layers";

// The form inbox's single-key shortcuts (features/forms/admin/
// submissions.tsx) wait while a confirm is open: j under "Delete this
// submission?" would move the drawer it deletes from, and e would archive.
function Inbox({ pressed }: { pressed: string[] }) {
  const [deleting, setDeleting] = useState(false);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (shortcutsWait(event, "details")) return;
      pressed.push(event.key);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pressed]);
  return (
    <>
      <button type="button" onClick={() => setDeleting(true)}>
        Delete
      </button>
      <AlertDialog open={deleting} onOpenChange={setDeleting}>
        <AlertDialogContent>
          <AlertDialogTitle>Delete this submission?</AlertDialogTitle>
          <AlertDialogDescription>
            Its answers are removed for good.
          </AlertDialogDescription>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction>Delete</AlertDialogAction>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

describe("inbox shortcuts", () => {
  it("ignore j and e inside the delete confirm, and work once it's closed", async () => {
    const user = userEvent.setup();
    const pressed: string[] = [];
    render(<Inbox pressed={pressed} />);
    await user.click(screen.getByRole("button", { name: "Delete" }));
    const confirm = screen.getByRole("alertdialog");
    expect(confirm).toContainElement(document.activeElement as HTMLElement);
    await user.keyboard("je");
    expect(pressed).toEqual([]);
    // Open, with focus somewhere else: still the confirm's.
    fireEvent.keyDown(document.body, { key: "j" });
    expect(pressed).toEqual([]);
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    await user.keyboard("je");
    expect(pressed).toEqual(["j", "e"]);
  });

  it("wait under another layer and in a combobox, not under the drawer or a non-modal card", () => {
    const pressed: string[] = [];
    render(
      <>
        <Inbox pressed={pressed} />
        <input role="combobox" aria-label="When" aria-expanded={false} />
        <div role="dialog" aria-modal={false} aria-label="Tour">
          <button type="button">Next tip</button>
        </div>
      </>,
    );
    const close = () => {};
    const drawer = openLayer({ close, name: "details" });
    fireEvent.keyDown(document.body, { key: "j" });
    expect(pressed).toEqual(["j"]);
    const navigation = openLayer({ close, name: "navigation" });
    fireEvent.keyDown(document.body, { key: "j" });
    expect(pressed).toEqual(["j"]);
    navigation();
    fireEvent.keyDown(screen.getByRole("combobox", { name: "When" }), {
      key: "j",
    });
    fireEvent.keyDown(screen.getByRole("button", { name: "Next tip" }), {
      key: "j",
    });
    expect(pressed).toEqual(["j"]);
    fireEvent.keyDown(document.body, { key: "k" });
    expect(pressed).toEqual(["j", "k"]);
    drawer();
  });
});
