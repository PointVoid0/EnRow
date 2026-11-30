export type ScannerState = "GREEN" | "YELLOW" | "RED";

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (sharedAudioCtx && sharedAudioCtx.state !== "closed") {
    return sharedAudioCtx;
  }
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  sharedAudioCtx = new AudioCtx();
  return sharedAudioCtx;
}

export function resetAudioContextForTests(): void {
  sharedAudioCtx = null;
}

function scheduleTone(ctx: AudioContext, state: ScannerState): void {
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
    osc.onended = () => {
      osc.disconnect();
      gain.disconnect();
    };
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
}

export function playScannerTone(state: ScannerState): void {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    if (ctx.state === "suspended") {
      void ctx
        .resume()
        .then(() => scheduleTone(ctx, state))
        .catch(() => undefined);
      return;
    }
    scheduleTone(ctx, state);
  } catch {
    // Ignore audio context restrictions on unattended browsers
  }
}
