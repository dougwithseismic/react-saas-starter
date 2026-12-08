/*
 * The short sound a team reply makes for a signed-in customer while the
 * site or app is open (PRD 140, part B2), unless they muted it in the
 * panel (`supportSoundMuted`, kept in this browser). news.ts plays it with
 * the screen reader's "New reply from …".
 */
import { useUiStore } from "../../stores/ui-store";

let audio: AudioContext | null = null;

/** Two soft rising notes, made in the browser (no file to load). */
export function playReplySound() {
  if (useUiStore.getState().supportSoundMuted) return;
  if (typeof window === "undefined" || !("AudioContext" in window)) return;
  try {
    audio ??= new AudioContext();
    if (audio.state === "suspended") void audio.resume().catch(() => null);
    const start = audio.currentTime + 0.01;
    for (const [index, pitch] of [660, 990].entries()) {
      const at = start + index * 0.11;
      const tone = audio.createOscillator();
      const volume = audio.createGain();
      tone.type = "sine";
      tone.frequency.value = pitch;
      volume.gain.setValueAtTime(0.0001, at);
      volume.gain.exponentialRampToValueAtTime(0.08, at + 0.02);
      volume.gain.exponentialRampToValueAtTime(0.0001, at + 0.32);
      tone.connect(volume).connect(audio.destination);
      tone.start(at);
      tone.stop(at + 0.35);
    }
  } catch {
    // No sound here (an old browser, or audio refused): the reply still shows.
  }
}
