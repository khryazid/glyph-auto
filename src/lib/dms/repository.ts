import { z } from "zod";
import { createDmsSeed } from "./seeds";
import type { DmsState } from "./types";

const STORAGE_KEY = "glyph_auto_dms_v2";

const SERVER_SEED: DmsState = createDmsSeed();

const dmsStateSchema = z.object({
  version: z.literal(1),
  dealershipName: z.string().min(1),
  dealershipRif: z.string(),
  city: z.string(),
  referenceNowIso: z.string(),
  policy: z.object({
    exchangeRateLocalPerUsd: z.string().min(1),
    localCurrencyLabel: z.string(),
    minDownPaymentPct: z.string(),
    defaultMonths: z.number(),
    allowedMonths: z.array(z.number()),
    monthlyInterestRatePct: z.string(),
    adminFeeUsd: z.string(),
    maxDiscountPct: z.string(),
    commissionRuleType: z.enum(["percent", "fixed"]),
    commissionRatePct: z.string(),
    commissionFixedUsd: z.string(),
    reservationHours: z.number(),
  }),
  vehicles: z.array(z.any()),
  expenses: z.array(z.any()),
  leads: z.array(z.any()),
  discountRequests: z.array(z.any()),
  operations: z.array(z.any()),
  payments: z.array(z.any()),
  installments: z.array(z.any()),
  commissions: z.array(z.any()),
  pdiChecklists: z.array(z.any()),
  legalDossiers: z.array(z.any()),
  auditLogs: z.array(z.any()),
  updatedAt: z.string(),
});

export interface DmsRepository {
  getServerSnapshot(): DmsState;
  getSnapshot(): DmsState;
  subscribe(listener: () => void): () => void;
  save(next: DmsState): void;
  update(updater: (prev: DmsState) => DmsState): DmsState;
  reset(): DmsState;
  exportJson(): string;
  importJson(raw: string): DmsState;
}

class LocalDmsRepository implements DmsRepository {
  private cached: DmsState | null = null;
  private listeners = new Set<() => void>();

  private notify() {
    for (const listener of this.listeners) {
      listener();
    }
  }

  getServerSnapshot = (): DmsState => {
    return SERVER_SEED;
  };

  getSnapshot = (): DmsState => {
    if (typeof window === "undefined") return SERVER_SEED;
    if (this.cached) return this.cached;

    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = dmsStateSchema.safeParse(JSON.parse(raw));
        if (parsed.success) {
          this.cached = parsed.data as DmsState;
          return this.cached;
        }
      }
    } catch {
      // Fallback al seed limpio si almacenamiento falla o está corrupto
    }

    this.cached = createDmsSeed();
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(this.cached));
    } catch {
      // Ignorar errores de cuota en modo privado
    }
    return this.cached;
  };

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);

    const onStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY) {
        this.cached = null;
        listener();
      }
    };

    if (typeof window !== "undefined") {
      window.addEventListener("storage", onStorage);
    }

    return () => {
      this.listeners.delete(listener);
      if (typeof window !== "undefined") {
        window.removeEventListener("storage", onStorage);
      }
    };
  };

  save(next: DmsState): void {
    const stamped: DmsState = {
      ...next,
      updatedAt: new Date().toISOString(),
    };
    this.cached = stamped;
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(stamped));
      } catch {
        // Ignorar cuota de almacenamiento
      }
    }
    this.notify();
  }

  update(updater: (prev: DmsState) => DmsState): DmsState {
    const current = this.getSnapshot();
    const next = updater(current);
    this.save(next);
    return next;
  }

  reset(): DmsState {
    const fresh = createDmsSeed();
    this.save(fresh);
    return fresh;
  }

  exportJson(): string {
    return JSON.stringify(this.getSnapshot(), null, 2);
  }

  importJson(raw: string): DmsState {
    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(raw);
    } catch {
      throw new Error("El archivo no contiene JSON válido.");
    }
    const parsed = dmsStateSchema.safeParse(parsedJson);
    if (!parsed.success) {
      throw new Error("La estructura del respaldo no corresponde a Glyph Auto DMS.");
    }
    const valid = parsed.data as DmsState;
    this.save(valid);
    return valid;
  }
}

/**
 * Repositorio activo (localStorage en Fase 1).
 * En Fase 2 se intercambia por SupabaseDmsRepository manteniendo intacta la UI.
 */
export const dmsRepository: DmsRepository = new LocalDmsRepository();
