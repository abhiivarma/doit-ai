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
  const hi = name ? `Yo ${name}! ` : 'Yo! ';
  if (ctx.language === 'te-IN') {
    return {
      text: `${hi}ఈ concept ని ఇప్పుడు ఒకేసారి finish చేద్దాం. Ready aa?`,
      romanizedCaption: `${hi}Ee concept ni ippudu okesari finish cheddam. Ready aa?`,
    };
  }
  if (ctx.language === 'mixed-te-en') {
    return {
      text: `${hi}Lock in bro — ఈ ఒక్క concept పూర్తి చేద్దాం!`,
      romanizedCaption: `${hi}Lock in bro — ee okka concept poorthi cheddam!`,
    };
  }
  return {
    text:
      ctx.coachingTone === 'energetic'
        ? `${hi}Lock in — let's crush this block together! 🔥`
        : `${hi}No stress, just one solid block. Let's knock it out.`,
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
      text: `${prefix}ఏమైంది bro, camera ముందు లేవు! త్వరగా desk దగ్గరకు రా.`,
      romanizedCaption: `${prefix}Emaindi bro, camera mundu levu! Twaraga desk daggaraku ra.`,
    };
  }
  return {
    text: `${prefix}Come on, come on! Where did you go bro? Get back to your desk and lock in!`,
    romanizedCaption: `${prefix}Twaraga desk daggaraku ra bro!`,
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
    text: `${prefix}Come on, come on! You left fullscreen bro — jump right back in and keep the streak alive!`,
  };
}

export function getMikoFullscreenReturnPrompt(
  ctx: MikoPhraseContext & { context?: 'fullscreen' | 'desk' }
): {
  text: string;
  romanizedCaption?: string;
} {
  const name = ctx.displayName?.trim();
  const buddyAddr = name ? `, ${name}` : ' bro';
  const isDesk = ctx.context === 'desk';
  if (ctx.language === 'te-IN') {
    return isDesk
      ? {
          text: `సూపర్${buddyAddr}, మళ్ళీ desk దగ్గరకు వచ్చావ్! ఇప్పుడు మళ్ళీ start చేద్దాం.`,
          romanizedCaption: `Super${buddyAddr}, malli desk daggaraku vachav! Ippudu malli start cheddam.`,
        }
      : {
          text: `ఆహా${buddyAddr}, మళ్ళీ fullscreen లోకి వచ్చావ్! ఇక finish చేసేద్దాం.`,
          romanizedCaption: `Aha${buddyAddr}, malli fullscreen loki vachav! Ika finish cheseddam.`,
        };
  }
  if (ctx.language === 'mixed-te-en') {
    return {
      text: `Ayy welcome back${buddyAddr}! మళ్ళీ ${isDesk ? 'desk' : 'fullscreen'} లో ఉన్నావ్ — let's crush the rest!`,
      romanizedCaption: `Ayy welcome back${buddyAddr}! Malli ${isDesk ? 'desk' : 'fullscreen'} lo unnav — let's crush the rest!`,
    };
  }
  return {
    text: isDesk
      ? `Ayy welcome back to your desk${buddyAddr}! Timer's rolling — let's finish strong. 🔥`
      : `Ayy welcome back to fullscreen${buddyAddr}! Glad you didn't bail — let's crush this block! 🔥`,
  };
}

export function getMikoWakeAckPrompt(ctx: MikoPhraseContext & { agreed?: boolean }): {
  text: string;
} {
  const name = ctx.displayName?.trim();
  const hi = name ? `, ${name}` : ' bro';
  if (ctx.agreed) {
    return {
      text: `Facts${hi}! 100% with you on that — hit me with the next point.`,
    };
  }
  return {
    text: `Yeah${hi}, I'm listening! What are we tackling?`,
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
    text: `W session bro! You actually locked this down.${next}`,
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
