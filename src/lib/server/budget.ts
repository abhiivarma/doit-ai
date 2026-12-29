import 'server-only';

// Verified Sarvam AI PAYG INR rates (docs.sarvam.ai/api/getting-started/pricing)
export const SARVAM_RATES_INR = {
  chatInputPer1M: 10.0,
  chatOutputPer1M: 25.0,
  sttPerMinute: 0.49,
  ttsPer1kChars: 2.0,
  docAiPerPageBasic: 1.0,
} as const;

export interface BudgetStateSnapshot {
  aiEnabled: boolean;
  hasKey: boolean;
  limitInr: number;
  reservedInr: number;
  spentInr: number;
  remainingInr: number;
}

class ServerBudgetGuard {
  private reservedInr = 0;
  private spentInr = 0;
  private reservations = new Map<string, number>();

  public getConfig(): { aiEnabled: boolean; hasKey: boolean; limitInr: number } {
    const aiEnabled = process.env.AI_ENABLED === 'true';
    const hasKey = Boolean(process.env.SARVAM_API_KEY && process.env.SARVAM_API_KEY.trim().length > 8);
    const parsedLimit = Number(process.env.AI_FREE_CREDIT_LIMIT_INR ?? '0');
    const limitInr = Number.isFinite(parsedLimit) && parsedLimit > 0 ? parsedLimit : 0;
    return { aiEnabled, hasKey, limitInr };
  }

  public getSnapshot(): BudgetStateSnapshot {
    const cfg = this.getConfig();
    const remainingInr = Math.max(0, Number((cfg.limitInr - this.spentInr - this.reservedInr).toFixed(4)));
    return {
      ...cfg,
      reservedInr: Number(this.reservedInr.toFixed(4)),
      spentInr: Number(this.spentInr.toFixed(4)),
      remainingInr,
    };
  }

  public estimateUpperBoundInr(
    op: 'chat' | 'stt' | 'tts' | 'transliterate' | 'translate' | 'text_lid' | 'doc_ai',
    units: { inputChars?: number; maxOutputTokens?: number; audioSeconds?: number; pages?: number }
  ): number {
    switch (op) {
      case 'chat': {
        const estInTokens = Math.ceil((units.inputChars ?? 1000) / 3.2);
        const estOutTokens = units.maxOutputTokens ?? 600;
        return Number(
          (
            (estInTokens / 1_000_000) * SARVAM_RATES_INR.chatInputPer1M +
            (estOutTokens / 1_000_000) * SARVAM_RATES_INR.chatOutputPer1M
          ).toFixed(4)
        );
      }
      case 'stt': {
        const mins = Math.max(0.1, (units.audioSeconds ?? 30) / 60);
        return Number((mins * SARVAM_RATES_INR.sttPerMinute).toFixed(4));
      }
      case 'tts': {
        const chars = Math.max(10, units.inputChars ?? 200);
        return Number(((chars / 1000) * SARVAM_RATES_INR.ttsPer1kChars).toFixed(4));
      }
      case 'transliterate': {
        return 0.001;
      }
      case 'translate': {
        const chars = Math.max(20, units.inputChars ?? 200);
        return Number(((chars / 1000) * 0.5).toFixed(4));
      }
      case 'text_lid': {
        return 0.0005;
      }
      case 'doc_ai': {
        return Number(((units.pages ?? 1) * SARVAM_RATES_INR.docAiPerPageBasic).toFixed(4));
      }
      default:
        return Number.POSITIVE_INFINITY;
    }
  }

  public tryReserve(reservationId: string, upperBoundInr: number): {
    allowed: boolean;
    reason?: 'AI_DISABLED' | 'NO_KEY' | 'NO_CREDITS' | 'UNKNOWN_COST';
  } {
    if (!Number.isFinite(upperBoundInr) || upperBoundInr < 0) {
      return { allowed: false, reason: 'UNKNOWN_COST' };
    }
    const cfg = this.getConfig();
    if (!cfg.aiEnabled) return { allowed: false, reason: 'AI_DISABLED' };
    if (!cfg.hasKey) return { allowed: false, reason: 'NO_KEY' };
    const existing = this.reservations.get(reservationId) ?? 0;
    const netReserved = Math.max(0, this.reservedInr - existing);
    if (cfg.limitInr <= 0 || this.spentInr + netReserved + upperBoundInr > cfg.limitInr) {
      return { allowed: false, reason: 'NO_CREDITS' };
    }
    this.reservedInr = netReserved + upperBoundInr;
    this.reservations.set(reservationId, upperBoundInr);
    return { allowed: true };
  }

  public reconcile(reservationId: string, actualInr: number): void {
    if (!this.reservations.has(reservationId)) return;
    const reserved = this.reservations.get(reservationId) ?? 0;
    this.reservations.delete(reservationId);
    this.reservedInr = Math.max(0, this.reservedInr - reserved);
    const safeActual = Number.isFinite(actualInr) && actualInr >= 0 ? actualInr : reserved;
    this.spentInr += safeActual;
  }

  public release(reservationId: string): void {
    if (!this.reservations.has(reservationId)) return;
    const reserved = this.reservations.get(reservationId) ?? 0;
    this.reservations.delete(reservationId);
    this.reservedInr = Math.max(0, this.reservedInr - reserved);
  }

  public resetForTests(): void {
    this.reservedInr = 0;
    this.spentInr = 0;
    this.reservations.clear();
  }
}

const globalForBudget = globalThis as unknown as { __doitAiBudgetGuard?: ServerBudgetGuard };
export const budgetGuard =
  globalForBudget.__doitAiBudgetGuard ?? (globalForBudget.__doitAiBudgetGuard = new ServerBudgetGuard());
