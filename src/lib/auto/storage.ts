import { z } from "zod";
import { createAutoSeed } from "./seeds";
import type { AutoWorkspaceState } from "./types";

const STORAGE_KEY = "glyph_auto_workspace_v2";

const SERVER_SEED: AutoWorkspaceState = createAutoSeed();

const workspaceSchema = z.object({
  version: z.literal(1),
  config: z.object({
    name: z.string().min(1),
    rif: z.string(),
    city: z.string(),
    whatsappPhone: z.string(),
    defaultMode: z.enum(["autos", "motos"]),
    bcvRate: z.string().min(1),
    copRate: z.string().min(1),
  }),
  vehicles: z.array(z.any()),
  vehicleCosts: z.array(z.any()),
  sales: z.array(z.any()),
  workshopOrders: z.array(z.any()),
  partsRequests: z.array(z.any()),
  cashMovements: z.array(z.any()),
  updatedAt: z.string(),
});

let cachedClientState: AutoWorkspaceState | null = null;
const listeners = new Set<() => void>();

function notify() {
  for (const listener of listeners) {
    listener();
  }
}

export function getServerWorkspaceSnapshot(): AutoWorkspaceState {
  return SERVER_SEED;
}

export function getClientWorkspaceSnapshot(): AutoWorkspaceState {
  if (typeof window === "undefined") return SERVER_SEED;
  if (cachedClientState) return cachedClientState;

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = workspaceSchema.safeParse(JSON.parse(raw));
      if (parsed.success) {
        cachedClientState = parsed.data as AutoWorkspaceState;
        return cachedClientState;
      }
    }
  } catch {
    // Si localStorage está corrupto o bloqueado, restaurar seed limpio
  }

  cachedClientState = createAutoSeed();
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(cachedClientState));
  } catch {
    // Ignorar cuotas o modo incógnito estricto
  }
  return cachedClientState;
}

export function subscribeWorkspace(callback: () => void): () => void {
  listeners.add(callback);

  const handleStorage = (e: StorageEvent) => {
    if (e.key === STORAGE_KEY) {
      cachedClientState = null;
      callback();
    }
  };
  if (typeof window !== "undefined") {
    window.addEventListener("storage", handleStorage);
  }

  return () => {
    listeners.delete(callback);
    if (typeof window !== "undefined") {
      window.removeEventListener("storage", handleStorage);
    }
  };
}

export function saveWorkspace(nextState: AutoWorkspaceState): void {
  const stamped: AutoWorkspaceState = {
    ...nextState,
    updatedAt: new Date().toISOString(),
  };
  cachedClientState = stamped;
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(stamped));
    } catch {
      // Ignorar si almacenamiento local no disponible
    }
  }
  notify();
}

export function updateWorkspace(
  updater: (prev: AutoWorkspaceState) => AutoWorkspaceState
): void {
  const current = getClientWorkspaceSnapshot();
  saveWorkspace(updater(current));
}

export function resetWorkspace(): void {
  saveWorkspace(createAutoSeed());
}

export function exportWorkspaceJson(state: AutoWorkspaceState): string {
  return JSON.stringify(state, null, 2);
}

export function importWorkspaceJson(rawText: string): AutoWorkspaceState {
  let decoded: unknown;
  try {
    decoded = JSON.parse(rawText);
  } catch {
    throw new Error("El archivo no contiene un JSON válido.");
  }

  const parsed = workspaceSchema.safeParse(decoded);
  if (!parsed.success) {
    throw new Error(
      "El JSON no tiene la estructura esperada de Glyph Auto."
    );
  }

  const valid = parsed.data as AutoWorkspaceState;
  saveWorkspace(valid);
  return valid;
}
