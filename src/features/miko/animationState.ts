import type { MikoAnimationState, SessionLifecycleState, VisionObservationState } from '@/lib/contracts/entities';

export function deriveMikoStateFromContext(params: {
  sessionState: SessionLifecycleState;
  vision: VisionObservationState;
  isListening: boolean;
  isSpeaking: boolean;
  isThinking: boolean;
  phoneSuspected: boolean;
  gazeX: number;
  gazeY: number;
}): MikoAnimationState {
  if (params.isSpeaking) return 'speaking';
  if (params.isThinking) return 'thinking';

  if (params.sessionState === 'break') return 'taking_a_break';
  if (params.sessionState === 'ended') return 'celebrating';
  if (params.sessionState === 'paused' || params.sessionState === 'checking') return 'concerned';
  if (params.phoneSuspected) return 'curious';

  if (params.isListening || params.sessionState === 'recall') return 'listening';
  if (params.sessionState === 'feedback') return 'encouraging';

  if (params.sessionState === 'focusing') {
    if (params.vision === 'possible_writing') return 'writing';
    if (params.vision === 'book_likely') return 'reading';
    if (params.gazeY < -0.35) return 'looking_down';
    if (params.gazeX < -0.45) return 'looking_left';
    if (params.gazeX > 0.45) return 'looking_right';
    return 'reading';
  }

  return 'idle';
}
