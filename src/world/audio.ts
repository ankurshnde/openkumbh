/**
 * Lightweight ambient SFX mixer using the original procedural WAV placeholders.
 * Audio unlocks cleanly on the first user interaction and can be muted from the HUD.
 */
export class AmbientAudio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private bellBuffer: AudioBuffer | null = null;
  private started = false;
  muted = false;

  async unlock(): Promise<void> {
    if (this.started) return;
    this.started = true;
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.22;
      this.masterGain.connect(this.ctx.destination);

      const [riverBuf, windBuf, bellBuf] = await Promise.all([
        this.fetchBuffer('./assets/sfx/river-placeholder.wav'),
        this.fetchBuffer('./assets/sfx/wind-placeholder.wav'),
        this.fetchBuffer('./assets/sfx/single-bell-strike.wav'),
      ]);
      this.bellBuffer = bellBuf;

      if (riverBuf) this.loopSound(riverBuf, 0.28);
      if (windBuf) this.loopSound(windBuf, 0.16);
    } catch {
      // Fail silently if browser blocks audio
    }
  }

  private async fetchBuffer(url: string): Promise<AudioBuffer | null> {
    if (!this.ctx) return null;
    try {
      const res = await fetch(url);
      if (!res.ok) return null;
      return await this.ctx.decodeAudioData(await res.arrayBuffer());
    } catch {
      return null;
    }
  }

  private loopSound(buffer: AudioBuffer, gainVal: number): void {
    if (!this.ctx || !this.masterGain) return;
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    const g = this.ctx.createGain();
    g.gain.value = gainVal;
    src.connect(g);
    g.connect(this.masterGain);
    src.start();
  }

  playBell(): void {
    if (!this.ctx || !this.masterGain || !this.bellBuffer || this.muted) return;
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    const src = this.ctx.createBufferSource();
    src.buffer = this.bellBuffer;
    const g = this.ctx.createGain();
    g.gain.value = 0.4;
    src.connect(g);
    g.connect(this.masterGain);
    src.start();
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : 0.22, this.ctx.currentTime, 0.08);
    }
    return this.muted;
  }
}
