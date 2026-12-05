# PRD 128: The lesson player on phones

## Goal

The user's brief: "deliver a finished product that I can go to market with … deliver multiple
features for us to go to market with and beat the competition." Planned 2026-12-05 from a gap
scan of competitors' October–December 2026 releases, `docs/MARKET.md` and the open PRD notes.

Lessons play in the browser's own video controls. `docs/MARKET.md`'s mobile bar asks for speed,
skips, chapters and audio with lock-screen controls, and Mighty added lock-screen course audio on
2026-11-02. Most course watching happens on a phone.

## Locked decisions

- No video hosting by us: the player wraps what's there (Media uploads, YouTube, Vimeo).
- Chapters are set by an admin or an agent (MCP tool) as times and titles on the lesson.
- Audio only uses the Media Session API in the browser; no app.

## Acceptance criteria

1. WHEN a lesson plays THE SYSTEM SHALL offer speed (0.75–2×), 15-second skips and the lesson's
   chapters, on touch and keyboard.
2. WHEN a lesson has audio, or its video is played as audio, THE SYSTEM SHALL show lock-screen
   controls and keep playing with the screen off.
3. WHEN a member opens the lesson on another device THE SYSTEM SHALL resume where they stopped.
4. Chapters show in the lesson's text and in its JSON-LD.

## Parts

- **Part A**: the player, chapters and resume.

## Tasks

- Read `apps/web/src/features/courses/player.tsx`, `site/kit/video.tsx`, handbook 46-courses and
  PRD 99's notes on progress.
