import { loadPreferences } from "./preferences";

/** Soft non-blocking chime for rewards when Settings → Study sounds is on. */
export function playStudyRewardSound() {
  try {
    if (!loadPreferences().studySounds) return;
    const AudioCtx = window.AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.08, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.35);
    gain.connect(ctx.destination);

    for (const [offset, freq] of [
      [0, 523.25],
      [0.08, 659.25],
      [0.16, 783.99],
    ] as const) {
      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.value = freq;
      osc.connect(gain);
      osc.start(now + offset);
      osc.stop(now + offset + 0.22);
    }
    window.setTimeout(() => void ctx.close(), 600);
  } catch {
    // Ignore autoplay / AudioContext failures — visual feedback still exists.
  }
}
