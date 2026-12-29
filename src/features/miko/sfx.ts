'use client';

export type SfxKind =
  | 'click'
  | 'tab'
  | 'start'
  | 'pause'
  | 'break'
  | 'complete'
  | 'reward'
  | 'chat'
  | 'timetable'
  | 'shout';

class DoitSfxEngine {
  private ctx: AudioContext | null = null;
  private activeNodes = new Set<{ osc: OscillatorNode; gain: GainNode }>();
  private muted = false;
  private textOnly = false;
  private volume = 0.85;

  public configure(opts: { muted: boolean; textOnly: boolean; volume: number }): void {
    this.muted = opts.muted;
    this.textOnly = opts.textOnly;
    this.volume = Math.max(0, Math.min(1, opts.volume));
    if (this.muted || this.textOnly) {
      this.stopAll();
    }
  }

  public unlock(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    try {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return null;
      if (!this.ctx) {
        this.ctx = new Ctx();
      }
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => undefined);
      }
      return this.ctx;
    } catch {
      return null;
    }
  }

  public stopAll(): void {
    for (const node of this.activeNodes) {
      try {
        node.osc.onended = null;
        node.osc.stop();
      } catch {
        // ignore stopped oscillator
      }
      try {
        node.osc.disconnect();
        node.gain.disconnect();
      } catch {
        // ignore
      }
    }
    this.activeNodes.clear();
  }

  public play(kind: SfxKind): void {
    if (this.muted || this.textOnly || typeof window === 'undefined') return;
    const ctx = this.unlock();
    if (!ctx) return;

    try {
      const now = ctx.currentTime;
      const tone = (
        freqStart: number,
        freqEnd: number,
        offsetSec: number,
        durationSec: number,
        gainPeak: number,
        type: OscillatorType = 'sine'
      ) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        const entry = { osc, gain };
        this.activeNodes.add(entry);
        osc.type = type;
        const start = now + offsetSec;
        osc.frequency.setValueAtTime(freqStart, start);
        if (freqEnd !== freqStart) {
          osc.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), start + durationSec);
        }
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.linearRampToValueAtTime(Math.max(0.001, gainPeak * this.volume), start + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + durationSec);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.onended = () => {
          this.activeNodes.delete(entry);
          try {
            osc.disconnect();
            gain.disconnect();
          } catch {
            // ignore
          }
        };
        osc.start(start);
        osc.stop(start + durationSec + 0.02);
      };

      switch (kind) {
        case 'click':
          tone(860, 620, 0, 0.032, 0.035, 'triangle');
          break;
        case 'tab':
          tone(640, 820, 0, 0.045, 0.04, 'sine');
          break;
        case 'start':
          tone(523.25, 523.25, 0, 0.14, 0.085, 'triangle');
          tone(659.25, 659.25, 0.08, 0.14, 0.085, 'triangle');
          tone(783.99, 783.99, 0.16, 0.16, 0.09, 'sine');
          tone(1046.5, 1046.5, 0.24, 0.26, 0.1, 'sine');
          break;
        case 'pause':
          tone(659.25, 523.25, 0, 0.12, 0.075, 'sine');
          tone(440, 392, 0.1, 0.16, 0.07, 'sine');
          break;
        case 'break':
          tone(440, 440, 0, 0.2, 0.07, 'sine');
          tone(554.37, 554.37, 0.12, 0.22, 0.075, 'sine');
          tone(659.25, 659.25, 0.24, 0.3, 0.07, 'sine');
          break;
        case 'chat':
          tone(587.33, 620, 0, 0.06, 0.065, 'sine');
          tone(880, 920, 0.055, 0.09, 0.07, 'sine');
          break;
        case 'timetable':
          tone(587.33, 587.33, 0, 0.11, 0.07, 'triangle');
          tone(739.99, 739.99, 0.07, 0.12, 0.075, 'triangle');
          tone(880, 880, 0.14, 0.14, 0.08, 'sine');
          tone(1174.66, 1174.66, 0.21, 0.24, 0.085, 'sine');
          break;
        case 'reward':
        case 'complete':
          tone(523.25, 523.25, 0, 0.12, 0.09, 'triangle');
          tone(659.25, 659.25, 0.08, 0.12, 0.09, 'triangle');
          tone(783.99, 783.99, 0.16, 0.14, 0.095, 'sine');
          tone(1046.5, 1046.5, 0.24, 0.32, 0.11, 'sine');
          tone(1567.98, 1567.98, 0.34, 0.22, 0.075, 'sine');
          break;
        case 'shout':
          // Urgent 3-pulse stereo attention siren when nobody is in front of camera or exiting strict focus
          tone(780, 1140, 0, 0.16, 0.2, 'sawtooth');
          tone(820, 1220, 0.2, 0.16, 0.22, 'sawtooth');
          tone(880, 1320, 0.4, 0.22, 0.24, 'triangle');
          break;
      }
    } catch {
      // ignore WebAudio failures on constrained hosts
    }
  }
}

export const sfx = new DoitSfxEngine();
