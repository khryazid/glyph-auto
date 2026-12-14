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
import { formatLocal, formatUsd, toDecimal, usdToLocal } from "@/lib/dms/money";
import {
  canApproveDiscounts,
  canViewFinancialCosts,
  projectVehicleForRole,
} from "@/lib/dms/rbac";
import {
  evaluateDeliveryGate,
  getLeadInactivityHours,
} from "@/lib/dms/rules";
import { reviewDiscountRequestService } from "@/lib/dms/service";
import {
  ADVISORS,
  LEAD_STAGES,
  type DmsModule,
  type DmsState,
  type UserProfile,
} from "@/lib/dms/types";

interface DashboardViewProps {
  state: DmsState;
  currentUser: UserProfile;
  onNavigate: (mod: DmsModule) => void;
  onNotify: (msg: string, isErr?: boolean) => void;
}

const emptySubscribe = () => () => {};

export function DashboardView({
  state,
  currentUser,
  onNavigate,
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

  const staleLeads = useMemo(
    () =>
      scopedLeads.filter(
        (l) => getLeadInactivityHours(l, state.referenceNowIso) > 24
      ),
    [scopedLeads, state.referenceNowIso]
  );

  const agingYellow = useMemo(
    () => projectedVehicles.filter((p) => p.agingAlert === "yellow"),
    [projectedVehicles]
  );

  const agingRed = useMemo(
    () => projectedVehicles.filter((p) => p.agingAlert === "red"),
    [projectedVehicles]
  );

  const overdueInstallments = useMemo(
    () => state.installments.filter((i) => i.status === "Vencida"),
    [state.installments]
  );

  const pendingDiscounts = useMemo(
    () => state.discountRequests.filter((d) => d.status === "Pendiente"),
    [state.discountRequests]
  );

  const pendingPayments = useMemo(
    () =>
      state.payments.filter((p) => p.status === "Pendiente de Verificación"),
    [state.payments]
  );

  const financialStats = useMemo(() => {
    if (!canViewFinancialCosts(currentUser.role)) return null;

    const verifiedCash = state.payments
      .filter((p) => p.status === "Verificado")
      .reduce((acc, p) => acc.plus(toDecimal(p.amountUsd)), new Decimal(0));

    const realizedProfit = state.operations.reduce(
      (acc, op) => acc.plus(toDecimal(op.netProfitSnapshotUsd)),
      new Decimal(0)
    );

    const immobilizedCapital = projectedVehicles
      .filter(
        (p) =>
          p.vehicle.status !== "Entregado" &&
          p.vehicle.status !== "Vendido (En Trámite)"
      )
      .reduce(
        (acc, p) =>
          acc.plus(toDecimal(p.financials?.totalRealCostUsd ?? "0")),
        new Decimal(0)
      );

    return {
      verifiedCashUsd: verifiedCash.toFixed(2),
      realizedProfitUsd: realizedProfit.toFixed(2),
      immobilizedCapitalUsd: immobilizedCapital.toFixed(2),
      opsCount: state.operations.length,
    };
  }, [currentUser.role, state.payments, state.operations, projectedVehicles]);

  const profitChartData = useMemo(() => {
    return state.operations.map((op) => {
      const veh = state.vehicles.find((v) => v.id === op.vehicleId);
      return {
        name: veh ? `${veh.stockCode}` : op.id,
        ganancia: Number(op.netProfitSnapshotUsd),
      };
    });
  }, [state.operations, state.vehicles]);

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

  const advisorPerformance = useMemo(() => {
    return ADVISORS.map((adv) => {
      const advLeads = state.leads.filter((l) => l.advisorId === adv.id);
      const advReserved = state.vehicles.filter(
        (v) => v.status === "Reservado" && v.reservedByAdvisorId === adv.id
      ).length;
      const advSales = state.operations.filter(
        (op) => op.advisorId === adv.id
      ).length;
      return {
        ...adv,
        leadsCount: advLeads.length,
        reservedCount: advReserved,
        salesCount: advSales,
      };
    });
  }, [state.leads, state.vehicles, state.operations]);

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

  return (
    <div className="space-y-6">
      {/* Encabezado y una acción principal */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-xl font-bold tracking-tight text-slate-900">
            Resumen del día
          </h1>
          <p className="text-xs text-slate-500">
            Lo más importante de tu área hoy en {state.dealershipName}.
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

      {/* Alertas del día */}
      <section
        aria-label="Avisos importantes"
        className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
      >
        <button
          type="button"
          onClick={() => onNavigate("crm")}
          className="flex min-h-[64px] items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50/70 p-3.5 text-left hover:bg-amber-100/60 transition-colors"
        >
          <Clock className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
          <div>
            <div className="text-xs font-bold text-amber-950 tabular-nums">
              {staleLeads.length} clientes sin respuesta (+24h)
            </div>
            <div className="mt-0.5 text-[11px] text-amber-800">
              {staleLeads.length > 0
                ? `${staleLeads[0].customerName} (${getLeadInactivityHours(staleLeads[0], state.referenceNowIso)}h)`
                : "Todos atendidos al día"}
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate("inventory")}
          className="flex min-h-[64px] items-start gap-3 rounded-2xl border border-rose-200 bg-rose-50/70 p-3.5 text-left hover:bg-rose-100/60 transition-colors"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-700" />
          <div>
            <div className="text-xs font-bold text-rose-950 tabular-nums">
              {agingRed.length} con +60 días · {agingYellow.length} con +45 días
            </div>
            <div className="mt-0.5 text-[11px] text-rose-800">
              Carros en patio que conviene mover pronto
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
                  : "finance"
              )
            }
            className="flex min-h-[64px] items-start gap-3 rounded-2xl border border-slate-200/80 bg-white p-3.5 text-left hover:bg-slate-50 transition-colors"
          >
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
            <div>
              <div className="text-xs font-bold text-slate-900 tabular-nums">
                {overdueInstallments.length} cuota vencida ·{" "}
                {pendingPayments.length} pago por confirmar
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500">
                Revisar cuotas atrasadas y pagos pendientes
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
              {pendingDiscounts.length} descuentos esperando aprobación
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500">
              Máximo permitido al vendedor: {state.policy.maxDiscountPct}%
            </div>
          </div>
        </button>
      </section>

      {/* Máximo 4 tarjetas de resumen */}
      {financialStats ? (
        <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <article className="rounded-2xl border border-slate-200/80 bg-white p-4">
            <div className="text-xs font-medium text-slate-500">
              Dinero confirmado en caja
            </div>
            <div className="mt-1 font-display text-2xl font-bold tabular-nums text-emerald-700">
              {formatUsd(financialStats.verifiedCashUsd)}
            </div>
            <div className="mt-1 font-mono text-[11px] tabular-nums text-slate-500">
              {formatLocal(
                usdToLocal(
                  financialStats.verifiedCashUsd,
                  state.policy.exchangeRateLocalPerUsd
                ),
                state.policy.localCurrencyLabel
              )}
            </div>
          </article>

          <article className="rounded-2xl border border-slate-900 bg-slate-900 p-4 text-white">
            <div className="text-xs font-medium text-slate-300">
              Ganancia neta real ({financialStats.opsCount} ventas)
            </div>
            <div className="mt-1 font-display text-2xl font-bold tabular-nums text-white">
              {formatUsd(financialStats.realizedProfitUsd)}
            </div>
            <div className="mt-1 text-[11px] text-slate-300">
              Descontando costo del carro, gastos y comisión
            </div>
          </article>

          <article className="rounded-2xl border border-slate-200/80 bg-white p-4">
            <div className="text-xs font-medium text-slate-500">
              Dinero invertido en patio
            </div>
            <div className="mt-1 font-display text-2xl font-bold tabular-nums text-slate-900">
              {formatUsd(financialStats.immobilizedCapitalUsd)}
            </div>
            <div className="mt-1 text-[11px] text-slate-500">
              {
                projectedVehicles.filter(
                  (p) => p.vehicle.status === "Disponible"
                ).length
              }{" "}
              disponibles ·{" "}
              {
                projectedVehicles.filter(
                  (p) => p.vehicle.status === "Reservado"
                ).length
              }{" "}
              apartados
            </div>
          </article>

          <article className="rounded-2xl border border-slate-200/80 bg-white p-4">
            <div className="text-xs font-medium text-slate-500">
              Clientes activos
            </div>
            <div className="mt-1 font-display text-2xl font-bold tabular-nums text-slate-900">
              {
                state.leads.filter(
                  (l) => l.stage !== "Perdido" && l.stage !== "Cerrado Ganado"
                ).length
              }{" "}
              en seguimiento
            </div>
            <div className="mt-1 text-[11px] text-slate-500">
              {state.operations.filter((o) => !o.deliveredAt).length} entregas en
              proceso
            </div>
          </article>
        </section>
      ) : (
        /* Tarjetas sin costos internos para Vendedor / Patio y Taller / Trámites */
        <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <article className="rounded-2xl border border-slate-200/80 bg-white p-4">
            <div className="text-xs font-medium text-slate-500">
              {currentUser.role === "sales"
                ? "Mis clientes en seguimiento"
                : currentUser.role === "pdi"
                  ? "Vehículos en taller o en camino"
                  : "Entregas por completar"}
            </div>
            <div className="mt-1 font-display text-2xl font-bold tabular-nums text-slate-900">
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
                  : state.operations.filter((o) => !o.deliveredAt).length}
            </div>
          </article>

          <article className="rounded-2xl border border-slate-200/80 bg-white p-4">
            <div className="text-xs font-medium text-slate-500">
              {currentUser.role === "sales"
                ? "Vehículos listos para vender"
                : "Revisiones de taller pendientes"}
            </div>
            <div className="mt-1 font-display text-2xl font-bold tabular-nums text-slate-900">
              {currentUser.role === "sales"
                ? state.vehicles.filter((v) => v.status === "Disponible").length
                : state.pdiChecklists.filter((p) => !p.approved).length}
            </div>
          </article>

          <article className="rounded-2xl border border-slate-900 bg-slate-900 p-4 text-white">
            <div className="text-xs font-medium text-slate-300">
              {currentUser.role === "sales"
                ? "Mis comisiones acumuladas"
                : "Vehículos entregados"}
            </div>
            <div className="mt-1 font-display text-2xl font-bold tabular-nums text-white">
              {currentUser.role === "sales"
                ? formatUsd(
                    state.commissions
                      .filter((c) => c.advisorId === currentUser.advisorId)
                      .reduce(
                        (acc, c) => acc.plus(toDecimal(c.amountUsd)),
                        new Decimal(0)
                      )
                      .toFixed(2)
                  )
                : state.vehicles.filter((v) => v.status === "Entregado").length}
            </div>
          </article>
        </section>
      )}

      {/* Gráfica única enfocada + Panel de decisiones */}
      <div className="grid gap-5 lg:grid-cols-12">
        <section className="lg:col-span-7 rounded-2xl border border-slate-200/80 bg-white p-5">
          <div>
            <h2 className="font-display text-sm font-bold text-slate-900">
              {currentUser.role === "owner"
                ? "Ganancia real por cada carro vendido"
                : currentUser.role === "finance"
                  ? "Estado de las cuotas por cobrar"
                  : "Avance de clientes por etapa"}
            </h2>
            <p className="text-xs text-slate-500">
              {currentUser.role === "owner"
                ? "Calculado automáticamente al restar compra, taller, trámites y comisiones."
                : currentUser.role === "finance"
                  ? "Resumen rápido de cuotas al día, por vencer y vencidas."
                  : "Cuántos clientes hay en cada paso de la venta."}
            </p>
          </div>

          <div className="mt-4 h-64 w-full">
            {isClient ? (
              <ResponsiveContainer width="100%" height="100%">
                {currentUser.role === "owner" ? (
                  <BarChart data={profitChartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip
                      formatter={(value) => formatUsd(Number(value ?? 0))}
                    />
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
                    <XAxis dataKey="status" tick={{ fontSize: 11 }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                    <Tooltip />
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
                    <XAxis dataKey="stage" tick={{ fontSize: 10 }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                    <Tooltip />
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

        <section className="lg:col-span-5 rounded-2xl border border-slate-200/80 bg-white p-5 space-y-4">
          {canApproveDiscounts(currentUser.role) ? (
            <>
              <div className="flex items-center justify-between">
                <h2 className="font-display text-sm font-bold text-slate-900">
                  Descuentos por aprobar ({pendingDiscounts.length})
                </h2>
                <button
                  type="button"
                  onClick={() => onNavigate("finance")}
                  className="text-xs font-semibold text-blue-900 hover:underline inline-flex items-center gap-1"
                >
                  <span>Reglas y topes</span>
                  <ArrowRight className="h-3 w-3" />
                </button>
              </div>
              {pendingDiscounts.length === 0 ? (
                <p className="rounded-xl border border-dashed border-slate-200 p-4 text-xs text-slate-500">
                  No tienes descuentos pendientes por revisar.
                </p>
              ) : (
                <div className="space-y-3">
                  {pendingDiscounts.map((req) => {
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
                          <span className="rounded-full bg-amber-100 px-2 py-0.5 font-mono text-[10px] font-bold text-amber-900">
                            -{req.requestedPct}%
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-600">
                          Vendedor: <strong>{req.advisorName}</strong> ·
                          Precio con descuento:{" "}
                          <span className="font-mono font-bold tabular-nums text-slate-900">
                            {formatUsd(req.requestedPriceUsd)}
                          </span>
                        </div>
                        <p className="text-[11px] italic text-slate-500">
                          &ldquo;{req.reason}&rdquo;
                        </p>
                        <div className="flex items-center gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() =>
                              handleReviewDiscount(req.id, "Aprobada")
                            }
                            className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1 rounded-xl bg-emerald-600 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                          >
                            <Check className="h-3.5 w-3.5" />
                            <span>Aprobar</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              handleReviewDiscount(req.id, "Rechazada")
                            }
                            className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1 rounded-xl border border-rose-200 bg-rose-50 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                          >
                            <X className="h-3.5 w-3.5" />
                            <span>Rechazar</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {currentUser.role === "manager" && (
                <div className="border-t border-slate-100 pt-3">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">
                    Actividad por vendedor
                  </h3>
                  <div className="mt-2 space-y-1.5">
                    {advisorPerformance.map((adv) => (
                      <div
                        key={adv.id}
                        className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 text-xs"
                      >
                        <span className="font-semibold text-slate-900">
                          {adv.name}
                        </span>
                        <span className="font-mono text-[11px] tabular-nums text-slate-600">
                          {adv.leadsCount} clientes · {adv.reservedCount}{" "}
                          apartados · {adv.salesCount} ventas
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          ) : (
            <>
              <h2 className="font-display text-sm font-bold text-slate-900">
                Tus pendientes de hoy
              </h2>
              <div className="space-y-3 text-xs">
                {currentUser.role === "sales" && (
                  <>
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                      <div className="font-bold text-slate-900">
                        Clientes sin contacto hace más de 24 horas:{" "}
                        {staleLeads.length}
                      </div>
                      <button
                        type="button"
                        onClick={() => onNavigate("crm")}
                        className="mt-2 inline-flex min-h-[36px] items-center gap-1 font-semibold text-blue-900 underline"
                      >
                        <span>Ir a mis clientes</span>
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                      <div className="font-bold text-slate-900">
                        Tus solicitudes de descuento
                      </div>
                      <div className="mt-1.5 space-y-1">
                        {state.discountRequests
                          .filter((d) => d.advisorId === currentUser.advisorId)
                          .map((d) => {
                            const veh = state.vehicles.find(
                              (v) => v.id === d.vehicleId
                            );
                            return (
                              <div
                                key={d.id}
                                className="flex justify-between text-[11px]"
                              >
                                <span>
                                  {veh
                                    ? `${veh.brand} ${veh.model}`
                                    : d.vehicleId}{" "}
                                  (-{d.requestedPct}%)
                                </span>
                                <span className="font-bold">{d.status}</span>
                              </div>
                            );
                          })}
                      </div>
                    </div>
                  </>
                )}

                {(currentUser.role === "legal" ||
                  currentUser.role === "pdi" ||
                  currentUser.role === "finance") &&
                  state.operations
                    .filter((op) => !op.deliveredAt)
                    .map((op) => {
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
                        <div
                          key={op.id}
                          className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2"
                        >
                          <div className="flex items-center justify-between font-bold text-slate-900">
                            <span>{op.customerName}</span>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                gate.canDeliver
                                  ? "bg-emerald-100 text-emerald-800"
                                  : "bg-amber-100 text-amber-800"
                              }`}
                            >
                              {gate.canDeliver
                                ? "Listo para entregar"
                                : "Faltan pasos"}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-600">
                            Pago: {gate.financeOk ? "Confirmado" : "Pendiente"} ·
                            Taller: {gate.pdiCompletedCount} de 5 · Trámites:{" "}
                            {gate.legalCompletedCount} de 5
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              onNavigate(
                                currentUser.role === "finance" && !gate.financeOk
                                  ? "finance"
                                  : "delivery"
                              )
                            }
                            className="inline-flex min-h-[36px] items-center gap-1 text-xs font-semibold text-blue-900 underline"
                          >
                            <span>Abrir revisión de entrega</span>
                            <ArrowRight className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      );
                    })}
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
