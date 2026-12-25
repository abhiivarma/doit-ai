export type QuitTier = 'too_early' | 'middle' | 'almost_there' | 'completed';

export interface BuddyReaction {
  tier: QuitTier;
  mood: 'playful' | 'supportive' | 'determined' | 'party';
  message: string;
  primaryButtonLabel: string;
  secondaryButtonLabel: string;
  elapsedMinutes: number;
  remainingMinutes: number;
  totalMinutes: number;
  progress: number;
}

const TOO_EARLY_MESSAGES = [
  "Bro, {elapsedMinutes} minutes?? Are you serious about your prep or just warming up the chair? 😂 Get back in there!",
  "Nah bro, quitting at {elapsedMinutes}m is crazy. Your syllabus isn't going to read itself! One more try?",
  "Wait, that's it? Bro my CPU didn't even finish booting up yet. Sit back down and lock in! 💀",
];

const MIDDLE_MESSAGE =
  "Good start bro, that's {elapsedMinutes}m down. Take a deep breath—want to knock out the remaining {remainingMinutes}m?";

const ALMOST_THERE_MESSAGES = [
  "Come on bro, you can do it! Just {remainingMinutes} more minutes left—don't drop it right at the finish line! 🔥",
  "Bro you're literally at {elapsedMinutes}m out of {totalMinutes}m. Push through the last {remainingMinutes}m, you got this!",
  "So close! Just {remainingMinutes} tiny minutes and that XP is yours. Stay with me, bro!",
];

const COMPLETED_MESSAGES = [
  "Yeah bro, you did it! 🎉 Full {totalMinutes} minutes locked in. Proud of you—take a break, you earned it.",
  "W session! {totalMinutes}/{totalMinutes} complete. That's how you actually get ahead. Good job bro! 🚀",
  "Boom! {totalMinutes} minutes done, zero excuses. You crushed it today, bro.",
];

function formatTemplate(
  template: string,
  values: { elapsedMinutes: number; remainingMinutes: number; totalMinutes: number }
): string {
  return template
    .replaceAll('{elapsedMinutes}', String(values.elapsedMinutes))
    .replaceAll('{remainingMinutes}', String(values.remainingMinutes))
    .replaceAll('{totalMinutes}', String(values.totalMinutes));
}

function pickFrom<T>(items: readonly T[], seed?: number): T {
  const idx =
    typeof seed === 'number' && Number.isFinite(seed)
      ? Math.abs(Math.floor(seed)) % items.length
      : Math.floor(Math.random() * items.length);
  return items[idx];
}

export function getQuitTier(progress: number): QuitTier {
  if (progress >= 1) return 'completed';
  if (progress >= 0.7) return 'almost_there';
  if (progress >= 0.25) return 'middle';
  return 'too_early';
}

export function getStudyBuddyReaction(
  totalSeconds: number,
  elapsedSeconds: number,
  seed?: number
): BuddyReaction {
  const safeTotal = Math.max(60, Math.floor(totalSeconds));
  const safeElapsed = Math.max(0, Math.min(safeTotal, Math.floor(elapsedSeconds)));
  const remainingSeconds = Math.max(0, safeTotal - safeElapsed);
  const progress = safeElapsed / safeTotal;

  const totalMinutes = Math.max(1, Math.round(safeTotal / 60));
  const elapsedMinutes =
    safeElapsed > 0 ? Math.max(1, Math.round(safeElapsed / 60)) : 0;
  const remainingMinutes =
    remainingSeconds > 0 ? Math.max(1, Math.round(remainingSeconds / 60)) : 0;

  const tier = getQuitTier(progress);
  const templateVars = { elapsedMinutes, remainingMinutes, totalMinutes };

  if (tier === 'completed') {
    return {
      tier,
      mood: 'party',
      message: formatTemplate(pickFrom(COMPLETED_MESSAGES, seed), templateVars),
      primaryButtonLabel: 'Start another block',
      secondaryButtonLabel: 'Take a 5m break',
      elapsedMinutes: totalMinutes,
      remainingMinutes: 0,
      totalMinutes,
      progress: 1,
    };
  }

  if (tier === 'almost_there') {
    return {
      tier,
      mood: 'determined',
      message: formatTemplate(pickFrom(ALMOST_THERE_MESSAGES, seed), templateVars),
      primaryButtonLabel: "Let's finish it! (Resume)",
      secondaryButtonLabel: 'Stop anyway',
      elapsedMinutes,
      remainingMinutes,
      totalMinutes,
      progress,
    };
  }

  if (tier === 'middle') {
    return {
      tier,
      mood: 'supportive',
      message: formatTemplate(MIDDLE_MESSAGE, templateVars),
      primaryButtonLabel: 'Keep going',
      secondaryButtonLabel: 'End session',
      elapsedMinutes,
      remainingMinutes,
      totalMinutes,
      progress,
    };
  }

  return {
    tier: 'too_early',
    mood: 'playful',
    message: formatTemplate(pickFrom(TOO_EARLY_MESSAGES, seed), templateVars),
    primaryButtonLabel: 'Okay fine, lock back in',
    secondaryButtonLabel: 'I really gotta go',
    elapsedMinutes,
    remainingMinutes,
    totalMinutes,
    progress,
  };
}
