/*
 * A lesson's chapters (PRD 128), as lines of a time and a title, the way
 * YouTube descriptions write them ("2:15 Pricing"). Pasted from one, they
 * read as they are. Saved, they show under the lesson's video, in its
 * text and in its JSON-LD. An agent sets the same with set_lesson_chapters.
 */
import {
  chapterLines,
  courseLimits,
  type LessonChapter,
  parseChapterLines,
} from "@repo/contracts";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  Field,
  Textarea,
} from "@repo/ui";
import { useEffect, useId, useState } from "react";

export function ChaptersDialog({
  open,
  name,
  chapters,
  busy,
  onSave,
  onClose,
}: {
  open: boolean;
  name: string;
  chapters: LessonChapter[];
  busy?: boolean;
  onSave: (chapters: LessonChapter[]) => void;
  onClose: () => void;
}) {
  const id = useId();
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!open) return;
    setText(chapterLines(chapters));
    setError(null);
  }, [open, chapters]);
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="sm:max-w-140">
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            const read = parseChapterLines(text);
            if ("error" in read) setError(read.error);
            else onSave(read.chapters);
          }}
        >
          <div className="grid gap-1">
            <DialogTitle>Chapters of {name}</DialogTitle>
            <DialogDescription>
              One a line: where it starts and its title. They show under the
              lesson's video, where a press jumps there, and on the lock screen
              as its tracks.
            </DialogDescription>
          </div>
          <Field
            label="Chapters"
            htmlFor={id}
            error={error}
            hint={`Like 0:00 Welcome, then 2:15 Pricing. Up to ${courseLimits.chapters}; leave it empty for none.`}
          >
            <Textarea
              id={id}
              rows={8}
              className="font-mono text-[13px] leading-[1.6]"
              placeholder={"0:00 Welcome\n2:15 Pricing\n14:02 Questions"}
              value={text}
              onChange={(event) => {
                setText(event.target.value);
                setError(null);
              }}
            />
          </Field>
          <DialogFooter>
            <Button variant="secondary" type="button" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={busy}>
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
