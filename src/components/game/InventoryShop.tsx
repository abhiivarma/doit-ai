'use client';

import { Coins, Check, Lock, Sparkles } from 'lucide-react';
import { SHOP_CATALOG, type ShopCatalogItem } from '@/features/game/xp';
import { Button } from '@/components/ui/Button';

function ItemArtwork({ item }: { item: ShopCatalogItem }) {
  if (item.category === 'environment') {
    return (
      <div
        className="w-full h-24 rounded-[8px] border border-[#23252A] relative overflow-hidden flex items-end p-2.5"
        style={{
          background: `radial-gradient(circle at 78% 22%, ${item.previewHex}, #08090A 78%)`,
        }}
      >
        <svg viewBox="0 0 120 56" className="w-full h-full opacity-75">
          <rect x="74" y="6" width="38" height="32" rx="4" stroke="#D0D6E0" strokeOpacity="0.45" strokeWidth="1.2" fill="#08090A" fillOpacity="0.5" />
          <line x1="93" y1="6" x2="93" y2="38" stroke="#D0D6E0" strokeOpacity="0.3" />
          <path d="M6 48 H114" stroke="#23252A" strokeWidth="1.5" />
          <circle cx="26" cy="24" r="5" fill="#E3B341" fillOpacity="0.7" />
        </svg>
        <span className="absolute top-2 left-2 text-[10px] font-medium px-2 py-0.5 rounded bg-[#08090A]/80 border border-[#23252A] text-[#D0D6E0]">
          Environment
        </span>
      </div>
    );
  }

  if (item.category === 'visor') {
    return (
      <div className="w-full h-24 rounded-[8px] border border-[#23252A] bg-[#08090A] relative flex items-center justify-center">
        <div className="w-24 h-12 rounded-full bg-[#121316] border border-[#23252A] flex items-center justify-center gap-4">
          <span className="w-3.5 h-5 rounded-full shadow-lg" style={{ backgroundColor: item.previewHex, boxShadow: `0 0 14px ${item.previewHex}` }} />
          <span className="w-3.5 h-5 rounded-full shadow-lg" style={{ backgroundColor: item.previewHex, boxShadow: `0 0 14px ${item.previewHex}` }} />
        </div>
        <span className="absolute top-2 left-2 text-[10px] font-medium px-2 py-0.5 rounded bg-[#141516] border border-[#23252A] text-[#D0D6E0]">
          Optic Visor
        </span>
      </div>
    );
  }

  return (
    <div className="w-full h-24 rounded-[8px] border border-[#23252A] bg-[#08090A] relative flex items-center justify-center">
      {item.key === 'acc:starlight-halo' ? (
        <svg width="64" height="40" viewBox="0 0 64 40" fill="none">
          <ellipse cx="32" cy="20" rx="22" ry="7" stroke="#E3B341" strokeWidth="3.5" strokeDasharray="6 3" />
        </svg>
      ) : item.key === 'acc:study-headphones' ? (
        <svg width="56" height="44" viewBox="0 0 56 44" fill="none">
          <path d="M12 28C12 14 44 14 44 28" stroke="#5E6AD2" strokeWidth="4" strokeLinecap="round" />
          <rect x="8" y="23" width="7" height="14" rx="3.5" fill="#27A644" />
          <rect x="41" y="23" width="7" height="14" rx="3.5" fill="#27A644" />
        </svg>
      ) : (
        <div className="w-12 h-12 rounded-full bg-gradient-to-br from-[#F7F8F8] to-[#23252A] border border-[#5E6AD2]/50" />
      )}
      <span className="absolute top-2 left-2 text-[10px] font-medium px-2 py-0.5 rounded bg-[#141516] border border-[#23252A] text-[#E3B341]">
        {item.category === 'accessory' ? 'Accessory' : 'Chassis Finish'}
      </span>
    </div>
  );
}

export function InventoryShop({
  coins,
  level,
  ownedKeys,
  equippedVisor,
  equippedAccessory,
  equippedEnv,
  equippedShell,
  unlockingKey,
  onUnlock,
  onEquip,
}: {
  coins: number;
  level: number;
  ownedKeys: Set<string>;
  equippedVisor: string;
  equippedAccessory: string;
  equippedEnv: string;
  equippedShell?: string;
  unlockingKey?: string | null;
  onUnlock: (item: ShopCatalogItem) => void;
  onEquip: (item: ShopCatalogItem) => void;
}) {
  return (
    <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
      {SHOP_CATALOG.map((item) => {
        const isLevelUnlocked = item.unlockLevel ? level >= item.unlockLevel && item.coinCost === 0 : false;
        const owned = ownedKeys.has(item.key) || isLevelUnlocked;
        const envSlug = item.key.startsWith('env:') ? item.key.replace('env:', '') : '';
        const equipped = Boolean(
          equippedVisor === item.key ||
            equippedAccessory === item.key ||
            equippedShell === item.key ||
            (envSlug && equippedEnv === envSlug)
        );

        const canAfford = coins >= item.coinCost;
        const isUnlocking = unlockingKey === item.key;
        const levelBlocked = Boolean(item.unlockLevel && level < item.unlockLevel);
        const tierLabel = item.coinCost >= 50 ? 'Epic' : item.coinCost >= 25 ? 'Rare' : 'Core';

        return (
          <div
            key={item.key}
            className={`rounded-[12px] border p-4 flex flex-col justify-between gap-4 transition ${
              equipped
                ? 'bg-[#0F1011] border-[#27A644]/55'
                : 'bg-[#0F1011] border-[#23252A] hover:border-[#34343A]'
            }`}
          >
            <div className="space-y-3">
              <ItemArtwork item={item} />

              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-heading text-sm font-semibold text-[#F7F8F8]">{item.name}</h3>
                  <span className="inline-flex items-center gap-1 text-[10px] font-game px-2 py-0.5 rounded bg-[#141516] border border-[#23252A] text-[#8A8F98]">
                    <Sparkles className="w-2.5 h-2.5 text-[#E3B341]" />
                    {tierLabel}
                  </span>
                </div>
                <p className="text-xs text-[#8A8F98] leading-relaxed">{item.description}</p>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 pt-3 border-t border-[#23252A]">
              {owned ? (
                <Button
                  size="sm"
                  variant={equipped ? 'mint' : 'secondary'}
                  onClick={() => onEquip(item)}
                  className="w-full"
                >
                  {equipped ? (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      Equipped
                    </>
                  ) : (
                    'Equip Now'
                  )}
                </Button>
              ) : levelBlocked ? (
                <span className="inline-flex items-center gap-1.5 text-xs text-[#8A8F98] py-1">
                  <Lock className="w-3.5 h-3.5" />
                  {item.coinCost === 0
                    ? `Unlocks automatically at Level ${item.unlockLevel}`
                    : `Requires Level ${item.unlockLevel} • ${item.coinCost} coins`}
                </span>
              ) : (
                <Button
                  size="sm"
                  variant={canAfford ? 'gold' : 'secondary'}
                  disabled={!canAfford || isUnlocking}
                  onClick={() => onUnlock(item)}
                  className="w-full"
                >
                  <Coins className="w-3.5 h-3.5" />
                  {isUnlocking ? 'Unlocking...' : `Unlock • ${item.coinCost} coins`}
                </Button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
