"use client";

import { useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  BadgeCheck,
  Banknote,
  Building2,
  CalendarClock,
  Check,
  Download,
  MessageCircle,
  Percent,
  Plus,
  RotateCcw,
  Search,
  ShieldCheck,
  X,
} from "lucide-react";
import Decimal from "decimal.js";
import { HorizontalScrollStrip } from "@/components/HorizontalScrollStrip";
import { ListPaginationBar } from "@/components/ListPaginationBar";
import { NativeDialog } from "@/components/NativeDialog";
import { exportPaymentsToCsv } from "@/lib/dms/csv";
import { pluralize } from "@/lib/dms/format";
import {
  convertLocalToUsd,
  formatLocal,
  formatUsd,
  round2,
  toDecimal,
  usdToLocal,
} from "@/lib/dms/money";
import {
  consultarCuotas,
  consultarPagos,
  filtrarPagos,
  type PeriodoPagos,
} from "@/lib/dms/queries";
import {
  canManagePricingPolicy,
  canRecordPayments,
  canVerifyPayments,
} from "@/lib/dms/rbac";
import {
  markCommissionPaidService,
  recordPaymentService,
  updatePricingPolicyService,
  verifyPaymentService,
} from "@/lib/dms/service";
import {
  COMMISSION_STATUS_BADGE,
  INSTALLMENT_STATUS_BADGE,
  PAYMENT_STATUS_BADGE,
  paymentStatusLabel,
} from "@/lib/dms/statusStyles";
import type {
  DmsState,
  InstallmentStatus,
  PaymentRecord,
  PricingPolicy,
  UserProfile,
} from "@/lib/dms/types";
import type { ModulePreset } from "./DmsApp";

interface FinanceViewProps {
  state: DmsState;
  currentUser: UserProfile;
  initialPreset?: ModulePreset | null;
  onNotify: (msg: string, isErr?: boolean) => void;
  onRequestResetExampleData: () => void;
}

type FinanceTab =
  | "installments"
  | "paid_installments"
  | "payments"
  | "commissions"
  | "policy";

const CUOTAS_PAGE_LIMIT = 20;
const PAGOS_PAGE_LIMIT = 25;

export function FinanceView({
  state,
  currentUser,
  initialPreset,
  onNotify,
  onRequestResetExampleData,
}: FinanceViewProps) {
  const [activeTab, setActiveTab] = useState<FinanceTab>(
    initialPreset?.financeTab ?? "installments"
  );

  // Filtros y paginación de cuotas por cobrar
  const [installmentFilter, setInstallmentFilter] = useState<
    "all" | "Vencida" | "Por vencer" | "Al día"
  >(initialPreset?.installmentStatus ?? "all");
  const [cuotasSearch, setCuotasSearch] = useState("");
  const [cuotasPage, setCuotasPage] = useState(1);
  const [cuotasMobileBatches, setCuotasMobileBatches] = useState(1);

  // Paginación de cuotas pagadas
  const [paidSearch, setPaidSearch] = useState("");
  const [paidPage, setPaidPage] = useState(1);
  const [paidMobileBatches, setPaidMobileBatches] = useState(1);

  // Filtros y paginación de pagos registrados (25 por página)
  const [payPeriod, setPayPeriod] = useState<PeriodoPagos>("todos");
  const [payDesde, setPayDesde] = useState("2026-12-01");
  const [payHasta, setPayHasta] = useState("2026-12-31");
  const [paySearch, setPaySearch] = useState("");
  const [payPage, setPayPage] = useState(1);
  const [payMobileBatches, setPayMobileBatches] = useState(1);

  const sectionTopRef = useRef<HTMLDivElement>(null);

  // Modal registrar pago
  const [payOpen, setPayOpen] = useState(false);
  const [payOperationId, setPayOperationId] = useState<string>(
    state.operations.find((o) => !o.cancelledAt)?.id ?? ""
  );
  const [payInstallmentId, setPayInstallmentId] = useState<string | null>(null);
  const [payConcept, setPayConcept] = useState("Abono / Cuota mensual");
  const [payCurrency, setPayCurrency] = useState<"USD" | "LOCAL">("USD");
  const [payAmount, setPayAmount] = useState("500");
  const [payMethod, setPayMethod] = useState("Transferencia Bancaria");
  const [payReference, setPayReference] = useState("");
  const [payAutoVerify, setPayAutoVerify] = useState(true);

  // Modal rechazar pago (motivo obligatorio) & confirmar desembolso
  const [rejectTargetPay, setRejectTargetPay] =
    useState<PaymentRecord | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [confirmBankTarget, setConfirmBankTarget] =
    useState<PaymentRecord | null>(null);
  const [confirmBankRef, setConfirmBankRef] = useState("");

  // Modal pagar comisión aprobada
  const [payCommTargetId, setPayCommTargetId] = useState<string | null>(null);
  const [payCommDate, setPayCommDate] = useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [payCommRef, setPayCommRef] = useState("");

  const [policyForm, setPolicyForm] = useState<PricingPolicy>(() => ({
    ...state.policy,
  }));

  const syncPolicyFromState = () => {
    setPolicyForm({ ...state.policy });
  };

  const canVerify = canVerifyPayments(currentUser.role);
  const canRecord = canRecordPayments(currentUser.role);
  const canEditPolicy = canManagePricingPolicy(currentUser.role);

  const activeOperations = useMemo(
    () => state.operations.filter((o) => !o.cancelledAt),
    [state.operations]
  );

  const opById = useMemo(
    () => new Map(state.operations.map((o) => [o.id, o])),
    [state.operations]
  );
  const vehicleById = useMemo(
    () => new Map(state.vehicles.map((v) => [v.id, v])),
    [state.vehicles]
  );

  const pendingClientPayments = useMemo(
    () =>
      state.payments.filter((p) => {
        const op = opById.get(p.operationId);
        return (
          !op?.cancelledAt &&
          p.status === "Pendiente de Verificación" &&
          p.kind !== "desembolso_bancario"
        );
      }),
    [opById, state.payments]
  );

  const pendingBankDisbursements = useMemo(
    () =>
      state.payments.filter((p) => {
        const op = opById.get(p.operationId);
        return (
          !op?.cancelledAt &&
          p.status === "Pendiente de Verificación" &&
          p.kind === "desembolso_bancario"
        );
      }),
    [opById, state.payments]
  );

  const pendingPayments = useMemo(
    () => [...pendingBankDisbursements, ...pendingClientPayments],
    [pendingBankDisbursements, pendingClientPayments]
  );

  const metrics = useMemo(() => {
    let verifiedTotalUsd = toDecimal(0);
    let pendingTotalUsd = toDecimal(0);
    for (const p of state.payments) {
      if (p.status === "Verificado") {
        verifiedTotalUsd = verifiedTotalUsd.plus(toDecimal(p.amountUsd));
      } else if (p.status === "Pendiente de Verificación") {
        const op = opById.get(p.operationId);
        if (!op?.cancelledAt) {
          pendingTotalUsd = pendingTotalUsd.plus(toDecimal(p.amountUsd));
        }
      }
    }

    const overdueInstallments = state.installments.filter((i) => {
      const op = opById.get(i.operationId);
      return !op?.cancelledAt && i.status === "Vencida";
    });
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
  }, [
    opById,
    pendingPayments.length,
    state.commissions,
    state.installments,
    state.payments,
  ]);

  const activeInstallmentsCount = useMemo(
    () =>
      state.installments.filter((i) => {
        const op = opById.get(i.operationId);
        return !op?.cancelledAt && i.status !== "Pagada";
      }).length,
    [opById, state.installments]
  );
  const paidInstallmentsCount = useMemo(
    () =>
      state.installments.filter((i) => {
        const op = opById.get(i.operationId);
        return !op?.cancelledAt && i.status === "Pagada";
      }).length,
    [opById, state.installments]
  );

  const visibleCommissions = useMemo(
    () => state.commissions.filter((c) => c.status !== "Cancelada"),
    [state.commissions]
  );

  // Consultas paginadas
  const cuotasDesktop = useMemo(
    () =>
      consultarCuotas(state, {
        busqueda: cuotasSearch,
        filtros: {
          pestana: "activas",
          estado: installmentFilter,
        },
        pagina: cuotasPage,
        limitePorPagina: CUOTAS_PAGE_LIMIT,
      }),
    [state, cuotasSearch, installmentFilter, cuotasPage]
  );

  const cuotasMobile = useMemo(
    () =>
      consultarCuotas(state, {
        busqueda: cuotasSearch,
        filtros: {
          pestana: "activas",
          estado: installmentFilter,
        },
        pagina: 1,
        limitePorPagina: CUOTAS_PAGE_LIMIT * cuotasMobileBatches,
      }),
    [state, cuotasSearch, installmentFilter, cuotasMobileBatches]
  );

  const paidDesktop = useMemo(
    () =>
      consultarCuotas(state, {
        busqueda: paidSearch,
        filtros: { pestana: "pagadas" },
        pagina: paidPage,
        limitePorPagina: CUOTAS_PAGE_LIMIT,
      }),
    [state, paidSearch, paidPage]
  );

  const paidMobile = useMemo(
    () =>
      consultarCuotas(state, {
        busqueda: paidSearch,
        filtros: { pestana: "pagadas" },
        pagina: 1,
        limitePorPagina: CUOTAS_PAGE_LIMIT * paidMobileBatches,
      }),
    [state, paidSearch, paidMobileBatches]
  );

  const filteredPaymentsAll = useMemo(
    () =>
      filtrarPagos(state, {
        busqueda: paySearch,
        filtros: {
          periodo: payPeriod,
          desde: payDesde,
          hasta: payHasta,
        },
      }),
    [state, paySearch, payPeriod, payDesde, payHasta]
  );

  const pagosDesktop = useMemo(
    () =>
      consultarPagos(state, {
        busqueda: paySearch,
        filtros: {
          periodo: payPeriod,
          desde: payDesde,
          hasta: payHasta,
        },
        pagina: payPage,
        limitePorPagina: PAGOS_PAGE_LIMIT,
      }),
    [state, paySearch, payPeriod, payDesde, payHasta, payPage]
  );

  const pagosMobile = useMemo(
    () =>
      consultarPagos(state, {
        busqueda: paySearch,
        filtros: {
          periodo: payPeriod,
          desde: payDesde,
          hasta: payHasta,
        },
        pagina: 1,
        limitePorPagina: PAGOS_PAGE_LIMIT * payMobileBatches,
      }),
    [state, paySearch, payPeriod, payDesde, payHasta, payMobileBatches]
  );

  const cashReconciliation = useMemo(() => {
    let cashUsd = new Decimal(0);
    let transferZelleUsd = new Decimal(0);
    let localBs = new Decimal(0);
    let localEqUsd = new Decimal(0);

    for (const p of filteredPaymentsAll) {
      if (p.status !== "Verificado") continue;
      if (p.currency === "LOCAL") {
        localBs = localBs.plus(toDecimal(p.amountOriginal));
        localEqUsd = localEqUsd.plus(toDecimal(p.amountUsd));
      } else if (p.method.toLowerCase().includes("efectivo")) {
        cashUsd = cashUsd.plus(toDecimal(p.amountUsd));
      } else {
        transferZelleUsd = transferZelleUsd.plus(toDecimal(p.amountUsd));
      }
    }

    const totalUsd = cashUsd.plus(transferZelleUsd).plus(localEqUsd);
    return {
      cashUsd: round2(cashUsd),
      transferZelleUsd: round2(transferZelleUsd),
      localBs: round2(localBs),
      localEqUsd: round2(localEqUsd),
      totalUsd: round2(totalUsd),
    };
  }, [filteredPaymentsAll]);

  const opBalanceSummary = useMemo(() => {
    const op = opById.get(payOperationId);
    if (!op) return null;
    const req = toDecimal(op.requiredInitialOrCashUsd);
    let confirmed = new Decimal(0);
    let pending = new Decimal(0);
    for (const p of state.payments) {
      if (p.operationId !== op.id) continue;
      if (p.status === "Verificado") confirmed = confirmed.plus(toDecimal(p.amountUsd));
      if (p.status === "Pendiente de Verificación") {
        pending = pending.plus(toDecimal(p.amountUsd));
      }
    }
    const remaining = Decimal.max(0, req.minus(confirmed));
    return {
      requiredUsd: round2(req),
      confirmedUsd: round2(confirmed),
      pendingUsd: round2(pending),
      remainingUsd: round2(remaining),
    };
  }, [opById, payOperationId, state.payments]);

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
    const targetOpId =
      opts?.operationId ?? activeOperations[0]?.id ?? state.operations[0]?.id ?? "";
    setPayOperationId(targetOpId);
    setPayInstallmentId(opts?.installmentId ?? null);
    setPayConcept(opts?.concept ?? "Abono a venta");
    setPayCurrency("USD");
    setPayAmount(opts?.amountUsd ?? "500");
    setPayMethod("Transferencia Bancaria");
    setPayReference(`REF-${Date.now().toString().slice(-4)}`);
    setPayAutoVerify(true);
    setPayOpen(true);
  };

  const handleConfirmPayment = (
    paymentId: string,
    referenceOverride?: string
  ) => {
    try {
      verifyPaymentService(currentUser, paymentId, true, { referenceOverride });
      onNotify("Pago confirmado y reflejado en la cuenta del cliente.");
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "No tienes permiso.",
        true
      );
    }
  };

  const handleRejectPaymentSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectTargetPay) return;
    try {
      verifyPaymentService(currentUser, rejectTargetPay.id, false, {
        rejectionReason: rejectReason,
      });
      setRejectTargetPay(null);
      setRejectReason("");
      onNotify("Pago rechazado y motivo registrado en el Historial.");
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "Indica un motivo válido.",
        true
      );
    }
  };

  const handleConfirmBankSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!confirmBankTarget) return;
    handleConfirmPayment(confirmBankTarget.id, confirmBankRef);
    setConfirmBankTarget(null);
    setConfirmBankRef("");
  };

  const handlePayCommissionSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!payCommTargetId) return;
    try {
      markCommissionPaidService(currentUser, {
        commissionId: payCommTargetId,
        paidDate: payCommDate,
        paymentReference: payCommRef,
      });
      setPayCommTargetId(null);
      setPayCommRef("");
      onNotify("Comisión marcada como Pagada (visible para el vendedor).");
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "Error al pagar comisión.",
        true
      );
    }
  };

  const handleExportPaymentsCsv = () => {
    exportPaymentsToCsv(filteredPaymentsAll, state);
    onNotify(`Archivo CSV descargado (${filteredPaymentsAll.length} pagos).`);
  };

  const handleSubmitPayment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!payOperationId) {
      onNotify("Selecciona una venta.", true);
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
        `Pago registrado (${formatUsd(previewConverted.amountUsd)} · tasa guardada ${previewConverted.rateApplied}).`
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
        onNotify("Reglas comerciales y tasa del día guardadas.");
      } else {
        updatePricingPolicyService(currentUser, {
          exchangeRateLocalPerUsd: policyForm.exchangeRateLocalPerUsd,
        });
        onNotify("Tasa de cambio del día actualizada.");
      }
    } catch (err) {
      onNotify(
        err instanceof Error
          ? err.message
          : "No se pudieron guardar los cambios.",
        true
      );
    }
  };

  const handleSaveExchangeOnly = () => {
    try {
      updatePricingPolicyService(currentUser, {
        exchangeRateLocalPerUsd: policyForm.exchangeRateLocalPerUsd,
      });
      onNotify("Tasa del día actualizada.");
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "Error al actualizar la tasa.",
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
    const text = `Hola ${customerName}, te saludamos de ${state.dealershipName}. Te recordamos tu ${concept} por ${formatUsd(amountUsd)} (${localEq} ref. a tasa ${state.policy.exchangeRateLocalPerUsd}), con fecha ${dueDate}. Quedamos atentos para confirmar tu comprobante.`;
    return `https://wa.me/${cleanPhone}?text=${encodeURIComponent(text)}`;
  };

  return (
    <div className="space-y-6">
      {/* Cabecera */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-xl font-bold tracking-tight text-slate-900">
            Pagos, cobranzas y configuración
          </h1>
          <p className="text-xs text-slate-500">
            Pagos en dólares y {state.policy.localCurrencyLabel} con tasa
            guardada al momento del cobro, cuotas y comisiones.
          </p>
        </div>

        {canRecord && (
          <button
            type="button"
            onClick={() => openPaymentModal()}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 text-xs font-semibold text-white hover:bg-slate-800 transition-colors"
          >
            <Plus className="h-4 w-4" />
            <span>Registrar pago</span>
          </button>
        )}
      </div>

      {/* 4 Tarjetas de Resumen en 2x2 en móvil */}
      <div className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4">
        <div className="min-w-0 rounded-2xl border border-slate-200/80 bg-white p-3 sm:p-4">
          <div className="flex items-start justify-between gap-1.5 text-[11px] sm:text-xs font-medium leading-snug text-slate-500">
            <span>Pagos confirmados</span>
            <BadgeCheck className="h-4 w-4 shrink-0 text-emerald-600" />
          </div>
          <p className="mt-1.5 font-display text-base sm:text-xl xl:text-[22px] font-bold leading-tight text-slate-900 tabular-nums whitespace-nowrap">
            {formatUsd(metrics.verifiedTotalUsd)}
          </p>
          <p className="mt-1 text-[10px] sm:text-xs leading-snug text-slate-500 tabular-nums">
            {formatLocal(
              usdToLocal(
                metrics.verifiedTotalUsd,
                state.policy.exchangeRateLocalPerUsd
              ),
              state.policy.localCurrencyLabel
            )}
          </p>
        </div>

        <div className="min-w-0 rounded-2xl border border-slate-200/80 bg-white p-3 sm:p-4">
          <div className="flex items-start justify-between gap-1.5 text-[11px] sm:text-xs font-medium leading-snug text-slate-500">
            <span>Por confirmar en caja</span>
            <Banknote className="h-4 w-4 shrink-0 text-amber-600" />
          </div>
          <p className="mt-1.5 font-display text-base sm:text-xl xl:text-[22px] font-bold leading-tight text-slate-900 tabular-nums whitespace-nowrap">
            {formatUsd(metrics.pendingTotalUsd)}
          </p>
          <p className="mt-1 text-[10px] sm:text-xs leading-snug text-amber-700 tabular-nums">
            {pluralize(
              metrics.pendingCount,
              "pago pendiente",
              "pagos pendientes"
            )}
          </p>
        </div>

        <div className="min-w-0 rounded-2xl border border-slate-200/80 bg-white p-3 sm:p-4">
          <div className="flex items-start justify-between gap-1.5 text-[11px] sm:text-xs font-medium leading-snug text-slate-500">
            <span>Cuotas atrasadas</span>
            <AlertTriangle
              className={`h-4 w-4 shrink-0 ${
                metrics.overdueCount > 0 ? "text-rose-600" : "text-slate-400"
              }`}
            />
          </div>
          <p className="mt-1.5 font-display text-base sm:text-xl xl:text-[22px] font-bold leading-tight text-slate-900 tabular-nums whitespace-nowrap">
            {formatUsd(metrics.overdueUsd)}
          </p>
          <p
            className={`mt-1 text-[10px] sm:text-xs leading-snug tabular-nums ${
              metrics.overdueCount > 0
                ? "font-semibold text-rose-600"
                : "text-slate-500"
            }`}
          >
            {pluralize(
              metrics.overdueCount,
              "cuota vencida",
              "cuotas vencidas"
            )}
          </p>
        </div>

        <div className="min-w-0 rounded-2xl border border-slate-200/80 bg-white p-3 sm:p-4">
          <div className="flex items-start justify-between gap-1.5 text-[11px] sm:text-xs font-medium leading-snug text-slate-500">
            <span>Comisiones aprobadas</span>
            <Percent className="h-4 w-4 shrink-0 text-blue-800" />
          </div>
          <p className="mt-1.5 font-display text-base sm:text-xl xl:text-[22px] font-bold leading-tight text-slate-900 tabular-nums whitespace-nowrap">
            {formatUsd(metrics.approvedCommUsd)}
          </p>
          <p className="mt-1 text-[10px] sm:text-xs leading-snug text-slate-500 tabular-nums">
            En proceso: {formatUsd(metrics.pendingCommUsd)}
          </p>
        </div>
      </div>

      {/* Cola de Desembolsos Bancarios Pendientes */}
      {pendingBankDisbursements.length > 0 && (
        <div className="rounded-2xl border border-blue-200 bg-blue-50/70 p-4 space-y-3">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-bold text-blue-950">
              <Building2 className="h-4 w-4 text-blue-700" />
              Desembolso bancario pendiente ({pendingBankDisbursements.length})
            </h2>
            <p className="text-xs text-blue-900">
              Operaciones aprobadas con banco o financiera: confirma el depósito cuando la entidad transfiera al concesionario.
            </p>
          </div>

          <div
            className={
              pendingBankDisbursements.length === 1
                ? "grid grid-cols-1 gap-2.5"
                : "grid gap-2.5 md:grid-cols-2"
            }
          >
            {pendingBankDisbursements.map((pay) => {
              const op = opById.get(pay.operationId);
              const veh = op ? vehicleById.get(op.vehicleId) : undefined;
              return (
                <div
                  key={pay.id}
                  className="flex flex-col justify-between gap-3 rounded-xl border border-blue-200 bg-white p-3.5 sm:flex-row sm:items-center"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-bold text-blue-900">
                        {pay.bankEntityName ?? "Banco / Financiera"}
                      </span>
                      <span className="text-xs font-bold text-slate-900">
                        {op?.customerName ?? pay.operationId}
                      </span>
                      {veh && (
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600">
                          {veh.stockCode}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-600">
                      {pay.concept} · Ref:{" "}
                      <span className="font-mono">{pay.reference}</span>
                    </p>
                    <p className="text-sm font-bold text-blue-950 tabular-nums">
                      Por desembolsar: {formatUsd(pay.amountUsd)}
                    </p>
                  </div>

                  {canVerify ? (
                    <div className="flex shrink-0 items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmBankTarget(pay);
                          setConfirmBankRef(pay.reference);
                        }}
                        className="inline-flex min-h-[40px] items-center gap-1 rounded-xl bg-slate-900 px-3 text-xs font-semibold text-white hover:bg-slate-800"
                      >
                        <Check className="h-3.5 w-3.5" />
                        Confirmar desembolso
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setRejectTargetPay(pay);
                          setRejectReason("");
                        }}
                        className="inline-flex min-h-[40px] items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-3 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                      >
                        <X className="h-3.5 w-3.5" />
                        Rechazar
                      </button>
                    </div>
                  ) : (
                    <span className="rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-500">
                      Lo confirma Administración
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Cola de Pagos de Clientes por Confirmar */}
      {pendingClientPayments.length > 0 && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4 space-y-3">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-bold text-amber-950">
              <ShieldCheck className="h-4 w-4 text-amber-700" />
              Pagos esperando confirmación ({pendingClientPayments.length})
            </h2>
            <p className="text-xs text-amber-800">
              No se podrá entregar el vehículo hasta que Administración confirme
              el ingreso real del dinero.
            </p>
          </div>

          <div
            className={
              pendingClientPayments.length === 1
                ? "grid grid-cols-1 gap-2.5"
                : "grid gap-2.5 md:grid-cols-2"
            }
          >
            {pendingClientPayments.map((pay) => {
              const op = opById.get(pay.operationId);
              const veh = op ? vehicleById.get(op.vehicleId) : undefined;
              return (
                <div
                  key={pay.id}
                  className="flex flex-col justify-between gap-3 rounded-xl border border-amber-200 bg-white p-3.5 sm:flex-row sm:items-center"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-bold text-slate-900">
                        {op?.customerName ?? pay.operationId}
                      </span>
                      {veh && (
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600">
                          {veh.stockCode}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-600">
                      {pay.concept} · Ref:{" "}
                      <span className="font-mono">{pay.reference}</span> (
                      {pay.method})
                    </p>
                    <p className="text-xs font-bold text-slate-900 tabular-nums">
                      {formatUsd(pay.amountUsd)}{" "}
                      {pay.currency === "LOCAL" && (
                        <span className="font-normal text-slate-500">
                          (
                          {formatLocal(
                            pay.amountOriginal,
                            state.policy.localCurrencyLabel
                          )}{" "}
                          a tasa {pay.exchangeRateApplied})
                        </span>
                      )}
                    </p>
                  </div>

                  {canVerify ? (
                    <div className="flex shrink-0 items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleConfirmPayment(pay.id)}
                        className="inline-flex min-h-[40px] items-center gap-1 rounded-xl bg-emerald-600 px-3 text-xs font-semibold text-white hover:bg-emerald-700"
                      >
                        <Check className="h-3.5 w-3.5" />
                        Confirmar
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setRejectTargetPay(pay);
                          setRejectReason("");
                        }}
                        className="inline-flex min-h-[40px] items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-3 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                      >
                        <X className="h-3.5 w-3.5" />
                        Rechazar
                      </button>
                    </div>
                  ) : (
                    <span className="rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-500">
                      Lo confirma Administración
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Pestañas (con fade lateral sutil en móvil para indicar scroll horizontal) */}
      <div ref={sectionTopRef} className="scroll-mt-20">
        <HorizontalScrollStrip
          role="tablist"
          aria-label="Secciones de pagos y cobranza"
          className="flex gap-4 overflow-x-auto pr-8 md:pr-0 border-b border-slate-200"
        >
        {(
          [
            {
              id: "installments",
              label: `Cuotas por cobrar (${activeInstallmentsCount})`,
            },
            {
              id: "paid_installments",
              label: `Cuotas pagadas (${paidInstallmentsCount})`,
            },
            {
              id: "payments",
              label: `Pagos registrados (${state.payments.length})`,
            },
            {
              id: "commissions",
              label: `Comisiones (${visibleCommissions.length})`,
            },
            {
              id: "policy",
              label: "Configuración y políticas",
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
              className={`tab-indicator-btn min-h-[44px] shrink-0 whitespace-nowrap pb-2.5 text-xs font-semibold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400/60 ${
                isSel
                  ? "text-slate-900"
                  : "text-slate-500 hover:text-slate-800"
              }`}
            >
              {tab.label}
            </button>
          );
        })}
        </HorizontalScrollStrip>
      </div>

      {/* PESTAÑA 1: CUOTAS POR COBRAR (Vencida -> Por vencer -> Al día) */}
      {activeTab === "installments" && (
        <div className="space-y-4">
          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative flex-1 sm:max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                aria-label="Buscar cuota por cliente o teléfono"
                value={cuotasSearch}
                onChange={(e) => {
                  setCuotasSearch(e.target.value);
                  setCuotasPage(1);
                  setCuotasMobileBatches(1);
                }}
                placeholder="Buscar cliente o venta..."
                className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 text-xs focus:border-slate-900 focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(["all", "Vencida", "Por vencer", "Al día"] as const).map(
                (status) => (
                  <button
                    key={status}
                    type="button"
                    onClick={() => {
                      setInstallmentFilter(status);
                      setCuotasPage(1);
                      setCuotasMobileBatches(1);
                    }}
                    className={`min-h-[38px] rounded-xl border px-3 text-xs font-semibold transition ${
                      installmentFilter === status
                        ? "border-slate-900 bg-slate-900 text-white"
                        : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                    }`}
                  >
                    {status === "all" ? "Todas" : status}
                  </button>
                )
              )}
            </div>
          </div>

          {cuotasDesktop.totalRegistros === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-200 bg-white p-8 text-center space-y-3">
              <div className="text-sm font-semibold text-slate-800">
                No hay cuotas pendientes con este filtro
              </div>
              <button
                type="button"
                onClick={() => {
                  setInstallmentFilter("all");
                  setCuotasSearch("");
                  setCuotasPage(1);
                  setCuotasMobileBatches(1);
                }}
                className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-800"
              >
                Ver todas las cuotas
              </button>
            </div>
          ) : (
            <>
              {/* Móvil: Tarjetas */}
              <div className="grid grid-cols-1 gap-3 md:hidden">
                {cuotasMobile.elementos.map((ins) => {
                  const op = opById.get(ins.operationId);
                  const veh = op ? vehicleById.get(op.vehicleId) : undefined;
                  const localEq = usdToLocal(
                    ins.amountUsd,
                    state.policy.exchangeRateLocalPerUsd
                  );
                  return (
                    <article
                      key={ins.id}
                      className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 space-y-2.5 text-xs"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-sm font-bold text-slate-900">
                            {op?.customerName ?? ins.operationId}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            Cuota #{ins.number} · Vence {ins.dueDate}
                          </div>
                        </div>
                        <span
                          className={`rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${INSTALLMENT_STATUS_BADGE[ins.status as InstallmentStatus]}`}
                        >
                          {ins.status}
                        </span>
                      </div>

                      <div className="flex items-baseline justify-between border-t border-slate-100 pt-2">
                        <span className="text-slate-600">
                          {veh ? `${veh.brand} ${veh.model}` : ins.operationId}
                        </span>
                        <div className="text-right">
                          <div className="text-base font-bold text-slate-900 tabular-nums">
                            {formatUsd(ins.amountUsd)}
                          </div>
                          <div className="text-[10px] text-slate-500 tabular-nums">
                            {formatLocal(
                              localEq,
                              state.policy.localCurrencyLabel
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex gap-2 pt-1">
                        {canRecord && (
                          <button
                            type="button"
                            onClick={() =>
                              openPaymentModal({
                                operationId: ins.operationId,
                                installmentId: ins.id,
                                concept: `Pago cuota #${ins.number}`,
                                amountUsd: round2(
                                  Decimal.max(
                                    0,
                                    toDecimal(ins.amountUsd).minus(
                                      toDecimal(ins.paidUsd)
                                    )
                                  )
                                ),
                              })
                            }
                            className="min-h-[44px] flex-1 rounded-xl bg-slate-900 text-xs font-semibold text-white"
                          >
                            Cobrar cuota
                          </button>
                        )}
                        {op?.customerPhone && (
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
                            className="inline-flex min-h-[44px] items-center justify-center gap-1 rounded-xl border border-emerald-200 bg-emerald-50 px-3 text-xs font-semibold text-emerald-800"
                          >
                            <MessageCircle className="h-4 w-4" />
                            Recordar
                          </a>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>

              {/* Tablet/PC: Tabla */}
              <div className="hidden md:block overflow-x-auto rounded-2xl border border-slate-200 bg-white">
                <table className="w-full border-collapse text-left">
                  <caption className="sr-only">
                    Cuotas de financiamiento por cobrar ordenadas por urgencia
                  </caption>
                  <thead className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="px-4 py-3.5">Cliente</th>
                      <th className="px-4 py-3.5">Vehículo</th>
                      <th className="px-4 py-3.5">Cuota</th>
                      <th className="px-4 py-3.5">Vencimiento</th>
                      <th className="px-4 py-3.5 text-right">Monto USD</th>
                      <th className="px-4 py-3.5 text-right">
                        Ref. {state.policy.localCurrencyLabel}
                      </th>
                      <th className="px-4 py-3.5">Estado</th>
                      <th className="px-4 py-3.5 text-right">Acciones</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {cuotasDesktop.elementos.map((ins) => {
                      const op = opById.get(ins.operationId);
                      const veh = op ? vehicleById.get(op.vehicleId) : undefined;
                      const localEq = usdToLocal(
                        ins.amountUsd,
                        state.policy.exchangeRateLocalPerUsd
                      );
                      return (
                        <tr key={ins.id} className="hover:bg-slate-50/70">
                          <td className="px-4 py-3.5">
                            <div className="font-semibold text-slate-900">
                              {op?.customerName ?? ins.operationId}
                            </div>
                            <div className="text-[11px] text-slate-500 tabular-nums">
                              {op?.customerPhone}
                            </div>
                          </td>
                          <td className="px-4 py-3.5 text-slate-700">
                            {veh
                              ? `${veh.brand} ${veh.model} (${veh.stockCode})`
                              : "—"}
                          </td>
                          <td className="px-4 py-3.5 tabular-nums">
                            Cuota #{ins.number}
                          </td>
                          <td className="px-4 py-3.5 tabular-nums whitespace-nowrap">
                            <span className="inline-flex items-center gap-1">
                              <CalendarClock className="h-3.5 w-3.5 text-slate-400" />
                              {ins.dueDate}
                            </span>
                          </td>
                          <td className="px-4 py-3.5 text-right font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                            {formatUsd(ins.amountUsd)}
                          </td>
                          <td className="px-4 py-3.5 text-right text-slate-600 tabular-nums whitespace-nowrap">
                            {formatLocal(
                              localEq,
                              state.policy.localCurrencyLabel
                            )}
                          </td>
                          <td className="px-4 py-3.5">
                            <span
                              className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${INSTALLMENT_STATUS_BADGE[ins.status as InstallmentStatus]}`}
                            >
                              {ins.status}
                            </span>
                          </td>
                          <td className="px-4 py-3.5 text-right">
                            <div className="inline-flex flex-wrap justify-end gap-1.5">
                              {canRecord && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    openPaymentModal({
                                      operationId: ins.operationId,
                                      installmentId: ins.id,
                                      concept: `Pago cuota #${ins.number}`,
                                      amountUsd: round2(
                                        Decimal.max(
                                          0,
                                          toDecimal(ins.amountUsd).minus(
                                            toDecimal(ins.paidUsd)
                                          )
                                        )
                                      ),
                                    })
                                  }
                                  className="min-h-[36px] rounded-lg bg-slate-900 px-3 text-[11px] font-semibold text-white hover:bg-slate-800"
                                >
                                  Cobrar cuota
                                </button>
                              )}
                              {op?.customerPhone && (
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
                                  className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100"
                                >
                                  <MessageCircle className="h-3 w-3" />
                                  Recordar
                                </a>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <ListPaginationBar
                paginaActual={cuotasDesktop.paginaActual}
                totalPaginas={cuotasDesktop.totalPaginas}
                totalRegistros={cuotasDesktop.totalRegistros}
                limitePorPagina={CUOTAS_PAGE_LIMIT}
                mostradosEnMovil={cuotasMobile.elementos.length}
                etiqueta="cuotas por cobrar"
                scrollTargetRef={sectionTopRef}
                onCambiarPagina={setCuotasPage}
                onMostrarMasMovil={() =>
                  setCuotasMobileBatches((prev) => prev + 1)
                }
              />
            </>
          )}
        </div>
      )}

      {/* PESTAÑA 2: CUOTAS PAGADAS (SEPARADAS) */}
      {activeTab === "paid_installments" && (
        <div className="space-y-4">
          <div className="relative sm:max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              aria-label="Buscar cuotas pagadas"
              value={paidSearch}
              onChange={(e) => {
                setPaidSearch(e.target.value);
                setPaidPage(1);
                setPaidMobileBatches(1);
              }}
              placeholder="Buscar cliente en cuotas pagadas..."
              className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 text-xs focus:border-slate-900 focus:outline-none"
            />
          </div>

          {paidDesktop.totalRegistros === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-200 bg-white p-8 text-center text-xs text-slate-500">
              No hay cuotas pagadas que coincidan con la búsqueda.
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 gap-3 md:hidden">
                {paidMobile.elementos.map((ins) => {
                  const op = opById.get(ins.operationId);
                  return (
                    <article
                      key={ins.id}
                      className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 space-y-2 text-xs"
                    >
                      <div className="flex justify-between items-start gap-2">
                        <div>
                          <div className="font-bold text-slate-900">
                            {op?.customerName ?? ins.operationId}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            Cuota #{ins.number} · {ins.dueDate}
                          </div>
                        </div>
                        <span
                          className={`rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${INSTALLMENT_STATUS_BADGE.Pagada}`}
                        >
                          Pagada
                        </span>
                      </div>
                      <div className="font-bold text-emerald-700 tabular-nums">
                        Saldada: {formatUsd(ins.paidUsd)}
                      </div>
                    </article>
                  );
                })}
              </div>

              <div className="hidden md:block overflow-x-auto rounded-2xl border border-slate-200 bg-white">
                <table className="w-full border-collapse text-left">
                  <caption className="sr-only">Cuotas ya saldadas</caption>
                  <thead className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="px-4 py-3.5">Cliente</th>
                      <th className="px-4 py-3.5">Vehículo</th>
                      <th className="px-4 py-3.5">Cuota</th>
                      <th className="px-4 py-3.5">Fecha</th>
                      <th className="px-4 py-3.5 text-right">Monto saldado</th>
                      <th className="px-4 py-3.5">Estado</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {paidDesktop.elementos.map((ins) => {
                      const op = opById.get(ins.operationId);
                      const veh = op ? vehicleById.get(op.vehicleId) : undefined;
                      return (
                        <tr key={ins.id} className="hover:bg-slate-50/70">
                          <td className="px-4 py-3.5 font-semibold text-slate-900">
                            {op?.customerName ?? ins.operationId}
                          </td>
                          <td className="px-4 py-3.5 text-slate-700">
                            {veh
                              ? `${veh.brand} ${veh.model} (${veh.stockCode})`
                              : "—"}
                          </td>
                          <td className="px-4 py-3.5 tabular-nums">
                            Cuota #{ins.number}
                          </td>
                          <td className="px-4 py-3.5 text-slate-600 tabular-nums whitespace-nowrap">
                            {ins.dueDate}
                          </td>
                          <td className="px-4 py-3.5 text-right font-bold text-emerald-700 tabular-nums whitespace-nowrap">
                            {formatUsd(ins.paidUsd)}
                          </td>
                          <td className="px-4 py-3.5">
                            <span
                              className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${INSTALLMENT_STATUS_BADGE.Pagada}`}
                            >
                              Pagada
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <ListPaginationBar
                paginaActual={paidDesktop.paginaActual}
                totalPaginas={paidDesktop.totalPaginas}
                totalRegistros={paidDesktop.totalRegistros}
                limitePorPagina={CUOTAS_PAGE_LIMIT}
                mostradosEnMovil={paidMobile.elementos.length}
                etiqueta="cuotas pagadas"
                scrollTargetRef={sectionTopRef}
                onCambiarPagina={setPaidPage}
                onMostrarMasMovil={() =>
                  setPaidMobileBatches((prev) => prev + 1)
                }
              />
            </>
          )}
        </div>
      )}

      {/* PESTAÑA 3: PAGOS REGISTRADOS (Filtro de periodo + 25 por página) */}
      {activeTab === "payments" && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-slate-200/80 bg-white p-4 space-y-3">
            <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
              <div className="relative flex-1 lg:max-w-xs">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="search"
                  aria-label="Buscar pago por cliente, referencia o método"
                  value={paySearch}
                  onChange={(e) => {
                    setPaySearch(e.target.value);
                    setPayPage(1);
                    setPayMobileBatches(1);
                  }}
                  placeholder="Buscar cliente, referencia o concepto..."
                  className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 text-xs focus:border-slate-900 focus:bg-white focus:outline-none"
                />
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { id: "hoy", label: "Hoy" },
                    { id: "semana", label: "Esta semana" },
                    { id: "mes", label: "Este mes" },
                    { id: "personalizado", label: "Rango personalizado" },
                    { id: "todos", label: "Todos" },
                  ] as const
                ).map((pill) => (
                  <button
                    key={pill.id}
                    type="button"
                    onClick={() => {
                      setPayPeriod(pill.id);
                      setPayPage(1);
                      setPayMobileBatches(1);
                    }}
                    className={`min-h-[38px] rounded-xl px-3 text-xs font-semibold transition-colors ${
                      payPeriod === pill.id
                        ? "bg-slate-900 text-white"
                        : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                    }`}
                  >
                    {pill.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
              <div className="text-xs font-semibold text-slate-600">
                Cuadre de pagos confirmados según el filtro actual
              </div>
              <button
                type="button"
                onClick={handleExportPaymentsCsv}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
              >
                <Download className="h-3.5 w-3.5" />
                Descargar CSV
              </button>
            </div>

            {payPeriod === "personalizado" && (
              <div className="flex flex-wrap items-center gap-3 border-t border-slate-100 pt-3 text-xs">
                <label className="flex items-center gap-2">
                  <span className="font-semibold text-slate-600">Desde:</span>
                  <input
                    type="date"
                    value={payDesde}
                    onChange={(e) => {
                      setPayDesde(e.target.value);
                      setPayPage(1);
                    }}
                    className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-2.5 text-xs tabular-nums"
                  />
                </label>
                <label className="flex items-center gap-2">
                  <span className="font-semibold text-slate-600">Hasta:</span>
                  <input
                    type="date"
                    value={payHasta}
                    onChange={(e) => {
                      setPayHasta(e.target.value);
                      setPayPage(1);
                    }}
                    className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-2.5 text-xs tabular-nums"
                  />
                </label>
              </div>
            )}
          </div>

          {/* Franja compacta: Cuadre por método de pago */}
          <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
            <div className="rounded-xl border border-slate-200/80 bg-white p-3">
              <div className="text-[11px] font-medium text-slate-500">
                Efectivo USD
              </div>
              <div className="mt-1 text-base font-bold tabular-nums text-slate-900">
                {formatUsd(cashReconciliation.cashUsd)}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200/80 bg-white p-3">
              <div className="text-[11px] font-medium text-slate-500">
                Transferencia USD / Zelle
              </div>
              <div className="mt-1 text-base font-bold tabular-nums text-slate-900">
                {formatUsd(cashReconciliation.transferZelleUsd)}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200/80 bg-white p-3">
              <div className="text-[11px] font-medium text-slate-500">
                Transferencia / Pago Móvil Bs
              </div>
              <div className="mt-1 text-base font-bold tabular-nums text-slate-900">
                {formatUsd(cashReconciliation.localEqUsd)}
              </div>
              <div className="text-[10px] text-slate-500 tabular-nums">
                {formatLocal(
                  cashReconciliation.localBs,
                  state.policy.localCurrencyLabel
                )}
              </div>
            </div>
            <div className="rounded-xl border border-slate-900 bg-slate-900 p-3 text-white">
              <div className="text-[11px] font-medium text-slate-300">
                Cuadre total confirmado
              </div>
              <div className="mt-1 text-base font-bold tabular-nums">
                {formatUsd(cashReconciliation.totalUsd)}
              </div>
            </div>
          </div>

          {pagosDesktop.totalRegistros === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-200 bg-white p-8 text-center space-y-3">
              <div className="text-sm font-semibold text-slate-800">
                No hay pagos registrados en este periodo
              </div>
              <button
                type="button"
                onClick={() => {
                  setPayPeriod("todos");
                  setPaySearch("");
                  setPayPage(1);
                  setPayMobileBatches(1);
                }}
                className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-800"
              >
                Ver todos los pagos
              </button>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 gap-3 md:hidden">
                {pagosMobile.elementos.map((p) => {
                  const op = opById.get(p.operationId);
                  return (
                    <article
                      key={p.id}
                      className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 space-y-2 text-xs"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="font-bold text-slate-900">
                            {op?.customerName ?? p.operationId}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {p.concept} · {p.createdAt.slice(0, 10)}
                          </div>
                        </div>
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${PAYMENT_STATUS_BADGE[p.status]}`}
                        >
                          {paymentStatusLabel(p.status)}
                        </span>
                      </div>

                      <div className="flex justify-between items-baseline border-t border-slate-100 pt-2">
                        <span className="text-[11px] text-slate-500">
                          {p.method} ·{" "}
                          <span className="font-mono">{p.reference}</span>
                        </span>
                        <span className="text-base font-bold text-slate-900 tabular-nums">
                          {formatUsd(p.amountUsd)}
                        </span>
                      </div>

                      {p.status === "Pendiente de Verificación" && canVerify && (
                        <div className="flex gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => handleConfirmPayment(p.id)}
                            className="min-h-[44px] flex-1 rounded-xl bg-emerald-600 text-xs font-semibold text-white"
                          >
                            Confirmar pago
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setRejectTargetPay(p);
                              setRejectReason("");
                            }}
                            className="min-h-[44px] rounded-xl border border-rose-200 bg-rose-50 px-3 text-xs font-semibold text-rose-700"
                          >
                            Rechazar
                          </button>
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>

              <div className="hidden md:block overflow-x-auto rounded-2xl border border-slate-200 bg-white">
                <table className="w-full border-collapse text-left">
                  <caption className="sr-only">
                    Pagos registrados con moneda y tasa aplicada
                  </caption>
                  <thead className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="px-4 py-3.5">Fecha</th>
                      <th className="px-4 py-3.5">Cliente y método</th>
                      <th className="px-4 py-3.5">Concepto</th>
                      <th className="px-4 py-3.5 text-right">Monto recibido</th>
                      <th className="px-4 py-3.5 text-right">Tasa aplicada</th>
                      <th className="px-4 py-3.5 text-right">
                        Equivalente USD
                      </th>
                      <th className="px-4 py-3.5">Estado</th>
                      <th className="px-4 py-3.5 text-right">Confirmación</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {pagosDesktop.elementos.map((p) => {
                      const op = opById.get(p.operationId);
                      return (
                        <tr key={p.id} className="hover:bg-slate-50/70">
                          <td className="px-4 py-3.5 text-[11px] text-slate-600 tabular-nums whitespace-nowrap">
                            {p.createdAt.slice(0, 10)}
                          </td>
                          <td className="px-4 py-3.5">
                            <div className="font-semibold text-slate-900">
                              {op?.customerName ?? p.operationId}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {p.method} ·{" "}
                              <span className="font-mono">{p.reference}</span>
                            </div>
                          </td>
                          <td className="px-4 py-3.5 text-slate-700">
                            {p.concept}
                          </td>
                          <td className="px-4 py-3.5 text-right tabular-nums whitespace-nowrap">
                            {p.currency === "LOCAL"
                              ? formatLocal(
                                  p.amountOriginal,
                                  state.policy.localCurrencyLabel
                                )
                              : formatUsd(p.amountOriginal)}
                          </td>
                          <td className="px-4 py-3.5 text-right text-slate-500 tabular-nums whitespace-nowrap">
                            {p.currency === "LOCAL"
                              ? `${p.exchangeRateApplied} ${state.policy.localCurrencyLabel}/$`
                              : "Dólares directos"}
                          </td>
                          <td className="px-4 py-3.5 text-right font-bold text-slate-900 tabular-nums whitespace-nowrap">
                            {formatUsd(p.amountUsd)}
                          </td>
                          <td className="px-4 py-3.5">
                            <span
                              className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${PAYMENT_STATUS_BADGE[p.status]}`}
                            >
                              {paymentStatusLabel(p.status)}
                            </span>
                          </td>
                          <td className="px-4 py-3.5 text-right">
                            {p.status === "Pendiente de Verificación" &&
                            canVerify ? (
                              <div className="inline-flex gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => handleConfirmPayment(p.id)}
                                  className="min-h-[36px] rounded-lg bg-emerald-600 px-2.5 text-[11px] font-semibold text-white hover:bg-emerald-700"
                                >
                                  Confirmar
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setRejectTargetPay(p);
                                    setRejectReason("");
                                  }}
                                  className="min-h-[36px] rounded-lg border border-rose-200 px-2.5 text-[11px] font-semibold text-rose-700 hover:bg-rose-50"
                                >
                                  Rechazar
                                </button>
                              </div>
                            ) : (
                              <div className="text-[11px] text-slate-500">
                                <div>
                                  {p.verifiedByName
                                    ? `Por ${p.verifiedByName}`
                                    : `Anotó ${p.recordedByName}`}
                                </div>
                                {p.rejectionReason && (
                                  <div className="text-[10px] text-rose-700">
                                    {p.rejectionReason}
                                  </div>
                                )}
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <ListPaginationBar
                paginaActual={pagosDesktop.paginaActual}
                totalPaginas={pagosDesktop.totalPaginas}
                totalRegistros={pagosDesktop.totalRegistros}
                limitePorPagina={PAGOS_PAGE_LIMIT}
                mostradosEnMovil={pagosMobile.elementos.length}
                etiqueta="pagos"
                scrollTargetRef={sectionTopRef}
                onCambiarPagina={setPayPage}
                onMostrarMasMovil={() =>
                  setPayMobileBatches((prev) => prev + 1)
                }
              />
            </>
          )}
        </div>
      )}

      {/* PESTAÑA 4: COMISIONES */}
      {activeTab === "commissions" && (
        <div className="space-y-3">
          <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs text-slate-600">
            Regla vigente:{" "}
            <strong className="text-slate-900">
              {state.policy.commissionRuleType === "percent"
                ? `${state.policy.commissionRatePct}% sobre el precio final de venta`
                : `${formatUsd(state.policy.commissionFixedUsd)} fijo por vehículo`}
            </strong>
            . La comisión queda <strong>Aprobada para pago</strong> en cuanto
            el cliente recibe su carro.
          </div>

          <div className="grid grid-cols-1 gap-3 md:hidden">
            {visibleCommissions.map((c) => {
              const veh = vehicleById.get(c.vehicleId);
              return (
                <article
                  key={c.id}
                  className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 space-y-2 text-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-bold text-slate-900">
                        {c.advisorName}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {veh
                          ? `${veh.brand} ${veh.model} (${veh.stockCode})`
                          : c.vehicleId}
                      </div>
                    </div>
                    <span
                      className={`rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${COMMISSION_STATUS_BADGE[c.status]}`}
                    >
                      {c.status}
                    </span>
                  </div>
                  <div className="flex justify-between border-t border-slate-100 pt-2">
                    <span className="text-slate-500">
                      Venta: {formatUsd(c.salePriceUsd)}
                    </span>
                    <span className="text-sm font-bold text-slate-900 tabular-nums">
                      {formatUsd(c.amountUsd)}
                    </span>
                  </div>
                  {c.status === "Pagada" && (
                    <div className="text-[11px] font-medium text-emerald-700 tabular-nums">
                      Pagada el {c.paidAt ?? c.updatedAt.slice(0, 10)} · Ref:{" "}
                      <span className="font-mono">
                        {c.paymentReference ?? "—"}
                      </span>
                    </div>
                  )}
                  {c.status === "Aprobada para pago" && canRecord && (
                    <button
                      type="button"
                      onClick={() => {
                        setPayCommTargetId(c.id);
                        setPayCommDate(new Date().toISOString().slice(0, 10));
                        setPayCommRef("");
                      }}
                      className="min-h-[42px] w-full rounded-xl bg-slate-900 text-xs font-semibold text-white hover:bg-slate-800"
                    >
                      Marcar pagada
                    </button>
                  )}
                </article>
              );
            })}
          </div>

          <div className="hidden md:block overflow-x-auto rounded-2xl border border-slate-200 bg-white">
            <table className="w-full border-collapse text-left">
              <caption className="sr-only">
                Comisiones de vendedores por vehículo vendido
              </caption>
              <thead className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3.5">Vendedor</th>
                  <th className="px-4 py-3.5">Vehículo</th>
                  <th className="px-4 py-3.5 text-right">Precio de venta</th>
                  <th className="px-4 py-3.5 text-right">Comisión USD</th>
                  <th className="px-4 py-3.5">Estado</th>
                  <th className="px-4 py-3.5 text-right">Pago</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {visibleCommissions.map((c) => {
                  const veh = vehicleById.get(c.vehicleId);
                  return (
                    <tr key={c.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3.5 font-semibold text-slate-900">
                        {c.advisorName}
                      </td>
                      <td className="px-4 py-3.5 text-slate-700">
                        {veh
                          ? `${veh.brand} ${veh.model} (${veh.stockCode})`
                          : c.vehicleId}
                      </td>
                      <td className="px-4 py-3.5 text-right tabular-nums text-slate-700 whitespace-nowrap">
                        {formatUsd(c.salePriceUsd)}
                      </td>
                      <td className="px-4 py-3.5 text-right font-bold text-slate-900 tabular-nums whitespace-nowrap">
                        {formatUsd(c.amountUsd)}
                      </td>
                      <td className="px-4 py-3.5">
                        <span
                          className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${COMMISSION_STATUS_BADGE[c.status]}`}
                        >
                          {c.status}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 text-right whitespace-nowrap">
                        {c.status === "Pagada" ? (
                          <div className="text-[11px] text-emerald-700 tabular-nums">
                            <div>Pagada {c.paidAt ?? c.updatedAt.slice(0, 10)}</div>
                            <div className="font-mono text-[10px]">
                              Ref: {c.paymentReference ?? "—"}
                            </div>
                          </div>
                        ) : c.status === "Aprobada para pago" && canRecord ? (
                          <button
                            type="button"
                            onClick={() => {
                              setPayCommTargetId(c.id);
                              setPayCommDate(
                                new Date().toISOString().slice(0, 10)
                              );
                              setPayCommRef("");
                            }}
                            className="min-h-[36px] rounded-lg bg-slate-900 px-3 text-[11px] font-semibold text-white hover:bg-slate-800"
                          >
                            Marcar pagada
                          </button>
                        ) : (
                          <span className="text-[11px] text-slate-500 tabular-nums">
                            {c.updatedAt.slice(0, 10)}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* PESTAÑA 5: CONFIGURACIÓN Y POLÍTICAS */}
      {activeTab === "policy" && (
        <div className="space-y-4">
          <form
            onSubmit={handleSavePolicy}
            className="rounded-2xl border border-slate-200/80 bg-white p-5 space-y-5"
          >
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  Reglas de financiamiento, descuentos y tasa diaria
                </h2>
                <p className="text-xs text-slate-500">
                  Dueño y Gerente ajustan condiciones comerciales. Administración
                  puede actualizar la tasa del día.
                </p>
              </div>
              {!canEditPolicy && canRecord && (
                <button
                  type="button"
                  onClick={handleSaveExchangeOnly}
                  className="min-h-[44px] rounded-xl bg-slate-900 px-4 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  Guardar tasa del día
                </button>
              )}
            </div>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <label className="space-y-1 text-xs">
                <span className="font-semibold text-slate-700">
                  Tasa {state.policy.localCurrencyLabel}/USD del día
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
                  className="field-control min-h-[44px] w-full rounded-xl border border-slate-300 px-3 text-sm tabular-nums disabled:bg-slate-100"
                />
              </label>

              <label className="space-y-1 text-xs">
                <span className="font-semibold text-slate-700">
                  Inicial mínima (%)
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
                  className="field-control min-h-[44px] w-full rounded-xl border border-slate-300 px-3 text-sm tabular-nums disabled:bg-slate-100"
                />
              </label>

              <label className="space-y-1 text-xs">
                <span className="font-semibold text-slate-700">
                  Tasa de interés anual (%)
                </span>
                <input
                  type="number"
                  step="0.5"
                  min="0"
                  required
                  disabled={!canEditPolicy}
                  value={round2(toDecimal(policyForm.monthlyInterestRatePct).times(12))}
                  onChange={(e) => {
                    const annual = toDecimal(e.target.value);
                    setPolicyForm((prev) => ({
                      ...prev,
                      monthlyInterestRatePct: round2(annual.div(12)),
                    }));
                  }}
                  className="field-control min-h-[44px] w-full rounded-xl border border-slate-300 px-3 text-sm tabular-nums disabled:bg-slate-100"
                />
                <div className="text-[10px] text-slate-500 tabular-nums">
                  Equivale a {policyForm.monthlyInterestRatePct}% mensual
                </div>
              </label>

              <label className="space-y-1 text-xs">
                <span className="font-semibold text-slate-700">
                  Gastos de trámites (USD)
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
                  className="field-control min-h-[44px] w-full rounded-xl border border-slate-300 px-3 text-sm tabular-nums disabled:bg-slate-100"
                />
              </label>

              <label className="space-y-1 text-xs">
                <span className="font-semibold text-slate-700">
                  Descuento máximo vendedor (%)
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
                  className="field-control min-h-[44px] w-full rounded-xl border border-slate-300 px-3 text-sm tabular-nums disabled:bg-slate-100"
                />
              </label>

              <label className="space-y-1 text-xs">
                <span className="font-semibold text-slate-700">
                  Duración del apartado (horas)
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
                  className="field-control min-h-[44px] w-full rounded-xl border border-slate-300 px-3 text-sm tabular-nums disabled:bg-slate-100"
                />
              </label>

              <label className="space-y-1 text-xs">
                <span className="font-semibold text-slate-700">
                  Cálculo de comisión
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
                  className="field-control min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm disabled:bg-slate-100"
                >
                  <option value="percent">% sobre venta</option>
                  <option value="fixed">Monto fijo USD</option>
                </select>
              </label>

              {policyForm.commissionRuleType === "percent" ? (
                <label className="space-y-1 text-xs">
                  <span className="font-semibold text-slate-700">
                    Porcentaje vendedor (%)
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
                    className="field-control min-h-[44px] w-full rounded-xl border border-slate-300 px-3 text-sm tabular-nums disabled:bg-slate-100"
                  />
                </label>
              ) : (
                <label className="space-y-1 text-xs">
                  <span className="font-semibold text-slate-700">
                    Comisión fija (USD)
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
                    className="field-control min-h-[44px] w-full rounded-xl border border-slate-300 px-3 text-sm tabular-nums disabled:bg-slate-100"
                  />
                </label>
              )}
            </div>

            {canEditPolicy && (
              <div className="flex justify-end pt-2">
                <button
                  type="submit"
                  className="min-h-[44px] rounded-xl bg-slate-900 px-5 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  Guardar configuración
                </button>
              </div>
            )}
          </form>

          <div className="flex flex-col gap-3 rounded-2xl border border-slate-200/80 bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="text-xs font-bold text-slate-900">
                Datos de ejemplo del concesionario
              </div>
              <p className="text-xs text-slate-500">
                Si quieres volver a empezar desde cero, puedes restaurar la
                información de ejemplo inicial.
              </p>
            </div>
            <button
              type="button"
              onClick={onRequestResetExampleData}
              className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Restaurar datos de ejemplo</span>
            </button>
          </div>
        </div>
      )}

      {/* Modal: Registrar Pago */}
      <NativeDialog
        open={payOpen}
        onClose={() => setPayOpen(false)}
        title="Registrar pago recibido"
        subtitle="La tasa del día queda guardada en este recibo para evitar diferencias después."
      >
        <form onSubmit={handleSubmitPayment} className="space-y-4">
          <label className="block space-y-1 text-xs">
            <span className="font-semibold text-slate-700">
              Venta y cliente
            </span>
            <select
              required
              value={payOperationId}
              onChange={(e) => setPayOperationId(e.target.value)}
              className="field-control min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-xs"
            >
              {activeOperations.map((op) => {
                const veh = vehicleById.get(op.vehicleId);
                return (
                  <option key={op.id} value={op.id}>
                    {op.customerName} (
                    {veh ? `${veh.brand} ${veh.model}` : op.vehicleId})
                  </option>
                );
              })}
            </select>
          </label>

          {opBalanceSummary && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-[11px] text-slate-700 tabular-nums">
              <div>
                Requerido: <strong>{formatUsd(opBalanceSummary.requiredUsd)}</strong>{" "}
                · Confirmado:{" "}
                <strong className="text-emerald-700">
                  {formatUsd(opBalanceSummary.confirmedUsd)}
                </strong>{" "}
                · Saldo:{" "}
                <strong className="text-amber-800">
                  {formatUsd(opBalanceSummary.remainingUsd)}
                </strong>
              </div>
              {toDecimal(opBalanceSummary.remainingUsd).gt(0) && (
                <button
                  type="button"
                  onClick={() => {
                    setPayCurrency("USD");
                    setPayAmount(opBalanceSummary.remainingUsd);
                  }}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-900 hover:bg-slate-100"
                >
                  Usar saldo pendiente
                </button>
              )}
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-xs">
              <span className="font-semibold text-slate-700">Moneda</span>
              <select
                value={payCurrency}
                onChange={(e) =>
                  setPayCurrency(e.target.value === "LOCAL" ? "LOCAL" : "USD")
                }
                className="field-control min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-xs"
              >
                <option value="USD">Dólares (USD)</option>
                <option value="LOCAL">
                  Moneda local ({state.policy.localCurrencyLabel})
                </option>
              </select>
            </label>

            <label className="space-y-1 text-xs">
              <span className="font-semibold text-slate-700">
                Monto (
                {payCurrency === "LOCAL"
                  ? state.policy.localCurrencyLabel
                  : "USD"}
                )
              </span>
              <input
                type="number"
                step="0.01"
                min="1"
                required
                value={payAmount}
                onChange={(e) => setPayAmount(e.target.value)}
                className="field-control min-h-[44px] w-full rounded-xl border border-slate-300 px-3 text-xs tabular-nums"
              />
            </label>
          </div>

          <div className="rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-2.5 text-xs text-blue-950 tabular-nums">
            Equivalente acreditado:{" "}
            <strong>{formatUsd(previewConverted.amountUsd)}</strong> (tasa:{" "}
            <span>{previewConverted.rateApplied}</span>)
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-xs">
              <span className="font-semibold text-slate-700">
                Forma de pago
              </span>
              <select
                value={payMethod}
                onChange={(e) => setPayMethod(e.target.value)}
                className="field-control min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-xs"
              >
                <option value="Transferencia Bancaria">
                  Transferencia Bancaria
                </option>
                <option value="Zelle / USD">Zelle / USD</option>
                <option value="Efectivo en caja">Efectivo en caja</option>
                <option value="Pago Móvil / Punto">Pago Móvil / Punto</option>
              </select>
            </label>

            <label className="space-y-1 text-xs">
              <span className="font-semibold text-slate-700">
                Número de referencia
              </span>
              <input
                type="text"
                required
                value={payReference}
                onChange={(e) => setPayReference(e.target.value)}
                className="field-control min-h-[44px] w-full rounded-xl border border-slate-300 px-3 font-mono text-xs"
              />
            </label>
          </div>

          <label className="block space-y-1 text-xs">
            <span className="font-semibold text-slate-700">Concepto</span>
            <input
              type="text"
              required
              value={payConcept}
              onChange={(e) => setPayConcept(e.target.value)}
              className="field-control min-h-[44px] w-full rounded-xl border border-slate-300 px-3 text-xs"
            />
          </label>

          {canVerify && (
            <label className="flex min-h-[44px] cursor-pointer items-center gap-2.5 rounded-xl border border-slate-200 px-3 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={payAutoVerify}
                onChange={(e) => setPayAutoVerify(e.target.checked)}
                className="h-5 w-5 rounded border-slate-300 accent-slate-900"
              />
              <span>Confirmar ingreso en banco inmediatamente</span>
            </label>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setPayOpen(false)}
              className="min-h-[44px] rounded-xl border border-slate-200 px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="min-h-[44px] rounded-xl bg-slate-900 px-5 text-xs font-semibold text-white hover:bg-slate-800"
            >
              Guardar pago
            </button>
          </div>
        </form>
      </NativeDialog>

      {/* Modal: Motivo obligatorio para rechazar pago */}
      <NativeDialog
        open={rejectTargetPay !== null}
        onClose={() => setRejectTargetPay(null)}
        title="Indica el motivo del rechazo"
        subtitle={
          rejectTargetPay
            ? `${rejectTargetPay.concept} · ${formatUsd(rejectTargetPay.amountUsd)}`
            : undefined
        }
        maxWidthClass="md:max-w-md"
      >
        <form onSubmit={handleRejectPaymentSubmit} className="space-y-4">
          <div className="flex flex-wrap gap-1.5">
            {[
              "Fondos aún no acreditados en banco",
              "Referencia o comprobante inválido",
              "Monto recibido no coincide",
            ].map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setRejectReason(preset)}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
              >
                {preset}
              </button>
            ))}
          </div>

          <label className="block text-xs">
            <span className="font-semibold text-slate-700">
              Motivo del rechazo *
            </span>
            <input
              required
              minLength={3}
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="Ej. Transferencia no reflejada en cuenta"
              className="field-control mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 px-3 text-xs"
            />
          </label>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setRejectTargetPay(null)}
              className="min-h-[44px] rounded-xl border border-slate-200 px-4 text-xs font-semibold text-slate-700"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="min-h-[44px] rounded-xl bg-rose-600 px-4 text-xs font-semibold text-white hover:bg-rose-700"
            >
              Rechazar pago
            </button>
          </div>
        </form>
      </NativeDialog>

      {/* Modal: Confirmar Desembolso Bancario */}
      <NativeDialog
        open={confirmBankTarget !== null}
        onClose={() => setConfirmBankTarget(null)}
        title="Confirmar desembolso bancario"
        subtitle={
          confirmBankTarget
            ? `${confirmBankTarget.bankEntityName ?? "Banco"} · ${formatUsd(confirmBankTarget.amountUsd)}`
            : undefined
        }
        maxWidthClass="md:max-w-md"
      >
        <form onSubmit={handleConfirmBankSubmit} className="space-y-4">
          <label className="block text-xs">
            <span className="font-semibold text-slate-700">
              Referencia de liquidación bancaria *
            </span>
            <input
              required
              minLength={2}
              value={confirmBankRef}
              onChange={(e) => setConfirmBankRef(e.target.value)}
              placeholder="Ej. BNS-992841"
              className="field-control mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 px-3 font-mono text-xs"
            />
          </label>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setConfirmBankTarget(null)}
              className="min-h-[44px] rounded-xl border border-slate-200 px-4 text-xs font-semibold text-slate-700"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="min-h-[44px] rounded-xl bg-emerald-600 px-4 text-xs font-semibold text-white hover:bg-emerald-700"
            >
              Confirmar desembolso recibido
            </button>
          </div>
        </form>
      </NativeDialog>

      {/* Modal: Marcar Comisión Pagada */}
      <NativeDialog
        open={payCommTargetId !== null}
        onClose={() => setPayCommTargetId(null)}
        title="Registrar pago de comisión"
        subtitle="El vendedor verá de inmediato el estado Pagada y la referencia."
        maxWidthClass="md:max-w-md"
      >
        <form onSubmit={handlePayCommissionSubmit} className="space-y-4">
          <label className="block text-xs">
            <span className="font-semibold text-slate-700">Fecha de pago *</span>
            <input
              type="date"
              required
              value={payCommDate}
              onChange={(e) => setPayCommDate(e.target.value)}
              className="field-control mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 px-3 text-xs tabular-nums"
            />
          </label>
          <label className="block text-xs">
            <span className="font-semibold text-slate-700">
              Referencia de transferencia / pago *
            </span>
            <input
              required
              minLength={2}
              value={payCommRef}
              onChange={(e) => setPayCommRef(e.target.value)}
              placeholder="Ej. NOM-2026-041"
              className="field-control mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 px-3 font-mono text-xs"
            />
          </label>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setPayCommTargetId(null)}
              className="min-h-[44px] rounded-xl border border-slate-200 px-4 text-xs font-semibold text-slate-700"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="min-h-[44px] rounded-xl bg-slate-900 px-4 text-xs font-semibold text-white hover:bg-slate-800"
            >
              Marcar comisión pagada
            </button>
          </div>
        </form>
      </NativeDialog>
    </div>
  );
}
