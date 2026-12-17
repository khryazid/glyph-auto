"use client";

import { useEffect, useId, useRef, useState } from "react";
import {
  Bell,
  Calculator,
  Car,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  History,
  Home,
  MoreHorizontal,
  Pencil,
  RotateCcw,
  Users,
  Wallet,
  X,
} from "lucide-react";
import { SlideOverDrawer } from "@/components/SlideOverDrawer";
import { pluralize } from "@/lib/dms/format";
import {
  canManagePricingPolicy,
  canRecordPayments,
  visibleModulesForRole,
} from "@/lib/dms/rbac";
import {
  ROLE_PROFILES,
  type DmsModule,
  type UserProfile,
  type UserRole,
} from "@/lib/dms/types";
import type { RoleAlertItem } from "./DmsApp";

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
  alerts: RoleAlertItem[];
  onSelectAlert: (item: RoleAlertItem) => void;
  onUpdateExchangeRate: (rate: string) => void;
  onResetExampleData: () => void;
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
  dashboard: { label: "Inicio", mobileLabel: "Inicio", icon: Home },
  inventory: { label: "Vehículos", mobileLabel: "Vehículos", icon: Car },
  crm: { label: "Clientes", mobileLabel: "Clientes", icon: Users },
  quoter: { label: "Cotizador", mobileLabel: "Cotizar", icon: Calculator },
  finance: { label: "Pagos y Cobranza", mobileLabel: "Pagos", icon: Wallet },
  delivery: {
    label: "Taller y Entregas",
    mobileLabel: "Entregas",
    icon: ClipboardCheck,
  },
  audit: {
    label: "Historial de cambios",
    mobileLabel: "Historial",
    icon: History,
  },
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
  alerts,
  onSelectAlert,
  onUpdateExchangeRate,
  onResetExampleData,
  children,
}: DmsShellProps) {
  // En tablet (768px-1023px) inicia colapsada (solo íconos) y puede expandirse; en PC (1024px+) inicia expandida.
  const [tabletExpanded, setTabletExpanded] = useState(false);
  const [desktopCollapsed, setDesktopCollapsed] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [alertsOpen, setAlertsOpen] = useState(false);
  const alertsContainerRef = useRef<HTMLDivElement>(null);
  const alertsPanelId = useId();

  const [editingRate, setEditingRate] = useState(false);
  const [rateDraft, setRateDraft] = useState(exchangeRate);

  useEffect(() => {
    if (!alertsOpen) return;
    const handlePointerDown = (e: PointerEvent) => {
      if (
        alertsContainerRef.current &&
        !alertsContainerRef.current.contains(e.target as Node)
      ) {
        setAlertsOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setAlertsOpen(false);
    };
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [alertsOpen]);

  const visibleModules = visibleModulesForRole(currentUser.role);
  const canEditRate =
    canManagePricingPolicy(currentUser.role) ||
    canRecordPayments(currentUser.role);

  const hasOverflowModules = visibleModules.length > 5;
  const mobilePrimaryModules = hasOverflowModules
    ? visibleModules.slice(0, 4)
    : visibleModules;
  const mobileOverflowModules = hasOverflowModules
    ? visibleModules.slice(4)
    : [];
  const isOverflowActive = mobileOverflowModules.includes(activeModule);

  const commitRate = () => {
    const parsed = Number(rateDraft);
    if (Number.isFinite(parsed) && parsed > 0) {
      onUpdateExchangeRate(parsed.toFixed(2));
    } else {
      setRateDraft(exchangeRate);
    }
    setEditingRate(false);
  };

  const sidebarExpandedClasses = `${
    tabletExpanded ? "md:block" : "md:hidden"
  } ${desktopCollapsed ? "lg:hidden" : "lg:block"}`;

  return (
    <div id="dms-shell-root" className="min-h-screen flex bg-slate-50 text-slate-900">
      {/* Barra Lateral (Tablet colapsada por defecto / PC expandida 256px) */}
      <aside
        className={`no-print hidden md:flex md:flex-col md:sticky md:top-0 md:h-screen md:shrink-0 md:border-r md:border-slate-200/90 md:bg-white transition-all duration-200 ${
          tabletExpanded ? "md:w-[272px]" : "md:w-[76px]"
        } ${desktopCollapsed ? "lg:w-[76px]" : "lg:w-[272px]"}`}
      >
        <div className="flex items-center justify-between gap-2 border-b border-slate-200/80 px-3.5 py-3.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-slate-900 text-white">
              <Car className="h-4 w-4" />
            </span>
            <div className={`min-w-0 ${sidebarExpandedClasses}`}>
              <div className="font-display text-[13px] font-bold leading-tight text-slate-900">
                {dealershipName}
              </div>
              <div className="truncate text-[11px] text-slate-500">{city}</div>
            </div>
          </div>

          {/* Botón expandir/colapsar en Tablet */}
          <button
            type="button"
            onClick={() => setTabletExpanded((prev) => !prev)}
            aria-label={
              tabletExpanded ? "Colapsar menú lateral" : "Expandir menú lateral"
            }
            className="hidden md:inline-flex lg:hidden h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 focus:outline-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400/60"
          >
            {tabletExpanded ? (
              <ChevronLeft className="h-4 w-4" />
            ) : (
              <ChevronRight className="h-4 w-4" />
            )}
          </button>

          {/* Botón colapsar/expandir en PC */}
          <button
            type="button"
            onClick={() => setDesktopCollapsed((prev) => !prev)}
            aria-label={
              desktopCollapsed ? "Expandir barra lateral" : "Colapsar barra lateral"
            }
            className="hidden lg:inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 focus:outline-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400/60"
          >
            {desktopCollapsed ? (
              <ChevronRight className="h-4 w-4" />
            ) : (
              <ChevronLeft className="h-4 w-4" />
            )}
          </button>
        </div>

        {/* Persona activa */}
        <div className={`m-3 rounded-xl border border-slate-200/80 bg-slate-50 p-3 ${sidebarExpandedClasses}`}>
          <div className="truncate text-xs font-bold text-slate-900">
            {currentUser.name}
          </div>
          <div className="mt-0.5 text-[11px] font-semibold text-blue-900">
            {currentUser.title}
          </div>
          <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
            {currentUser.description}
          </p>
        </div>

        {/* Navegación lateral */}
        <nav aria-label="Menú principal" className="flex-1 space-y-1 px-3 py-3 overflow-y-auto">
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
                title={meta.label}
                className={`flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3 py-2.5 text-xs font-semibold transition-colors focus:outline-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400/60 ${
                  !tabletExpanded ? "md:justify-center" : "md:justify-start"
                } ${desktopCollapsed ? "lg:justify-center" : "lg:justify-start"} ${
                  active
                    ? "bg-slate-900 text-white"
                    : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                }`}
              >
                <Icon
                  className={`h-4 w-4 shrink-0 ${
                    active ? "text-white" : "text-slate-500"
                  }`}
                />
                <span className={`truncate ${sidebarExpandedClasses}`}>
                  {meta.label}
                </span>
              </button>
            );
          })}
        </nav>

        <div className={`border-t border-slate-200/80 p-3 ${sidebarExpandedClasses}`}>
          <button
            type="button"
            onClick={onResetExampleData}
            className="flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-[11px] font-medium text-slate-500 hover:bg-slate-50 hover:text-slate-800"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Restaurar datos de ejemplo</span>
          </button>
        </div>
      </aside>

      {/* Área Principal */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Barra Superior Compacta */}
        <header className="no-print sticky top-0 z-30 border-b border-slate-200/80 bg-white/95 backdrop-blur">
          <div
            className={`mx-auto flex max-w-7xl items-center justify-between gap-1.5 px-3 py-1.5 md:gap-2 md:px-4 md:py-2.5 ${
              editingRate ? "flex-wrap" : "flex-nowrap"
            }`}
          >
            {/* Identidad compacta en móvil */}
            <div className="flex items-center gap-1.5 md:gap-2 min-w-0">
              <span className="flex md:hidden h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-slate-900 text-white">
                <Car className="h-3.5 w-3.5" />
              </span>
              <div className="min-w-0">
                <div className="font-display text-[13px] md:text-base font-bold leading-tight text-slate-900">
                  {MODULE_META[activeModule].label}
                </div>
                <p className="truncate text-[10px] leading-tight text-slate-500 md:text-[11px]">
                  {currentUser.name}
                  <span className="hidden md:inline">
                    {" "}
                    ({currentUser.shortLabel})
                  </span>
                </p>
              </div>
            </div>

            {/* Controles derechos: Tasa + Alertas + "Ver como:" */}
            <div className="flex shrink-0 items-center gap-1 md:gap-2">
              {editingRate ? (
                <div className="inline-flex min-h-[36px] md:min-h-[42px] items-center gap-1.5 rounded-xl border border-blue-700 bg-blue-50 px-2">
                  <span className="text-[11px] font-semibold text-slate-700">
                    Tasa:
                  </span>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    aria-label="Tasa de cambio del día"
                    value={rateDraft}
                    onChange={(e) => setRateDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") commitRate();
                      if (e.key === "Escape") {
                        setRateDraft(exchangeRate);
                        setEditingRate(false);
                      }
                    }}
                    className="w-16 rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-semibold tabular-nums"
                  />
                  <button
                    type="button"
                    onClick={commitRate}
                    aria-label="Guardar tasa"
                    className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-slate-900 text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400/60"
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
                      ? "Cambiar tasa del día"
                      : "Solo Administración, Gerencia o Dirección editan la tasa"
                  }
                  className={`inline-flex min-h-[36px] md:min-h-[42px] items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-2 md:px-2.5 text-[11px] md:text-xs font-semibold text-slate-700 focus:outline-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400/60 ${
                    canEditRate ? "hover:bg-slate-100" : "cursor-default opacity-80"
                  }`}
                >
                  <span className="hidden sm:inline text-slate-500">Tasa</span>
                  <span className="font-bold tabular-nums text-slate-900 whitespace-nowrap">
                    {exchangeRate} {currencyLabel}
                  </span>
                  {canEditRate && <Pencil className="h-3 w-3 text-slate-400" />}
                </button>
              )}

              <div ref={alertsContainerRef} className="relative">
                <button
                  type="button"
                  aria-expanded={alertsOpen}
                  aria-controls={alertsPanelId}
                  onClick={() => setAlertsOpen((prev) => !prev)}
                  aria-label={pluralize(
                    alertCount,
                    "alerta pendiente",
                    "alertas pendientes"
                  )}
                  className={`inline-flex min-h-[36px] md:min-h-[42px] items-center gap-1 rounded-xl border px-2 md:px-2.5 text-[11px] md:text-xs font-semibold transition-colors focus:outline-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400/60 ${
                    alertsOpen
                      ? "border-slate-900 bg-slate-900 text-white"
                      : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  <Bell
                    className={`h-3.5 w-3.5 md:h-4 md:w-4 ${
                      alertsOpen
                        ? "text-amber-300"
                        : alertCount > 0
                          ? "text-amber-600"
                          : "text-slate-400"
                    }`}
                  />
                  <span className="tabular-nums">{alertCount}</span>
                  <span className="hidden sm:inline">
                    {alertCount === 1 ? "alerta" : "alertas"}
                  </span>
                </button>

                {alertsOpen && (
                  <div
                    id={alertsPanelId}
                    className="fixed left-3 right-3 top-14 z-50 rounded-2xl border border-slate-200 bg-white shadow-xl sm:absolute sm:left-auto sm:right-0 sm:top-full sm:mt-2 sm:w-96 overflow-hidden"
                  >
                    <div className="flex items-center justify-between gap-2 border-b border-slate-100 bg-slate-50 px-4 py-2.5">
                      <div>
                        <div className="text-xs font-bold text-slate-900">
                          Avisos de {currentUser.shortLabel} ({alerts.length})
                        </div>
                        <div className="text-[11px] text-slate-500">
                          Toca cualquier aviso para ir directo al registro
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setAlertsOpen(false)}
                        aria-label="Cerrar panel de alertas"
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:bg-slate-100"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    {alerts.length === 0 ? (
                      <div className="flex flex-col items-center gap-1.5 p-6 text-center text-xs text-slate-500">
                        <CheckCircle2 className="h-6 w-6 text-emerald-600" />
                        <span className="font-semibold text-slate-800">
                          Todo está al día en tu área
                        </span>
                        <span>No hay alertas pendientes en este momento.</span>
                      </div>
                    ) : (
                      <div className="max-h-[65dvh] overflow-y-auto divide-y divide-slate-100">
                        {alerts.map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => {
                              setAlertsOpen(false);
                              onSelectAlert(item);
                            }}
                            className="flex w-full items-start justify-between gap-2.5 px-4 py-3 text-left text-xs hover:bg-slate-50 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-slate-400"
                          >
                            <div className="min-w-0 flex-1 space-y-0.5">
                              <div className="flex items-center gap-1.5">
                                <span
                                  className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold tabular-nums ${
                                    item.severity === "high"
                                      ? "bg-rose-100 text-rose-800"
                                      : item.severity === "medium"
                                        ? "bg-amber-100 text-amber-800"
                                        : "bg-blue-100 text-blue-800"
                                  }`}
                                >
                                  {item.badge}
                                </span>
                                <span className="truncate font-bold text-slate-900">
                                  {item.title}
                                </span>
                              </div>
                              <div className="truncate text-[11px] text-slate-500">
                                {item.subtitle}
                              </div>
                            </div>
                            <ChevronRight className="mt-1 h-4 w-4 shrink-0 text-slate-400" />
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              <label className="inline-flex min-h-[36px] md:min-h-[42px] items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-2 md:px-2.5 text-[11px] md:text-xs">
                <span className="hidden md:inline font-medium text-slate-500">
                  Ver como:
                </span>
                <select
                  aria-label="Ver como"
                  value={currentUser.role}
                  onChange={(e) => onRoleChange(e.target.value as UserRole)}
                  className="bg-transparent font-semibold text-slate-900 focus:outline-none py-0.5 max-w-[92px] sm:max-w-none"
                >
                  {ROLE_ORDER.map((roleKey) => {
                    const prof = ROLE_PROFILES[roleKey];
                    return (
                      <option key={roleKey} value={roleKey}>
                        {prof.shortLabel}
                      </option>
                    );
                  })}
                </select>
              </label>
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 px-3 sm:px-4 py-4 md:py-5 pb-24 md:pb-8">
          {children}
        </main>
      </div>

      {/* Barra Inferior Fija en Celular (<768px): máximo 5 botones claros sin anillo azul */}
      <nav
        aria-label="Navegación móvil"
        className="no-print fixed bottom-0 inset-x-0 z-30 min-h-16 border-t border-slate-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden"
      >
        <div
          className={`grid h-16 items-center px-1 ${
            hasOverflowModules ? "grid-cols-5" : "auto-cols-fr grid-flow-col"
          }`}
        >
          {mobilePrimaryModules.map((mod) => {
            const meta = MODULE_META[mod];
            const Icon = meta.icon;
            const active = activeModule === mod;
            return (
              <button
                key={mod}
                type="button"
                onClick={() => onModuleChange(mod)}
                aria-current={active ? "page" : undefined}
                className={`flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-[10px] font-semibold transition-colors focus:outline-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400/60 focus-visible:ring-offset-1 ${
                  active ? "text-slate-900" : "text-slate-500"
                }`}
              >
                <span
                  className={`flex h-7 w-10 items-center justify-center rounded-xl transition-colors ${
                    active ? "bg-slate-900 text-white" : "bg-transparent"
                  }`}
                >
                  <Icon className="h-4 w-4" />
                </span>
                <span className="truncate">{meta.mobileLabel}</span>
              </button>
            );
          })}

          {hasOverflowModules && (
            <button
              type="button"
              onClick={() => setMoreOpen(true)}
              aria-expanded={moreOpen}
              className={`flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-[10px] font-semibold transition-colors focus:outline-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400/60 focus-visible:ring-offset-1 ${
                isOverflowActive ? "text-slate-900" : "text-slate-500"
              }`}
            >
              <span
                className={`flex h-7 w-10 items-center justify-center rounded-xl transition-colors ${
                  isOverflowActive ? "bg-slate-900 text-white" : "bg-transparent"
                }`}
              >
                <MoreHorizontal className="h-4 w-4" />
              </span>
              <span>Más</span>
            </button>
          )}
        </div>
      </nav>

      {/* Menú secundario "Más" en Celular */}
      <SlideOverDrawer
        open={moreOpen}
        onClose={() => setMoreOpen(false)}
        title="Más secciones"
        subtitle={`${currentUser.name} · ${currentUser.title}`}
      >
        <div className="space-y-2.5">
          {mobileOverflowModules.map((mod) => {
            const meta = MODULE_META[mod];
            const Icon = meta.icon;
            const active = activeModule === mod;
            return (
              <button
                key={mod}
                type="button"
                onClick={() => {
                  onModuleChange(mod);
                  setMoreOpen(false);
                }}
                className={`flex min-h-[52px] w-full items-center gap-3 rounded-2xl border px-4 py-3 text-left text-sm font-semibold transition-colors ${
                  active
                    ? "border-slate-900 bg-slate-900 text-white"
                    : "border-slate-200 bg-white text-slate-800 hover:bg-slate-50"
                }`}
              >
                <Icon className="h-5 w-5 shrink-0" />
                <span>{meta.label}</span>
              </button>
            );
          })}

          <div className="pt-4 border-t border-slate-200">
            <button
              type="button"
              onClick={() => {
                setMoreOpen(false);
                onResetExampleData();
              }}
              className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-slate-50 px-4 text-xs font-semibold text-slate-600 hover:bg-slate-100"
            >
              <RotateCcw className="h-4 w-4" />
              <span>Restaurar datos de ejemplo</span>
            </button>
          </div>
        </div>
      </SlideOverDrawer>
    </div>
  );
}
