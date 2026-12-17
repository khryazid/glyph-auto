"use client";

import { useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Building2,
  CarFront,
  CheckCircle2,
  ChevronDown,
  Copy,
  Lock,
  Plus,
  Printer,
  ShieldAlert,
  Timer,
  Unlock,
} from "lucide-react";
import Decimal from "decimal.js";
import {
  calcMonthlyInstallment,
  formatLocal,
  formatUsd,
  round2,
  toDecimal,
  usdToLocal,
} from "@/lib/dms/money";
import { canReleaseReservation } from "@/lib/dms/rbac";
import {
  closeSaleOperationService,
  releaseReservationService,
  requestDiscountApprovalService,
  reserveVehicleService,
} from "@/lib/dms/service";
import type {
  DmsModule,
  DmsState,
  PaymentMode,
  SaleExtraItem,
  UserProfile,
} from "@/lib/dms/types";

interface QuoterViewProps {
  state: DmsState;
  currentUser: UserProfile;
  preselectedVehicleId: string | null;
  preselectedLeadId: string | null;
  onNavigate: (mod: DmsModule) => void;
  onNotify: (msg: string, isErr?: boolean) => void;
}

const PRESET_EXTRAS = [
  { id: "ext-tint", label: "Papel ahumado", defaultUsd: "180" },
  { id: "ext-gps", label: "Rastreador GPS", defaultUsd: "250" },
  { id: "ext-ins", label: "Póliza de seguro", defaultUsd: "650" },
];

const QUICK_BANKS = ["Banesco", "Banco Provincial", "Mercantil", "Bancamiga"];

export function QuoterView({
  state,
  currentUser,
  preselectedVehicleId,
  preselectedLeadId,
  onNavigate,
  onNotify,
}: QuoterViewProps) {
  const quotableVehicles = useMemo(
    () =>
      state.vehicles.filter(
        (v) => v.status === "Disponible" || v.status === "Reservado"
      ),
    [state.vehicles]
  );

  const [manualVehicleId, setManualVehicleId] = useState<string>("");
  const selectedVehicle = useMemo(() => {
    const preferred = manualVehicleId || preselectedVehicleId;
    return (
      quotableVehicles.find((v) => v.id === preferred) ??
      quotableVehicles.find((v) => v.status === "Disponible") ??
      quotableVehicles[0] ??
      null
    );
  }, [quotableVehicles, preselectedVehicleId, manualVehicleId]);

  const scopedLeads = useMemo(() => {
    if (currentUser.role === "sales" && currentUser.advisorId) {
      return state.leads.filter((l) => l.advisorId === currentUser.advisorId);
    }
    return state.leads;
  }, [state.leads, currentUser.role, currentUser.advisorId]);

  const [selectedLeadId, setSelectedLeadId] = useState<string>(
    preselectedLeadId ?? ""
  );
  const [customerName, setCustomerName] = useState("");
  const [customerDoc, setCustomerDoc] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [paymentMode, setPaymentMode] =
    useState<PaymentMode>("Crédito directo");
  const [bankEntityName, setBankEntityName] = useState("Banesco");
  const [discountPct, setDiscountPct] = useState("0");
  const [downPaymentOverride, setDownPaymentOverride] = useState<string | null>(
    null
  );
  const [months, setMonths] = useState<number>(state.policy.defaultMonths);

  // Adicionales opcionales
  const [extrasOpen, setExtrasOpen] = useState(false);
  const [enabledExtras, setEnabledExtras] = useState<Record<string, boolean>>(
    {}
  );
  const [extraAmounts, setExtraAmounts] = useState<Record<string, string>>({
    "ext-tint": "180",
    "ext-gps": "250",
    "ext-ins": "650",
  });
  const [customExtraLabel, setCustomExtraLabel] = useState("");
  const [customExtraAmount, setCustomExtraAmount] = useState("");

  // Carro en parte de pago (Retoma)
  const [tradeInOpen, setTradeInOpen] = useState(false);
  const [tradeInEnabled, setTradeInEnabled] = useState(false);
  const [tiBrand, setTiBrand] = useState("");
  const [tiModel, setTiModel] = useState("");
  const [tiYear, setTiYear] = useState("2021");
  const [tiVin, setTiVin] = useState("");
  const [tiPlate, setTiPlate] = useState("");
  const [tiKm, setTiKm] = useState("45000");
  const [tiValueUsd, setTiValueUsd] = useState("");

  const [paymentCurrency, setPaymentCurrency] = useState<"USD" | "LOCAL">(
    "USD"
  );
  const [paymentMethod, setPaymentMethod] = useState("Transferencia USD");
  const [paymentRef, setPaymentRef] = useState("");
  const [paidTodayOverride, setPaidTodayOverride] = useState<string | null>(
    null
  );

  const [discountReason, setDiscountReason] = useState("");
  const [copiedWa, setCopiedWa] = useState(false);
  const [buyerOpen, setBuyerOpen] = useState(Boolean(preselectedLeadId));
  const buyerFormRef = useRef<HTMLFormElement>(null);

  const activeLead = scopedLeads.find((l) => l.id === selectedLeadId) ?? null;
  const effectiveCustomerName =
    customerName || activeLead?.customerName || "";
  const effectiveCustomerPhone = customerPhone || activeLead?.phone || "";

  const isReservedByAnother = Boolean(
    selectedVehicle &&
      selectedVehicle.status === "Reservado" &&
      currentUser.role !== "owner" &&
      currentUser.role !== "manager" &&
      selectedVehicle.reservedByAdvisorId !== currentUser.advisorId
  );

  const isAlreadyReserved = selectedVehicle?.status === "Reservado";
  const canReleaseCurrent = Boolean(
    selectedVehicle &&
      isAlreadyReserved &&
      canReleaseReservation(
        currentUser.role,
        selectedVehicle,
        currentUser.advisorId
      )
  );

  const activeExtrasList: SaleExtraItem[] = useMemo(() => {
    const items: SaleExtraItem[] = [];
    for (const preset of PRESET_EXTRAS) {
      if (enabledExtras[preset.id]) {
        const amt = toDecimal(extraAmounts[preset.id] ?? preset.defaultUsd);
        if (amt.gt(0)) {
          items.push({
            id: preset.id,
            label: preset.label,
            amountUsd: round2(amt),
          });
        }
      }
    }
    if (customExtraLabel.trim() && toDecimal(customExtraAmount).gt(0)) {
      items.push({
        id: "ext-custom",
        label: customExtraLabel.trim(),
        amountUsd: round2(customExtraAmount),
      });
    }
    return items;
  }, [enabledExtras, extraAmounts, customExtraLabel, customExtraAmount]);

  const calc = useMemo(() => {
    if (!selectedVehicle) {
      return {
        basePrice: "0.00",
        discountUsd: "0.00",
        extrasTotalUsd: "0.00",
        adminFeeUsd: "0.00",
        finalPriceUsd: "0.00",
        tradeInUsd: "0.00",
        minDownUsd: "0.00",
        maxDownUsd: "0.00",
        downUsd: "0.00",
        downPct: "0",
        clientCashDueTodayUsd: "0.00",
        financedUsd: "0.00",
        monthlyQuotaUsd: "0.00",
        downBelowMin: false,
        tradeInExceedsDown: false,
        tradeInExceedsTotal: false,
      };
    }

    const base = toDecimal(selectedVehicle.listPriceUsd);
    const dPct = Decimal.max(0, toDecimal(discountPct));
    const discUsd = base.times(dPct).div(100);
    const extrasTotal = activeExtrasList.reduce(
      (acc, ex) => acc.plus(toDecimal(ex.amountUsd)),
      new Decimal(0)
    );
    const adminFee = toDecimal(state.policy.adminFeeUsd);
    const finalPrice = base.minus(discUsd).plus(extrasTotal).plus(adminFee);

    const minDown = finalPrice
      .times(toDecimal(state.policy.minDownPaymentPct))
      .div(100);
    const maxDown = finalPrice.times("0.85");

    const chosenDown =
      downPaymentOverride !== null
        ? toDecimal(downPaymentOverride)
        : minDown.toDecimalPlaces(0, Decimal.ROUND_CEIL);

    const downUsd =
      paymentMode === "Contado"
        ? finalPrice
        : Decimal.min(finalPrice, Decimal.max(0, chosenDown));

    const tradeInDec = tradeInEnabled
      ? Decimal.max(0, toDecimal(tiValueUsd))
      : new Decimal(0);

    const clientCashDue = Decimal.max(0, downUsd.minus(tradeInDec));
    const financed =
      paymentMode === "Contado"
        ? new Decimal(0)
        : Decimal.max(0, finalPrice.minus(downUsd));

    const monthlyQuotaUsd =
      paymentMode === "Crédito directo"
        ? calcMonthlyInstallment(
            financed.toString(),
            months,
            state.policy.monthlyInterestRatePct
          )
        : "0.00";

    const downPct = finalPrice.gt(0)
      ? downUsd.div(finalPrice).times(100).toDecimalPlaces(0).toFixed(0)
      : "0";

    return {
      basePrice: round2(base),
      discountUsd: round2(discUsd),
      extrasTotalUsd: round2(extrasTotal),
      adminFeeUsd: round2(adminFee),
      finalPriceUsd: round2(finalPrice),
      tradeInUsd: round2(tradeInDec),
      minDownUsd: minDown.toDecimalPlaces(0, Decimal.ROUND_CEIL).toFixed(0),
      maxDownUsd: maxDown.toDecimalPlaces(0, Decimal.ROUND_FLOOR).toFixed(0),
      downUsd: round2(downUsd),
      downPct,
      clientCashDueTodayUsd: round2(clientCashDue),
      financedUsd: round2(financed),
      monthlyQuotaUsd,
      downBelowMin: paymentMode !== "Contado" && chosenDown.lt(minDown),
      tradeInExceedsDown:
        tradeInEnabled &&
        paymentMode !== "Contado" &&
        tradeInDec.gt(downUsd),
      tradeInExceedsTotal: tradeInEnabled && tradeInDec.gte(finalPrice),
    };
  }, [
    selectedVehicle,
    discountPct,
    activeExtrasList,
    state.policy,
    downPaymentOverride,
    paymentMode,
    tradeInEnabled,
    tiValueUsd,
    months,
  ]);

  const approvedRequest = useMemo(() => {
    if (!selectedVehicle) return null;
    const advId = currentUser.advisorId ?? currentUser.id;
    return (
      state.discountRequests.find(
        (r) =>
          r.vehicleId === selectedVehicle.id &&
          r.advisorId === advId &&
          r.status === "Aprobada"
      ) ?? null
    );
  }, [
    state.discountRequests,
    selectedVehicle,
    currentUser.advisorId,
    currentUser.id,
  ]);

  const pendingRequest = useMemo(() => {
    if (!selectedVehicle) return null;
    const advId = currentUser.advisorId ?? currentUser.id;
    return (
      state.discountRequests.find(
        (r) =>
          r.vehicleId === selectedVehicle.id &&
          r.advisorId === advId &&
          r.status === "Pendiente"
      ) ?? null
    );
  }, [
    state.discountRequests,
    selectedVehicle,
    currentUser.advisorId,
    currentUser.id,
  ]);

  const exceedsPolicyDiscount = toDecimal(discountPct).gt(
    toDecimal(state.policy.maxDiscountPct)
  );
  const discountBlocked =
    exceedsPolicyDiscount &&
    currentUser.role !== "owner" &&
    currentUser.role !== "manager" &&
    !(
      approvedRequest &&
      toDecimal(approvedRequest.requestedPct).gte(toDecimal(discountPct))
    );

  const defaultPaidToday =
    paymentCurrency === "LOCAL"
      ? usdToLocal(
          calc.clientCashDueTodayUsd,
          state.policy.exchangeRateLocalPerUsd
        )
      : calc.clientCashDueTodayUsd;
  const effectivePaidToday =
    paidTodayOverride !== null ? paidTodayOverride : defaultPaidToday;

  const handleReserve = () => {
    if (!selectedVehicle) return;
    try {
      reserveVehicleService(currentUser, {
        vehicleId: selectedVehicle.id,
        leadId: selectedLeadId || null,
        discountPct,
      });
      onNotify(
        `Vehículo ${selectedVehicle.stockCode} apartado por ${state.policy.reservationHours} horas.`
      );
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "No se pudo apartar el vehículo.",
        true
      );
    }
  };

  const handleReleaseReservation = () => {
    if (!selectedVehicle) return;
    try {
      releaseReservationService(currentUser, selectedVehicle.id);
      onNotify(
        `Apartado de ${selectedVehicle.stockCode} liberado: vuelve a estar Disponible.`
      );
    } catch (err) {
      onNotify(
        err instanceof Error
          ? err.message
          : "No se pudo liberar el apartado.",
        true
      );
    }
  };

  const handleRequestApproval = () => {
    if (!selectedVehicle) return;
    try {
      requestDiscountApprovalService(currentUser, {
        vehicleId: selectedVehicle.id,
        leadId: selectedLeadId || null,
        requestedPct: discountPct,
        reason: discountReason,
      });
      setDiscountReason("");
      onNotify("Solicitud de descuento enviada a Gerencia y Dirección.");
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "Error enviando solicitud.",
        true
      );
    }
  };

  const handleCloseSale = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedVehicle) return;
    if (
      !buyerOpen ||
      !effectiveCustomerName.trim() ||
      !effectiveCustomerPhone.trim()
    ) {
      setBuyerOpen(true);
      if (buyerFormRef.current) {
        const reduced =
          typeof window !== "undefined" &&
          window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        buyerFormRef.current.scrollIntoView({
          behavior: reduced ? "auto" : "smooth",
          block: "center",
        });
      }
      onNotify(
        "Completa el nombre y WhatsApp del comprador para confirmar la venta.",
        true
      );
      return;
    }

    if (tradeInEnabled) {
      if (!tiBrand.trim() || !tiModel.trim() || !tiVin.trim() || !tiValueUsd) {
        setTradeInOpen(true);
        onNotify(
          "Completa marca, modelo, serial (VIN) y valor acordado del carro en retoma.",
          true
        );
        return;
      }
    }

    try {
      const opId = closeSaleOperationService(currentUser, {
        vehicleId: selectedVehicle.id,
        leadId: selectedLeadId || null,
        customerName: effectiveCustomerName,
        customerDoc,
        customerPhone: effectiveCustomerPhone,
        paymentMode,
        bankEntityName:
          paymentMode === "Banco / Financiera" ? bankEntityName : undefined,
        discountPct,
        downPaymentUsd: calc.downUsd,
        months,
        extras: activeExtrasList,
        tradeIn: tradeInEnabled
          ? {
              brand: tiBrand,
              model: tiModel,
              year: Number(tiYear) || 2021,
              vin: tiVin,
              plate: tiPlate,
              mileageKm: Number(tiKm) || 0,
              agreedValueUsd: tiValueUsd,
            }
          : null,
        initialPaidTodayOriginal: effectivePaidToday,
        paymentCurrency,
        paymentMethod,
        paymentReference: paymentRef,
      });
      setCustomerName("");
      setCustomerDoc("");
      setCustomerPhone("");
      setPaymentRef("");
      setDownPaymentOverride(null);
      setPaidTodayOverride(null);
      setDiscountPct("0");
      setEnabledExtras({});
      setCustomExtraLabel("");
      setCustomExtraAmount("");
      setTradeInEnabled(false);
      setTradeInOpen(false);
      setTiBrand("");
      setTiModel("");
      setTiVin("");
      setTiPlate("");
      setTiValueUsd("");
      onNotify(
        paymentMode === "Banco / Financiera"
          ? `Venta ${opId} registrada. Inicial y desembolso bancario pasaron a Administración.`
          : `Venta ${opId} registrada. Pasó a Administración y Taller.`
      );
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "No se pudo confirmar la venta.",
        true
      );
    }
  };

  const handleCopyWhatsApp = async () => {
    if (!selectedVehicle) return;
    const localPrice = formatLocal(
      usdToLocal(calc.finalPriceUsd, state.policy.exchangeRateLocalPerUsd),
      state.policy.localCurrencyLabel
    );
    const lines = [
      `*Cotización — ${state.dealershipName}*`,
      `Vehículo: ${selectedVehicle.brand} ${selectedVehicle.model} (${selectedVehicle.year})`,
      `Modalidad: ${paymentMode}`,
      `Total operación: *${formatUsd(calc.finalPriceUsd)}* (${localPrice} a tasa ${state.policy.exchangeRateLocalPerUsd})`,
    ];
    if (activeExtrasList.length > 0) {
      lines.push(
        `Extras incluidos: ${activeExtrasList.map((e) => `${e.label} (${formatUsd(e.amountUsd)})`).join(", ")}`
      );
    }
    if (tradeInEnabled && toDecimal(calc.tradeInUsd).gt(0)) {
      lines.push(
        `Retoma (${tiBrand} ${tiModel} ${tiYear}): -${formatUsd(calc.tradeInUsd)}`
      );
      lines.push(
        `Neto a pagar hoy por cliente: *${formatUsd(calc.clientCashDueTodayUsd)}*`
      );
    }
    if (paymentMode === "Crédito directo") {
      lines.push(`Inicial acordada (${calc.downPct}%): ${formatUsd(calc.downUsd)}`);
      lines.push(
        `Plan: *${months} cuotas mensuales de ${formatUsd(calc.monthlyQuotaUsd)}*`
      );
    } else if (paymentMode === "Banco / Financiera") {
      lines.push(`Inicial del cliente (${calc.downPct}%): ${formatUsd(calc.downUsd)}`);
      lines.push(
        `Financia ${bankEntityName || "Banco"}: *${formatUsd(calc.financedUsd)}*`
      );
    }

    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setCopiedWa(true);
      onNotify("Propuesta copiada lista para pegar en WhatsApp.");
      setTimeout(() => setCopiedWa(false), 2500);
    } catch {
      onNotify("No se pudo copiar al portapapeles en este navegador.", true);
    }
  };

  return (
    <div className="grid gap-4 md:grid-cols-12 md:grid-rows-[auto_1fr] md:items-start pb-24 md:pb-0 print:block print:pb-0">
      {/* Bloque 1: Controles de vehículo, extras, retoma, modalidad e inicial */}
      <section className="no-print md:col-span-6 lg:col-span-7 md:col-start-1 md:row-start-1 rounded-2xl border border-slate-200/80 bg-white p-4 sm:p-5 space-y-4">
        <div>
          <h1 className="font-display text-lg font-bold text-slate-900">
            Cotizador y simulador en vivo
          </h1>
          <p className="text-xs text-slate-500">
            Calcula contado, crédito directo o financiamiento con banco al
            instante. Tope vendedor:{" "}
            <strong>{state.policy.maxDiscountPct}%</strong>.
          </p>
        </div>

        <label className="block text-xs">
          <span className="font-semibold text-slate-700">
            Vehículo a cotizar o apartar *
          </span>
          <select
            value={selectedVehicle?.id ?? ""}
            onChange={(e) => {
              setManualVehicleId(e.target.value);
              setDownPaymentOverride(null);
              setPaidTodayOverride(null);
            }}
            className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold"
          >
            {quotableVehicles.map((v) => (
              <option key={v.id} value={v.id}>
                [{v.stockCode}] {v.brand} {v.model} ({v.year}) — {v.status} ·{" "}
                {formatUsd(v.listPriceUsd)}
              </option>
            ))}
          </select>
        </label>

        {isAlreadyReserved && selectedVehicle && (
          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between rounded-xl border border-blue-200 bg-blue-50/80 p-3.5 text-xs text-slate-800">
            <div className="flex items-start gap-2.5">
              <Timer className="mt-0.5 h-4 w-4 shrink-0 text-blue-800" />
              <div>
                <div className="font-bold text-blue-950">
                  Vehículo actualmente apartado
                </div>
                <div className="mt-0.5 text-[11px] text-slate-700">
                  Apartado por <strong>{selectedVehicle.reservedByName}</strong>{" "}
                  hasta{" "}
                  {selectedVehicle.reservedUntil?.slice(0, 16).replace("T", " ")}
                  .{" "}
                  {isReservedByAnother
                    ? "No está disponible para otros vendedores."
                    : "Puedes cerrar esta venta o liberar el apartado."}
                </div>
              </div>
            </div>
            {canReleaseCurrent && (
              <button
                type="button"
                onClick={handleReleaseReservation}
                className="inline-flex min-h-[38px] shrink-0 items-center justify-center gap-1.5 rounded-xl border border-blue-300 bg-white px-3 text-xs font-semibold text-blue-900 hover:bg-blue-100"
              >
                <Unlock className="h-3.5 w-3.5" />
                Liberar apartado
              </button>
            )}
          </div>
        )}

        {/* Descuento aprobado o pendiente del vendedor */}
        {approvedRequest && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-300 bg-emerald-50 p-3 text-xs">
            <span className="font-semibold text-emerald-950">
              Gerencia aprobó hasta <strong>-{approvedRequest.requestedPct}%</strong> de descuento en este vehículo.
            </span>
            <button
              type="button"
              onClick={() => setDiscountPct(approvedRequest.requestedPct)}
              className="min-h-[36px] rounded-xl bg-emerald-700 px-3 text-xs font-semibold text-white hover:bg-emerald-800"
            >
              Aplicar {approvedRequest.requestedPct}%
            </button>
          </div>
        )}
        {!approvedRequest && pendingRequest && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
            Solicitud de <strong>-{pendingRequest.requestedPct}%</strong> enviada; esperando aprobación de Gerencia.
          </div>
        )}

        {/* 3 Modalidades reales de pago + Descuento */}
        <div className="space-y-3">
          <div className="text-xs">
            <span className="font-semibold text-slate-700">Modalidad de venta</span>
            <div className="mt-1 grid grid-cols-3 gap-1.5 rounded-xl bg-slate-100 p-1">
              {(
                [
                  "Contado",
                  "Crédito directo",
                  "Banco / Financiera",
                ] as const
              ).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => {
                    setPaymentMode(mode);
                    setPaidTodayOverride(null);
                  }}
                  className={`min-h-[40px] rounded-lg px-2 text-[11px] sm:text-xs font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400/60 ${
                    paymentMode === mode
                      ? "bg-white text-slate-900 shadow-2xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {mode}
                </button>
              ))}
            </div>
          </div>

          <label className="block text-xs sm:max-w-xs">
            <span className="font-semibold text-slate-700">
              Descuento (%) · Tope {state.policy.maxDiscountPct}%
            </span>
            <input
              type="number"
              step="0.5"
              min="0"
              max="25"
              value={discountPct}
              onChange={(e) => setDiscountPct(e.target.value)}
              className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 px-3 text-xs font-bold tabular-nums"
            />
          </label>
        </div>

        {/* Controles para Crédito directo o Banco / Financiera */}
        {paymentMode !== "Contado" && (
          <div className="space-y-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
            {paymentMode === "Banco / Financiera" && (
              <div className="space-y-2 text-xs">
                <label className="block">
                  <span className="flex items-center gap-1.5 font-semibold text-slate-700">
                    <Building2 className="h-3.5 w-3.5 text-slate-600" />
                    Banco o entidad financiera *
                  </span>
                  <input
                    value={bankEntityName}
                    onChange={(e) => setBankEntityName(e.target.value)}
                    placeholder="Ej. Banesco, Provincial, Mercantil..."
                    className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold"
                  />
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {QUICK_BANKS.map((bank) => (
                    <button
                      key={bank}
                      type="button"
                      onClick={() => setBankEntityName(bank)}
                      className={`min-h-[32px] rounded-lg border px-2.5 text-[11px] font-semibold ${
                        bankEntityName === bank
                          ? "border-slate-900 bg-slate-900 text-white"
                          : "border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                      }`}
                    >
                      {bank}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {paymentMode === "Crédito directo" && (
              <div className="text-xs">
                <span className="font-semibold text-slate-700">
                  Plazo de financiamiento (meses)
                </span>
                <div className="mt-2 grid grid-cols-4 gap-2">
                  {state.policy.allowedMonths.map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setMonths(m)}
                      className={`min-h-[44px] rounded-xl border text-xs font-bold tabular-nums transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400/60 ${
                        months === m
                          ? "border-slate-900 bg-slate-900 text-white"
                          : "border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
                      }`}
                    >
                      {m} m
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-700">
                  Inicial ({calc.downPct}% del total · mínimo{" "}
                  {state.policy.minDownPaymentPct}%)
                </span>
                <span className="font-bold text-slate-900 tabular-nums">
                  {formatUsd(calc.downUsd)}
                </span>
              </div>

              <input
                type="range"
                aria-label="Deslizar monto inicial en dólares"
                min={Number(calc.minDownUsd) || 0}
                max={Math.max(
                  Number(calc.minDownUsd) + 100,
                  Number(calc.maxDownUsd) || 1000
                )}
                step={100}
                value={Math.round(Number(calc.downUsd))}
                onChange={(e) => {
                  setDownPaymentOverride(e.target.value);
                  setPaidTodayOverride(null);
                }}
                className="w-full accent-slate-900 h-2 cursor-pointer"
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 items-center pt-1">
                <input
                  type="number"
                  min={0}
                  step="50"
                  aria-label="Monto de inicial en USD"
                  value={
                    downPaymentOverride !== null
                      ? downPaymentOverride
                      : Number(calc.downUsd).toFixed(0)
                  }
                  onChange={(e) => {
                    setDownPaymentOverride(e.target.value);
                    setPaidTodayOverride(null);
                  }}
                  className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-xs font-bold tabular-nums"
                />
                <div className="rounded-xl bg-white border border-slate-200 px-3 py-2 text-[11px] text-slate-600 tabular-nums">
                  {paymentMode === "Banco / Financiera"
                    ? "Desembolsa el banco:"
                    : "Saldo financiado:"}{" "}
                  <strong className="text-slate-900 tabular-nums">
                    {formatUsd(calc.financedUsd)}
                  </strong>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Bloque colapsable: Adicionales opcionales */}
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <button
            type="button"
            aria-expanded={extrasOpen}
            onClick={() => setExtrasOpen((prev) => !prev)}
            className="flex min-h-[48px] w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left text-xs hover:bg-slate-50"
          >
            <div className="flex items-center gap-2 font-bold text-slate-900">
              <Plus className="h-4 w-4 text-slate-500" />
              <span>Agregar extras o servicios</span>
              {toDecimal(calc.extrasTotalUsd).gt(0) && (
                <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold tabular-nums text-emerald-800">
                  +{formatUsd(calc.extrasTotalUsd)}
                </span>
              )}
            </div>
            <ChevronDown
              className={`h-4 w-4 text-slate-500 transition-transform ${
                extrasOpen ? "rotate-180" : ""
              }`}
            />
          </button>

          {extrasOpen && (
            <div className="border-t border-slate-100 p-3.5 space-y-2.5 text-xs">
              {PRESET_EXTRAS.map((preset) => {
                const checked = Boolean(enabledExtras[preset.id]);
                return (
                  <div
                    key={preset.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2"
                  >
                    <label className="flex flex-1 cursor-pointer items-center gap-2.5">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => {
                          setEnabledExtras((prev) => ({
                            ...prev,
                            [preset.id]: e.target.checked,
                          }));
                          setPaidTodayOverride(null);
                        }}
                        className="h-4 w-4 rounded border-slate-300 accent-slate-900"
                      />
                      <span className="font-semibold text-slate-800">
                        {preset.label}
                      </span>
                    </label>
                    <input
                      type="number"
                      min="1"
                      step="10"
                      aria-label={`Monto USD de ${preset.label}`}
                      value={extraAmounts[preset.id] ?? preset.defaultUsd}
                      onChange={(e) =>
                        setExtraAmounts((prev) => ({
                          ...prev,
                          [preset.id]: e.target.value,
                        }))
                      }
                      className="min-h-[36px] w-24 rounded-lg border border-slate-300 bg-white px-2 text-right text-xs font-bold tabular-nums"
                    />
                  </div>
                );
              })}

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 pt-1">
                <input
                  value={customExtraLabel}
                  onChange={(e) => setCustomExtraLabel(e.target.value)}
                  placeholder="Otro servicio adicional..."
                  className="min-h-[40px] sm:col-span-2 rounded-xl border border-slate-300 px-3 text-xs"
                />
                <input
                  type="number"
                  min="0"
                  step="10"
                  value={customExtraAmount}
                  onChange={(e) => setCustomExtraAmount(e.target.value)}
                  placeholder="Monto USD"
                  className="min-h-[40px] rounded-xl border border-slate-300 px-3 text-xs font-bold tabular-nums"
                />
              </div>
            </div>
          )}
        </div>

        {/* Bloque colapsable: Carro en parte de pago / Retoma */}
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <button
            type="button"
            aria-expanded={tradeInOpen}
            onClick={() => setTradeInOpen((prev) => !prev)}
            className="flex min-h-[48px] w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left text-xs hover:bg-slate-50"
          >
            <div className="flex items-center gap-2 font-bold text-slate-900">
              <CarFront className="h-4 w-4 text-slate-500" />
              <span>¿El cliente entrega un carro en parte de pago?</span>
              {tradeInEnabled && toDecimal(calc.tradeInUsd).gt(0) && (
                <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-bold tabular-nums text-blue-900">
                  -{formatUsd(calc.tradeInUsd)}
                </span>
              )}
            </div>
            <ChevronDown
              className={`h-4 w-4 text-slate-500 transition-transform ${
                tradeInOpen ? "rotate-180" : ""
              }`}
            />
          </button>

          {tradeInOpen && (
            <div className="border-t border-slate-100 p-3.5 space-y-3 text-xs">
              <label className="flex min-h-[40px] cursor-pointer items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-3 font-semibold text-slate-800">
                <input
                  type="checkbox"
                  checked={tradeInEnabled}
                  onChange={(e) => {
                    setTradeInEnabled(e.target.checked);
                    setPaidTodayOverride(null);
                  }}
                  className="h-4 w-4 rounded border-slate-300 accent-slate-900"
                />
                <span>
                  Aplicar vehículo en parte de pago (se creará automáticamente en
                  Taller)
                </span>
              </label>

              {tradeInEnabled && (
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <label>
                    <span className="font-semibold text-slate-700">Marca *</span>
                    <input
                      value={tiBrand}
                      onChange={(e) => setTiBrand(e.target.value)}
                      placeholder="Ej. Nordic"
                      className="mt-1 min-h-[40px] w-full rounded-xl border border-slate-300 px-3 text-xs"
                    />
                  </label>
                  <label>
                    <span className="font-semibold text-slate-700">Modelo *</span>
                    <input
                      value={tiModel}
                      onChange={(e) => setTiModel(e.target.value)}
                      placeholder="Ej. Sedán Touring"
                      className="mt-1 min-h-[40px] w-full rounded-xl border border-slate-300 px-3 text-xs"
                    />
                  </label>
                  <label>
                    <span className="font-semibold text-slate-700">Año</span>
                    <input
                      type="number"
                      value={tiYear}
                      onChange={(e) => setTiYear(e.target.value)}
                      className="mt-1 min-h-[40px] w-full rounded-xl border border-slate-300 px-3 text-xs tabular-nums"
                    />
                  </label>
                  <label>
                    <span className="font-semibold text-slate-700">
                      Valor acordado (USD) *
                    </span>
                    <input
                      type="number"
                      min="1"
                      step="50"
                      value={tiValueUsd}
                      onChange={(e) => {
                        setTiValueUsd(e.target.value);
                        setPaidTodayOverride(null);
                      }}
                      placeholder="Ej. 8500"
                      className="mt-1 min-h-[40px] w-full rounded-xl border border-slate-300 px-3 text-xs font-bold tabular-nums"
                    />
                  </label>
                  <label>
                    <span className="font-semibold text-slate-700">
                      Serial de carrocería (VIN) *
                    </span>
                    <input
                      value={tiVin}
                      onChange={(e) => setTiVin(e.target.value)}
                      placeholder="Ej. 9GA77RET210000888"
                      className="mt-1 min-h-[40px] w-full rounded-xl border border-slate-300 px-3 font-mono text-xs uppercase"
                    />
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <label>
                      <span className="font-semibold text-slate-700">Placa</span>
                      <input
                        value={tiPlate}
                        onChange={(e) => setTiPlate(e.target.value)}
                        placeholder="AE512KL"
                        className="mt-1 min-h-[40px] w-full rounded-xl border border-slate-300 px-2.5 font-mono text-xs uppercase"
                      />
                    </label>
                    <label>
                      <span className="font-semibold text-slate-700">Km</span>
                      <input
                        type="number"
                        value={tiKm}
                        onChange={(e) => setTiKm(e.target.value)}
                        className="mt-1 min-h-[40px] w-full rounded-xl border border-slate-300 px-2.5 text-xs tabular-nums"
                      />
                    </label>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Bloqueo de Descuento fuera de límite */}
        {discountBlocked && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 p-3.5 space-y-2.5">
            <div className="flex items-start gap-2 text-xs font-bold text-rose-900">
              <Lock className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
              <span>
                El descuento de {discountPct}% supera el máximo permitido (
                {state.policy.maxDiscountPct}%). Solicita autorización a
                Gerencia para continuar.
              </span>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                value={discountReason}
                onChange={(e) => setDiscountReason(e.target.value)}
                placeholder="Motivo del descuento para Gerencia..."
                className="min-h-[44px] flex-1 rounded-xl border border-rose-200 bg-white px-3 text-xs"
              />
              <button
                type="button"
                onClick={handleRequestApproval}
                className="min-h-[44px] rounded-xl bg-rose-700 px-4 text-xs font-semibold text-white hover:bg-rose-800"
              >
                Solicitar autorización
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Bloque 2: Tarjeta de Resumen / Propuesta (inmediatamente debajo en móvil, pegajosa en PC, limpia al imprimir) */}
      <aside className="md:col-span-6 lg:col-span-5 md:col-start-7 lg:col-start-8 md:row-start-1 md:row-span-2 md:sticky md:top-20 space-y-4 print:static print:w-full">
        {selectedVehicle && (
          <div className="rounded-2xl border border-slate-200/80 bg-white p-4 sm:p-5 space-y-4 print:border-0 print:p-0">
            <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-3">
              <div className="min-w-0">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                  Propuesta · {state.dealershipName} ({state.dealershipRif})
                </div>
                <h2 className="mt-0.5 font-display text-base font-bold text-slate-900">
                  {selectedVehicle.brand} {selectedVehicle.model} (
                  {selectedVehicle.year})
                </h2>
                <p className="text-xs text-slate-500">
                  {selectedVehicle.version} · Serial{" "}
                  <span className="font-mono">{selectedVehicle.vin}</span>
                </p>
                {effectiveCustomerName && (
                  <p className="mt-1 text-xs font-semibold text-slate-700">
                    Para: {effectiveCustomerName}
                  </p>
                )}
              </div>
              <span className="shrink-0 rounded-lg bg-slate-100 px-2 py-1 font-mono text-[11px] font-bold text-slate-800">
                {selectedVehicle.stockCode}
              </span>
            </div>

            <div className="rounded-2xl bg-slate-900 p-4 text-white">
              {paymentMode === "Crédito directo" ? (
                <>
                  <div className="text-[11px] text-slate-300">
                    Cuota mensual estimada ({months} meses)
                  </div>
                  <div className="mt-1 font-display text-3xl font-bold tabular-nums text-white">
                    {formatUsd(calc.monthlyQuotaUsd)}
                    <span className="ml-1 text-xs font-normal text-slate-300">
                      / mes
                    </span>
                  </div>
                  <div className="mt-1 text-xs tabular-nums text-slate-300">
                    {formatLocal(
                      usdToLocal(
                        calc.monthlyQuotaUsd,
                        state.policy.exchangeRateLocalPerUsd
                      ),
                      state.policy.localCurrencyLabel
                    )}{" "}
                    (Tasa {state.policy.exchangeRateLocalPerUsd})
                  </div>
                </>
              ) : paymentMode === "Banco / Financiera" ? (
                <>
                  <div className="text-[11px] text-slate-300">
                    Desembolso de {bankEntityName || "Banco / Financiera"}
                  </div>
                  <div className="mt-1 font-display text-3xl font-bold tabular-nums text-white">
                    {formatUsd(calc.financedUsd)}
                  </div>
                  <div className="mt-1 text-xs tabular-nums text-slate-300">
                    Inicial del cliente: {formatUsd(calc.downUsd)} (Sin cuotas en
                    concesionario)
                  </div>
                </>
              ) : (
                <>
                  <div className="text-[11px] text-slate-300">
                    Total operación de contado
                  </div>
                  <div className="mt-1 font-display text-3xl font-bold tabular-nums text-white">
                    {formatUsd(calc.finalPriceUsd)}
                  </div>
                  <div className="mt-1 text-xs tabular-nums text-slate-300">
                    {formatLocal(
                      usdToLocal(
                        calc.finalPriceUsd,
                        state.policy.exchangeRateLocalPerUsd
                      ),
                      state.policy.localCurrencyLabel
                    )}
                  </div>
                </>
              )}
            </div>

            <dl className="space-y-2 text-xs">
              <div className="flex justify-between">
                <dt className="text-slate-500">Precio base del vehículo</dt>
                <dd className="font-semibold tabular-nums">
                  {formatUsd(calc.basePrice)}
                </dd>
              </div>
              {Number(calc.discountUsd) > 0 && (
                <div className="flex justify-between text-emerald-700">
                  <dt>Descuento ({discountPct}%)</dt>
                  <dd className="font-semibold tabular-nums">
                    -{formatUsd(calc.discountUsd)}
                  </dd>
                </div>
              )}
              {activeExtrasList.map((ex) => (
                <div key={ex.id} className="flex justify-between text-slate-700">
                  <dt>Extra: {ex.label}</dt>
                  <dd className="font-semibold tabular-nums">
                    +{formatUsd(ex.amountUsd)}
                  </dd>
                </div>
              ))}
              <div className="flex justify-between">
                <dt className="text-slate-500">Gastos de gestión y trámites</dt>
                <dd className="font-semibold tabular-nums">
                  +{formatUsd(calc.adminFeeUsd)}
                </dd>
              </div>
              <div className="flex justify-between border-t border-slate-200 pt-2 font-bold text-slate-900">
                <dt>Total operación</dt>
                <dd className="tabular-nums">{formatUsd(calc.finalPriceUsd)}</dd>
              </div>
              {paymentMode !== "Contado" && (
                <div className="flex justify-between text-slate-700">
                  <dt>Inicial acordada ({calc.downPct}%)</dt>
                  <dd className="font-bold tabular-nums">
                    {formatUsd(calc.downUsd)}
                  </dd>
                </div>
              )}
              {tradeInEnabled && toDecimal(calc.tradeInUsd).gt(0) && (
                <div className="flex justify-between text-blue-800">
                  <dt>
                    Menos retoma ({tiBrand || "Vehículo"} {tiModel} {tiYear})
                  </dt>
                  <dd className="font-bold tabular-nums">
                    -{formatUsd(calc.tradeInUsd)}
                  </dd>
                </div>
              )}
              {(paymentMode !== "Contado" ||
                (tradeInEnabled && toDecimal(calc.tradeInUsd).gt(0))) && (
                <div className="flex justify-between rounded-xl bg-slate-50 px-3 py-2 font-bold text-slate-900">
                  <dt>Dinero a pagar hoy por cliente</dt>
                  <dd className="tabular-nums">
                    {formatUsd(calc.clientCashDueTodayUsd)}
                  </dd>
                </div>
              )}
            </dl>

            <div className="hidden print:block border-t border-slate-200 pt-3 text-[11px] text-slate-500">
              Cotización emitida por {currentUser.name} · {state.city} · Tasa
              referencial {state.policy.exchangeRateLocalPerUsd}{" "}
              {state.policy.localCurrencyLabel}/USD. Válida sujeta a
              disponibilidad del vehículo.
            </div>

            <div className="no-print flex flex-wrap gap-2 pt-2">
              <button
                type="button"
                disabled={discountBlocked}
                onClick={() => void handleCopyWhatsApp()}
                className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-40 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400/60"
              >
                <Copy className="h-4 w-4" />
                <span>
                  {copiedWa ? "Copiado para WhatsApp" : "Enviar por WhatsApp"}
                </span>
              </button>

              <button
                type="button"
                disabled={discountBlocked}
                onClick={() => window.print()}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-40 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400/60"
              >
                <Printer className="h-4 w-4" />
                <span>Imprimir</span>
              </button>
            </div>

            {currentUser.role !== "sales" && (
              <div className="no-print rounded-xl border border-slate-200 bg-slate-50 p-3 text-[11px] text-slate-600 flex items-center justify-between">
                <span>¿Revisar pagos o entrega de carros vendidos?</span>
                <button
                  type="button"
                  onClick={() => onNavigate("delivery")}
                  className="font-bold text-blue-900 underline"
                >
                  Ir a Entregas
                </button>
              </div>
            )}

            {isReservedByAnother && (
              <div className="no-print flex items-center gap-2 rounded-xl bg-amber-50 p-3 text-[11px] text-amber-900">
                <ShieldAlert className="h-4 w-4 shrink-0 text-amber-700" />
                <span>
                  Este vehículo está apartado por otro vendedor y no puede
                  cerrarse.
                </span>
              </div>
            )}

            {calc.downBelowMin && (
              <div className="no-print flex items-center gap-2 rounded-xl bg-rose-50 p-3 text-[11px] text-rose-700">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>
                  Sube la inicial al menos al {state.policy.minDownPaymentPct}%.
                </span>
              </div>
            )}

            {(calc.tradeInExceedsDown || calc.tradeInExceedsTotal) && (
              <div className="no-print flex items-center gap-2 rounded-xl bg-rose-50 p-3 text-[11px] text-rose-700">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>
                  {calc.tradeInExceedsTotal
                    ? "La retoma no puede igualar o superar el total de la operación."
                    : "La retoma supera la inicial acordada. Sube la inicial o selecciona Contado."}
                </span>
              </div>
            )}
          </div>
        )}
      </aside>

      {/* Bloque 3: Sección colapsable de datos del comprador y primer pago */}
      <form
        id="quoter-sale-form"
        ref={buyerFormRef}
        noValidate
        onSubmit={handleCloseSale}
        className="no-print md:col-span-6 lg:col-span-7 md:col-start-1 md:row-start-2 rounded-2xl border border-slate-200/80 bg-white overflow-hidden"
      >
        <button
          type="button"
          aria-expanded={buyerOpen}
          onClick={() => setBuyerOpen((prev) => !prev)}
          className="flex min-h-[56px] w-full items-center justify-between gap-3 px-4 sm:px-5 py-3.5 text-left hover:bg-slate-50/70 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400/60"
        >
          <div className="min-w-0">
            <div className="text-xs sm:text-sm font-bold text-slate-900">
              ¿El cliente va a apartar o comprar hoy?
            </div>
            <div className="text-[11px] text-slate-500">
              Completa sus datos y primer pago
              {effectiveCustomerName ? ` · ${effectiveCustomerName}` : ""}
            </div>
          </div>
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-600">
            <ChevronDown
              className={`h-4 w-4 transition-transform duration-200 ${
                buyerOpen ? "rotate-180" : ""
              }`}
            />
          </span>
        </button>

        {buyerOpen && (
          <div className="border-t border-slate-100 p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                Datos del comprador y primer abono
              </span>
              <select
                aria-label="Cargar datos de un cliente guardado"
                value={selectedLeadId}
                onChange={(e) => setSelectedLeadId(e.target.value)}
                className="min-h-[40px] w-full sm:w-auto rounded-xl border border-slate-200 bg-slate-50 px-3 text-[11px] font-semibold text-slate-700"
              >
                <option value="">-- Cliente nuevo o sin ficha --</option>
                {scopedLeads
                  .filter((l) => l.stage !== "Perdido")
                  .map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.customerName} ({l.phone})
                    </option>
                  ))}
              </select>
            </div>

            <div className="grid grid-cols-1 gap-3 xl:grid-cols-3">
              <label className="text-xs">
                <span className="font-semibold text-slate-700">Comprador *</span>
                <input
                  required
                  value={effectiveCustomerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  className="field-control mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 px-3 text-xs"
                />
              </label>
              <label className="text-xs">
                <span className="font-semibold text-slate-700">
                  Cédula / RIF
                </span>
                <input
                  value={customerDoc}
                  onChange={(e) => setCustomerDoc(e.target.value)}
                  placeholder="V-18.500.210"
                  className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 px-3 font-mono text-xs"
                />
              </label>
              <label className="text-xs">
                <span className="font-semibold text-slate-700">WhatsApp *</span>
                <input
                  required
                  value={effectiveCustomerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  placeholder="+58 414-..."
                  className="field-control mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 px-3 text-xs"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 gap-3 xl:grid-cols-4">
              <label className="text-xs">
                <span className="font-semibold text-slate-700">
                  Moneda de pago
                </span>
                <select
                  value={paymentCurrency}
                  onChange={(e) => {
                    setPaymentCurrency(e.target.value as "USD" | "LOCAL");
                    setPaidTodayOverride(null);
                  }}
                  className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-2.5 text-xs font-semibold"
                >
                  <option value="USD">Dólares (USD)</option>
                  <option value="LOCAL">
                    {state.policy.localCurrencyLabel} (Tasa{" "}
                    {state.policy.exchangeRateLocalPerUsd})
                  </option>
                </select>
              </label>
              <label className="text-xs">
                <span className="font-semibold text-slate-700">
                  Abona hoy ({paymentCurrency === "LOCAL" ? state.policy.localCurrencyLabel : "USD"})
                </span>
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={effectivePaidToday}
                  onChange={(e) => setPaidTodayOverride(e.target.value)}
                  className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 px-3 text-xs font-bold tabular-nums"
                />
              </label>
              <label className="text-xs">
                <span className="font-semibold text-slate-700">
                  Forma de pago
                </span>
                <input
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value)}
                  className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 px-3 text-xs"
                />
              </label>
              <label className="text-xs">
                <span className="font-semibold text-slate-700">
                  Referencia del pago
                </span>
                <input
                  value={paymentRef}
                  onChange={(e) => setPaymentRef(e.target.value)}
                  placeholder="TRF-00123"
                  className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 px-3 font-mono text-xs"
                />
              </label>
            </div>
          </div>
        )}

        {/* Acciones en Tablet y PC: 1 botón primario + 1 secundario */}
        <div className="hidden md:flex flex-wrap items-center gap-2.5 border-t border-slate-100 px-4 sm:px-5 py-3.5 bg-slate-50/50">
          <button
            type="submit"
            disabled={
              !selectedVehicle ||
              isReservedByAnother ||
              discountBlocked ||
              calc.downBelowMin ||
              calc.tradeInExceedsDown ||
              calc.tradeInExceedsTotal
            }
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-slate-900 px-5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-40 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400/60"
          >
            <CheckCircle2 className="h-4 w-4" />
            <span>Confirmar venta</span>
          </button>

          <button
            type="button"
            disabled={!selectedVehicle || isAlreadyReserved || discountBlocked}
            onClick={handleReserve}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-40 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400/60"
          >
            <Timer className="h-4 w-4" />
            <span>Apartar ({state.policy.reservationHours}h)</span>
          </button>
        </div>
      </form>

      {/* Barra fija inferior en Celular (<768px) sobre la navegación (h-16) */}
      {selectedVehicle && (
        <div className="no-print fixed bottom-16 inset-x-0 z-20 border-t border-slate-200 bg-white/95 px-3 py-2 backdrop-blur md:hidden">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[10px] leading-tight text-slate-500">
                {paymentMode === "Crédito directo"
                  ? `Cuota (${months}m)`
                  : paymentMode === "Banco / Financiera"
                    ? "Inicial neta hoy"
                    : "Neto contado"}
              </div>
              <div className="text-sm font-bold text-slate-900 tabular-nums">
                {paymentMode === "Crédito directo"
                  ? `${formatUsd(calc.monthlyQuotaUsd)}/m`
                  : formatUsd(calc.clientCashDueTodayUsd)}
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                disabled={isAlreadyReserved || discountBlocked}
                onClick={handleReserve}
                className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 disabled:opacity-40 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400/60"
              >
                Apartar
              </button>
              <button
                type="submit"
                form="quoter-sale-form"
                disabled={
                  isReservedByAnother ||
                  discountBlocked ||
                  calc.downBelowMin ||
                  calc.tradeInExceedsDown ||
                  calc.tradeInExceedsTotal
                }
                className="min-h-[44px] rounded-xl bg-slate-900 px-3.5 text-xs font-semibold text-white disabled:opacity-40 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400/60"
              >
                Confirmar venta
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
