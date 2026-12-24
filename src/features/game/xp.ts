import type { RewardLedgerEntry, VerificationMode } from '@/lib/contracts/entities';

export const XP_FOCUS_BLOCK = 10;
export const XP_FIRST_MASTERY = 20;
export const XP_DUE_REVIEW = 5;
export const XP_PER_LEVEL = 100;

export interface ShopCatalogItem {
  key: string;
  name: string;
  category: 'visor' | 'accessory' | 'shell' | 'environment';
  coinCost: number;
  unlockLevel?: number;
  description: string;
  previewHex: string;
}

export const SHOP_CATALOG: ShopCatalogItem[] = [
  {
    key: 'env:midnight-bedroom',
    name: 'Cozy Midnight Bedroom',
    category: 'environment',
    coinCost: 0,
    unlockLevel: 1,
    description: 'Warm desk lamp glow and deep obsidian calm (Starter environment).',
    previewHex: '#2A251B',
  },
  {
    key: 'env:rainy-desk',
    name: 'Rainy Evening Desk',
    category: 'environment',
    coinCost: 25,
    unlockLevel: 1,
    description: 'Soft window rain streaks and cool indigo night atmosphere.',
    previewHex: '#1E293B',
  },
  {
    key: 'env:modern-library',
    name: 'Modern Library Hall',
    category: 'environment',
    coinCost: 0,
    unlockLevel: 3,
    description: 'Automatically unlocked at Level 3! Quiet oak reading lamps and tall shelves.',
    previewHex: '#27233A',
  },
  {
    key: 'env:japanese-room',
    name: 'Japanese Study Room',
    category: 'environment',
    coinCost: 40,
    description: 'Shoji screen ambient warmth and cherry night breeze.',
    previewHex: '#2A1F2D',
  },
  {
    key: 'env:mountain-cabin',
    name: 'Mountain Cabin',
    category: 'environment',
    coinCost: 50,
    description: 'Alpine dusk twilight with steady hearth warmth.',
    previewHex: '#1F2A2E',
  },
  {
    key: 'env:space-station',
    name: 'Orbital Study Pod',
    category: 'environment',
    coinCost: 75,
    description: 'Quiet starfield dome overlooking Earth horizon.',
    previewHex: '#0F172A',
  },
  {
    key: 'visor:mint-pulse',
    name: 'Luminous Mint Eyes',
    category: 'visor',
    coinCost: 0,
    unlockLevel: 1,
    description: 'Signature DOIT AI mint optical visor.',
    previewHex: '#4ADEB0',
  },
  {
    key: 'visor:violet-prism',
    name: 'Violet Prism Visor',
    category: 'visor',
    coinCost: 20,
    description: 'Electric violet visor optics for MIKO.',
    previewHex: '#8B5CF6',
  },
  {
    key: 'visor:solar-amber',
    name: 'Solar Amber Visor',
    category: 'visor',
    coinCost: 30,
    description: 'Warm golden visor glow celebrating deep streaks.',
    previewHex: '#FBBF24',
  },
  {
    key: 'acc:study-headphones',
    name: 'Lo-Fi Study Headphones',
    category: 'accessory',
    coinCost: 25,
    description: 'Floating studio headset resting beside MIKO.',
    previewHex: '#6366F1',
  },
  {
    key: 'acc:starlight-halo',
    name: 'Mastery Crown Ring',
    category: 'accessory',
    coinCost: 45,
    description: 'Soft orbiting ring awarded for consistent focus.',
    previewHex: '#FBBF24',
  },
  {
    key: 'shell:pearl-obsidian',
    name: 'Obsidian Trim Shell',
    category: 'shell',
    coinCost: 35,
    description: 'Sleek midnight chassis trim with pearl highlights.',
    previewHex: '#334155',
  },
];

export function calculateLevel(totalXp: number): {
  level: number;
  currentLevelXp: number;
  nextLevelXp: number;
  progressPercent: number;
} {
  const safeXp = Math.max(0, Math.floor(totalXp));
  const level = Math.floor(safeXp / XP_PER_LEVEL) + 1;
  const currentLevelXp = safeXp % XP_PER_LEVEL;
  return {
    level,
    currentLevelXp,
    nextLevelXp: XP_PER_LEVEL,
    progressPercent: Math.round((currentLevelXp / XP_PER_LEVEL) * 100),
  };
}

export function buildRewardKey(
  ownerId: string,
  taskId: string,
  rewardType: 'focus' | 'mastery' | 'review' | 'challenge',
  dateKey?: string
): string {
  if (rewardType === 'review' || rewardType === 'challenge') {
    const day = dateKey ?? new Date().toISOString().slice(0, 10);
    return `${ownerId}:${taskId}:${rewardType}:${day}`;
  }
  return `${ownerId}:${taskId}:${rewardType}`;
}

export interface ComputeSessionRewardsInput {
  ownerId: string;
  taskId: string;
  verification: VerificationMode;
  accuracyPercent: number;
  isDueReview: boolean;
  existingKeys: Set<string>;
  dateKey?: string;
}

export function computeEligibleRewards(input: ComputeSessionRewardsInput): {
  entries: Array<Omit<RewardLedgerEntry, 'id' | 'createdAt'>>;
  totalNewXp: number;
  totalNewCoins: number;
} {
  const entries: Array<Omit<RewardLedgerEntry, 'id' | 'createdAt'>> = [];

  // 1. Focus block XP (+10): allowed for verified, assisted, or self-reported completion
  const focusKey = buildRewardKey(input.ownerId, input.taskId, 'focus');
  if (!input.existingKeys.has(focusKey)) {
    entries.push({
      ownerId: input.ownerId,
      rewardKey: focusKey,
      deltaXp: XP_FOCUS_BLOCK,
      deltaCoins: 5,
      reason: 'Completed planned study block',
    });
  }

  // 2. First verified mastery XP (+20): ONLY when verified (live_sarvam or practice_demo) & >= 90%, NEVER self_reported
  const isVerifiedMastery =
    (input.verification === 'live_sarvam' || input.verification === 'practice_demo') &&
    input.accuracyPercent >= 90;

  if (isVerifiedMastery) {
    const masteryKey = buildRewardKey(input.ownerId, input.taskId, 'mastery');
    if (!input.existingKeys.has(masteryKey)) {
      entries.push({
        ownerId: input.ownerId,
        rewardKey: masteryKey,
        deltaXp: XP_FIRST_MASTERY,
        deltaCoins: 10,
        reason: 'First verified mastery of topic',
      });
    }
  }

  // 3. Due review XP (+5): only when verified recall >= 70% on a scheduled due review
  if (
    input.isDueReview &&
    (input.verification === 'live_sarvam' || input.verification === 'practice_demo') &&
    input.accuracyPercent >= 70
  ) {
    const reviewKey = buildRewardKey(input.ownerId, input.taskId, 'review', input.dateKey);
    if (!input.existingKeys.has(reviewKey)) {
      entries.push({
        ownerId: input.ownerId,
        rewardKey: reviewKey,
        deltaXp: XP_DUE_REVIEW,
        deltaCoins: 5,
        reason: 'Completed due spaced review',
      });
    }
  }

  const totalNewXp = entries.reduce((sum, e) => sum + e.deltaXp, 0);
  const totalNewCoins = entries.reduce((sum, e) => sum + e.deltaCoins, 0);
  return { entries, totalNewXp, totalNewCoins };
}

export function computeStreakUpdate(
  lastStudyDateIso: string | null,
  currentStreak: number,
  todayDateKey: string
): number {
  if (!lastStudyDateIso) return 1;
  if (lastStudyDateIso === todayDateKey) return Math.max(1, currentStreak);

  const prev = new Date(`${lastStudyDateIso}T00:00:00Z`).getTime();
  const curr = new Date(`${todayDateKey}T00:00:00Z`).getTime();
  const diffDays = Math.round((curr - prev) / (1000 * 60 * 60 * 24));
  if (diffDays === 1) {
    return currentStreak + 1;
  }
  return 1;
}
