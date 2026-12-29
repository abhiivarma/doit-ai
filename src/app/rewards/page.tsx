'use client';

import dynamic from 'next/dynamic';
import { useCallback, useEffect, useState } from 'react';
import { Award, Coins, Sparkles, Heart, Flame, CheckCircle2, Trophy } from 'lucide-react';
import { AppShell } from '@/components/ui/AppShell';
import { InventoryShop } from '@/components/game/InventoryShop';
import { StaticMiko } from '@/components/miko/StaticMiko';
import { useApp } from '@/components/providers/AppProvider';
import { speechQueue } from '@/features/miko/speechQueue';
import { calculateLevel, type ShopCatalogItem } from '@/features/game/xp';
import { db, ensureGuestProfile, GUEST_OWNER_ID } from '@/lib/local/db';
import type { MikoAnimationState } from '@/lib/contracts/entities';

const LazyMikoCanvas = dynamic(() => import('@/components/miko/MikoCanvas').then((m) => m.MikoCanvas), {
  ssr: false,
  loading: () => <StaticMiko state="smiling" size={160} />,
});

export default function RewardsPage() {
  const { profile, refreshProfile, updatePreferences, pushToast } = useApp();
  const [ownedKeys, setOwnedKeys] = useState<Set<string>>(new Set());
  const [previewPose, setPreviewPose] = useState<MikoAnimationState>('smiling');
  const [verifiedMasteryCount, setVerifiedMasteryCount] = useState(0);
  const [unlockingKey, setUnlockingKey] = useState<string | null>(null);

  const ownerId = profile?.id || GUEST_OWNER_ID;

  const loadInv = useCallback(async () => {
    try {
      const [items, ledger, attempts] = await Promise.all([
        db.inventory.where('ownerId').equals(ownerId).toArray(),
        db.rewardLedger.where('ownerId').equals(ownerId).toArray(),
        db.attempts.where('ownerId').equals(ownerId).toArray(),
      ]);
      setOwnedKeys(new Set(items.map((i) => i.itemKey)));
      const masteryFromLedger = ledger.filter((r) => r.rewardKey.endsWith(':mastery')).length;
      const verifiedAttempts = attempts.filter(
        (a) =>
          (a.verification === 'live_sarvam' || a.verification === 'practice_demo') &&
          a.feedback.accuracyPercent >= 90
      ).length;
      setVerifiedMasteryCount(Math.max(masteryFromLedger, verifiedAttempts));
    } catch (err) {
      pushToast({
        title: 'Could not load armory inventory',
        description: err instanceof Error ? err.message : 'IndexedDB read failed.',
        variant: 'warning',
      });
    }
  }, [ownerId, pushToast]);

  useEffect(() => {
    let active = true;
    ensureGuestProfile()
      .then(() =>
        Promise.all([
          db.inventory.where('ownerId').equals(ownerId).toArray(),
          db.rewardLedger.where('ownerId').equals(ownerId).toArray(),
          db.attempts.where('ownerId').equals(ownerId).toArray(),
        ])
      )
      .then(([items, ledger, attempts]) => {
        if (!active) return;
        setOwnedKeys(new Set(items.map((i) => i.itemKey)));
        const masteryFromLedger = ledger.filter((r) => r.rewardKey.endsWith(':mastery')).length;
        const verifiedAttempts = attempts.filter(
          (a) =>
            (a.verification === 'live_sarvam' || a.verification === 'practice_demo') &&
            a.feedback.accuracyPercent >= 90
        ).length;
        setVerifiedMasteryCount(Math.max(masteryFromLedger, verifiedAttempts));
      })
      .catch((err) => {
        if (!active) return;
        pushToast({
          title: 'Could not load armory inventory',
          description: err instanceof Error ? err.message : 'IndexedDB read failed.',
          variant: 'warning',
        });
      });
    return () => {
      active = false;
    };
  }, [ownerId, pushToast]);

  const xp = profile?.totalXp ?? 0;
  const coins = profile?.coins ?? 0;
  const streak = profile?.streakDays ?? 0;
  const levelInfo = calculateLevel(xp);

  const handleUnlock = async (item: ShopCatalogItem) => {
    if (!profile || unlockingKey) return;
    setUnlockingKey(item.key);
    try {
      const invId = `${ownerId}:${item.key}`;
      const outcome = await db.transaction('rw', [db.inventory, db.profiles], async () => {
        const existingInv = await db.inventory.get(invId);
        if (existingInv) return 'already_owned' as const;
        const dbProfile = (await db.profiles.get(ownerId)) ?? (await ensureGuestProfile());
        if (dbProfile.coins < item.coinCost) return 'insufficient' as const;
        const nowIso = new Date().toISOString();
        await db.inventory.put({
          id: invId,
          ownerId,
          itemKey: item.key,
          unlockedAt: nowIso,
        });
        await db.profiles.put({
          ...dbProfile,
          coins: dbProfile.coins - item.coinCost,
          updatedAt: nowIso,
        });
        return 'unlocked' as const;
      });

      if (outcome === 'already_owned') {
        await loadInv();
        pushToast({ title: `${item.name} is already unlocked`, variant: 'info' });
        return;
      }
      if (outcome === 'insufficient') {
        pushToast({ title: 'Not enough coins yet', variant: 'warning' });
        return;
      }

      await refreshProfile();
      await loadInv();
      setPreviewPose('celebrating');
      speechQueue.playTone('reward');
      pushToast({ title: `Unlocked ${item.name}!`, description: 'Click Equip Now to apply.', variant: 'xp' });
    } catch (err) {
      pushToast({
        title: 'Could not unlock item',
        description: err instanceof Error ? err.message : 'Transaction failed.',
        variant: 'warning',
      });
    } finally {
      setUnlockingKey(null);
    }
  };

  const handleEquip = async (item: ShopCatalogItem) => {
    if (item.category === 'visor') {
      await updatePreferences({ mikoVisorStyle: item.key, mikoColor: item.previewHex });
    } else if (item.category === 'accessory') {
      await updatePreferences({ mikoAccessory: item.key });
    } else if (item.category === 'shell') {
      await updatePreferences({ shellTheme: item.key });
    } else if (item.category === 'environment') {
      await updatePreferences({
        studyEnvironment: item.key.replace('env:', '') as NonNullable<typeof profile>['preferences']['studyEnvironment'],
      });
    }
    setPreviewPose('victory_dance');
    speechQueue.playTone('reward');
    pushToast({ title: `Equipped ${item.name}`, variant: 'success' });
  };

  const achievements = [
    {
      id: 'ach-1',
      title: 'First Focus Block',
      desc: 'Finish 1 timed focus session (+10 XP)',
      unlocked: xp >= 10,
      progress: Math.min(100, Math.round((xp / 10) * 100)),
      badge: 'Bronze Spark',
    },
    {
      id: 'ach-2',
      title: 'Evidence-Verified Recall',
      desc: 'Score 90%+ with quoted proof (+20 XP)',
      unlocked: verifiedMasteryCount >= 1,
      progress: verifiedMasteryCount >= 1 ? 100 : 0,
      badge: 'Silver Recall',
    },
    {
      id: 'ach-3',
      title: 'Streak Builder',
      desc: 'Build a 3-day verified consistency streak',
      unlocked: streak >= 3,
      progress: Math.min(100, Math.round((streak / 3) * 100)),
      badge: 'Consistent Mind',
    },
    {
      id: 'ach-4',
      title: 'Modern Library Unlock',
      desc: 'Reach Level 3 (200 XP) for Library Hall',
      unlocked: levelInfo.level >= 3,
      progress: Math.min(100, Math.round((xp / 200) * 100)),
      badge: 'Scholar Architect',
    },
  ];

  const bondRank =
    (profile?.friendshipPoints ?? 10) >= 60
      ? 'Trusted Partner'
      : (profile?.friendshipPoints ?? 10) >= 25
        ? 'Desk Companion'
        : 'Curious Spark';

  return (
    <AppShell>
      <div className="space-y-6">
        {/* Interactive Live 3D MIKO Companion Armory Stage */}
        <header className="rounded-[16px] bg-[#0F1011] border border-[#23252A] p-6 grid md:grid-cols-[auto_1fr_auto] items-center gap-6">
          <div className="flex flex-col items-center bg-transparent">
            <LazyMikoCanvas
              state={previewPose}
              visorColor={profile?.preferences.mikoColor}
              visorStyle={profile?.preferences.mikoVisorStyle}
              accessory={profile?.preferences.mikoAccessory}
              shellTheme={profile?.preferences.shellTheme}
              lowPowerMode={profile?.preferences.lowPowerMode ?? false}
              reducedMotion={profile?.preferences.reducedMotion ?? false}
              size={165}
            />
            <div className="flex flex-wrap justify-center gap-1 mt-1">
              {(
                [
                  ['smiling', 'Smile'],
                  ['greeting', 'Wave'],
                  ['reading', 'Read'],
                  ['victory_dance', 'Celebrate'],
                ] as Array<[MikoAnimationState, string]>
              ).map(([pose, label]) => (
                <button
                  key={pose}
                  type="button"
                  onClick={() => setPreviewPose(pose)}
                  className={`px-2 py-0.5 rounded text-[10px] font-medium border transition ${
                    previewPose === pose
                      ? 'bg-[#18191A] border-[#D0D6E0]/50 text-[#F7F8F8]'
                      : 'bg-[#08090A] border-[#23252A] text-[#8A8F98] hover:text-[#F7F8F8]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-game text-xs font-bold px-2.5 py-0.5 rounded-full bg-[#27A644]/20 text-[#27A644] border border-[#27A644]/40">
                LEVEL {levelInfo.level}
              </span>
              <span className="inline-flex items-center gap-1 text-xs px-2.5 py-0.5 rounded-full bg-[#141516] border border-[#23252A] text-[#FF7B72]">
                <Heart className="w-3 h-3 fill-current" />
                {bondRank} ({profile?.friendshipPoints ?? 10} bond)
              </span>
              <span className="inline-flex items-center gap-1 text-xs px-2.5 py-0.5 rounded-full bg-[#141516] border border-[#23252A] text-[#E3B341]">
                <Flame className="w-3 h-3" />
                {streak}d streak
              </span>
            </div>

            <h1 className="font-heading text-2xl font-semibold text-[#F7F8F8]">
              {profile?.preferences.mikoName || 'MIKO'} Armory &amp; Progression
            </h1>
            <p className="text-xs text-[#8A8F98] max-w-xl">
              Preview visors, accessories, and rooms directly on your companion. Coins are earned strictly through verified recall and focus blocks — zero real-money purchases.
            </p>

            {/* Level Progress Meter */}
            <div className="max-w-md space-y-1">
              <div className="flex justify-between text-[11px] font-timer text-[#8A8F98]">
                <span>Level {levelInfo.level} Progress</span>
                <span>{levelInfo.currentLevelXp}/100 XP to Level {levelInfo.level + 1}</span>
              </div>
              <div className="h-2 w-full rounded-full bg-[#08090A] border border-[#23252A] overflow-hidden">
                <div
                  className="h-full bg-[#27A644] rounded-full transition-all duration-300"
                  style={{ width: `${levelInfo.progressPercent}%` }}
                />
              </div>
            </div>
          </div>

          <div className="flex sm:flex-col gap-3">
            <div className="rounded-[10px] bg-[#141516] border border-[#23252A] px-4 py-2.5 text-center min-w-[104px]">
              <span className="text-[11px] text-[#8A8F98] block">Total XP</span>
              <span className="font-timer text-xl font-bold text-[#D0D6E0] inline-flex items-center gap-1">
                <Sparkles className="w-4 h-4" />
                {xp}
              </span>
            </div>
            <div className="rounded-[10px] bg-[#141516] border border-[#23252A] px-4 py-2.5 text-center min-w-[104px]">
              <span className="text-[11px] text-[#8A8F98] block">Coins</span>
              <span className="font-timer text-xl font-bold text-[#E3B341] inline-flex items-center gap-1">
                <Coins className="w-4 h-4" />
                {coins}
              </span>
            </div>
          </div>
        </header>

        {/* Trophy & Achievement Cabinet */}
        <section className="space-y-3">
          <h2 className="font-heading text-sm font-semibold text-[#F7F8F8] flex items-center gap-2">
            <Trophy className="w-4 h-4 text-[#E3B341]" />
            Verified Achievements &amp; Milestones
          </h2>
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {achievements.map((a) => (
              <div
                key={a.id}
                className={`rounded-[12px] border p-4 space-y-2.5 ${
                  a.unlocked
                    ? 'bg-[#0F1011] border-[#E3B341]/50'
                    : 'bg-[#0F1011] border-[#23252A]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`text-[10px] font-game px-2 py-0.5 rounded border ${
                      a.unlocked
                        ? 'bg-[#E3B341]/15 border-[#E3B341]/40 text-[#E3B341]'
                        : 'bg-[#141516] border-[#23252A] text-[#8A8F98]'
                    }`}
                  >
                    {a.badge}
                  </span>
                  {a.unlocked ? (
                    <CheckCircle2 className="w-4 h-4 text-[#27A644]" />
                  ) : (
                    <Award className="w-4 h-4 text-[#8594AA]" />
                  )}
                </div>
                <div>
                  <p className="text-sm font-semibold text-[#F7F8F8]">{a.title}</p>
                  <p className="text-xs text-[#8A8F98] mt-0.5">{a.desc}</p>
                </div>
                <div className="h-1 w-full rounded-full bg-[#08090A] overflow-hidden">
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${a.progress}%`,
                      backgroundColor: a.unlocked ? '#27A644' : '#5E6AD2',
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Visual Customization Armory */}
        <section className="space-y-3">
          <h2 className="font-heading text-sm font-semibold text-[#F7F8F8]">
            Unlockable Environments, Visors &amp; Companion Gear
          </h2>
          <InventoryShop
            coins={coins}
            level={levelInfo.level}
            ownedKeys={ownedKeys}
            equippedVisor={profile?.preferences.mikoVisorStyle ?? 'visor:mint-pulse'}
            equippedAccessory={profile?.preferences.mikoAccessory ?? 'none'}
            equippedShell={profile?.preferences.shellTheme ?? 'default'}
            equippedEnv={profile?.preferences.studyEnvironment ?? 'midnight-bedroom'}
            unlockingKey={unlockingKey}
            onUnlock={handleUnlock}
            onEquip={handleEquip}
          />
        </section>
      </div>
    </AppShell>
  );
}
