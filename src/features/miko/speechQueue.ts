import { sfx } from './sfx';
import type { StudyLanguage } from '@/lib/contracts/entities';

export type SpeechPriority = 1 | 2 | 3 | 4 | 5;

export interface QueuedSpeechItem {
  id: string;
  priority: SpeechPriority;
  text: string;
  language: StudyLanguage;
  speaker?: string;
  romanizedCaption?: string;
}

class MikoSpeechCoordinator {
  private activeAudio: HTMLAudioElement | null = null;
  private activeBufferSource: AudioBufferSourceNode | null = null;
  private activeTtsAbort: AbortController | null = null;
  private speakEpoch = 0;
  private speakingNow = false;
  private lastSpeechEndedAt = 0;
  private speakingListeners = new Set<(speaking: boolean) => void>();
  private audioCtx: AudioContext | null = null;
  private isRecordingUser = false;
  private muted = false;
  private volume = 0.85;
  private textOnly = false;
  private voiceIdEn = 'priya';
  private voiceIdTe = 'kavya';
  private onCaption?: (caption: string | null) => void;
  private onSpeakingState?: (speaking: boolean) => void;

  private emitSpeaking(speaking: boolean): void {
    const wasSpeaking = this.speakingNow;
    this.speakingNow = speaking;
    if (wasSpeaking && !speaking) {
      this.lastSpeechEndedAt = Date.now();
    }
    this.onSpeakingState?.(speaking);
    this.speakingListeners.forEach((cb) => {
      try {
        cb(speaking);
      } catch {
        // ignore listener failure
      }
    });
  }

  public subscribeSpeaking(cb: (speaking: boolean) => void): () => void {
    this.speakingListeners.add(cb);
    return () => {
      this.speakingListeners.delete(cb);
    };
  }

  /** Returns true while TTS is fetching/playing OR during post-playback echo cooldown. */
  public isSpeakingOrCoolingDown(cooldownMs = 950): boolean {
    if (this.speakingNow) return true;
    return this.lastSpeechEndedAt > 0 && Date.now() - this.lastSpeechEndedAt < cooldownMs;
  }

  public configure(opts: {
    muted: boolean;
    volume: number;
    textOnly: boolean;
    voiceIdEn?: string;
    voiceIdTe?: string;
    onCaption?: (caption: string | null) => void;
    onSpeakingState?: (speaking: boolean) => void;
  }): void {
    this.muted = opts.muted;
    this.volume = Math.max(0, Math.min(1, opts.volume));
    this.textOnly = opts.textOnly;
    if (opts.voiceIdEn) this.voiceIdEn = opts.voiceIdEn;
    if (opts.voiceIdTe) this.voiceIdTe = opts.voiceIdTe;
    if (opts.onCaption) this.onCaption = opts.onCaption;
    if (opts.onSpeakingState) this.onSpeakingState = opts.onSpeakingState;
    sfx.configure({ muted: this.muted, textOnly: this.textOnly, volume: this.volume });
    if (this.muted || this.textOnly) {
      this.stopAll();
    }
  }

  /** Call synchronously inside click handler so Chrome allows async audio output cleanly */
  public unlockAudio(): void {
    sfx.unlock();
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
    if (kind === 'alert') {
      sfx.play('shout');
      return;
    }
    if (kind === 'reward') {
      sfx.play('reward');
      return;
    }
    try {
      this.unlockAudio();
      const ctx = this.audioCtx;
      if (!ctx) return;

      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const now = ctx.currentTime;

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

  private stopActiveNodesOnly(): void {
    if (this.activeBufferSource) {
      try {
        this.activeBufferSource.onended = null;
        this.activeBufferSource.stop();
      } catch {
        // ignore stopped node
      }
      this.activeBufferSource = null;
    }
    if (this.activeAudio) {
      try {
        this.activeAudio.onended = null;
        this.activeAudio.onerror = null;
        this.activeAudio.pause();
        this.activeAudio.currentTime = 0;
      } catch {
        // ignore
      }
      this.activeAudio = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  }

  /** Immediately halts active TTS fetches, WebAudio nodes, HTMLAudio, and browser speech synthesis. */
  public interrupt(): void {
    this.stopAll(true);
  }

  public stopAll(bumpEpoch = true): void {
    if (bumpEpoch) {
      this.speakEpoch += 1;
    }
    if (this.activeTtsAbort) {
      try {
        this.activeTtsAbort.abort();
      } catch {
        // ignore abort failure
      }
      this.activeTtsAbort = null;
    }
    this.stopActiveNodesOnly();
    this.emitSpeaking(false);
  }

  public async speak(item: QueuedSpeechItem): Promise<void> {
    if (this.isRecordingUser && item.priority > 3) return;

    this.onCaption?.(item.romanizedCaption ? `${item.text} (${item.romanizedCaption})` : item.text);

    if (this.muted || this.textOnly) {
      return;
    }

    // Invalidate any prior in-flight TTS fetch or overlapping playback immediately
    const myEpoch = ++this.speakEpoch;
    this.stopAll(false);

    if (item.priority === 3) {
      this.playTone('alert');
    }

    this.unlockAudio();

    const abortController = new AbortController();
    this.activeTtsAbort = abortController;
    // Mark speaking immediately during fetch so mic listeners pause right away (no echo race)
    this.emitSpeaking(true);

    const chosenSpeaker =
      item.speaker || (item.language === 'en-IN' ? this.voiceIdEn : this.voiceIdTe);

    let wasAborted = false;
    try {
      const res = await fetch('/api/speech/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: item.text.slice(0, 1500),
          language: item.language,
          speaker: chosenSpeaker,
          includeRomanizedCaption: true,
        }),
        signal: abortController.signal,
      });

      if (myEpoch !== this.speakEpoch || this.muted || this.textOnly || (this.isRecordingUser && item.priority > 3)) {
        return;
      }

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
        const arrBuf = await res.arrayBuffer();
        if (myEpoch !== this.speakEpoch || this.muted || this.textOnly || (this.isRecordingUser && item.priority > 3)) {
          return;
        }

        // Primary path: play via already-unlocked AudioContext so async Chrome SpeechRecognition callbacks NEVER trigger autoplay NotAllowedError
        const ctx = this.audioCtx;
        if (ctx) {
          try {
            if (ctx.state === 'suspended') {
              await ctx.resume();
            }
            const decoded = await ctx.decodeAudioData(arrBuf.slice(0));
            if (myEpoch !== this.speakEpoch || this.muted || this.textOnly || (this.isRecordingUser && item.priority > 3)) {
              return;
            }
            this.stopActiveNodesOnly();
            const src = ctx.createBufferSource();
            const gain = ctx.createGain();
            gain.gain.setValueAtTime(this.volume, ctx.currentTime);
            src.buffer = decoded;
            src.connect(gain);
            gain.connect(ctx.destination);
            this.activeBufferSource = src;
            this.emitSpeaking(true);
            src.onended = () => {
              if (this.activeBufferSource === src) this.activeBufferSource = null;
              if (myEpoch === this.speakEpoch) {
                this.emitSpeaking(false);
              }
            };
            src.start(0);
            return;
          } catch {
            // Fall through safely to HTMLAudioElement if still current epoch
          }
        }

        if (myEpoch !== this.speakEpoch || this.muted || this.textOnly) {
          return;
        }
        this.stopActiveNodesOnly();
        const blob = new Blob([arrBuf], { type: 'audio/wav' });
        const url = URL.createObjectURL(blob);
        const audio = new Audio(url);
        audio.volume = this.volume;
        this.activeAudio = audio;
        this.emitSpeaking(true);
        audio.onended = () => {
          URL.revokeObjectURL(url);
          if (this.activeAudio === audio) this.activeAudio = null;
          if (myEpoch === this.speakEpoch) {
            this.emitSpeaking(false);
          }
        };
        audio.onerror = () => {
          URL.revokeObjectURL(url);
          if (this.activeAudio === audio) this.activeAudio = null;
          if (myEpoch === this.speakEpoch) {
            this.emitSpeaking(false);
          }
        };
        await audio.play();
        return;
      }
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError' || abortController.signal.aborted || myEpoch !== this.speakEpoch) {
        wasAborted = true;
      }
    } finally {
      if (this.activeTtsAbort === abortController) {
        this.activeTtsAbort = null;
      }
    }

    if (wasAborted || myEpoch !== this.speakEpoch || this.muted || this.textOnly) {
      if (myEpoch === this.speakEpoch) {
        this.emitSpeaking(false);
      }
      return;
    }

    if (
      typeof window !== 'undefined' &&
      'speechSynthesis' in window &&
      !this.isRecordingUser &&
      item.priority <= 4
    ) {
      try {
        this.stopActiveNodesOnly();
        const utter = new SpeechSynthesisUtterance(item.text);
        utter.volume = this.volume * 0.85;
        utter.lang = item.language === 'te-IN' ? 'te-IN' : 'en-IN';
        utter.rate = 0.96;
        utter.onstart = () => {
          if (myEpoch === this.speakEpoch) this.emitSpeaking(true);
        };
        utter.onend = () => {
          if (myEpoch === this.speakEpoch) this.emitSpeaking(false);
        };
        utter.onerror = () => {
          if (myEpoch === this.speakEpoch) this.emitSpeaking(false);
        };
        window.speechSynthesis.speak(utter);
        return;
      } catch {
        // fall through
      }
    }

    if (myEpoch === this.speakEpoch) {
      this.emitSpeaking(false);
    }
  }
}

export const speechQueue = new MikoSpeechCoordinator();
