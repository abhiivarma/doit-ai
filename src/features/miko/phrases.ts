import type { CoachingTone, MikoAnimationState, StudyLanguage } from '@/lib/contracts/entities';

export interface MikoPhraseContext {
  displayName?: string;
  language: StudyLanguage;
  coachingTone: CoachingTone;
  nextTaskTitle?: string;
}

export function getMikoGreeting(ctx: MikoPhraseContext): {
  text: string;
  romanizedCaption?: string;
} {
  const name = ctx.displayName?.trim();
  const hi = name ? `Hey ${name}! ` : '';
  if (ctx.language === 'te-IN') {
    return {
      text: `${hi}ఈ ఒక్క ప్రశ్నను పూర్తి చేద్దాం.`,
      romanizedCaption: `${hi}Ee okka prashnanu poorthi cheddam.`,
    };
  }
  if (ctx.language === 'mixed-te-en') {
    return {
      text: `${hi}Let's finish just this question — ఒక చిన్న step చాలు!`,
      romanizedCaption: `${hi}Let's finish just this question — oka chinna step chalu!`,
    };
  }
  return {
    text:
      ctx.coachingTone === 'energetic'
        ? `${hi}Let's crush just this one block together!`
        : `${hi}Let's finish just this question.`,
  };
}

export function getMikoAwayPrompt(ctx: MikoPhraseContext): {
  text: string;
  romanizedCaption?: string;
} {
  const name = ctx.displayName?.trim();
  const prefix = name ? `${name}, ` : 'Hey! ';
  if (ctx.language === 'te-IN') {
    return {
      text: `${prefix}కెమెరా ముందు నుండి ఎక్కడికి వెళ్ళావ్? వెంటనే డెస్క్ దగ్గరికి రా!`,
      romanizedCaption: `${prefix}Camera mundu nundi ekkadiki vellav? Ventane desk daggariki raa!`,
    };
  }
  return {
    text: `${prefix}Where did you go? You stepped away from the camera — get back to your desk!`,
    romanizedCaption: `${prefix}ekkadiki vellav? Come right back to your study desk!`,
  };
}

export function getMikoStrictExitPrompt(ctx: MikoPhraseContext): {
  text: string;
  romanizedCaption?: string;
} {
  const name = ctx.displayName?.trim();
  const prefix = name ? `${name}, ` : '';
  if (ctx.language === 'te-IN') {
    return {
      text: `${prefix}కమ్ ఆన్, కమ్ ఆన్! ఫుల్ స్క్రీన్ నుండి ఎందుకు బయటకు వచ్చావ్? వెంటనే ఫోకస్ మోడ్‌కి తిరిగి రా!`,
      romanizedCaption: `${prefix}Come on, come on! Full screen nundi enduku bayataku vachav? Focus mode ki tirigi raa!`,
    };
  }
  return {
    text: `${prefix}Come on, come on! You exited fullscreen! Return to fullscreen focus right now and finish your block!`,
  };
}

export function getMikoWakeAckPrompt(ctx: MikoPhraseContext & { agreed?: boolean }): {
  text: string;
} {
  const name = ctx.displayName?.trim();
  const hi = name ? `${name}, ` : '';
  if (ctx.agreed) {
    return {
      text: `Yes ${hi}I completely agree with you! Go ahead, what's next?`,
    };
  }
  return {
    text: `Hey ${hi}I'm listening! Ask me anything or tell me what we're studying.`,
  };
}

export function getMikoMasteredLine(ctx: MikoPhraseContext): {
  text: string;
  romanizedCaption?: string;
} {
  const next = ctx.nextTaskTitle ? ` Next up: ${ctx.nextTaskTitle}.` : '';
  if (ctx.language === 'te-IN') {
    return {
      text: `బాగా చేశారు!${next}`,
      romanizedCaption: `Baga chesaru!${next}`,
    };
  }
  return {
    text: `Nice work!${next}`,
  };
}

export const MIKO_STATE_LABELS: Record<MikoAnimationState, string> = {
  idle: 'Calm & ready',
  floating: 'Floating',
  blinking: 'Attentive',
  greeting: 'Saying hello',
  smiling: 'Happy',
  thinking: 'Thinking carefully',
  listening: 'Listening to you',
  speaking: 'Speaking',
  reading: 'Reading alongside you',
  writing: 'Taking notes with you',
  looking_left: 'Tracking left',
  looking_right: 'Tracking right',
  looking_down: 'Looking at notebook',
  curious: 'Curious check',
  concerned: 'Checking in',
  encouraging: 'Cheering you on',
  celebrating: 'Celebrating mastery',
  sleeping: 'Resting',
  taking_a_break: 'Taking a cozy break',
  victory_dance: 'Victory dance!',
};
