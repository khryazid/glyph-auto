"use client";

import { useMemo, useState } from "react";
import {
  AlertTriangle,
  BadgeCheck,
  Banknote,
  CalendarClock,
  Check,
  MessageCircle,
  Percent,
  Plus,
  ShieldCheck,
  X,
} from "lucide-react";
import { NativeDialog } from "@/components/NativeDialog";
import {
  convertLocalToUsd,
  formatLocal,
  formatUsd,
  toDecimal,
  usdToLocal,
} from "@/lib/dms/money";
import {
  canManagePricingPolicy,
  canRecordPayments,
  canVerifyPayments,
} from "@/lib/dms/rbac";
import {
  recordPaymentService,
  updatePricingPolicyService,
  verifyPaymentService,
} from "@/lib/dms/service";
import type {
  DmsState,
  InstallmentStatus,
  PaymentRecord,
  PricingPolicy,
  UserProfile,
} from "@/lib/dms/types";

interface FinanceViewProps {
  state: DmsState;
  currentUser: UserProfile;
  onNotify: (msg: string, isErr?: boolean) => void;
}

type FinanceTab = "installments" | "payments" | "commissions" | "policy";

const INSTALLMENT_BADGE: Record<InstallmentStatus, string> = {
  Pagada: "bg-emerald-100 text-emerald-800 border-emerald-300",
  "Al día": "bg-sky-100 text-sky-800 border-sky-300",
  "Por vencer": "bg-amber-100 text-amber-800 border-amber-300",
  Vencida: "bg-rose-100 text-rose-800 border-rose-300",
};

const PAYMENT_STATUS_BADGE: Record<PaymentRecord["status"], string> = {
  "Pendiente de Verificación": "bg-amber-100 text-amber-800 border-amber-300",
  Verificado: "bg-emerald-100 text-emerald-800 border-emerald-300",
  Rechazado: "bg-rose-100 text-rose-800 border-rose-300",
};

export function FinanceView({ state, currentUser, onNotify }: FinanceViewProps) {
  const [activeTab, setActiveTab] = useState<FinanceTab>("installments");
  const [installmentFilter, setInstallmentFilter] = useState<
    "all" | InstallmentStatus
  >("all");

  // Modal de registro de pago
  const [payOpen, setPayOpen] = useState(false);
  const [payOperationId, setPayOperationId] = useState<string>(
    state.operations[0]?.id ?? ""
  );
  const [payInstallmentId, setPayInstallmentId] = useState<string | null>(null);
  const [payConcept, setPayConcept] = useState("Abono / Cuota de Financiamiento");
  const [payCurrency, setPayCurrency] = useState<"USD" | "LOCAL">("USD");
  const [payAmount, setPayAmount] = useState("500");
  const [payMethod, setPayMethod] = useState("Transferencia Bancaria");
  const [payReference, setPayReference] = useState("");
  const [payAutoVerify, setPayAutoVerify] = useState(true);

  // Formulario de políticas comerciales
  const [policyForm, setPolicyForm] = useState<PricingPolicy>(() => ({
    ...state.policy,
  }));

  const syncPolicyFromState = () => {
    setPolicyForm({ ...state.policy });
  };

  const canVerify = canVerifyPayments(currentUser.role);
  const canRecord = canRecordPayments(currentUser.role);
  const canEditPolicy = canManagePricingPolicy(currentUser.role);

  const opById = useMemo(
    () => new Map(state.operations.map((o) => [o.id, o])),
    [state.operations]
  );
  const vehicleById = useMemo(
    () => new Map(state.vehicles.map((v) => [v.id, v])),
    [state.vehicles]
  );

  const pendingPayments = useMemo(
    () =>
      state.payments.filter((p) => p.status === "Pendiente de Verificación"),
    [state.payments]
  );

  const metrics = useMemo(() => {
    let verifiedTotalUsd = toDecimal(0);
    let pendingTotalUsd = toDecimal(0);
    for (const p of state.payments) {
      if (p.status === "Verificado") {
        verifiedTotalUsd = verifiedTotalUsd.plus(toDecimal(p.amountUsd));
      } else if (p.status === "Pendiente de Verificación") {
        pendingTotalUsd = pendingTotalUsd.plus(toDecimal(p.amountUsd));
      }
    }

    const overdueInstallments = state.installments.filter(
      (i) => i.status === "Vencida"
    );
    const overdueUsd = overdueInstallments.reduce(
      (acc, i) => acc.plus(toDecimal(i.amountUsd).minus(toDecimal(i.paidUsd))),
      toDecimal(0)
    );

    const pendingCommUsd = state.commissions
      .filter((c) => c.status === "Proyectada")
      .reduce((acc, c) => acc.plus(toDecimal(c.amountUsd)), toDecimal(0));
    const approvedCommUsd = state.commissions
      .filter((c) => c.status === "Aprobada para pago")
      .reduce((acc, c) => acc.plus(toDecimal(c.amountUsd)), toDecimal(0));

    return {
      verifiedTotalUsd: verifiedTotalUsd.toFixed(2),
      pendingTotalUsd: pendingTotalUsd.toFixed(2),
      pendingCount: pendingPayments.length,
      overdueCount: overdueInstallments.length,
      overdueUsd: overdueUsd.toFixed(2),
      pendingCommUsd: pendingCommUsd.toFixed(2),
      approvedCommUsd: approvedCommUsd.toFixed(2),
    };
  }, [pendingPayments.length, state.commissions, state.installments, state.payments]);

  const filteredInstallments = useMemo(() => {
    const sorted = [...state.installments].sort((a, b) => {
      const rank: Record<InstallmentStatus, number> = {
        Vencida: 0,
        "Por vencer": 1,
        "Al día": 2,
        Pagada: 3,
      };
      if (rank[a.status] !== rank[b.status]) {
        return rank[a.status] - rank[b.status];
      }
      return a.dueDate.localeCompare(b.dueDate);
    });
    if (installmentFilter === "all") return sorted;
    return sorted.filter((i) => i.status === installmentFilter);
  }, [installmentFilter, state.installments]);

  const previewConverted = useMemo(
    () =>
      convertLocalToUsd(
        payAmount,
        payCurrency,
        state.policy.exchangeRateLocalPerUsd
      ),
    [payAmount, payCurrency, state.policy.exchangeRateLocalPerUsd]
  );

  const openPaymentModal = (opts?: {
    operationId?: string;
    installmentId?: string | null;
    concept?: string;
    amountUsd?: string;
  }) => {
    setPayOperationId(opts?.operationId ?? state.operations[0]?.id ?? "");
    setPayInstallmentId(opts?.installmentId ?? null);
    setPayConcept(opts?.concept ?? "Abono a Operación");
    setPayCurrency("USD");
    setPayAmount(opts?.amountUsd ?? "500");
    setPayMethod("Transferencia Bancaria");
    setPayReference(`REF-${Date.now().toString().slice(-4)}`);
    setPayAutoVerify(true);
    setPayOpen(true);
  };

  const handleVerifyPayment = (paymentId: string, approved: boolean) => {
    try {
      verifyPaymentService(currentUser, paymentId, approved);
      onNotify(
        approved
          ? "Pago verificado correctamente y reflejado en cartera."
          : "Pago marcado como rechazado."
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "No autorizado.", true);
    }
  };

  const handleSubmitPayment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!payOperationId) {
      onNotify("Selecciona una operación de venta.", true);
      return;
    }
    try {
      recordPaymentService(currentUser, {
        operationId: payOperationId,
        installmentId: payInstallmentId,
        concept: payConcept,
        currency: payCurrency,
        amountOriginal: payAmount,
        method: payMethod,
        reference: payReference,
        autoVerify: payAutoVerify,
      });
      setPayOpen(false);
      onNotify(
        `Pago registrado (${previewConverted.amountUsd} USD · tasa congelada ${previewConverted.rateApplied}).`
      );
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "Error al registrar el pago.",
        true
      );
    }
  };

  const handleSavePolicy = (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (canEditPolicy) {
        updatePricingPolicyService(currentUser, policyForm);
        onNotify("Políticas comerciales y tasa de cambio actualizadas.");
      } else {
        updatePricingPolicyService(currentUser, {
          exchangeRateLocalPerUsd: policyForm.exchangeRateLocalPerUsd,
        });
        onNotify("Tasa de cambio del día actualizada.");
      }
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "No se pudieron guardar las políticas.",
        true
      );
    }
  };

  const handleSaveExchangeOnly = () => {
    try {
      updatePricingPolicyService(currentUser, {
        exchangeRateLocalPerUsd: policyForm.exchangeRateLocalPerUsd,
      });
      onNotify("Tasa de cambio actualizada y auditada.");
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "Error al actualizar tasa.",
        true
      );
    }
  };

  const buildWhatsappReminderUrl = (
    phone: string,
    customerName: string,
    concept: string,
    amountUsd: string,
    dueDate: string
  ) => {
    const cleanPhone = phone.replace(/[^0-9]/g, "");
    const localEq = formatLocal(
      usdToLocal(amountUsd, state.policy.exchangeRateLocalPerUsd),
      state.policy.localCurrencyLabel
    );
    const text = `Hola ${customerName}, le saludamos de ${state.dealershipName}. Le recordamos su ${concept} por ${formatUsd(amountUsd)} (${localEq} ref. a tasa ${state.policy.exchangeRateLocalPerUsd}), con vencimiento ${dueDate}. Quedamos atentos para confirmar su comprobante.`;
    return `https://wa.me/${cleanPhone}?text=${encodeURIComponent(text)}`;
  };

  return (
    <div className="space-y-6">
      {/* Cabecera */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-display text-xl font-bold tracking-tight text-zinc-900">
            Finanzas, Caja Multimoneda y Cobranzas
          </h2>
          <p className="text-sm text-zinc-500">
            Control de pagos en USD y {state.policy.localCurrencyLabel} con tasa
            histórica congelada, calendario de cuotas y comisiones.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="rounded-xl border border-zinc-200 bg-white px-3 py-1.5 text-xs text-zinc-600 shadow-xs">
            Tasa vigente:{" "}
            <span className="font-mono font-semibold text-zinc-900 tabular-nums">
              {state.policy.exchangeRateLocalPerUsd}{" "}
              {state.policy.localCurrencyLabel}/USD
            </span>
          </div>
          {canRecord && (
            <button
              type="button"
              onClick={() => openPaymentModal()}
              className="inline-flex items-center gap-2 rounded-xl bg-zinc-900 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-zinc-800"
            >
              <Plus className="h-4 w-4" />
              Registrar Abono / Pago
            </button>
          )}
        </div>
      </div>

      {/* KPIs Financieros */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-zinc-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs font-medium text-zinc-500">
            <span>Ingresos Verificados</span>
            <BadgeCheck className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-zinc-900 tabular-nums">
            {formatUsd(metrics.verifiedTotalUsd)}
          </p>
          <p className="mt-1 text-xs text-zinc-500 tabular-nums">
            {formatLocal(
              usdToLocal(
                metrics.verifiedTotalUsd,
                state.policy.exchangeRateLocalPerUsd
              ),
              state.policy.localCurrencyLabel
            )}
          </p>
        </div>

        <div className="rounded-2xl border border-zinc-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs font-medium text-zinc-500">
            <span>Por Verificar en Caja</span>
            <Banknote className="h-4 w-4 text-amber-600" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-zinc-900 tabular-nums">
            {formatUsd(metrics.pendingTotalUsd)}
          </p>
          <p className="mt-1 text-xs text-amber-700">
            {metrics.pendingCount} comprobante(s) pendiente(s)
          </p>
        </div>

        <div className="rounded-2xl border border-zinc-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs font-medium text-zinc-500">
            <span>Cartera en Mora</span>
            <AlertTriangle
              className={`h-4 w-4 ${
                metrics.overdueCount > 0 ? "text-rose-600" : "text-zinc-400"
              }`}
            />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-zinc-900 tabular-nums">
            {formatUsd(metrics.overdueUsd)}
          </p>
          <p
            className={`mt-1 text-xs ${
              metrics.overdueCount > 0
                ? "font-semibold text-rose-600"
                : "text-zinc-500"
            }`}
          >
            {metrics.overdueCount} cuota(s) vencida(s)
          </p>
        </div>

        <div className="rounded-2xl border border-zinc-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs font-medium text-zinc-500">
            <span>Comisiones Aprobadas</span>
            <Percent className="h-4 w-4 text-sky-600" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-zinc-900 tabular-nums">
            {formatUsd(metrics.approvedCommUsd)}
          </p>
          <p className="mt-1 text-xs text-zinc-500 tabular-nums">
            Proyectadas por entregar: {formatUsd(metrics.pendingCommUsd)}
          </p>
        </div>
      </div>

      {/* Cola de Verificación Inmediata */}
      {pendingPayments.length > 0 && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 className="flex items-center gap-2 text-sm font-bold text-amber-950">
                <ShieldCheck className="h-4 w-4 text-amber-700" />
                Pagos Pendientes de Verificación ({pendingPayments.length})
              </h3>
              <p className="text-xs text-amber-800">
                La Compuerta de Entrega permanece bloqueada hasta que
                Administración confirme la recepción real del abono.
              </p>
            </div>
          </div>

          <div className="mt-3 grid gap-2.5 md:grid-cols-2">
            {pendingPayments.map((pay) => {
              const op = opById.get(pay.operationId);
              const veh = op ? vehicleById.get(op.vehicleId) : undefined;
              return (
                <div
                  key={pay.id}
                  className="flex flex-col justify-between gap-3 rounded-xl border border-amber-200 bg-white p-3 sm:flex-row sm:items-center"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-bold text-zinc-900">
                        {pay.id}
                      </span>
                      <span className="text-xs font-semibold text-zinc-700">
                        {op?.customerName ?? pay.operationId}
                      </span>
                      {veh && (
                        <span className="rounded bg-zinc-100 px-1.5 py-0.5 font-mono text-[10px] text-zinc-600">
                          {veh.stockCode}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-zinc-600">
                      {pay.concept} · Ref:{" "}
                      <span className="font-mono">{pay.reference}</span> (
                      {pay.method})
                    </p>
                    <p className="font-mono text-xs font-bold text-zinc-900 tabular-nums">
                      {formatUsd(pay.amountUsd)}{" "}
                      {pay.currency === "LOCAL" && (
                        <span className="font-normal text-zinc-500">
                          ({pay.amountOriginal} {state.policy.localCurrencyLabel} @
                          tasa congelada {pay.exchangeRateApplied})
                        </span>
                      )}
                    </p>
                  </div>

                  {canVerify ? (
                    <div className="flex shrink-0 items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleVerifyPayment(pay.id, true)}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-semibold text-white transition hover:bg-emerald-700"
                      >
                        <Check className="h-3.5 w-3.5" />
                        Verificar
                      </button>
                      <button
                        type="button"
                        onClick={() => handleVerifyPayment(pay.id, false)}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-700 transition hover:bg-rose-100"
                      >
                        <X className="h-3.5 w-3.5" />
                        Rechazar
                      </button>
                    </div>
                  ) : (
                    <span className="rounded-lg bg-zinc-100 px-2.5 py-1 text-[11px] font-medium text-zinc-500">
                      Requiere rol Finanzas / Dueño
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Pestañas */}
      <div
        role="tablist"
        aria-label="Submódulos de Finanzas"
        className="flex flex-wrap gap-4 border-b border-zinc-200"
      >
        {(
          [
            {
              id: "installments",
              label: `Cobranza & Cuotas (${state.installments.length})`,
            },
            {
              id: "payments",
              label: `Libro de Pagos (${state.payments.length})`,
            },
            {
              id: "commissions",
              label: `Comisiones (${state.commissions.length})`,
            },
            {
              id: "policy",
              label: "Políticas & Tasa de Cambio",
            },
          ] as const
        ).map((tab) => {
          const isSel = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isSel}
              onClick={() => {
                setActiveTab(tab.id);
                if (tab.id === "policy") syncPolicyFromState();
              }}
              className={`tab-indicator-btn pb-2.5 text-xs font-semibold transition ${
                isSel
                  ? "text-zinc-900"
                  : "text-zinc-500 hover:text-zinc-800"
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: CUOTAS */}
      {activeTab === "installments" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                ["all", "Vencida", "Por vencer", "Al día", "Pagada"] as const
              ).map((status) => (
                <button
                  key={status}
                  type="button"
                  onClick={() => setInstallmentFilter(status)}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                    installmentFilter === status
                      ? "border-zinc-900 bg-zinc-900 text-white"
                      : "border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50"
                  }`}
                >
                  {status === "all" ? "Todas" : status}
                </button>
              ))}
            </div>
            <span className="text-xs text-zinc-500">
              {filteredInstallments.length} cuota(s) mostrada(s)
            </span>
          </div>

          <div className="table-wrapper rounded-2xl border border-zinc-200 bg-white">
            <table>
              <caption className="sr-only">
                Calendario de cuotas de financiamiento y cobranza
              </caption>
              <thead>
                <tr>
                  <th>Operación / Cliente</th>
                  <th>Vehículo</th>
                  <th>Cuota</th>
                  <th>Vencimiento</th>
                  <th>Monto USD</th>
                  <th>Ref. {state.policy.localCurrencyLabel}</th>
                  <th>Estado</th>
                  <th>Acciones</th>
                </tr>
              </thead>
              <tbody>
                {filteredInstallments.map((ins) => {
                  const op = opById.get(ins.operationId);
                  const veh = op ? vehicleById.get(op.vehicleId) : undefined;
                  const localEq = usdToLocal(
                    ins.amountUsd,
                    state.policy.exchangeRateLocalPerUsd
                  );
                  return (
                    <tr key={ins.id}>
                      <td data-label="Operación / Cliente">
                        <div className="font-semibold text-zinc-900">
                          {op?.customerName ?? ins.operationId}
                        </div>
                        <div className="font-mono text-[11px] text-zinc-500">
                          {ins.operationId} · {op?.customerPhone}
                        </div>
                      </td>
                      <td data-label="Vehículo">
                        {veh ? (
                          <div>
                            <div className="text-xs font-medium text-zinc-800">
                              {veh.brand} {veh.model}
                            </div>
                            <div className="font-mono text-[11px] text-zinc-500">
                              {veh.stockCode}
                            </div>
                          </div>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td data-label="Cuota" className="font-mono text-xs">
                        Cuota #{ins.number}
                      </td>
                      <td data-label="Vencimiento" className="font-mono text-xs tabular-nums">
                        <span className="inline-flex items-center gap-1">
                          <CalendarClock className="h-3.5 w-3.5 text-zinc-400" />
                          {ins.dueDate}
                        </span>
                      </td>
                      <td
                        data-label="Monto USD"
                        className="font-mono text-xs font-semibold text-zinc-900 tabular-nums"
                      >
                        {formatUsd(ins.amountUsd)}
                      </td>
                      <td
                        data-label={`Ref. ${state.policy.localCurrencyLabel}`}
                        className="font-mono text-xs text-zinc-600 tabular-nums"
                      >
                        {formatLocal(localEq, state.policy.localCurrencyLabel)}
                      </td>
                      <td data-label="Estado">
                        <span
                          className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                            INSTALLMENT_BADGE[ins.status]
                          }`}
                        >
                          {ins.status}
                        </span>
                      </td>
                      <td data-label="Acciones">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {ins.status !== "Pagada" && canRecord && (
                            <button
                              type="button"
                              onClick={() =>
                                openPaymentModal({
                                  operationId: ins.operationId,
                                  installmentId: ins.id,
                                  concept: `Pago Cuota #${ins.number}`,
                                  amountUsd: ins.amountUsd,
                                })
                              }
                              className="rounded-lg bg-zinc-900 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-zinc-800"
                            >
                              Cobrar
                            </button>
                          )}
                          {ins.status !== "Pagada" && op?.customerPhone && (
                            <a
                              href={buildWhatsappReminderUrl(
                                op.customerPhone,
                                op.customerName,
                                `cuota #${ins.number}`,
                                ins.amountUsd,
                                ins.dueDate
                              )}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100"
                            >
                              <MessageCircle className="h-3 w-3" />
                              WhatsApp
                            </a>
                          )}
                          {ins.status === "Pagada" && (
                            <span className="text-[11px] text-emerald-700">
                              Saldada ({formatUsd(ins.paidUsd)})
                            </span>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {filteredInstallments.length === 0 && (
                  <tr>
                    <td
                      colSpan={8}
                      className="py-8 text-center text-xs text-zinc-500"
                    >
                      No hay cuotas registradas con este filtro.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: LIBRO DE PAGOS */}
      {activeTab === "payments" && (
        <div className="table-wrapper rounded-2xl border border-zinc-200 bg-white">
          <table>
            <caption className="sr-only">
              Registro histórico de pagos con moneda y tasa de cambio aplicada
            </caption>
            <thead>
              <tr>
                <th>ID / Fecha</th>
                <th>Operación / Cliente</th>
                <th>Concepto</th>
                <th>Monto Original</th>
                <th>Tasa Congelada</th>
                <th>Equivalente USD</th>
                <th>Estado</th>
                <th>Verificación</th>
              </tr>
            </thead>
            <tbody>
              {state.payments.map((p) => {
                const op = opById.get(p.operationId);
                return (
                  <tr key={p.id}>
                    <td data-label="ID / Fecha">
                      <div className="font-mono text-xs font-semibold text-zinc-900">
                        {p.id}
                      </div>
                      <div className="text-[11px] text-zinc-500">
                        {p.createdAt.slice(0, 10)}
                      </div>
                    </td>
                    <td data-label="Operación / Cliente">
                      <div className="text-xs font-semibold text-zinc-900">
                        {op?.customerName ?? p.operationId}
                      </div>
                      <div className="font-mono text-[11px] text-zinc-500">
                        {p.method} · {p.reference}
                      </div>
                    </td>
                    <td data-label="Concepto" className="text-xs text-zinc-700">
                      {p.concept}
                    </td>
                    <td
                      data-label="Monto Original"
                      className="font-mono text-xs text-zinc-700 tabular-nums"
                    >
                      {p.currency === "LOCAL"
                        ? formatLocal(
                            p.amountOriginal,
                            state.policy.localCurrencyLabel
                          )
                        : formatUsd(p.amountOriginal)}
                    </td>
                    <td
                      data-label="Tasa Congelada"
                      className="font-mono text-xs text-zinc-500 tabular-nums"
                    >
                      {p.currency === "LOCAL"
                        ? `${p.exchangeRateApplied} ${state.policy.localCurrencyLabel}/USD`
                        : "1.00 (USD directo)"}
                    </td>
                    <td
                      data-label="Equivalente USD"
                      className="font-mono text-xs font-bold text-zinc-900 tabular-nums"
                    >
                      {formatUsd(p.amountUsd)}
                    </td>
                    <td data-label="Estado">
                      <span
                        className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                          PAYMENT_STATUS_BADGE[p.status]
                        }`}
                      >
                        {p.status}
                      </span>
                    </td>
                    <td data-label="Verificación">
                      {p.status === "Pendiente de Verificación" && canVerify ? (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleVerifyPayment(p.id, true)}
                            className="rounded-lg bg-emerald-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
                          >
                            Aprobar
                          </button>
                          <button
                            type="button"
                            onClick={() => handleVerifyPayment(p.id, false)}
                            className="rounded-lg border border-rose-200 px-2 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50"
                          >
                            Rechazar
                          </button>
                        </div>
                      ) : (
                        <span className="text-[11px] text-zinc-500">
                          {p.verifiedByName
                            ? `Por ${p.verifiedByName}`
                            : `Reg: ${p.recordedByName}`}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* TAB 3: COMISIONES */}
      {activeTab === "commissions" && (
        <div className="space-y-3">
          <div className="rounded-xl border border-zinc-200 bg-white px-4 py-3 text-xs text-zinc-600">
            Regla activa:{" "}
            <strong className="text-zinc-900">
              {state.policy.commissionRuleType === "percent"
                ? `${state.policy.commissionRatePct}% sobre el precio final de venta`
                : `${formatUsd(state.policy.commissionFixedUsd)} fijo por unidad`}
            </strong>
            . Toda comisión nace en <strong>Proyectada</strong> y asciende a{" "}
            <strong>Aprobada para pago</strong> automáticamente al completar la
            Compuerta de Entrega.
          </div>

          <div className="table-wrapper rounded-2xl border border-zinc-200 bg-white">
            <table>
              <caption className="sr-only">
                Comisiones proyectadas y aprobadas por asesor de ventas
              </caption>
              <thead>
                <tr>
                  <th>Comisión / Operación</th>
                  <th>Asesor</th>
                  <th>Vehículo</th>
                  <th>Precio Venta</th>
                  <th>Comisión USD</th>
                  <th>Estado</th>
                  <th>Actualización</th>
                </tr>
              </thead>
              <tbody>
                {state.commissions.map((c) => {
                  const veh = vehicleById.get(c.vehicleId);
                  return (
                    <tr key={c.id}>
                      <td data-label="Comisión / Operación">
                        <div className="font-mono text-xs font-semibold text-zinc-900">
                          {c.id}
                        </div>
                        <div className="font-mono text-[11px] text-zinc-500">
                          {c.operationId}
                        </div>
                      </td>
                      <td
                        data-label="Asesor"
                        className="text-xs font-semibold text-zinc-900"
                      >
                        {c.advisorName}
                      </td>
                      <td data-label="Vehículo" className="text-xs text-zinc-700">
                        {veh ? `${veh.brand} ${veh.model} (${veh.stockCode})` : c.vehicleId}
                      </td>
                      <td
                        data-label="Precio Venta"
                        className="font-mono text-xs text-zinc-700 tabular-nums"
                      >
                        {formatUsd(c.salePriceUsd)}
                      </td>
                      <td
                        data-label="Comisión USD"
                        className="font-mono text-xs font-bold text-zinc-900 tabular-nums"
                      >
                        {formatUsd(c.amountUsd)}
                      </td>
                      <td data-label="Estado">
                        <span
                          className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                            c.status === "Aprobada para pago" ||
                            c.status === "Pagada"
                              ? "border-emerald-300 bg-emerald-100 text-emerald-800"
                              : "border-amber-300 bg-amber-100 text-amber-800"
                          }`}
                        >
                          {c.status}
                        </span>
                      </td>
                      <td
                        data-label="Actualización"
                        className="font-mono text-[11px] text-zinc-500"
                      >
                        {c.updatedAt.slice(0, 10)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 4: POLÍTICAS & TASA DE CAMBIO */}
      {activeTab === "policy" && (
        <form
          onSubmit={handleSavePolicy}
          className="rounded-2xl border border-zinc-200 bg-white p-5 space-y-5"
        >
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 className="text-sm font-bold text-zinc-900">
                Reglas Comerciales, Financiamiento y Tasa Diaria
              </h3>
              <p className="text-xs text-zinc-500">
                Solo Dueño y Gerencia modifican topes comerciales. Finanzas puede
                ajustar únicamente la tasa de cambio del día.
              </p>
            </div>
            {!canEditPolicy && canRecord && (
              <button
                type="button"
                onClick={handleSaveExchangeOnly}
                className="rounded-xl bg-zinc-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-zinc-800"
              >
                Actualizar Tasa del Día
              </button>
            )}
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <label className="space-y-1 text-xs">
              <span className="font-semibold text-zinc-700">
                Tasa {state.policy.localCurrencyLabel}/USD vigente
              </span>
              <input
                type="number"
                step="0.01"
                min="1"
                required
                disabled={!canEditPolicy && !canRecord}
                value={policyForm.exchangeRateLocalPerUsd}
                onChange={(e) =>
                  setPolicyForm((prev) => ({
                    ...prev,
                    exchangeRateLocalPerUsd: e.target.value,
                  }))
                }
                className="field-control w-full rounded-xl border border-zinc-300 px-3 py-2 font-mono text-sm disabled:bg-zinc-100"
              />
            </label>

            <label className="space-y-1 text-xs">
              <span className="font-semibold text-zinc-700">
                Inicial Mínima (%)
              </span>
              <input
                type="number"
                step="1"
                min="5"
                max="90"
                required
                disabled={!canEditPolicy}
                value={policyForm.minDownPaymentPct}
                onChange={(e) =>
                  setPolicyForm((prev) => ({
                    ...prev,
                    minDownPaymentPct: e.target.value,
                  }))
                }
                className="field-control w-full rounded-xl border border-zinc-300 px-3 py-2 font-mono text-sm disabled:bg-zinc-100"
              />
            </label>

            <label className="space-y-1 text-xs">
              <span className="font-semibold text-zinc-700">
                Tasa Interés Mensual (%)
              </span>
              <input
                type="number"
                step="0.1"
                min="0"
                required
                disabled={!canEditPolicy}
                value={policyForm.monthlyInterestRatePct}
                onChange={(e) =>
                  setPolicyForm((prev) => ({
                    ...prev,
                    monthlyInterestRatePct: e.target.value,
                  }))
                }
                className="field-control w-full rounded-xl border border-zinc-300 px-3 py-2 font-mono text-sm disabled:bg-zinc-100"
              />
            </label>

            <label className="space-y-1 text-xs">
              <span className="font-semibold text-zinc-700">
                Gastos Admin. Financiamiento (USD)
              </span>
              <input
                type="number"
                step="10"
                min="0"
                required
                disabled={!canEditPolicy}
                value={policyForm.adminFeeUsd}
                onChange={(e) =>
                  setPolicyForm((prev) => ({
                    ...prev,
                    adminFeeUsd: e.target.value,
                  }))
                }
                className="field-control w-full rounded-xl border border-zinc-300 px-3 py-2 font-mono text-sm disabled:bg-zinc-100"
              />
            </label>

            <label className="space-y-1 text-xs">
              <span className="font-semibold text-zinc-700">
                Tope Descuento Vendedor (%)
              </span>
              <input
                type="number"
                step="0.5"
                min="0"
                max="30"
                required
                disabled={!canEditPolicy}
                value={policyForm.maxDiscountPct}
                onChange={(e) =>
                  setPolicyForm((prev) => ({
                    ...prev,
                    maxDiscountPct: e.target.value,
                  }))
                }
                className="field-control w-full rounded-xl border border-zinc-300 px-3 py-2 font-mono text-sm disabled:bg-zinc-100"
              />
            </label>

            <label className="space-y-1 text-xs">
              <span className="font-semibold text-zinc-700">
                Vigencia de Reserva (Horas)
              </span>
              <input
                type="number"
                min="12"
                max="168"
                required
                disabled={!canEditPolicy}
                value={policyForm.reservationHours}
                onChange={(e) =>
                  setPolicyForm((prev) => ({
                    ...prev,
                    reservationHours: Number(e.target.value) || 48,
                  }))
                }
                className="field-control w-full rounded-xl border border-zinc-300 px-3 py-2 font-mono text-sm disabled:bg-zinc-100"
              />
            </label>

            <label className="space-y-1 text-xs">
              <span className="font-semibold text-zinc-700">
                Modelo de Comisión
              </span>
              <select
                disabled={!canEditPolicy}
                value={policyForm.commissionRuleType}
                onChange={(e) =>
                  setPolicyForm((prev) => ({
                    ...prev,
                    commissionRuleType:
                      e.target.value === "fixed" ? "fixed" : "percent",
                  }))
                }
                className="field-control w-full rounded-xl border border-zinc-300 bg-white px-3 py-2 text-sm disabled:bg-zinc-100"
              >
                <option value="percent">% sobre venta</option>
                <option value="fixed">Monto fijo USD</option>
              </select>
            </label>

            {policyForm.commissionRuleType === "percent" ? (
              <label className="space-y-1 text-xs">
                <span className="font-semibold text-zinc-700">
                  Comisión Asesor (%)
                </span>
                <input
                  type="number"
                  step="0.25"
                  min="0"
                  max="15"
                  required
                  disabled={!canEditPolicy}
                  value={policyForm.commissionRatePct}
                  onChange={(e) =>
                    setPolicyForm((prev) => ({
                      ...prev,
                      commissionRatePct: e.target.value,
                    }))
                  }
                  className="field-control w-full rounded-xl border border-zinc-300 px-3 py-2 font-mono text-sm disabled:bg-zinc-100"
                />
              </label>
            ) : (
              <label className="space-y-1 text-xs">
                <span className="font-semibold text-zinc-700">
                  Comisión Fija (USD)
                </span>
                <input
                  type="number"
                  step="25"
                  min="0"
                  required
                  disabled={!canEditPolicy}
                  value={policyForm.commissionFixedUsd}
                  onChange={(e) =>
                    setPolicyForm((prev) => ({
                      ...prev,
                      commissionFixedUsd: e.target.value,
                    }))
                  }
                  className="field-control w-full rounded-xl border border-zinc-300 px-3 py-2 font-mono text-sm disabled:bg-zinc-100"
                />
              </label>
            )}
          </div>

          {canEditPolicy && (
            <div className="flex justify-end pt-2">
              <button
                type="submit"
                className="rounded-xl bg-zinc-900 px-4 py-2 text-xs font-semibold text-white hover:bg-zinc-800"
              >
                Guardar Políticas Comerciales
              </button>
            </div>
          )}
        </form>
      )}

      {/* Modal: Registrar Abono / Pago */}
      <NativeDialog
        open={payOpen}
        onClose={() => setPayOpen(false)}
        title="Registrar Abono / Pago en Caja"
        subtitle="La tasa de cambio se congela automáticamente en este comprobante para proteger la contabilidad."
      >
        <form onSubmit={handleSubmitPayment} className="space-y-4">
          <label className="block space-y-1 text-xs">
            <span className="font-semibold text-zinc-700">
              Operación de Venta
            </span>
            <select
              required
              value={payOperationId}
              onChange={(e) => setPayOperationId(e.target.value)}
              className="field-control w-full rounded-xl border border-zinc-300 bg-white px-3 py-2 text-xs"
            >
              {state.operations.map((op) => {
                const veh = vehicleById.get(op.vehicleId);
                return (
                  <option key={op.id} value={op.id}>
                    {op.id} · {op.customerName} (
                    {veh ? `${veh.stockCode} ${veh.model}` : op.vehicleId})
                  </option>
                );
              })}
            </select>
          </label>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-xs">
              <span className="font-semibold text-zinc-700">Moneda</span>
              <select
                value={payCurrency}
                onChange={(e) =>
                  setPayCurrency(e.target.value === "LOCAL" ? "LOCAL" : "USD")
                }
                className="field-control w-full rounded-xl border border-zinc-300 bg-white px-3 py-2 text-xs"
              >
                <option value="USD">Dólares (USD)</option>
                <option value="LOCAL">
                  Moneda local ({state.policy.localCurrencyLabel})
                </option>
              </select>
            </label>

            <label className="space-y-1 text-xs">
              <span className="font-semibold text-zinc-700">
                Monto ({payCurrency === "LOCAL" ? state.policy.localCurrencyLabel : "USD"})
              </span>
              <input
                type="number"
                step="0.01"
                min="1"
                required
                value={payAmount}
                onChange={(e) => setPayAmount(e.target.value)}
                className="field-control w-full rounded-xl border border-zinc-300 px-3 py-2 font-mono text-xs"
              />
            </label>
          </div>

          <div className="rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-900 tabular-nums">
            Equivalente contable acreditado:{" "}
            <strong className="font-mono">
              {formatUsd(previewConverted.amountUsd)}
            </strong>{" "}
            (tasa aplicada:{" "}
            <span className="font-mono">{previewConverted.rateApplied}</span>)
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-xs">
              <span className="font-semibold text-zinc-700">Método</span>
              <select
                value={payMethod}
                onChange={(e) => setPayMethod(e.target.value)}
                className="field-control w-full rounded-xl border border-zinc-300 bg-white px-3 py-2 text-xs"
              >
                <option value="Transferencia Bancaria">
                  Transferencia Bancaria
                </option>
                <option value="Zelle / USD">Zelle / USD</option>
                <option value="Efectivo Taquilla">Efectivo Taquilla</option>
                <option value="Pago Móvil / POS">Pago Móvil / POS</option>
              </select>
            </label>

            <label className="space-y-1 text-xs">
              <span className="font-semibold text-zinc-700">
                Nro. Referencia / Comprobante
              </span>
              <input
                type="text"
                required
                value={payReference}
                onChange={(e) => setPayReference(e.target.value)}
                className="field-control w-full rounded-xl border border-zinc-300 px-3 py-2 font-mono text-xs"
              />
            </label>
          </div>

          <label className="block space-y-1 text-xs">
            <span className="font-semibold text-zinc-700">Concepto</span>
            <input
              type="text"
              required
              value={payConcept}
              onChange={(e) => setPayConcept(e.target.value)}
              className="field-control w-full rounded-xl border border-zinc-300 px-3 py-2 text-xs"
            />
          </label>

          {canVerify && (
            <label className="flex items-center gap-2 text-xs text-zinc-700">
              <input
                type="checkbox"
                checked={payAutoVerify}
                onChange={(e) => setPayAutoVerify(e.target.checked)}
                className="h-4 w-4 rounded border-zinc-300 accent-zinc-900"
              />
              <span>
                Marcar inmediatamente como <strong>Verificado</strong> en caja
              </span>
            </label>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setPayOpen(false)}
              className="rounded-xl border border-zinc-200 px-3.5 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="rounded-xl bg-zinc-900 px-4 py-2 text-xs font-semibold text-white hover:bg-zinc-800"
            >
              Registrar Comprobante
            </button>
          </div>
        </form>
      </NativeDialog>
    </div>
  );
}
