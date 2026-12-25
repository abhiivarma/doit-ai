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
  const formalPrefix = name ? `Good day, ${name}. ` : 'Good day. ';
  if (ctx.language === 'te-IN') {
    return {
      text: `${formalPrefix}దయచేసి ఈ ప్రశ్నతో మన అధ్యయనాన్ని ప్రశాంతంగా ప్రారంభిద్దాం.`,
      romanizedCaption: `${formalPrefix}Dayachesi ee prashnatho mana adhyayananni prashantanga prarambhiddam.`,
    };
  }
  if (ctx.language === 'mixed-te-en') {
    return {
      text: `${formalPrefix}Please focus calmly — ఈ ఒక్క concept పూర్తి చేద్దాం.`,
      romanizedCaption: `${formalPrefix}Please focus calmly — ee okka concept poorthi cheddam.`,
    };
  }
  return {
    text:
      ctx.coachingTone === 'energetic'
        ? `${formalPrefix}Let us focus diligently and complete this study block cleanly.`
        : `${formalPrefix}Let us proceed calmly with this study objective.`,
  };
}

export function getMikoAwayPrompt(ctx: MikoPhraseContext): {
  text: string;
  romanizedCaption?: string;
} {
  const name = ctx.displayName?.trim();
  const prefix = name ? `${name}, ` : '';
  if (ctx.language === 'te-IN') {
    return {
      text: `${prefix}మీరు కెమెరా ముందు నుండి వెళ్ళినట్లు కనిపిస్తోంది. దయచేసి వెంటనే మీ అధ్యయన స్థలానికి తిరిగి రండి.`,
      romanizedCaption: `${prefix}Meeru camera mundu nundi vellinatlu kanipistondi. Dayachesi ventane mee study desk ki tirigi randi.`,
    };
  }
  return {
    text: `${prefix}Come on, come on! It appears you have stepped away from your workstation. Kindly return to your desk immediately.`,
    romanizedCaption: `${prefix}Dayachesi ventane mee study desk ki tirigi randi!`,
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
      text: `${prefix}కమ్ ఆన్, కమ్ ఆన్! మీరు ఫుల్ స్క్రీన్ మోడ్ నుండి బయటకు వచ్చారు. దయచేసి వెంటనే ఫుల్ స్క్రీన్ ఫోకస్ మోడ్‌కు తిరిగి రండి.`,
      romanizedCaption: `${prefix}Come on, come on! Meeru fullscreen mode nundi bayataku vacharu. Dayachesi ventane focus mode ki tirigi randi.`,
    };
  }
  return {
    text: `${prefix}Come on, come on! You have exited fullscreen mode. Kindly return to fullscreen focus immediately and resume your study block.`,
  };
}

export function getMikoFullscreenReturnPrompt(
  ctx: MikoPhraseContext & { context?: 'fullscreen' | 'desk' }
): {
  text: string;
  romanizedCaption?: string;
} {
  const name = ctx.displayName?.trim();
  const formalAddr = name ? `, ${name}` : '';
  const isDesk = ctx.context === 'desk';
  if (ctx.language === 'te-IN') {
    return isDesk
      ? {
          text: `మీ అధ్యయన స్థలానికి తిరిగి వచ్చినందుకు ధన్యవాదాలు${formalAddr}. దయచేసి మీ అధ్యయనాన్ని శ్రద్ధగా కొనసాగించండి.`,
          romanizedCaption: `Mee study desk ki tirigi vachinanduku dhanyavadalu${formalAddr}. Dayachesi mee adhyayananni shraddhaga konasaginchandi.`,
        }
      : {
          text: `ఫుల్ స్క్రీన్ ఫోకస్ మోడ్‌కు తిరిగి వచ్చినందుకు ధన్యవాదాలు${formalAddr}. దయచేసి మీ అధ్యయనాన్ని శ్రద్ధగా కొనసాగించండి.`,
          romanizedCaption: `Fullscreen focus mode ki tirigi vachinanduku dhanyavadalu${formalAddr}. Dayachesi mee adhyayananni shraddhaga konasaginchandi.`,
        };
  }
  if (ctx.language === 'mixed-te-en') {
    return {
      text: `Thank you for returning to ${isDesk ? 'your study desk' : 'fullscreen focus'}${formalAddr}. మీ ఏకాగ్రత అభినందనీయం — please proceed with your studies.`,
      romanizedCaption: `Thank you for returning to ${isDesk ? 'your study desk' : 'fullscreen focus'}${formalAddr}. Mee ekagrata abhinandaneeyam — please proceed with your studies.`,
    };
  }
  return {
    text: isDesk
      ? `Thank you for your return to your study desk${formalAddr}. Your diligence is sincerely appreciated; please resume your studies calmly.`
      : `Thank you for your return to fullscreen focus${formalAddr}. Your commitment is sincerely appreciated; please resume your studies calmly.`,
  };
}

export function getMikoWakeAckPrompt(ctx: MikoPhraseContext & { agreed?: boolean }): {
  text: string;
} {
  const name = ctx.displayName?.trim();
  const hi = name ? `, ${name}` : '';
  if (ctx.agreed) {
    return {
      text: `Certainly${hi}. I concur completely. Kindly proceed with your next point.`,
    };
  }
  return {
    text: `Yes${hi}, I am listening attentively. Kindly state your question or topic.`,
  };
}

export function getMikoMasteredLine(ctx: MikoPhraseContext): {
  text: string;
  romanizedCaption?: string;
} {
  const next = ctx.nextTaskTitle ? ` Our next objective is ${ctx.nextTaskTitle}.` : '';
  if (ctx.language === 'te-IN') {
    return {
      text: `అద్భుతంగా పూర్తి చేశారు.${next}`,
      romanizedCaption: `Adbhutanga poorthi chesaru.${next}`,
    };
  }
  return {
    text: `Well done. You have demonstrated strong mastery.${next}`,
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
