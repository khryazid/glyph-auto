"use client";

import { useState } from "react";
import {
  Bell,
  Calculator,
  Car,
  Check,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  FileSearch,
  Kanban,
  LayoutDashboard,
  Pencil,
  RotateCcw,
  ShieldCheck,
  UserCheck,
  Wallet,
} from "lucide-react";
import { canManagePricingPolicy, canRecordPayments, visibleModulesForRole } from "@/lib/dms/rbac";
import {
  ROLE_PROFILES,
  type DmsModule,
  type UserProfile,
  type UserRole,
} from "@/lib/dms/types";
import { NativeDialog } from "@/components/NativeDialog";

interface DmsShellProps {
  dealershipName: string;
  city: string;
  exchangeRate: string;
  currencyLabel: string;
  currentUser: UserProfile;
  onRoleChange: (role: UserRole) => void;
  activeModule: DmsModule;
  onModuleChange: (mod: DmsModule) => void;
  alertCount: number;
  onUpdateExchangeRate: (rate: string) => void;
  onResetDemo: () => void;
  children: React.ReactNode;
}

const MODULE_META: Record<
  DmsModule,
  {
    label: string;
    mobileLabel: string;
    icon: React.ComponentType<{ className?: string }>;
  }
> = {
  dashboard: { label: "Dashboard", mobileLabel: "Inicio", icon: LayoutDashboard },
  inventory: { label: "Inventario VIN", mobileLabel: "Stock", icon: Car },
  crm: { label: "CRM Embudo", mobileLabel: "CRM", icon: Kanban },
  quoter: { label: "Cotizador", mobileLabel: "Cotizar", icon: Calculator },
  finance: { label: "Finanzas y Caja", mobileLabel: "Finanzas", icon: Wallet },
  delivery: {
    label: "Compuerta Entrega",
    mobileLabel: "Entregas",
    icon: ClipboardCheck,
  },
  audit: { label: "Auditoría", mobileLabel: "Auditoría", icon: FileSearch },
};

const ROLE_ORDER: UserRole[] = [
  "owner",
  "manager",
  "sales",
  "finance",
  "pdi",
  "legal",
];

export function DmsShell({
  dealershipName,
  city,
  exchangeRate,
  currencyLabel,
  currentUser,
  onRoleChange,
  activeModule,
  onModuleChange,
  alertCount,
  onUpdateExchangeRate,
  onResetDemo,
  children,
}: DmsShellProps) {
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [editingRate, setEditingRate] = useState(false);
  const [rateDraft, setRateDraft] = useState(exchangeRate);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);

  const visibleModules = visibleModulesForRole(currentUser.role);
  const canEditRate =
    canManagePricingPolicy(currentUser.role) ||
    canRecordPayments(currentUser.role);

  const commitRate = () => {
    const parsed = Number(rateDraft);
    if (Number.isFinite(parsed) && parsed > 0) {
      onUpdateExchangeRate(parsed.toFixed(2));
    } else {
      setRateDraft(exchangeRate);
    }
    setEditingRate(false);
  };

  return (
    <div className="min-h-screen flex bg-[#fafafa] text-[#18181b]">
      {/* Sidebar Colapsable en Desktop */}
      <aside
        className={`no-print hidden lg:flex lg:flex-col lg:sticky lg:top-0 lg:h-screen lg:border-r lg:border-zinc-200 lg:bg-white transition-all duration-200 ${
          sidebarCollapsed ? "lg:w-20" : "lg:w-64"
        }`}
      >
        <div className="flex items-center justify-between gap-2 border-b border-zinc-200 px-4 py-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#18181b] text-white shadow-xs">
              <Car className="h-5 w-5 text-[#ff8400]" />
            </span>
            {!sidebarCollapsed && (
              <div className="min-w-0">
                <div className="truncate font-display text-sm font-bold text-zinc-900">
                  Glyph Auto
                </div>
                <div className="truncate text-[11px] text-zinc-500">
                  DMS + CRM Cero Fricción
                </div>
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={() => setSidebarCollapsed((prev) => !prev)}
            aria-label={
              sidebarCollapsed ? "Expandir barra lateral" : "Colapsar barra lateral"
            }
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-zinc-200 bg-zinc-50 text-zinc-600 hover:bg-zinc-100"
          >
            {sidebarCollapsed ? (
              <ChevronRight className="h-4 w-4" />
            ) : (
              <ChevronLeft className="h-4 w-4" />
            )}
          </button>
        </div>

        {/* Rol activo en Sidebar */}
        {!sidebarCollapsed && (
          <div className="m-3 rounded-xl border border-zinc-200 bg-[#f4f3ef] p-3">
            <div className="flex items-center gap-2 text-xs font-bold text-zinc-900">
              <UserCheck className="h-3.5 w-3.5 text-[#ff8400]" />
              <span className="truncate">{currentUser.name}</span>
            </div>
            <div className="mt-0.5 text-[11px] font-semibold text-zinc-700">
              {currentUser.title}
            </div>
            <p className="mt-1 text-[10px] leading-relaxed text-zinc-500">
              {currentUser.description}
            </p>
          </div>
        )}

        {/* Navegación Sidebar */}
        <nav aria-label="Módulos DMS" className="flex-1 space-y-1 px-2.5 py-2">
          {visibleModules.map((mod) => {
            const meta = MODULE_META[mod];
            const Icon = meta.icon;
            const active = activeModule === mod;
            return (
              <button
                key={mod}
                type="button"
                onClick={() => onModuleChange(mod)}
                aria-current={active ? "page" : undefined}
                title={sidebarCollapsed ? meta.label : undefined}
                className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-xs font-semibold transition-colors ${
                  sidebarCollapsed ? "justify-center" : ""
                } ${
                  active
                    ? "bg-[#18181b] text-white shadow-xs"
                    : "text-zinc-700 hover:bg-[#f4f3ef] hover:text-zinc-900"
                }`}
              >
                <Icon
                  className={`h-4 w-4 shrink-0 ${
                    active ? "text-[#ff8400]" : "text-zinc-500"
                  }`}
                />
                {!sidebarCollapsed && <span className="truncate">{meta.label}</span>}
              </button>
            );
          })}
        </nav>

        {!sidebarCollapsed && (
          <div className="border-t border-zinc-200 p-3">
            <button
              type="button"
              onClick={() => setConfirmResetOpen(true)}
              className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-100"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Restaurar Demo</span>
            </button>
          </div>
        )}
      </aside>

      {/* Contenido Principal */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Topbar + Demo Role Switcher */}
        <header className="no-print sticky top-0 z-30 border-b border-zinc-200 bg-white/95 backdrop-blur">
          <div className="mx-auto max-w-7xl px-4 py-3 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="flex lg:hidden h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#18181b] text-white">
                  <Car className="h-4 w-4 text-[#ff8400]" />
                </span>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="truncate font-display text-sm font-bold text-zinc-900 sm:text-base">
                      {dealershipName}
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                      <ShieldCheck className="h-3 w-3" />
                      <span>Demo RBAC Local</span>
                    </span>
                  </div>
                  <p className="hidden sm:block text-[11px] text-zinc-500">
                    {city} · Rol activo: <strong>{currentUser.title}</strong> ({currentUser.name})
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {/* Tasa del día */}
                {editingRate ? (
                  <div className="inline-flex items-center gap-1 rounded-xl border border-[#ff8400] bg-amber-50 px-2.5 py-1">
                    <span className="text-[11px] font-semibold text-zinc-600">
                      Tasa:
                    </span>
                    <input
                      type="number"
                      step="0.01"
                      min="0.01"
                      aria-label="Tasa de cambio local por USD"
                      value={rateDraft}
                      onChange={(e) => setRateDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") commitRate();
                        if (e.key === "Escape") {
                          setRateDraft(exchangeRate);
                          setEditingRate(false);
                        }
                      }}
                      className="w-20 rounded-md border border-zinc-300 bg-white px-1.5 py-0.5 font-mono text-xs font-semibold tabular-nums"
                    />
                    <button
                      type="button"
                      onClick={commitRate}
                      aria-label="Guardar tasa"
                      className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-[#18181b] text-white"
                    >
                      <Check className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={!canEditRate}
                    onClick={() => {
                      if (!canEditRate) return;
                      setRateDraft(exchangeRate);
                      setEditingRate(true);
                    }}
                    title={
                      canEditRate
                        ? "Editar tasa de cambio del día"
                        : "Solo Finanzas, Gerencia o Dirección editan la tasa"
                    }
                    className={`inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-[#f4f3ef] px-2.5 py-1.5 text-xs font-semibold text-zinc-800 ${
                      canEditRate ? "hover:border-zinc-300" : "opacity-80 cursor-default"
                    }`}
                  >
                    <span className="text-zinc-500">Tasa</span>
                    <span className="font-mono font-bold tabular-nums text-zinc-900">
                      {exchangeRate} {currencyLabel}/$
                    </span>
                    {canEditRate && <Pencil className="h-3 w-3 text-zinc-400" />}
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => onModuleChange("dashboard")}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-zinc-800 hover:bg-zinc-50"
                >
                  <Bell
                    className={`h-3.5 w-3.5 ${
                      alertCount > 0 ? "text-red-600" : "text-zinc-400"
                    }`}
                  />
                  <span className="tabular-nums">{alertCount} alertas</span>
                </button>

                <button
                  type="button"
                  onClick={() => setConfirmResetOpen(true)}
                  className="lg:hidden inline-flex items-center gap-1 rounded-xl border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-zinc-700"
                  aria-label="Restaurar datos demo"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {/* Selector de Rol Interactivo (Demo Switcher) */}
            <div className="flex flex-wrap items-center gap-1.5 pb-0.5">
              <span className="shrink-0 text-[10px] font-bold uppercase tracking-wide text-zinc-400 sm:text-[11px]">
                Rol Demo:
              </span>
              {ROLE_ORDER.map((roleKey) => {
                const prof = ROLE_PROFILES[roleKey];
                const isSelected = currentUser.role === roleKey;
                return (
                  <button
                    key={roleKey}
                    type="button"
                    onClick={() => onRoleChange(roleKey)}
                    aria-pressed={isSelected}
                    className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-xl px-2.5 py-1 text-[11px] font-semibold transition-colors sm:px-3 sm:py-1.5 sm:text-xs ${
                      isSelected
                        ? "bg-[#ff8400] text-zinc-950 shadow-xs"
                        : "bg-[#f4f3ef] text-zinc-700 hover:bg-zinc-200/70"
                    }`}
                  >
                    <span>{prof.shortLabel}</span>
                    {isSelected && (
                      <span className="hidden md:inline text-[10px] font-normal text-zinc-800">
                        · {prof.name.split(" ")[0]}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-5 pb-24 lg:pb-8">
          {children}
        </main>
      </div>

      {/* Barra Inferior Fija en Móvil */}
      <nav
        aria-label="Navegación móvil"
        className="no-print fixed bottom-0 inset-x-0 z-30 border-t border-zinc-200 bg-white/95 backdrop-blur lg:hidden"
      >
        <div className="grid auto-cols-fr grid-flow-col items-center px-1 py-1">
          {visibleModules.map((mod) => {
            const meta = MODULE_META[mod];
            const Icon = meta.icon;
            const active = activeModule === mod;
            return (
              <button
                key={mod}
                type="button"
                onClick={() => onModuleChange(mod)}
                aria-current={active ? "page" : undefined}
                className={`flex min-w-0 flex-col items-center gap-0.5 rounded-lg px-0.5 py-1 text-[9px] font-semibold transition-colors ${
                  active ? "text-zinc-950" : "text-zinc-500"
                }`}
              >
                <span
                  className={`flex h-6 w-8 items-center justify-center rounded-lg ${
                    active ? "bg-[#ff8400] text-zinc-950" : "bg-transparent"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                </span>
                <span className="w-full truncate text-center">
                  {meta.mobileLabel}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      <NativeDialog
        open={confirmResetOpen}
        onClose={() => setConfirmResetOpen(false)}
        title="¿Restaurar datos semilla del Demo?"
        subtitle="Volverás al estado inicial con 12 vehículos, 10 leads, 3 financiamientos, 2 descuentos pendientes y la compuerta de entrega lista para probar."
        maxWidthClass="max-w-md"
      >
        <div className="flex justify-end gap-2">
          <button
            type="button"
            autoFocus
            onClick={() => setConfirmResetOpen(false)}
            className="rounded-xl border border-zinc-300 px-4 py-2 text-xs font-semibold text-zinc-700"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={() => {
              onResetDemo();
              setConfirmResetOpen(false);
            }}
            className="rounded-xl bg-red-600 px-4 py-2 text-xs font-bold text-white hover:bg-red-700"
          >
            Restaurar Ahora
          </button>
        </div>
      </NativeDialog>
    </div>
  );
}
