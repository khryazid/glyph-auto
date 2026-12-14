"use client";

import { useState } from "react";
import {
  Bike,
  Calculator,
  Car,
  Check,
  Cog,
  Pencil,
  SlidersHorizontal,
  Wallet,
  Warehouse,
} from "lucide-react";
import type { ActiveTab, DealerMode, DealershipConfig } from "@/lib/auto/types";

interface AutoShellProps {
  config: DealershipConfig;
  dealerDisplayName: string;
  activeMode: DealerMode;
  onModeChange: (mode: DealerMode) => void;
  activeTab: ActiveTab;
  onTabChange: (tab: ActiveTab) => void;
  onUpdateBcvRate: (nextRate: string) => void;
  demoMode: boolean;
  children: React.ReactNode;
}

const NAV_TABS: {
  id: ActiveTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: "patio", label: "1. Patio", icon: Warehouse },
  { id: "ventas", label: "2. Ventas y Cuotas", icon: Calculator },
  { id: "taller", label: "3. Taller y VIN", icon: Cog },
  { id: "caja", label: "4. Caja y Utilidad", icon: Wallet },
  { id: "config", label: "5. Config", icon: SlidersHorizontal },
];

export function AutoShell({
  config,
  dealerDisplayName,
  activeMode,
  onModeChange,
  activeTab,
  onTabChange,
  onUpdateBcvRate,
  demoMode,
  children,
}: AutoShellProps) {
  const [editingBcv, setEditingBcv] = useState(false);
  const [bcvDraft, setBcvDraft] = useState(config.bcvRate);

  const commitBcv = () => {
    const clean = Number(bcvDraft);
    if (Number.isFinite(clean) && clean > 0) {
      onUpdateBcvRate(clean.toFixed(2));
    } else {
      setBcvDraft(config.bcvRate);
    }
    setEditingBcv(false);
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#fafafa] text-[#18181b]">
      <header className="no-print sticky top-0 z-30 border-b border-zinc-200 bg-white/95 backdrop-blur">
        <div className="mx-auto max-w-7xl px-4 py-3 flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#18181b] text-white shadow-sm">
                <Car className="h-5 w-5 text-[#ff8400]" />
              </span>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="truncate font-display text-base font-bold tracking-tight text-zinc-900">
                    {dealerDisplayName}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                      demoMode
                        ? "bg-amber-100 text-amber-800"
                        : "bg-emerald-100 text-emerald-800"
                    }`}
                  >
                    {demoMode ? "Modo Demo Local" : "Supabase Cloud"}
                  </span>
                </div>
                <p className="text-[11px] text-zinc-500">
                  Glyph Auto · {config.city} · Gestión Anti-Odoo
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {/* Píldora rápida Tasa BCV */}
              {editingBcv ? (
                <div className="inline-flex items-center gap-1 rounded-xl border border-[#ff8400] bg-amber-50/70 px-2.5 py-1">
                  <span className="text-[11px] font-semibold text-zinc-600">BCV:</span>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    aria-label="Nueva tasa BCV"
                    value={bcvDraft}
                    onChange={(e) => setBcvDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") commitBcv();
                      if (e.key === "Escape") {
                        setBcvDraft(config.bcvRate);
                        setEditingBcv(false);
                      }
                    }}
                    className="w-20 rounded-md border border-zinc-300 bg-white px-1.5 py-0.5 font-mono text-xs font-semibold text-zinc-900"
                  />
                  <button
                    type="button"
                    onClick={commitBcv}
                    aria-label="Guardar tasa BCV"
                    className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-[#18181b] text-white hover:bg-zinc-800"
                  >
                    <Check className="h-3.5 w-3.5" />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setBcvDraft(config.bcvRate);
                    setEditingBcv(true);
                  }}
                  title="Haz clic para actualizar la tasa BCV del día"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-[#f4f3ef] px-3 py-1.5 text-xs font-semibold text-zinc-800 hover:border-zinc-300 transition-colors"
                >
                  <span className="text-zinc-500">BCV</span>
                  <span className="font-mono font-bold text-zinc-900">
                    {config.bcvRate} Bs/$
                  </span>
                  <Pencil className="h-3 w-3 text-zinc-400" />
                </button>
              )}

              {/* Selector Autos / Motos */}
              <div
                role="group"
                aria-label="Tipo de vehículo"
                className="inline-flex rounded-xl border border-zinc-200 bg-[#f4f3ef] p-1"
              >
                <button
                  type="button"
                  onClick={() => onModeChange("autos")}
                  aria-pressed={activeMode === "autos"}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-semibold transition-colors ${
                    activeMode === "autos"
                      ? "bg-[#18181b] text-white shadow-sm"
                      : "text-zinc-600 hover:text-zinc-900"
                  }`}
                >
                  <Car className="h-3.5 w-3.5" />
                  <span>Autos</span>
                </button>
                <button
                  type="button"
                  onClick={() => onModeChange("motos")}
                  aria-pressed={activeMode === "motos"}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-semibold transition-colors ${
                    activeMode === "motos"
                      ? "bg-[#18181b] text-white shadow-sm"
                      : "text-zinc-600 hover:text-zinc-900"
                  }`}
                >
                  <Bike className="h-3.5 w-3.5" />
                  <span>Motos</span>
                </button>
              </div>
            </div>
          </div>

          {/* Barra horizontal de 5 pantallas en una sola fila */}
          <nav
            aria-label="Módulos de Glyph Auto"
            className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5"
          >
            {NAV_TABS.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onTabChange(item.id)}
                  aria-current={active ? "page" : undefined}
                  className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors ${
                    active
                      ? "bg-[#ff8400] text-zinc-950 shadow-sm"
                      : "bg-[#f4f3ef] text-zinc-700 hover:bg-zinc-200/70"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6">
        {children}
      </main>
    </div>
  );
}
