import { afterEach, describe, expect, it, vi } from "vitest";
import { playScannerTone, resetAudioContextForTests } from "@/components/scanner/AudioFeedback";

describe("Gate Scanner AudioFeedback", () => {
  afterEach(() => {
    resetAudioContextForTests();
    vi.restoreAllMocks();
  });

  it("reuses a single AudioContext across repeated scans instead of leaking per scan", () => {
    const resumeMock = vi.fn().mockResolvedValue(undefined);
    const oscillatorMock = () => ({
      type: "sine",
      frequency: { setValueAtTime: vi.fn() },
      connect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
    });
    const gainMock = () => ({
      gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
      connect: vi.fn(),
    });

    const AudioContextSpy = vi.fn(function () {
      return {
        state: "running",
        currentTime: 0,
        destination: {},
        resume: resumeMock,
        createOscillator: oscillatorMock,
        createGain: gainMock,
      };
    });

    Object.defineProperty(window, "AudioContext", {
      value: AudioContextSpy,
      configurable: true,
      writable: true,
    });

    for (let i = 0; i < 10; i++) {
      playScannerTone(i % 2 === 0 ? "GREEN" : "YELLOW");
    }

    expect(AudioContextSpy).toHaveBeenCalledTimes(1);
  });
});
