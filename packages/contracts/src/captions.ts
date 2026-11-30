// WebVTT captions (PRD 89): the library takes a video's captions only as
// WebVTT, checked here line by line, so a file that browsers would ignore
// (an SRT renamed .vtt, a broken timing, a cue that ends before it starts)
// is refused at upload with the line that's wrong. The demo recorder writes
// its captions with `formatVtt`, from the same rules.

export type VttCue = {
  /** Seconds from the start. */
  start: number;
  end: number;
  text: string;
  id?: string;
};

export type VttResult =
  | { ok: true; cues: VttCue[] }
  | { ok: false; problem: string };

const timing =
  /^((?:\d{2,}:)?\d{2}:\d{2}\.\d{3})[ \t]+-->[ \t]+((?:\d{2,}:)?\d{2}:\d{2}\.\d{3})(?:[ \t]+(.*))?$/;

/** "01:02:03.456" or "02:03.456" as seconds, or null when it isn't a time. */
export function vttSeconds(value: string): number | null {
  const parts = value.split(":");
  const last = parts.pop() ?? "";
  if (!/^\d{2}\.\d{3}$/.test(last) || parts.length > 2) return null;
  const seconds = Number(last);
  const minutes = Number(parts.pop() ?? "0");
  const hours = Number(parts.pop() ?? "0");
  if (seconds >= 60 || minutes >= 60) return null;
  return hours * 3600 + minutes * 60 + seconds;
}

/** Seconds as a WebVTT time, always with hours: "00:01:02.500". */
export function vttTime(seconds: number) {
  const millis = Math.max(0, Math.round(seconds * 1000));
  const pad = (value: number, size = 2) => String(value).padStart(size, "0");
  const hours = Math.floor(millis / 3_600_000);
  const minutes = Math.floor((millis % 3_600_000) / 60_000);
  const secs = Math.floor((millis % 60_000) / 1000);
  return `${pad(hours)}:${pad(minutes)}:${pad(secs)}.${pad(millis % 1000, 3)}`;
}

const refuse = (problem: string): VttResult => ({
  ok: false,
  problem: `This captions file isn't valid WebVTT: ${problem} Export it again as WebVTT (.vtt) and upload that.`,
});

/**
 * Reads WebVTT text into its cues, or says what's wrong with it. NOTE,
 * STYLE and REGION blocks are allowed and skipped; every other block is a
 * cue with an optional id, a timing line and its text. A file with no cues
 * is refused: it would show nothing.
 */
export function parseVtt(source: string): VttResult {
  const text = source.replace(/^﻿/, "");
  if (text.includes("\0")) return refuse("it contains a null character.");
  if (!/^WEBVTT(?:[ \t][^\r\n]*)?(?:\r\n|\r|\n|$)/.test(text))
    return refuse(
      /^\d+[ \t]*(\r\n|\r|\n)\d{2}:\d{2}:\d{2},\d{3}/.test(text)
        ? "it looks like an SRT subtitle file (the first line must say WEBVTT, and times use a full stop, not a comma)."
        : "the first line must be WEBVTT.",
    );
  const lines = text.split(/\r\n|\r|\n/);
  const cues: VttCue[] = [];
  let at = 1;
  // The header runs to the first blank line and may not hold a timing.
  for (; at < lines.length && lines[at]?.trim() !== ""; at += 1)
    if (lines[at]?.includes("-->"))
      return refuse(
        `line ${at + 1} has a timing, but the header needs a blank line after it first.`,
      );
  while (at < lines.length) {
    while (at < lines.length && lines[at]?.trim() === "") at += 1;
    if (at >= lines.length) break;
    const start = at;
    const block: string[] = [];
    while (at < lines.length && lines[at]?.trim() !== "") {
      block.push(lines[at] ?? "");
      at += 1;
    }
    const [first = ""] = block;
    if (/^(NOTE|STYLE|REGION)(?:[ \t]|$)/.test(first)) {
      if (first.startsWith("NOTE")) continue;
      if (cues.length)
        return refuse(
          `line ${start + 1} starts a ${first.split(/[ \t]/)[0]} block after the captions; it must come before the first one.`,
        );
      continue;
    }
    const hasId = !first.includes("-->");
    const timingLine = hasId ? block[1] : first;
    const timingAt = start + (hasId ? 2 : 1);
    if (timingLine === undefined)
      return refuse(
        `line ${start + 1} isn't followed by a timing like 00:00:01.000 --> 00:00:04.000.`,
      );
    const match = timing.exec(timingLine.trim());
    if (!match?.[1] || !match[2])
      return refuse(
        `line ${timingAt} should be a timing like 00:00:01.000 --> 00:00:04.000.`,
      );
    const from = vttSeconds(match[1]);
    const to = vttSeconds(match[2]);
    if (from === null || to === null)
      return refuse(`line ${timingAt} has a time that doesn't exist.`);
    if (to <= from) return refuse(`line ${timingAt} ends before it starts.`);
    const payload = block.slice(hasId ? 2 : 1);
    if (payload.some((line) => line.includes("-->")))
      return refuse(
        `the caption at line ${timingAt} holds "-->", which only a timing may.`,
      );
    cues.push({
      start: from,
      end: to,
      text: payload.join("\n"),
      ...(hasId ? { id: first } : {}),
    });
  }
  if (!cues.length) return refuse("it holds no captions.");
  return { ok: true, cues };
}

/** Cues as a WebVTT file. Text loses any "-->" and blank lines it had. */
export function formatVtt(cues: VttCue[]) {
  const blocks = cues.map((cue) => {
    const text = cue.text
      .replaceAll("-->", "→")
      .split(/\r\n|\r|\n/)
      .filter((line) => line.trim() !== "")
      .join("\n");
    return `${cue.id ? `${cue.id}\n` : ""}${vttTime(cue.start)} --> ${vttTime(cue.end)}\n${text}`;
  });
  return `WEBVTT\n\n${blocks.join("\n\n")}\n`;
}
