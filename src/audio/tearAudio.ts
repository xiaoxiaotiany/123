import type { TearToolId } from '../simulation/hosieryCatalog';

/**
 * Zero-dependency Web Audio API procedural silk/nylon fabric tearing synthesizer.
 * Generates layered band-passed micro-bursts and crisp yarn-snap transients.
 */
export class TearAudioEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private enabled = true;
  private lastBurstAt = 0;

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  private ensureContext(): AudioContext | null {
    if (!this.enabled) return null;
    if (typeof window === 'undefined') return null;

    const AudioCtx =
      window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    if (!this.ctx) {
      this.ctx = new AudioCtx();
      const sr = this.ctx.sampleRate;
      const len = Math.floor(sr * 0.45);
      const buffer = this.ctx.createBuffer(1, len, sr);
      const data = buffer.getChannelData(0);
      // Colored pink-ish noise with sharp micro-impulses for fibrous nylon snap texture
      let b0 = 0;
      let b1 = 0;
      for (let i = 0; i < len; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.997 * b0 + white * 0.029;
        b1 = 0.985 * b1 + white * 0.032;
        const snap = Math.random() > 0.985 ? (Math.random() * 2 - 1) * 1.4 : 0;
        data[i] = Math.max(-1, Math.min(1, (b0 + b1 + white * 0.35 + snap) * 0.55));
      }
      this.noiseBuffer = buffer;
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  playTearPulse(tool: TearToolId, intensity = 0.7): void {
    const nowMs = performance.now();
    const minInterval = tool === 'snag' ? 95 : 52;
    if (nowMs - this.lastBurstAt < minInterval) return;
    this.lastBurstAt = nowMs;

    const ctx = this.ensureContext();
    if (!ctx || !this.noiseBuffer) return;

    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    // Bandpass filter shaped to nylon fiber tearing spectrum (1.8kHz - 5.2kHz)
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(
      tool === 'slash' ? 4200 : tool === 'snag' ? 3400 : 2100 + Math.random() * 1400,
      now,
    );
    bp.Q.setValueAtTime(tool === 'snag' ? 4.2 : 1.8, now);

    // High-shelf crispness
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(950, now);

    const gain = ctx.createGain();
    const dur = tool === 'snag' ? 0.055 : tool === 'slash' ? 0.095 : 0.11;
    const peak = Math.min(0.24, (0.09 + intensity * 0.12) * (tool === 'rip' ? 1.15 : 0.9));

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(peak, now + 0.009);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    src.connect(bp);
    bp.connect(hp);
    hp.connect(gain);
    gain.connect(ctx.destination);

    const offset = Math.random() * 0.25;
    src.start(now, offset, dur + 0.02);
  }

  playFabricSwap(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.noiseBuffer) return;

    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const lp = ctx.createBiquadFilter();
    lp.type = 'bandpass';
    lp.frequency.setValueAtTime(1100, now);
    lp.frequency.exponentialRampToValueAtTime(2200, now + 0.14);
    lp.Q.setValueAtTime(1.4, now);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.07, now + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);

    src.connect(lp);
    lp.connect(gain);
    gain.connect(ctx.destination);
    src.start(now, 0, 0.2);
  }

  /**
   * Subtle high-tension nylon fiber stretch creak while dragging before snap
   */
  playStretchTick(tension: number): void {
    const nowMs = performance.now();
    if (nowMs - this.lastBurstAt < 115) return;
    this.lastBurstAt = nowMs;

    const ctx = this.ensureContext();
    if (!ctx || !this.noiseBuffer) return;

    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1600 + tension * 2600, now);
    bp.Q.setValueAtTime(5.5, now);

    const gain = ctx.createGain();
    const peak = Math.min(0.08, 0.02 + tension * 0.055);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(peak, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.048);

    src.connect(bp);
    bp.connect(gain);
    gain.connect(ctx.destination);
    src.start(now, Math.random() * 0.25, 0.06);
  }

  /**
   * Punchy elastic nylon snap-break sound: sharp pop transient + crisp fiber tear tail
   */
  playSnapBreak(tool: TearToolId): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.noiseBuffer) return;

    const now = ctx.currentTime;

    // Layer 1: Crisp pitched snap pop transient
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(tool === 'slash' ? 1150 : 680, now);
    osc.frequency.exponentialRampToValueAtTime(140, now + 0.042);

    const popGain = ctx.createGain();
    popGain.gain.setValueAtTime(0.0001, now);
    popGain.gain.exponentialRampToValueAtTime(0.18, now + 0.004);
    popGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.048);

    osc.connect(popGain);
    popGain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.055);

    // Layer 2: Broadband fibrous tear burst
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(2800, now);
    bp.frequency.exponentialRampToValueAtTime(1450, now + 0.14);
    bp.Q.setValueAtTime(1.5, now);

    const tearGain = ctx.createGain();
    tearGain.gain.setValueAtTime(0.0001, now);
    tearGain.gain.exponentialRampToValueAtTime(0.24, now + 0.01);
    tearGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);

    src.connect(bp);
    bp.connect(tearGain);
    tearGain.connect(ctx.destination);
    src.start(now, Math.random() * 0.2, 0.18);
  }

  dispose(): void {
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
      this.noiseBuffer = null;
    }
  }
}
