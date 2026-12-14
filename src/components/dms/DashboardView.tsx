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
        projectVehicleForRole(v, state.expenses, currentUser.role, state.referenceNowIso)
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
    () => state.payments.filter((p) => p.status === "Pendiente de Verificación"),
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
      .filter((p) => p.vehicle.status !== "Entregado" && p.vehicle.status !== "Vendido (En Trámite)")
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
        utilidad: Number(op.netProfitSnapshotUsd),
      };
    });
  }, [state.operations, state.vehicles]);

  const funnelChartData = useMemo(() => {
    return LEAD_STAGES.map((stage) => ({
      stage: stage.replace("Visita / Test Drive", "Test Drive"),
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
      const advSales = state.operations.filter((op) => op.advisorId === adv.id).length;
      const advComm = state.commissions
        .filter((c) => c.advisorId === adv.id)
        .reduce((acc, c) => acc.plus(toDecimal(c.amountUsd)), new Decimal(0));
      return {
        ...adv,
        leadsCount: advLeads.length,
        reservedCount: advReserved,
        salesCount: advSales,
        commUsd: advComm.toFixed(2),
      };
    });
  }, [state.leads, state.vehicles, state.operations, state.commissions]);

  const handleReviewDiscount = (reqId: string, decision: "Aprobada" | "Rechazada") => {
    try {
      reviewDiscountRequestService(currentUser, reqId, decision);
      onNotify(`Solicitud ${reqId} marcada como ${decision}.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Error al revisar solicitud", true);
    }
  };

  return (
    <div className="space-y-5">
      {/* Alertas Accionables Superiores */}
      <section aria-label="Alertas Críticas Accionables" className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
        <button
          type="button"
          onClick={() => onNavigate("crm")}
          className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50/90 p-3.5 text-left hover:bg-amber-100/70 transition-colors"
        >
          <Clock className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
          <div>
            <div className="text-xs font-bold text-amber-950 tabular-nums">
              {staleLeads.length} leads &gt; 24h sin seguimiento
            </div>
            <div className="mt-0.5 text-[11px] text-amber-800">
              {staleLeads.length > 0
                ? `${staleLeads[0].customerName} (${getLeadInactivityHours(staleLeads[0], state.referenceNowIso)}h)`
                : "Equipo al día"}
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate("inventory")}
          className="flex items-start gap-3 rounded-2xl border border-red-200 bg-red-50/90 p-3.5 text-left hover:bg-red-100/70 transition-colors"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" />
          <div>
            <div className="text-xs font-bold text-red-950 tabular-nums">
              Antigüedad: {agingRed.length} (&gt;60d) · {agingYellow.length} (&gt;45d)
            </div>
            <div className="mt-0.5 text-[11px] text-red-800">
              Unidades que requieren rotación comercial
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
            className="flex items-start gap-3 rounded-2xl border border-red-200 bg-white p-3.5 text-left hover:bg-red-50/60 transition-colors"
          >
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
            <div>
              <div className="text-xs font-bold text-zinc-900 tabular-nums">
                {overdueInstallments.length} cuota en mora · {pendingPayments.length} pago x verificar
              </div>
              <div className="mt-0.5 text-[11px] text-zinc-500">
                Revisar cobranzas y verificación bancaria
              </div>
            </div>
          </button>
        )}

        <button
          type="button"
          onClick={() =>
            onNavigate(canApproveDiscounts(currentUser.role) ? "dashboard" : "quoter")
          }
          className="flex items-start gap-3 rounded-2xl border border-zinc-200 bg-white p-3.5 text-left hover:bg-zinc-50 transition-colors"
        >
          <TrendingUp className="mt-0.5 h-4 w-4 shrink-0 text-[#ff8400]" />
          <div>
            <div className="text-xs font-bold text-zinc-900 tabular-nums">
              {pendingDiscounts.length} descuentos esperando aprobación
            </div>
            <div className="mt-0.5 text-[11px] text-zinc-500">
              Tope vendedor actual: {state.policy.maxDiscountPct}%
            </div>
          </div>
        </button>
      </section>

      {/* KPIs Adaptativos por Rol */}
      {financialStats ? (
        <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <article className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-xs">
            <div className="text-xs font-medium text-zinc-500">Liquidez Verificada</div>
            <div className="mt-1 font-display text-2xl font-bold tabular-nums text-emerald-700">
              {formatUsd(financialStats.verifiedCashUsd)}
            </div>
            <div className="mt-1 font-mono text-[11px] tabular-nums text-zinc-500">
              {formatLocal(
                usdToLocal(financialStats.verifiedCashUsd, state.policy.exchangeRateLocalPerUsd),
                state.policy.localCurrencyLabel
              )}
            </div>
          </article>

          <article className="rounded-2xl border border-zinc-200 bg-[#18181b] p-4 text-white shadow-xs">
            <div className="text-xs font-medium text-zinc-400">
              Utilidad Neta Real ({financialStats.opsCount} ventas)
            </div>
            <div className="mt-1 font-display text-2xl font-bold tabular-nums text-[#ff8400]">
              {formatUsd(financialStats.realizedProfitUsd)}
            </div>
            <div className="mt-1 text-[11px] text-zinc-300">
              Precio cierre − Costo real − Comisiones
            </div>
          </article>

          <article className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-xs">
            <div className="text-xs font-medium text-zinc-500">
              Capital Inmovilizado en Patio
            </div>
            <div className="mt-1 font-display text-2xl font-bold tabular-nums text-zinc-900">
              {formatUsd(financialStats.immobilizedCapitalUsd)}
            </div>
            <div className="mt-1 text-[11px] text-zinc-500">
              {projectedVehicles.filter((p) => p.vehicle.status === "Disponible").length} disponibles ·{" "}
              {projectedVehicles.filter((p) => p.vehicle.status === "Reservado").length} reservado
            </div>
          </article>

          <article className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-xs">
            <div className="text-xs font-medium text-zinc-500">Embudo Activo</div>
            <div className="mt-1 font-display text-2xl font-bold tabular-nums text-zinc-900">
              {state.leads.filter((l) => l.stage !== "Perdido" && l.stage !== "Cerrado Ganado").length}{" "}
              leads vivos
            </div>
            <div className="mt-1 text-[11px] text-zinc-500">
              {state.operations.filter((o) => !o.deliveredAt).length} entregas en trámite
            </div>
          </article>
        </section>
      ) : (
        /* KPIs Blindados (sin costos ni utilidades) para Ventas / PDI / Gestoría */
        <section className="grid gap-3 sm:grid-cols-3">
          <article className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-xs">
            <div className="text-xs font-medium text-zinc-500">
              {currentUser.role === "sales"
                ? "Mis Leads Activos"
                : currentUser.role === "pdi"
                  ? "Unidades en PDI / Tránsito"
                  : "Entregas en Trámite"}
            </div>
            <div className="mt-1 font-display text-2xl font-bold tabular-nums text-zinc-900">
              {currentUser.role === "sales"
                ? scopedLeads.filter((l) => l.stage !== "Perdido" && l.stage !== "Cerrado Ganado").length
                : currentUser.role === "pdi"
                  ? state.vehicles.filter(
                      (v) => v.status === "En Alistamiento (PDI)" || v.status === "En Tránsito"
                    ).length
                  : state.operations.filter((o) => !o.deliveredAt).length}
            </div>
          </article>

          <article className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-xs">
            <div className="text-xs font-medium text-zinc-500">
              {currentUser.role === "sales"
                ? "Unidades Disponibles para Venta"
                : "PDI Pendientes de Aprobación"}
            </div>
            <div className="mt-1 font-display text-2xl font-bold tabular-nums text-zinc-900">
              {currentUser.role === "sales"
                ? state.vehicles.filter((v) => v.status === "Disponible").length
                : state.pdiChecklists.filter((p) => !p.approved).length}
            </div>
          </article>

          <article className="rounded-2xl border border-zinc-200 bg-[#18181b] p-4 text-white shadow-xs">
            <div className="text-xs font-medium text-zinc-400">
              {currentUser.role === "sales"
                ? "Mis Comisiones Proyectadas + Aprobadas"
                : "Unidades Entregadas"}
            </div>
            <div className="mt-1 font-display text-2xl font-bold tabular-nums text-[#ff8400]">
              {currentUser.role === "sales"
                ? formatUsd(
                    state.commissions
                      .filter((c) => c.advisorId === currentUser.advisorId)
                      .reduce((acc, c) => acc.plus(toDecimal(c.amountUsd)), new Decimal(0))
                      .toFixed(2)
                  )
                : state.vehicles.filter((v) => v.status === "Entregado").length}
            </div>
          </article>
        </section>
      )}

      {/* Gráficas + Paneles Específicos por Rol */}
      <div className="grid gap-5 lg:grid-cols-12">
        {/* Gráfica principal izquierda */}
        <section className="lg:col-span-7 rounded-2xl border border-zinc-200 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-display text-sm font-bold text-zinc-900">
                {currentUser.role === "owner"
                  ? "Utilidad Neta Real por Unidad Vendida (USD)"
                  : currentUser.role === "finance"
                    ? "Estado de Cartera de Cuotas"
                    : "Embudo Comercial por Etapa"}
              </h2>
              <p className="text-xs text-zinc-500">
                {currentUser.role === "owner"
                  ? "Cálculo automático descontando adquisición, PDI, gestoría y comisión."
                  : currentUser.role === "finance"
                    ? "Distribución de cuotas al día, por vencer y en mora."
                    : "Visualización en vivo del flujo de clientes."}
              </p>
            </div>
          </div>

          <div className="mt-4 h-64 w-full">
            {isClient ? (
              <ResponsiveContainer width="100%" height="100%">
                {currentUser.role === "owner" ? (
                  <BarChart data={profitChartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e4e4e7" />
                    <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip
                      formatter={(value) => formatUsd(Number(value ?? 0))}
                    />
                    <Bar dataKey="utilidad" radius={[6, 6, 0, 0]} fill="#18181b">
                      {profitChartData.map((_, i) => (
                        <Cell
                          key={i}
                          fill={i % 2 === 0 ? "#18181b" : "#ff8400"}
                        />
                      ))}
                    </Bar>
                  </BarChart>
                ) : currentUser.role === "finance" ? (
                  <BarChart data={collectionChartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e4e4e7" />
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
                                ? "#f59e0b"
                                : item.status === "Pagada"
                                  ? "#16a34a"
                                  : "#18181b"
                          }
                        />
                      ))}
                    </Bar>
                  </BarChart>
                ) : (
                  <BarChart data={funnelChartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e4e4e7" />
                    <XAxis dataKey="stage" tick={{ fontSize: 10 }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Bar dataKey="total" fill="#ff8400" radius={[6, 6, 0, 0]} />
                  </BarChart>
                )}
              </ResponsiveContainer>
            ) : (
              <div className="h-full w-full rounded-xl bg-zinc-50 flex items-center justify-center text-xs text-zinc-400">
                Cargando gráfico...
              </div>
            )}
          </div>
        </section>

        {/* Panel derecho adaptado */}
        <section className="lg:col-span-5 rounded-2xl border border-zinc-200 bg-white p-5 shadow-xs space-y-4">
          {canApproveDiscounts(currentUser.role) ? (
            <>
              <div className="flex items-center justify-between">
                <h2 className="font-display text-sm font-bold text-zinc-900">
                  Aprobaciones de Descuento ({pendingDiscounts.length})
                </h2>
                <button
                  type="button"
                  onClick={() => onNavigate("finance")}
                  className="text-xs font-semibold text-zinc-600 hover:text-zinc-900 inline-flex items-center gap-1"
                >
                  <span>Políticas</span>
                  <ArrowRight className="h-3 w-3" />
                </button>
              </div>
              {pendingDiscounts.length === 0 ? (
                <p className="rounded-xl border border-dashed border-zinc-200 p-4 text-xs text-zinc-500">
                  No hay solicitudes de descuento pendientes en este momento.
                </p>
              ) : (
                <div className="space-y-3">
                  {pendingDiscounts.map((req) => {
                    const veh = state.vehicles.find((v) => v.id === req.vehicleId);
                    return (
                      <div
                        key={req.id}
                        className="rounded-xl border border-zinc-200 bg-[#fafafa] p-3 text-xs space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-zinc-900">
                            {veh ? `${veh.stockCode} · ${veh.brand} ${veh.model}` : req.vehicleId}
                          </span>
                          <span className="rounded-full bg-amber-100 px-2 py-0.5 font-mono text-[10px] font-bold text-amber-900">
                            -{req.requestedPct}%
                          </span>
                        </div>
                        <div className="text-[11px] text-zinc-600">
                          Asesor: <strong>{req.advisorName}</strong> · Precio solicitado:{" "}
                          <span className="font-mono font-bold tabular-nums">
                            {formatUsd(req.requestedPriceUsd)}
                          </span>
                        </div>
                        <p className="text-[11px] italic text-zinc-500">&ldquo;{req.reason}&rdquo;</p>
                        <div className="flex items-center gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => handleReviewDiscount(req.id, "Aprobada")}
                            className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg bg-emerald-600 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-700"
                          >
                            <Check className="h-3.5 w-3.5" />
                            <span>Aprobar</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleReviewDiscount(req.id, "Rechazada")}
                            className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-red-200 bg-red-50 py-1.5 text-[11px] font-bold text-red-700 hover:bg-red-100"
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
                <div className="border-t border-zinc-100 pt-3">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-zinc-500">
                    Desempeño por Asesor
                  </h3>
                  <div className="mt-2 space-y-1.5">
                    {advisorPerformance.map((adv) => (
                      <div
                        key={adv.id}
                        className="flex items-center justify-between rounded-lg bg-[#f4f3ef] px-3 py-2 text-xs"
                      >
                        <span className="font-semibold text-zinc-900">{adv.name}</span>
                        <span className="font-mono text-[11px] tabular-nums text-zinc-600">
                          {adv.leadsCount} leads · {adv.reservedCount} res. · {adv.salesCount} vtas
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          ) : (
            <>
              <h2 className="font-display text-sm font-bold text-zinc-900">
                Acciones Pendientes de Tu Área
              </h2>
              <div className="space-y-2.5 text-xs">
                {currentUser.role === "sales" && (
                  <>
                    <div className="rounded-xl border border-zinc-200 bg-[#fafafa] p-3">
                      <div className="font-bold text-zinc-900">
                        Tus leads sin contacto (&gt;24h): {staleLeads.length}
                      </div>
                      <button
                        type="button"
                        onClick={() => onNavigate("crm")}
                        className="mt-2 inline-flex items-center gap-1 font-semibold text-[#d97000]"
                      >
                        <span>Ir a mi embudo CRM</span>
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <div className="rounded-xl border border-zinc-200 bg-[#fafafa] p-3">
                      <div className="font-bold text-zinc-900">
                        Tus solicitudes de descuento
                      </div>
                      <div className="mt-1 space-y-1">
                        {state.discountRequests
                          .filter((d) => d.advisorId === currentUser.advisorId)
                          .map((d) => (
                            <div key={d.id} className="flex justify-between text-[11px]">
                              <span>{d.vehicleId} (-{d.requestedPct}%)</span>
                              <span className="font-bold">{d.status}</span>
                            </div>
                          ))}
                      </div>
                    </div>
                  </>
                )}

                {(currentUser.role === "legal" || currentUser.role === "pdi" || currentUser.role === "finance") &&
                  state.operations
                    .filter((op) => !op.deliveredAt)
                    .map((op) => {
                      const pdi = state.pdiChecklists.find((p) => p.vehicleId === op.vehicleId);
                      const legal = state.legalDossiers.find((l) => l.operationId === op.id);
                      const gate = evaluateDeliveryGate(op, state.payments, pdi, legal);
                      return (
                        <div
                          key={op.id}
                          className="rounded-xl border border-zinc-200 bg-[#fafafa] p-3 space-y-1.5"
                        >
                          <div className="flex items-center justify-between font-bold text-zinc-900">
                            <span>{op.id} · {op.customerName}</span>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] ${
                                gate.canDeliver
                                  ? "bg-emerald-100 text-emerald-800"
                                  : "bg-amber-100 text-amber-800"
                              }`}
                            >
                              {gate.canDeliver ? "Listo 3/3" : "Bloqueado"}
                            </span>
                          </div>
                          <div className="text-[11px] text-zinc-600">
                            Finanzas: {gate.financeOk ? "OK" : "Pendiente"} · PDI:{" "}
                            {gate.pdiCompletedCount}/5 · Legal: {gate.legalCompletedCount}/5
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
                            className="inline-flex items-center gap-1 text-[11px] font-bold text-zinc-900 underline"
                          >
                            <span>Gestionar compuerta</span>
                            <ArrowRight className="h-3 w-3" />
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
