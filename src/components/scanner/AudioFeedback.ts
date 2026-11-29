export type ScannerState = "GREEN" | "YELLOW" | "RED";

export function playScannerTone(state: ScannerState): void {
  if (typeof window === "undefined") return;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;

  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const beep = (freq: number, startOffset: number, duration: number, type: OscillatorType) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now + startOffset);
      gain.gain.setValueAtTime(0.14, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(0.001, now + startOffset + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + duration);
    };

    if (state === "GREEN") {
      beep(880, 0, 0.09, "sine");
      beep(1174.66, 0.1, 0.14, "sine");
    } else if (state === "YELLOW") {
      beep(587.33, 0, 0.11, "triangle");
      beep(587.33, 0.15, 0.11, "triangle");
    } else {
      beep(220, 0, 0.24, "sawtooth");
    }
  } catch {
    // Ignore audio context restrictions on unattended browsers
  }
}
