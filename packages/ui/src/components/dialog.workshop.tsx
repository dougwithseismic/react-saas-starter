import { workshop } from "../workshop";
import { Button } from "./button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  AlertDialogTrigger,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  DialogTrigger,
} from "./dialog";
import { Field, Input } from "./form";

const footer = (
  <DialogFooter>
    <DialogClose asChild>
      <Button variant="secondary">Cancel</Button>
    </DialogClose>
    <Button>Send invite</Button>
  </DialogFooter>
);

export default {
  DialogContent: workshop(DialogContent, {
    parts: [
      "Dialog",
      "DialogTrigger",
      "DialogClose",
      "DialogTitle",
      "DialogDescription",
      "DialogFooter",
    ],
    minHeight: 420,
    // Open in every state but `closed`, which shows the trigger alone.
    frame: (children, state) => (
      <Dialog open={state !== "closed"}>
        <DialogTrigger asChild>
          <Button variant="secondary">Invite people</Button>
        </DialogTrigger>
        {children}
      </Dialog>
    ),
    states: {
      default: {
        children: (
          <>
            <DialogTitle>Invite people</DialogTitle>
            <DialogDescription>
              They get an email with a link to join.
            </DialogDescription>
            <Field label="Email">
              <Input defaultValue="ada@example.com" />
            </Field>
            {footer}
          </>
        ),
      },
      error: {
        children: (
          <>
            <DialogTitle>Invite people</DialogTitle>
            <DialogDescription>
              They get an email with a link to join.
            </DialogDescription>
            <Field label="Email" error="That isn't an email address.">
              <Input defaultValue="ada@" aria-invalid />
            </Field>
            {footer}
          </>
        ),
      },
      closed: {
        children: <DialogTitle>Invite people</DialogTitle>,
      },
    },
  }),
  AlertDialogContent: workshop(AlertDialogContent, {
    parts: [
      "AlertDialog",
      "AlertDialogTrigger",
      "AlertDialogTitle",
      "AlertDialogDescription",
      "AlertDialogCancel",
      "AlertDialogAction",
    ],
    minHeight: 320,
    frame: (children, state) => (
      <AlertDialog open={state !== "closed"}>
        <AlertDialogTrigger asChild>
          <Button variant="danger">Delete project</Button>
        </AlertDialogTrigger>
        {children}
      </AlertDialog>
    ),
    states: {
      default: {
        children: (
          <>
            <AlertDialogTitle>Delete this project?</AlertDialogTitle>
            <AlertDialogDescription>
              Its pages and files go too. This can't be undone.
            </AlertDialogDescription>
            <DialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction variant="danger">Delete</AlertDialogAction>
            </DialogFooter>
          </>
        ),
      },
      closed: {
        children: <AlertDialogTitle>Delete this project?</AlertDialogTitle>,
      },
    },
  }),
};
