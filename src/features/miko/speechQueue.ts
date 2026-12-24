export type SpeechPriority = 1 | 2 | 3 | 4 | 5;

export interface QueuedSpeechItem {
  id: string;
  priority: SpeechPriority;
  text: string;
  language: 'en-IN' | 'te-IN' | 'mixed-te-en';
  romanizedCaption?: string;
}

class MikoSpeechCoordinator {
  private activeAudio: HTMLAudioElement | null = null;
  private audioCtx: AudioContext | null = null;
  private isRecordingUser = false;
  private muted = false;
  private volume = 0.85;
  private textOnly = false;
  private onCaption?: (caption: string | null) => void;
  private onSpeakingState?: (speaking: boolean) => void;

  public configure(opts: {
    muted: boolean;
    volume: number;
    textOnly: boolean;
    onCaption?: (caption: string | null) => void;
    onSpeakingState?: (speaking: boolean) => void;
  }): void {
    this.muted = opts.muted;
    this.volume = Math.max(0, Math.min(1, opts.volume));
    this.textOnly = opts.textOnly;
    this.onCaption = opts.onCaption;
    this.onSpeakingState = opts.onSpeakingState;
    if (this.muted || this.textOnly) {
      this.stopAll();
    }
  }

  /** Call synchronously inside click handler so Chrome allows async audio output cleanly */
  public unlockAudio(): void {
    if (typeof window === 'undefined') return;
    try {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return;
      if (!this.audioCtx) {
        this.audioCtx = new Ctx();
      }
      if (this.audioCtx.state === 'suspended') {
        this.audioCtx.resume().catch(() => undefined);
      }
    } catch {
      // ignore audio unlock error
    }
  }

  /** Pleasant soft WebAudio confirmation or firm alert tone */
  public playTone(kind: 'listening' | 'sent' | 'reward' | 'alert'): void {
    if (this.muted || this.textOnly || typeof window === 'undefined') return;
    try {
      this.unlockAudio();
      const ctx = this.audioCtx;
      if (!ctx) return;

      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const now = ctx.currentTime;

      if (kind === 'alert') {
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(780, now);
        osc.frequency.setValueAtTime(580, now + 0.14);
        osc.frequency.setValueAtTime(840, now + 0.28);
        gain.gain.setValueAtTime(0.14 * this.volume, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.48);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.5);
        return;
      }

      osc.type = 'sine';
      if (kind === 'listening') {
        osc.frequency.setValueAtTime(520, now);
        osc.frequency.exponentialRampToValueAtTime(740, now + 0.11);
        gain.gain.setValueAtTime(0.06 * this.volume, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.15);
      } else if (kind === 'sent') {
        osc.frequency.setValueAtTime(660, now);
        osc.frequency.exponentialRampToValueAtTime(880, now + 0.1);
        gain.gain.setValueAtTime(0.055 * this.volume, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.14);
      } else {
        osc.frequency.setValueAtTime(587.3, now);
        osc.frequency.setValueAtTime(880, now + 0.09);
        gain.gain.setValueAtTime(0.07 * this.volume, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.26);
      }
    } catch {
      // ignore synth tone errors
    }
  }

  public setUserRecording(recording: boolean): void {
    this.isRecordingUser = recording;
    if (recording) {
      this.stopAll();
    }
  }

  public stopAll(): void {
    if (this.activeAudio) {
      this.activeAudio.pause();
      this.activeAudio.currentTime = 0;
      this.activeAudio = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    this.onSpeakingState?.(false);
  }

  public async speak(item: QueuedSpeechItem): Promise<void> {
    if (this.isRecordingUser && item.priority > 3) return;

    this.onCaption?.(item.romanizedCaption ? `${item.text} (${item.romanizedCaption})` : item.text);

    if (this.muted || this.textOnly) {
      return;
    }

    if (item.priority === 3) {
      this.playTone('alert');
    }

    this.stopAll();
    this.unlockAudio();

    try {
      const res = await fetch('/api/speech/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: item.text,
          language: item.language,
          includeRomanizedCaption: true,
        }),
      });

      const romHeader = res.headers.get('X-Romanized-Caption');
      if (romHeader) {
        try {
          const decoded = decodeURIComponent(romHeader);
          if (decoded) this.onCaption?.(`${item.text} (${decoded})`);
        } catch {
          // ignore decode error
        }
      }

      if (res.ok && res.headers.get('content-type')?.includes('audio')) {
        const blob = await res.blob();
        if (this.isRecordingUser) return;
        const url = URL.createObjectURL(blob);
        const audio = new Audio(url);
        audio.volume = this.volume;
        this.activeAudio = audio;
        this.onSpeakingState?.(true);
        audio.onended = () => {
          URL.revokeObjectURL(url);
          if (this.activeAudio === audio) this.activeAudio = null;
          this.onSpeakingState?.(false);
        };
        audio.onerror = () => {
          URL.revokeObjectURL(url);
          if (this.activeAudio === audio) this.activeAudio = null;
          this.onSpeakingState?.(false);
        };
        await audio.play();
        return;
      }
    } catch {
      // Fall back cleanly to browser SpeechSynthesis below
    }

    if (
      typeof window !== 'undefined' &&
      'speechSynthesis' in window &&
      !this.isRecordingUser &&
      item.priority <= 4
    ) {
      try {
        const utter = new SpeechSynthesisUtterance(item.text);
        utter.volume = this.volume * 0.85;
        utter.lang = item.language === 'te-IN' ? 'te-IN' : 'en-IN';
        utter.rate = 0.96;
        utter.onstart = () => this.onSpeakingState?.(true);
        utter.onend = () => this.onSpeakingState?.(false);
        utter.onerror = () => this.onSpeakingState?.(false);
        window.speechSynthesis.speak(utter);
      } catch {
        this.onSpeakingState?.(false);
      }
    }
  }
}

export const speechQueue = new MikoSpeechCoordinator();
