type SoundName =
  | "shot"
  | "reload"
  | "hit"
  | "kill"
  | "pickup"
  | "ability"
  | "zone"
  | "ui";

class AudioEngine {
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private volume = 0.45;
  private muted = false;

  constructor() {
    try {
      const storedVolume = Number.parseFloat(window.localStorage.getItem("brr.volume") ?? "");
      if (Number.isFinite(storedVolume)) this.volume = Math.max(0, Math.min(1, storedVolume));
      this.muted = window.localStorage.getItem("brr.muted") === "1";
    } catch {}
  }

  get currentVolume(): number {
    return this.volume;
  }

  get isMuted(): boolean {
    return this.muted;
  }

  setVolume(value: number): void {
    this.volume = Math.max(0, Math.min(1, value));
    if (this.master) this.master.gain.value = this.muted ? 0 : this.volume;
    try {
      window.localStorage.setItem("brr.volume", String(this.volume));
    } catch {}
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.master) this.master.gain.value = muted ? 0 : this.volume;
    try {
      window.localStorage.setItem("brr.muted", muted ? "1" : "0");
    } catch {}
  }

  unlock(): void {
    this.ensureContext();
  }

  play(name: SoundName): void {
    const context = this.ensureContext();
    if (!context || this.muted || this.volume <= 0) return;
    const now = context.currentTime;
    switch (name) {
      case "shot":
        this.tone(context, now, 180, 70, 0.08, "square", 0.18);
        this.noise(context, now, 0.05, 0.12);
        break;
      case "reload":
        this.tone(context, now, 320, 220, 0.05, "triangle", 0.1);
        this.tone(context, now + 0.12, 260, 180, 0.06, "triangle", 0.09);
        break;
      case "hit":
        this.tone(context, now, 620, 300, 0.05, "sawtooth", 0.1);
        break;
      case "kill":
        this.tone(context, now, 240, 60, 0.24, "sawtooth", 0.16);
        break;
      case "pickup":
        this.tone(context, now, 480, 760, 0.08, "sine", 0.12);
        this.tone(context, now + 0.07, 720, 960, 0.09, "sine", 0.1);
        break;
      case "ability":
        this.tone(context, now, 300, 900, 0.18, "sine", 0.16);
        break;
      case "zone":
        this.tone(context, now, 130, 90, 0.4, "triangle", 0.12);
        break;
      case "ui":
        this.tone(context, now, 520, 620, 0.04, "sine", 0.06);
        break;
    }
  }

  private ensureContext(): AudioContext | null {
    if (this.context) {
      if (this.context.state === "suspended") {
        void this.context.resume().catch(() => {});
      }
      return this.context;
    }
    try {
      this.context = new AudioContext();
      this.master = this.context.createGain();
      this.master.gain.value = this.muted ? 0 : this.volume;
      this.master.connect(this.context.destination);
      return this.context;
    } catch {
      return null;
    }
  }

  private tone(
    context: AudioContext,
    at: number,
    fromHz: number,
    toHz: number,
    duration: number,
    type: OscillatorType,
    gain: number,
  ): void {
    if (!this.master) return;
    const oscillator = context.createOscillator();
    const envelope = context.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(fromHz, at);
    oscillator.frequency.exponentialRampToValueAtTime(Math.max(20, toHz), at + duration);
    envelope.gain.setValueAtTime(0.0001, at);
    envelope.gain.exponentialRampToValueAtTime(gain, at + 0.008);
    envelope.gain.exponentialRampToValueAtTime(0.0001, at + duration);
    oscillator.connect(envelope);
    envelope.connect(this.master);
    oscillator.start(at);
    oscillator.stop(at + duration + 0.02);
  }

  private noise(context: AudioContext, at: number, duration: number, gain: number): void {
    if (!this.master) return;
    const frames = Math.max(1, Math.floor(context.sampleRate * duration));
    const buffer = context.createBuffer(1, frames, context.sampleRate);
    const data = buffer.getChannelData(0);
    for (let index = 0; index < frames; index += 1) {
      data[index] = (Math.random() * 2 - 1) * (1 - index / frames) ** 2;
    }
    const source = context.createBufferSource();
    const envelope = context.createGain();
    envelope.gain.value = gain;
    source.buffer = buffer;
    source.connect(envelope);
    envelope.connect(this.master);
    source.start(at);
  }
}

export const audio = new AudioEngine();
