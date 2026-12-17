"use client";

import { useMemo, useSyncExternalStore } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  Clock,
  ShieldAlert,
  TrendingUp,
  X,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import Decimal from "decimal.js";
import { pluralize } from "@/lib/dms/format";
import { formatLocal, formatUsd, toDecimal, usdToLocal } from "@/lib/dms/money";
import {
  consultarClientesLista,
  consultarCuotas,
  consultarVehiculos,
} from "@/lib/dms/queries";
import {
  canApproveDiscounts,
  canReassignLeads,
  canViewFinancialCosts,
  projectVehicleForRole,
} from "@/lib/dms/rbac";
import {
  evaluateDeliveryGate,
  getLeadInactivityHours,
} from "@/lib/dms/rules";
import {
  reassignLeadService,
  reviewDiscountRequestService,
} from "@/lib/dms/service";
import { COMMISSION_STATUS_BADGE } from "@/lib/dms/statusStyles";
import {
  ADVISORS,
  LEAD_STAGES,
  type DmsModule,
  type DmsState,
  type UserProfile,
} from "@/lib/dms/types";
import type { ModulePreset } from "./DmsApp";

interface DashboardViewProps {
  state: DmsState;
  currentUser: UserProfile;
  onNavigate: (mod: DmsModule, preset?: ModulePreset) => void;
  onGoToQuoter: (vehicleId: string) => void;
  onNotify: (msg: string, isErr?: boolean) => void;
}

const emptySubscribe = () => () => {};

function getShortVehicleName(model: string): string {
  const clean = model
    .replace(/\s*Executive\b/gi, " Exec.")
    .replace(/\s*Hatchback\b/gi, " Hatch.")
    .replace(/\s*4[×x]4\b/gi, "")
    .trim();
  return clean.length <= 14 ? clean : `${clean.slice(0, 13)}…`;
}

interface ProfitDatum {
  id: string;
  shortLabel: string;
  fullName: string;
  stockCode: string;
  customerName: string;
  ganancia: number;
}

function ProfitChartTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: ReadonlyArray<{ payload?: ProfitDatum }>;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const item = payload[0]?.payload;
  if (!item) return null;
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs shadow-md">
      <div className="font-bold text-slate-900">{item.fullName}</div>
      <div className="text-[11px] text-slate-500">
        {item.customerName} · {item.stockCode}
      </div>
      <div className="mt-1 font-semibold tabular-nums text-emerald-700">
        Ganancia neta: {formatUsd(item.ganancia)}
      </div>
    </div>
  );
}

function SimpleCountTooltip({
  active,
  payload,
  unitSingular,
  unitPlural,
}: {
  active?: boolean;
  payload?: ReadonlyArray<{
    value?: number;
    payload?: { status?: string; stage?: string };
  }>;
  unitSingular: string;
  unitPlural: string;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const entry = payload[0];
  const label = entry?.payload?.status ?? entry?.payload?.stage ?? "";
  const val = Number(entry?.value ?? 0);
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs shadow-md">
      <div className="font-bold text-slate-900">{label}</div>
      <div className="mt-0.5 tabular-nums text-slate-700">
        {pluralize(val, unitSingular, unitPlural)}
      </div>
    </div>
  );
}

export function DashboardView({
  state,
  currentUser,
  onNavigate,
  onGoToQuoter,
  onNotify,
}: DashboardViewProps) {
  const isClient = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );

  const projectedVehicles = useMemo(
    () =>
      state.vehicles.map((v) =>
        projectVehicleForRole(
          v,
          state.expenses,
          currentUser.role,
          state.referenceNowIso
        )
      ),
    [state.vehicles, state.expenses, currentUser.role, state.referenceNowIso]
  );

  const scopedLeads = useMemo(() => {
    if (currentUser.role === "sales" && currentUser.advisorId) {
      return state.leads.filter((l) => l.advisorId === currentUser.advisorId);
    }
    return state.leads;
  }, [state.leads, currentUser.role, currentUser.advisorId]);

  // Máximo 5 elementos priorizados por urgencia en cada bloque
  const urgentLeadsQuery = useMemo(
    () =>
      consultarClientesLista(state, currentUser, {
        filtros: { rapido: "sin_respuesta" },
        pagina: 1,
        limitePorPagina: 5,
      }),
    [state, currentUser]
  );

  const agingVehiclesQuery = useMemo(
    () =>
      consultarVehiculos(state, currentUser, {
        filtros: { pestana: "activos", soloEnvejecidos: true },
        pagina: 1,
        limitePorPagina: 5,
        ordenarPor: "antiguedad_desc",
      }),
    [state, currentUser]
  );

  const urgentInstallmentsQuery = useMemo(
    () =>
      consultarCuotas(state, {
        filtros: { pestana: "activas" },
        pagina: 1,
        limitePorPagina: 5,
      }),
    [state]
  );

  const opById = useMemo(
    () => new Map(state.operations.map((o) => [o.id, o])),
    [state.operations]
  );

  const overdueInstallmentsCount = useMemo(
    () =>
      state.installments.filter((i) => {
        const op = opById.get(i.operationId);
        return !op?.cancelledAt && i.status === "Vencida";
      }).length,
    [opById, state.installments]
  );

  const agingRedCount = useMemo(
    () => projectedVehicles.filter((p) => p.agingAlert === "red").length,
    [projectedVehicles]
  );
  const agingYellowCount = useMemo(
    () => projectedVehicles.filter((p) => p.agingAlert === "yellow").length,
    [projectedVehicles]
  );

  const pendingDiscounts = useMemo(
    () => state.discountRequests.filter((d) => d.status === "Pendiente"),
    [state.discountRequests]
  );

  const myApprovedDiscounts = useMemo(() => {
    if (currentUser.role !== "sales" || !currentUser.advisorId) return [];
    const vehById = new Map(state.vehicles.map((v) => [v.id, v]));
    return state.discountRequests.filter((d) => {
      if (d.status !== "Aprobada" || d.advisorId !== currentUser.advisorId) {
        return false;
      }
      const veh = vehById.get(d.vehicleId);
      return Boolean(
        veh && (veh.status === "Disponible" || veh.status === "Reservado")
      );
    });
  }, [currentUser.advisorId, currentUser.role, state.discountRequests, state.vehicles]);

  const myCommissions = useMemo(() => {
    if (currentUser.role !== "sales" || !currentUser.advisorId) return [];
    return state.commissions
      .filter(
        (c) =>
          c.advisorId === currentUser.advisorId && c.status !== "Cancelada"
      )
      .slice(0, 5);
  }, [currentUser.advisorId, currentUser.role, state.commissions]);

  const pendingPaymentsCount = useMemo(
    () =>
      state.payments.filter((p) => {
        const op = opById.get(p.operationId);
        return !op?.cancelledAt && p.status === "Pendiente de Verificación";
      }).length,
    [opById, state.payments]
  );

  const pendingDeliveryOps = useMemo(() => {
    return state.operations.filter((op) => !op.deliveredAt && !op.cancelledAt);
  }, [state.operations]);

  const deliveryRoleStats = useMemo(() => {
    let readyCount = 0;
    let legalPendingCount = 0;
    for (const op of pendingDeliveryOps) {
      const pdi = state.pdiChecklists.find((p) => p.vehicleId === op.vehicleId);
      const legal = state.legalDossiers.find((l) => l.operationId === op.id);
      const gate = evaluateDeliveryGate(op, state.payments, pdi, legal);
      if (gate.canDeliver) readyCount += 1;
      if (!gate.legalOk) legalPendingCount += 1;
    }
    return { readyCount, legalPendingCount };
  }, [
    pendingDeliveryOps,
    state.legalDossiers,
    state.payments,
    state.pdiChecklists,
  ]);

  const financialStats = useMemo(() => {
    if (!canViewFinancialCosts(currentUser.role)) return null;

    const verifiedCash = state.payments
      .filter((p) => p.status === "Verificado")
      .reduce((acc, p) => acc.plus(toDecimal(p.amountUsd)), new Decimal(0));

    const validOps = state.operations.filter((op) => !op.cancelledAt);
    const realizedProfit = validOps.reduce(
      (acc, op) => acc.plus(toDecimal(op.netProfitSnapshotUsd)),
      new Decimal(0)
    );

    const activePatioUnits = projectedVehicles.filter(
      (p) =>
        p.vehicle.status !== "Entregado" &&
        p.vehicle.status !== "Vendido (En Trámite)"
    );
    const ownPatioUnits = activePatioUnits.filter(
      (p) => p.vehicle.ownershipType !== "En consignación"
    );
    const consignmentPatioUnits = activePatioUnits.filter(
      (p) => p.vehicle.ownershipType === "En consignación"
    );

    // Regla obligatoria: carros en consignación NO suman al capital propio invertido en patio
    const immobilizedCapital = ownPatioUnits.reduce(
      (acc, p) => acc.plus(toDecimal(p.financials?.totalRealCostUsd ?? "0")),
      new Decimal(0)
    );

    return {
      verifiedCashUsd: verifiedCash.toFixed(2),
      realizedProfitUsd: realizedProfit.toFixed(2),
      immobilizedCapitalUsd: immobilizedCapital.toFixed(2),
      ownPatioCount: ownPatioUnits.length,
      consignmentPatioCount: consignmentPatioUnits.length,
      opsCount: validOps.length,
    };
  }, [currentUser.role, state.payments, state.operations, projectedVehicles]);

  const profitChartData: ProfitDatum[] = useMemo(() => {
    return state.operations
      .filter((op) => !op.cancelledAt)
      .slice(0, 8)
      .map((op) => {
        const veh = state.vehicles.find((v) => v.id === op.vehicleId);
        return {
          id: op.id,
          shortLabel: veh ? getShortVehicleName(veh.model) : op.id,
          fullName: veh
            ? `${veh.brand} ${veh.model} (${veh.year})`
            : op.vehicleId,
          stockCode: veh?.stockCode ?? op.id,
          customerName: op.customerName,
          ganancia: Number(op.netProfitSnapshotUsd),
        };
      });
  }, [state.operations, state.vehicles]);

  const profitLabelById = useMemo(
    () => new Map(profitChartData.map((d) => [d.id, d.shortLabel])),
    [profitChartData]
  );

  const funnelChartData = useMemo(() => {
    return LEAD_STAGES.map((stage) => ({
      stage:
        stage === "Visita / Prueba de manejo"
          ? "Visita"
          : stage === "Nuevo interesado"
            ? "Nuevos"
            : stage,
      total: scopedLeads.filter((l) => l.stage === stage).length,
    }));
  }, [scopedLeads]);

  const collectionChartData = useMemo(() => {
    const statuses = ["Pagada", "Al día", "Por vencer", "Vencida"] as const;
    return statuses.map((st) => ({
      status: st,
      cantidad: state.installments.filter((i) => i.status === st).length,
    }));
  }, [state.installments]);

  const handleReviewDiscount = (
    reqId: string,
    decision: "Aprobada" | "Rechazada"
  ) => {
    try {
      reviewDiscountRequestService(currentUser, reqId, decision);
      onNotify(
        `Solicitud de descuento ${decision === "Aprobada" ? "aprobada" : "rechazada"}.`
      );
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "No se pudo revisar la solicitud.",
        true
      );
    }
  };

  const handleReassignLead = (leadId: string, nextAdvisorId: string) => {
    try {
      reassignLeadService(currentUser, leadId, nextAdvisorId);
      onNotify("Cliente reasignado correctamente.");
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "No se pudo reasignar el cliente.",
        true
      );
    }
  };

  return (
    <div className="space-y-6">
      {/* Encabezado y acción principal */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-xl font-bold tracking-tight text-slate-900">
            Resumen del día
          </h1>
          <p className="text-xs text-slate-500">
            Lo más urgente de tu área hoy en {state.dealershipName}.
          </p>
        </div>
        <button
          type="button"
          onClick={() =>
            onNavigate(
              currentUser.role === "finance"
                ? "finance"
                : currentUser.role === "legal" || currentUser.role === "pdi"
                  ? "delivery"
                  : "quoter"
            )
          }
          className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 text-xs font-semibold text-white hover:bg-slate-800 transition-colors"
        >
          <span>
            {currentUser.role === "finance"
              ? "Revisar pagos y cobranza"
              : currentUser.role === "legal" || currentUser.role === "pdi"
                ? "Ver entregas y taller"
                : "Abrir cotizador"}
          </span>
          <ArrowRight className="h-4 w-4" />
        </button>
      </div>

      {/* Accesos de alertas superiores */}
      <section
        aria-label="Avisos importantes"
        className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
      >
        <button
          type="button"
          onClick={() =>
            onNavigate("crm", { crmView: "lista", crmQuick: "sin_respuesta" })
          }
          className="flex min-h-[64px] items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50/70 p-3.5 text-left hover:bg-amber-100/60 transition-colors"
        >
          <Clock className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
          <div>
            <div className="text-xs font-bold text-amber-950 tabular-nums">
              {pluralize(
                urgentLeadsQuery.totalRegistros,
                "cliente sin respuesta",
                "clientes sin respuesta"
              )}{" "}
              (+24h)
            </div>
            <div className="mt-0.5 text-[11px] text-amber-800">
              {urgentLeadsQuery.elementos[0]
                ? `${urgentLeadsQuery.elementos[0].customerName} (${getLeadInactivityHours(urgentLeadsQuery.elementos[0], state.referenceNowIso)}h)`
                : "Todos atendidos al día"}
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={() =>
            onNavigate("inventory", {
              inventoryTab: "activos",
              inventoryAgingOnly: true,
            })
          }
          className="flex min-h-[64px] items-start gap-3 rounded-2xl border border-rose-200 bg-rose-50/70 p-3.5 text-left hover:bg-rose-100/60 transition-colors"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-700" />
          <div>
            <div className="text-xs font-bold text-rose-950 tabular-nums">
              {agingRedCount} con +60 días · {agingYellowCount} con +45 días
            </div>
            <div className="mt-0.5 text-[11px] text-rose-800">
              Carros en patio con prioridad de venta
            </div>
          </div>
        </button>

        {currentUser.role !== "sales" && (
          <button
            type="button"
            onClick={() =>
              onNavigate(
                currentUser.role === "pdi" || currentUser.role === "legal"
                  ? "delivery"
                  : "finance",
                currentUser.role === "pdi" || currentUser.role === "legal"
                  ? { deliveryTab: "activa" }
                  : { financeTab: "installments" }
              )
            }
            className="flex min-h-[64px] items-start gap-3 rounded-2xl border border-slate-200/80 bg-white p-3.5 text-left hover:bg-slate-50 transition-colors"
          >
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
            <div>
              <div className="text-xs font-bold text-slate-900 tabular-nums">
                {pluralize(
                  overdueInstallmentsCount,
                  "cuota vencida",
                  "cuotas vencidas"
                )}{" "}
                ·{" "}
                {pluralize(
                  pendingPaymentsCount,
                  "pago por confirmar",
                  "pagos por confirmar"
                )}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500">
                Revisar cuotas atrasadas y pagos
              </div>
            </div>
          </button>
        )}

        <button
          type="button"
          onClick={() =>
            onNavigate(
              canApproveDiscounts(currentUser.role) ? "dashboard" : "quoter"
            )
          }
          className="flex min-h-[64px] items-start gap-3 rounded-2xl border border-slate-200/80 bg-white p-3.5 text-left hover:bg-slate-50 transition-colors"
        >
          <TrendingUp className="mt-0.5 h-4 w-4 shrink-0 text-blue-800" />
          <div>
            <div className="text-xs font-bold text-slate-900 tabular-nums">
              {pluralize(
                pendingDiscounts.length,
                "descuento esperando aprobación",
                "descuentos esperando aprobación"
              )}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500">
              Máximo permitido al vendedor: {state.policy.maxDiscountPct}%
            </div>
          </div>
        </button>
      </section>

      {/* Máximo 4 tarjetas de resumen en cuadrícula 2x2 en móvil para los 6 roles */}
      {financialStats ? (
        <section className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4">
          <article className="min-w-0 rounded-2xl border border-slate-200/80 bg-white p-3 sm:p-4">
            <div className="text-[11px] sm:text-xs font-medium text-slate-500">
              Dinero confirmado en caja
            </div>
            <div className="mt-1 font-display text-base sm:text-xl xl:text-[22px] font-bold leading-tight tabular-nums text-emerald-700 whitespace-nowrap">
              {formatUsd(financialStats.verifiedCashUsd)}
            </div>
            <div className="mt-1 text-[10px] sm:text-[11px] leading-snug tabular-nums text-slate-500">
              {formatLocal(
                usdToLocal(
                  financialStats.verifiedCashUsd,
                  state.policy.exchangeRateLocalPerUsd
                ),
                state.policy.localCurrencyLabel
              )}
            </div>
          </article>

          <article className="min-w-0 rounded-2xl border border-slate-900 bg-slate-900 p-3 sm:p-4 text-white">
            <div className="text-[11px] sm:text-xs font-medium text-slate-300">
              Ganancia neta de ventas ({pluralize(financialStats.opsCount, "venta", "ventas")})
            </div>
            <div className="mt-1 font-display text-base sm:text-xl xl:text-[22px] font-bold leading-tight tabular-nums text-white whitespace-nowrap">
              {formatUsd(financialStats.realizedProfitUsd)}
            </div>
            <div className="mt-1 text-[10px] sm:text-[11px] leading-snug text-slate-300">
              Descuenta compra/liquidación, taller, trámites y comisión
            </div>
          </article>

          <article className="min-w-0 rounded-2xl border border-slate-200/80 bg-white p-3 sm:p-4">
            <div className="text-[11px] sm:text-xs font-medium text-slate-500">
              Dinero invertido en patio
            </div>
            <div className="mt-1 font-display text-base sm:text-xl xl:text-[22px] font-bold leading-tight tabular-nums text-slate-900 whitespace-nowrap">
              {formatUsd(financialStats.immobilizedCapitalUsd)}
            </div>
            <div className="mt-1 text-[10px] sm:text-[11px] leading-snug text-slate-500 tabular-nums">
              {pluralize(financialStats.ownPatioCount, "propio", "propios")} ·{" "}
              {financialStats.consignmentPatioCount} en consignación
            </div>
          </article>

          <article className="min-w-0 rounded-2xl border border-slate-200/80 bg-white p-3 sm:p-4">
            <div className="text-[11px] sm:text-xs font-medium text-slate-500">
              Clientes activos
            </div>
            <div className="mt-1 font-display text-lg sm:text-2xl font-bold leading-tight tabular-nums text-slate-900">
              {
                state.leads.filter(
                  (l) => l.stage !== "Perdido" && l.stage !== "Cerrado Ganado"
                ).length
              }{" "}
              en seguimiento
            </div>
            <div className="mt-1 text-[10px] sm:text-[11px] leading-snug text-slate-500 tabular-nums">
              {pluralize(
                pendingDeliveryOps.length,
                "entrega en proceso",
                "entregas en proceso"
              )}
            </div>
          </article>
        </section>
      ) : (
        <section className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4">
          <article className="min-w-0 rounded-2xl border border-slate-200/80 bg-white p-3 sm:p-4">
            <div className="text-[11px] sm:text-xs font-medium text-slate-500">
              {currentUser.role === "sales"
                ? "Mis clientes en seguimiento"
                : currentUser.role === "pdi"
                  ? "En taller o en camino"
                  : "Entregas por completar"}
            </div>
            <div className="mt-1 font-display text-lg sm:text-2xl font-bold leading-tight tabular-nums text-slate-900">
              {currentUser.role === "sales"
                ? scopedLeads.filter(
                    (l) => l.stage !== "Perdido" && l.stage !== "Cerrado Ganado"
                  ).length
                : currentUser.role === "pdi"
                  ? state.vehicles.filter(
                      (v) =>
                        v.status === "En preparación" ||
                        v.status === "En Tránsito"
                    ).length
                  : pendingDeliveryOps.length}
            </div>
            <div className="mt-1 text-[10px] sm:text-[11px] leading-snug text-slate-500">
              {currentUser.role === "sales"
                ? "Activos en tu cartera"
                : currentUser.role === "pdi"
                  ? "Unidades por preparar"
                  : "En espera de cierre"}
            </div>
          </article>

          <article className="min-w-0 rounded-2xl border border-slate-200/80 bg-white p-3 sm:p-4">
            <div className="text-[11px] sm:text-xs font-medium text-slate-500">
              {currentUser.role === "sales"
                ? "Carros listos para vender"
                : currentUser.role === "pdi"
                  ? "Revisiones pendientes"
                  : "Listos para acta"}
            </div>
            <div className="mt-1 font-display text-lg sm:text-2xl font-bold leading-tight tabular-nums text-slate-900">
              {currentUser.role === "sales"
                ? state.vehicles.filter((v) => v.status === "Disponible").length
                : currentUser.role === "pdi"
                  ? state.pdiChecklists.filter((p) => !p.approved).length
                  : deliveryRoleStats.readyCount}
            </div>
            <div className="mt-1 text-[10px] sm:text-[11px] leading-snug text-slate-500">
              {currentUser.role === "sales"
                ? "Disponibles hoy"
                : currentUser.role === "pdi"
                  ? "Por aprobar 5 de 5"
                  : "Con 3 áreas aprobadas"}
            </div>
          </article>

          <article className="min-w-0 rounded-2xl border border-slate-200/80 bg-white p-3 sm:p-4">
            <div className="text-[11px] sm:text-xs font-medium text-slate-500">
              {currentUser.role === "sales"
                ? "Apartados por mí"
                : currentUser.role === "pdi"
                  ? "Listos en patio"
                  : "Trámites pendientes"}
            </div>
            <div className="mt-1 font-display text-lg sm:text-2xl font-bold leading-tight tabular-nums text-slate-900">
              {currentUser.role === "sales"
                ? state.vehicles.filter(
                    (v) =>
                      v.status === "Reservado" &&
                      v.reservedByAdvisorId === currentUser.advisorId
                  ).length
                : currentUser.role === "pdi"
                  ? state.vehicles.filter((v) => v.status === "Disponible")
                      .length
                  : deliveryRoleStats.legalPendingCount}
            </div>
            <div className="mt-1 text-[10px] sm:text-[11px] leading-snug text-slate-500">
              {currentUser.role === "sales"
                ? "Reservas vigentes"
                : currentUser.role === "pdi"
                  ? "Preparados para venta"
                  : "Documentos por cerrar"}
            </div>
          </article>

          <article className="min-w-0 rounded-2xl border border-slate-900 bg-slate-900 p-3 sm:p-4 text-white">
            <div className="text-[11px] sm:text-xs font-medium text-slate-300">
              {currentUser.role === "sales"
                ? "Mis comisiones"
                : "Carros entregados"}
            </div>
            <div className="mt-1 font-display text-base sm:text-xl xl:text-[22px] font-bold leading-tight tabular-nums text-white whitespace-nowrap">
              {currentUser.role === "sales"
                ? formatUsd(
                    state.commissions
                      .filter(
                        (c) =>
                          c.advisorId === currentUser.advisorId &&
                          c.status !== "Cancelada"
                      )
                      .reduce(
                        (acc, c) => acc.plus(toDecimal(c.amountUsd)),
                        new Decimal(0)
                      )
                      .toFixed(2)
                  )
                : state.vehicles.filter((v) => v.status === "Entregado").length}
            </div>
            <div className="mt-1 text-[10px] sm:text-[11px] leading-snug text-slate-300">
              {currentUser.role === "sales"
                ? "Acumulado de ventas"
                : "Total histórico entregado"}
            </div>
          </article>
        </section>
      )}

      {/* Bloques de tareas urgentes: máximo 5 por lista + "Ver todos (X)" */}
      <div className="grid gap-5 lg:grid-cols-12">
        {/* Bloque urgente principal (máx 5 ítems) */}
        <section className="lg:col-span-6 rounded-2xl border border-slate-200/80 bg-white p-5 space-y-3">
          {currentUser.role === "finance" ? (
            <>
              <div className="flex items-center justify-between">
                <h2 className="font-display text-sm font-bold text-slate-900">
                  Cuotas más urgentes por cobrar
                </h2>
                <span className="text-xs text-slate-500">
                  Máx. 5 más urgentes
                </span>
              </div>
              {urgentInstallmentsQuery.elementos.length === 0 ? (
                <p className="rounded-xl border border-dashed border-slate-200 p-4 text-xs text-slate-500">
                  No hay cuotas pendientes por cobrar.
                </p>
              ) : (
                <div className="space-y-2">
                  {urgentInstallmentsQuery.elementos.map((ins) => {
                    const op = state.operations.find(
                      (o) => o.id === ins.operationId
                    );
                    return (
                      <button
                        key={ins.id}
                        type="button"
                        onClick={() =>
                          onNavigate("finance", {
                            financeTab: "installments",
                            installmentStatus:
                              ins.status === "Pagada" ? "all" : ins.status,
                          })
                        }
                        className="flex w-full items-center justify-between rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-left text-xs hover:bg-slate-100/80 transition-colors"
                      >
                        <div>
                          <div className="font-bold text-slate-900">
                            {op?.customerName ?? ins.operationId} · Cuota #
                            {ins.number}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            Vence {ins.dueDate} · {ins.status}
                          </div>
                        </div>
                        <span className="font-bold text-slate-900 tabular-nums">
                          {formatUsd(ins.amountUsd)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
              <button
                type="button"
                onClick={() =>
                  onNavigate("finance", { financeTab: "installments" })
                }
                className="inline-flex min-h-[40px] items-center gap-1.5 text-xs font-semibold text-blue-900 hover:underline"
              >
                <span>
                  Ver todos ({urgentInstallmentsQuery.totalRegistros})
                </span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </>
          ) : currentUser.role === "legal" || currentUser.role === "pdi" ? (
            <>
              <div className="flex items-center justify-between">
                <h2 className="font-display text-sm font-bold text-slate-900">
                  Entregas y taller pendientes
                </h2>
                <span className="text-xs text-slate-500">Máx. 5 activos</span>
              </div>
              <div className="space-y-2">
                {pendingDeliveryOps.slice(0, 5).map((op) => {
                  const pdi = state.pdiChecklists.find(
                    (p) => p.vehicleId === op.vehicleId
                  );
                  const legal = state.legalDossiers.find(
                    (l) => l.operationId === op.id
                  );
                  const gate = evaluateDeliveryGate(
                    op,
                    state.payments,
                    pdi,
                    legal
                  );
                  return (
                    <button
                      key={op.id}
                      type="button"
                      onClick={() =>
                        onNavigate("delivery", {
                          deliveryTab: "activa",
                          focusOperationId: op.id,
                        })
                      }
                      className="flex w-full items-center justify-between rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-left text-xs hover:bg-slate-100/80 transition-colors"
                    >
                      <div>
                        <div className="font-bold text-slate-900">
                          {op.customerName}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          Pago: {gate.financeOk ? "Confirmado" : "Pendiente"} ·
                          Taller: {gate.pdiCompletedCount} de 5 · Trámites:{" "}
                          {gate.legalCompletedCount} de 5
                        </div>
                      </div>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
                          gate.canDeliver
                            ? "bg-emerald-100 text-emerald-800"
                            : "bg-amber-100 text-amber-800"
                        }`}
                      >
                        {gate.canDeliver ? "Listo" : "Pendiente"}
                      </span>
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                onClick={() =>
                  onNavigate("delivery", { deliveryTab: "activa" })
                }
                className="inline-flex min-h-[40px] items-center gap-1.5 text-xs font-semibold text-blue-900 hover:underline"
              >
                <span>Ver todos ({pendingDeliveryOps.length})</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </>
          ) : (
            <>
              <div className="flex items-center justify-between">
                <h2 className="font-display text-sm font-bold text-slate-900">
                  Clientes sin respuesta (+24h)
                </h2>
                <span className="text-xs text-slate-500">Máx. 5 urgentes</span>
              </div>
              {urgentLeadsQuery.elementos.length === 0 ? (
                <p className="rounded-xl border border-dashed border-slate-200 p-4 text-xs text-slate-500">
                  Todos tus clientes están atendidos al día.
                </p>
              ) : (
                <div className="space-y-2">
                  {urgentLeadsQuery.elementos.map((lead) => {
                    const hrs = getLeadInactivityHours(
                      lead,
                      state.referenceNowIso
                    );
                    const veh = state.vehicles.find(
                      (v) => v.id === lead.interestedVehicleId
                    );
                    return (
                      <div
                        key={lead.id}
                        className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-xs"
                      >
                        <button
                          type="button"
                          onClick={() =>
                            onNavigate("crm", {
                              crmView: "lista",
                              crmQuick: "sin_respuesta",
                              focusLeadId: lead.id,
                            })
                          }
                          className="min-w-0 flex-1 text-left hover:opacity-80"
                        >
                          <div className="truncate font-bold text-slate-900">
                            {lead.customerName}
                          </div>
                          <div className="truncate text-[11px] text-slate-500">
                            {veh
                              ? `${veh.brand} ${veh.model}`
                              : "Por definir"}{" "}
                            · {lead.stage}
                          </div>
                        </button>

                        <div className="flex shrink-0 items-center justify-between gap-2">
                          {canReassignLeads(currentUser.role) && (
                            <select
                              aria-label={`Reasignar vendedor para ${lead.customerName}`}
                              value={lead.advisorId}
                              onChange={(e) =>
                                handleReassignLead(lead.id, e.target.value)
                              }
                              className="min-h-[34px] rounded-lg border border-slate-200 bg-white px-2 text-[11px] font-semibold text-slate-700"
                            >
                              {ADVISORS.map((a) => (
                                <option key={a.id} value={a.id}>
                                  {a.name.split(" ")[0]}
                                </option>
                              ))}
                            </select>
                          )}
                          <span className="shrink-0 rounded-full bg-rose-100 px-2.5 py-0.5 text-[10px] font-semibold tabular-nums text-rose-700">
                            Hace {hrs}h
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
              <button
                type="button"
                onClick={() =>
                  onNavigate("crm", {
                    crmView: "lista",
                    crmQuick: "sin_respuesta",
                  })
                }
                className="inline-flex min-h-[40px] items-center gap-1.5 text-xs font-semibold text-blue-900 hover:underline"
              >
                <span>Ver todos ({urgentLeadsQuery.totalRegistros})</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </>
          )}
        </section>

        {/* Segundo bloque de prioridades (Carros envejecidos / Descuentos) */}
        <section className="lg:col-span-6 rounded-2xl border border-slate-200/80 bg-white p-5 space-y-4">
          {canApproveDiscounts(currentUser.role) &&
          pendingDiscounts.length > 0 ? (
            <>
              <div className="flex items-center justify-between">
                <h2 className="font-display text-sm font-bold text-slate-900">
                  Descuentos por aprobar ({pendingDiscounts.length})
                </h2>
                <button
                  type="button"
                  onClick={() => onNavigate("finance", { financeTab: "policy" })}
                  className="text-xs font-semibold text-blue-900 hover:underline inline-flex items-center gap-1"
                >
                  <span>Reglas y topes</span>
                  <ArrowRight className="h-3 w-3" />
                </button>
              </div>
              <div className="space-y-2.5">
                {pendingDiscounts.slice(0, 5).map((req) => {
                  const veh = state.vehicles.find(
                    (v) => v.id === req.vehicleId
                  );
                  return (
                    <div
                      key={req.id}
                      className="rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 text-xs space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-slate-900">
                          {veh
                            ? `${veh.brand} ${veh.model} (${veh.stockCode})`
                            : req.vehicleId}
                        </span>
                        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold tabular-nums text-amber-900">
                          -{req.requestedPct}%
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-600">
                        Vendedor: <strong>{req.advisorName}</strong> · Con
                        descuento:{" "}
                        <span className="font-bold tabular-nums text-slate-900">
                          {formatUsd(req.requestedPriceUsd)}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            handleReviewDiscount(req.id, "Aprobada")
                          }
                          className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1 rounded-xl bg-emerald-600 text-xs font-semibold text-white hover:bg-emerald-700"
                        >
                          <Check className="h-3.5 w-3.5" />
                          <span>Aprobar</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            handleReviewDiscount(req.id, "Rechazada")
                          }
                          className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1 rounded-xl border border-rose-200 bg-rose-50 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                        >
                          <X className="h-3.5 w-3.5" />
                          <span>Rechazar</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          ) : (
            <>
              <div className="flex items-center justify-between">
                <h2 className="font-display text-sm font-bold text-slate-900">
                  Vehículos con más días en patio
                </h2>
                <span className="text-xs text-slate-500">Máx. 5 urgentes</span>
              </div>
              {agingVehiclesQuery.elementos.length === 0 ? (
                <p className="rounded-xl border border-dashed border-slate-200 p-4 text-xs text-slate-500">
                  No hay vehículos con más de 45 días en patio.
                </p>
              ) : (
                <div className="space-y-2">
                  {agingVehiclesQuery.elementos.map((item) => (
                    <button
                      key={item.vehicle.id}
                      type="button"
                      onClick={() =>
                        onNavigate("inventory", {
                          inventoryTab: "activos",
                          inventoryAgingOnly: true,
                          focusVehicleId: item.vehicle.id,
                        })
                      }
                      className="flex w-full items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-left text-xs hover:bg-slate-100/80 transition-colors"
                    >
                      <div className="min-w-0">
                        <div className="truncate font-bold text-slate-900">
                          {item.vehicle.brand} {item.vehicle.model} (
                          {item.vehicle.stockCode})
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {item.vehicle.status} ·{" "}
                          {formatUsd(item.vehicle.listPriceUsd)}
                        </div>
                      </div>
                      <span
                        className={`shrink-0 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[10px] font-bold tabular-nums ${
                          item.agingAlert === "red"
                            ? "bg-rose-100 text-rose-800"
                            : "bg-amber-100 text-amber-800"
                        }`}
                      >
                        {pluralize(item.patioAgeDays, "día", "días")}
                      </span>
                    </button>
                  ))}
                </div>
              )}
              <button
                type="button"
                onClick={() =>
                  onNavigate("inventory", {
                    inventoryTab: "activos",
                    inventoryAgingOnly: true,
                  })
                }
                className="inline-flex min-h-[40px] items-center gap-1.5 text-xs font-semibold text-blue-900 hover:underline"
              >
                <span>Ver todos ({agingVehiclesQuery.totalRegistros})</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </>
          )}
        </section>
      </div>

      {/* Bloque exclusivo del Vendedor: Estado de mis comisiones y descuentos aprobados */}
      {currentUser.role === "sales" && (
        <section className="rounded-2xl border border-slate-200/80 bg-white p-5 space-y-4">
          {myApprovedDiscounts.length > 0 && (
            <div className="space-y-2">
              <h2 className="font-display text-sm font-bold text-emerald-900">
                Descuentos aprobados listos para usar ({myApprovedDiscounts.length})
              </h2>
              <div className="grid gap-2.5 sm:grid-cols-2">
                {myApprovedDiscounts.map((req) => {
                  const veh = state.vehicles.find((v) => v.id === req.vehicleId);
                  return (
                    <div
                      key={req.id}
                      className="flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="truncate font-bold text-emerald-950">
                          {veh
                            ? `${veh.brand} ${veh.model} (${veh.stockCode})`
                            : req.vehicleId}
                        </div>
                        <div className="text-[11px] text-emerald-800 tabular-nums">
                          Aprobado -{req.requestedPct}% · {formatUsd(req.requestedPriceUsd)}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onGoToQuoter(req.vehicleId)}
                        className="min-h-[38px] shrink-0 rounded-xl bg-emerald-700 px-3 text-xs font-semibold text-white hover:bg-emerald-800"
                      >
                        Aplicar en cotizador
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div>
            <h2 className="font-display text-sm font-bold text-slate-900">
              Estado de mis comisiones ({myCommissions.length})
            </h2>
            <p className="text-xs text-slate-500">
              Pasan de Proyectada a Aprobada cuando se entrega el vehículo y a Pagada al emitirse tu pago en Administración.
            </p>
          </div>

          {myCommissions.length === 0 ? (
            <p className="rounded-xl border border-dashed border-slate-200 p-4 text-xs text-slate-500">
              Aún no tienes comisiones registradas.
            </p>
          ) : (
            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {myCommissions.map((c) => {
                const veh = state.vehicles.find((v) => v.id === c.vehicleId);
                return (
                  <div
                    key={c.id}
                    className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs space-y-1.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-bold text-slate-900">
                        {veh
                          ? `${veh.brand} ${veh.model} (${veh.stockCode})`
                          : c.vehicleId}
                      </span>
                      <span
                        className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${COMMISSION_STATUS_BADGE[c.status]}`}
                      >
                        {c.status}
                      </span>
                    </div>
                    <div className="text-base font-bold text-slate-900 tabular-nums">
                      {formatUsd(c.amountUsd)}
                    </div>
                    {c.status === "Pagada" && (
                      <div className="text-[11px] font-medium text-emerald-700 tabular-nums">
                        Pagada el {c.paidAt ?? c.updatedAt.slice(0, 10)} · Ref:{" "}
                        <span className="font-mono">
                          {c.paymentReference ?? "—"}
                        </span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Gráfica única enfocada según el cargo */}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-5">
        <div>
          <h2 className="font-display text-sm font-bold text-slate-900">
            {currentUser.role === "owner"
              ? "Ganancia neta de las últimas ventas"
              : currentUser.role === "finance"
                ? "Estado de las cuotas por cobrar"
                : "Avance de clientes por etapa"}
          </h2>
          <p className="text-xs text-slate-500">
            {currentUser.role === "owner"
              ? "Muestra las 8 ventas más recientes descontando compra/liquidación, taller, trámites y comisiones."
              : currentUser.role === "finance"
                ? "Resumen visual de cuotas al día, por vencer y vencidas."
                : "Cantidad de clientes en cada etapa."}
          </p>
        </div>

        <div className="mt-4 h-60 w-full">
          {isClient ? (
            <ResponsiveContainer width="100%" height="100%">
              {currentUser.role === "owner" ? (
                <BarChart data={profitChartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis
                    dataKey="id"
                    tickFormatter={(val) =>
                      profitLabelById.get(String(val)) ?? String(val)
                    }
                    interval={0}
                    tick={{ fontSize: 10, fill: "#475569" }}
                  />
                  <YAxis
                    width={62}
                    tickFormatter={(v) => formatUsd(Number(v))}
                    tick={{ fontSize: 10, fill: "#475569" }}
                  />
                  <Tooltip content={<ProfitChartTooltip />} />
                  <Bar dataKey="ganancia" radius={[6, 6, 0, 0]} fill="#0f172a">
                    {profitChartData.map((_, i) => (
                      <Cell
                        key={i}
                        fill={i % 2 === 0 ? "#0f172a" : "#1e40af"}
                      />
                    ))}
                  </Bar>
                </BarChart>
              ) : currentUser.role === "finance" ? (
                <BarChart data={collectionChartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="status" tick={{ fontSize: 11, fill: "#475569" }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "#475569" }} />
                  <Tooltip
                    content={
                      <SimpleCountTooltip
                        unitSingular="cuota"
                        unitPlural="cuotas"
                      />
                    }
                  />
                  <Bar dataKey="cantidad" radius={[6, 6, 0, 0]}>
                    {collectionChartData.map((item) => (
                      <Cell
                        key={item.status}
                        fill={
                          item.status === "Vencida"
                            ? "#dc2626"
                            : item.status === "Por vencer"
                              ? "#d97706"
                              : item.status === "Pagada"
                                ? "#16a34a"
                                : "#1e40af"
                        }
                      />
                    ))}
                  </Bar>
                </BarChart>
              ) : (
                <BarChart data={funnelChartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="stage" tick={{ fontSize: 10, fill: "#475569" }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "#475569" }} />
                  <Tooltip
                    content={
                      <SimpleCountTooltip
                        unitSingular="cliente"
                        unitPlural="clientes"
                      />
                    }
                  />
                  <Bar dataKey="total" fill="#1e3a8a" radius={[6, 6, 0, 0]} />
                </BarChart>
              )}
            </ResponsiveContainer>
          ) : (
            <div className="h-full w-full rounded-xl bg-slate-50 flex items-center justify-center text-xs text-slate-400">
              Cargando resumen visual...
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
