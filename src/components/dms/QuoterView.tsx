"use client";

import { useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Lock,
  Printer,
  ShieldAlert,
  Timer,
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
import {
  closeSaleOperationService,
  requestDiscountApprovalService,
  reserveVehicleService,
} from "@/lib/dms/service";
import type { DmsModule, DmsState, UserProfile } from "@/lib/dms/types";

interface QuoterViewProps {
  state: DmsState;
  currentUser: UserProfile;
  preselectedVehicleId: string | null;
  preselectedLeadId: string | null;
  onNavigate: (mod: DmsModule) => void;
  onNotify: (msg: string, isErr?: boolean) => void;
}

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
  const [paymentMode, setPaymentMode] = useState<"Contado" | "Financiado">(
    "Financiado"
  );
  const [discountPct, setDiscountPct] = useState("0");
  const [downPaymentOverride, setDownPaymentOverride] = useState<string | null>(
    null
  );
  const [months, setMonths] = useState<number>(state.policy.defaultMonths);
  const [paymentCurrency, setPaymentCurrency] = useState<"USD" | "LOCAL">("USD");
  const [paymentMethod, setPaymentMethod] = useState("Transferencia USD");
  const [paymentRef, setPaymentRef] = useState("");
  const [discountReason, setDiscountReason] = useState("");
  const [copiedWa, setCopiedWa] = useState(false);

  const activeLead = scopedLeads.find((l) => l.id === selectedLeadId) ?? null;

  const effectiveCustomerName =
    customerName || activeLead?.customerName || "";
  const effectiveCustomerPhone =
    customerPhone || activeLead?.phone || "";

  const isReservedByAnother = Boolean(
    selectedVehicle &&
      selectedVehicle.status === "Reservado" &&
      currentUser.role !== "owner" &&
      currentUser.role !== "manager" &&
      selectedVehicle.reservedByAdvisorId !== currentUser.advisorId
  );

  const isAlreadyReserved = selectedVehicle?.status === "Reservado";

  const calc = useMemo(() => {
    if (!selectedVehicle) {
      return {
        basePrice: "0.00",
        discountUsd: "0.00",
        adminFeeUsd: "0.00",
        finalPriceUsd: "0.00",
        minDownUsd: "0.00",
        downUsd: "0.00",
        financedUsd: "0.00",
        monthlyQuotaUsd: "0.00",
        downBelowMin: false,
      };
    }

    const base = toDecimal(selectedVehicle.listPriceUsd);
    const dPct = Decimal.max(0, toDecimal(discountPct));
    const discUsd = base.times(dPct).div(100);
    const adminFee = toDecimal(state.policy.adminFeeUsd);
    const finalPrice = base.minus(discUsd).plus(adminFee);
    const minDown = finalPrice
      .times(toDecimal(state.policy.minDownPaymentPct))
      .div(100);

    const chosenDown =
      downPaymentOverride !== null
        ? toDecimal(downPaymentOverride)
        : minDown.toDecimalPlaces(0, Decimal.ROUND_CEIL);

    const downUsd =
      paymentMode === "Contado"
        ? finalPrice
        : Decimal.min(finalPrice, Decimal.max(0, chosenDown));
    const financed =
      paymentMode === "Contado"
        ? new Decimal(0)
        : Decimal.max(0, finalPrice.minus(downUsd));

    const monthlyQuotaUsd =
      paymentMode === "Financiado"
        ? calcMonthlyInstallment(
            financed.toString(),
            months,
            state.policy.monthlyInterestRatePct
          )
        : "0.00";

    return {
      basePrice: round2(base),
      discountUsd: round2(discUsd),
      adminFeeUsd: round2(adminFee),
      finalPriceUsd: round2(finalPrice),
      minDownUsd: round2(minDown),
      downUsd: round2(downUsd),
      financedUsd: round2(financed),
      monthlyQuotaUsd,
      downBelowMin:
        paymentMode === "Financiado" && chosenDown.lt(minDown),
    };
  }, [
    selectedVehicle,
    discountPct,
    state.policy,
    downPaymentOverride,
    paymentMode,
    months,
  ]);

  const approvedRequest = useMemo(() => {
    if (!selectedVehicle) return null;
    const advId = currentUser.advisorId ?? "adv-1";
    return (
      state.discountRequests.find(
        (r) =>
          r.vehicleId === selectedVehicle.id &&
          r.advisorId === advId &&
          r.status === "Aprobada"
      ) ?? null
    );
  }, [state.discountRequests, selectedVehicle, currentUser.advisorId]);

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

  const handleReserve = () => {
    if (!selectedVehicle) return;
    try {
      reserveVehicleService(currentUser, {
        vehicleId: selectedVehicle.id,
        leadId: selectedLeadId || null,
        discountPct,
      });
      onNotify(
        `Unidad ${selectedVehicle.stockCode} reservada por ${state.policy.reservationHours} horas (Anti-doble venta activo).`
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Reserva bloqueada", true);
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
      onNotify(
        "Solicitud de descuento enviada a Gerencia / Dirección y auditada."
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Error enviando solicitud", true);
    }
  };

  const handleCloseSale = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedVehicle) return;
    try {
      const opId = closeSaleOperationService(currentUser, {
        vehicleId: selectedVehicle.id,
        leadId: selectedLeadId || null,
        customerName: effectiveCustomerName,
        customerDoc,
        customerPhone: effectiveCustomerPhone,
        paymentMode,
        discountPct,
        downPaymentUsd: calc.downUsd,
        months,
        paymentCurrency,
        paymentMethod,
        paymentReference: paymentRef,
      });
      setCustomerName("");
      setCustomerDoc("");
      setCustomerPhone("");
      setPaymentRef("");
      setDownPaymentOverride(null);
      setDiscountPct("0");
      onNotify(
        `Operación ${opId} creada en "Vendido (En Trámite)". Pago enviado a verificación de Finanzas.`
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Operación bloqueada", true);
    }
  };

  const handleCopyWhatsApp = async () => {
    if (!selectedVehicle) return;
    const localPrice = formatLocal(
      usdToLocal(calc.finalPriceUsd, state.policy.exchangeRateLocalPerUsd),
      state.policy.localCurrencyLabel
    );
    const lines = [
      `*Cotización Formal — ${state.dealershipName}*`,
      `Vehículo: ${selectedVehicle.brand} ${selectedVehicle.model} (${selectedVehicle.year})`,
      `Modalidad: ${paymentMode}`,
      `Total (incluye gastos adm.): *${formatUsd(calc.finalPriceUsd)}* (${localPrice} @ tasa ${state.policy.exchangeRateLocalPerUsd})`,
    ];
    if (paymentMode === "Financiado") {
      lines.push(
        `Inicial (${state.policy.minDownPaymentPct}% mín.): ${formatUsd(calc.downUsd)}`
      );
      lines.push(
        `Plan: *${months} cuotas de ${formatUsd(calc.monthlyQuotaUsd)}/mes*`
      );
    }
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setCopiedWa(true);
      setTimeout(() => setCopiedWa(false), 2000);
    } catch {
      onNotify("No se pudo copiar al portapapeles.", true);
    }
  };

  return (
    <div className="grid gap-5 lg:grid-cols-12">
      {/* Formulario de Cotización */}
      <form
        onSubmit={handleCloseSale}
        className="no-print lg:col-span-7 rounded-2xl border border-zinc-200 bg-white p-5 shadow-xs space-y-4"
      >
        <div>
          <h1 className="font-display text-lg font-bold text-zinc-900">
            Cotizador Blindado y Simulador de Financiamiento
          </h1>
          <p className="text-xs text-zinc-500">
            Tope descuento vendedor: <strong>{state.policy.maxDiscountPct}%</strong> · Inicial mínima:{" "}
            <strong>{state.policy.minDownPaymentPct}%</strong> · Tasa mensual:{" "}
            <strong>{state.policy.monthlyInterestRatePct}%</strong>.
          </p>
        </div>

        {/* Selector de Unidad */}
        <label className="block text-xs">
          <span className="font-semibold text-zinc-700">Unidad a Cotizar / Reservar *</span>
          <select
            value={selectedVehicle?.id ?? ""}
            onChange={(e) => {
              setManualVehicleId(e.target.value);
              setDownPaymentOverride(null);
            }}
            className="mt-1 w-full rounded-xl border border-zinc-300 bg-white px-3 py-2 text-xs font-semibold"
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
          <div className="flex items-start gap-2.5 rounded-xl border border-sky-300 bg-sky-50 p-3 text-xs text-sky-950">
            <Timer className="mt-0.5 h-4 w-4 shrink-0 text-sky-700" />
            <div>
              <div className="font-bold">
                Regla Anti-Doble Venta: Unidad actualmente RESERVADA
              </div>
              <div className="mt-0.5 text-[11px]">
                Reservada por <strong>{selectedVehicle.reservedByName}</strong> hasta{" "}
                {selectedVehicle.reservedUntil?.slice(0, 16).replace("T", " ")}.{" "}
                {isReservedByAnother
                  ? "Está bloqueada para que otros vendedores no puedan reservarla ni venderla."
                  : "Pertenece a tu usuario / rol autorizado para cerrar venta."}
              </div>
            </div>
          </div>
        )}

        {/* Modalidad y Descuento */}
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="text-xs">
            <span className="font-semibold text-zinc-700">Modalidad</span>
            <select
              value={paymentMode}
              onChange={(e) =>
                setPaymentMode(e.target.value as "Contado" | "Financiado")
              }
              className="mt-1 w-full rounded-xl border border-zinc-300 bg-white px-3 py-2 text-xs font-semibold"
            >
              <option value="Financiado">Financiado</option>
              <option value="Contado">Contado</option>
            </select>
          </label>

          <label className="text-xs">
            <span className="font-semibold text-zinc-700">
              Descuento (%) · Tope {state.policy.maxDiscountPct}%
            </span>
            <input
              type="number"
              step="0.5"
              min="0"
              max="25"
              value={discountPct}
              onChange={(e) => setDiscountPct(e.target.value)}
              className="mt-1 w-full rounded-xl border border-zinc-300 px-3 py-2 font-mono text-xs font-bold tabular-nums"
            />
          </label>

          {paymentMode === "Financiado" && (
            <label className="text-xs">
              <span className="font-semibold text-zinc-700">Plazo (Meses)</span>
              <select
                value={months}
                onChange={(e) => setMonths(Number(e.target.value))}
                className="mt-1 w-full rounded-xl border border-zinc-300 bg-white px-3 py-2 text-xs font-semibold"
              >
                {state.policy.allowedMonths.map((m) => (
                  <option key={m} value={m}>
                    {m} meses
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>

        {/* Bloqueo de Descuento fuera de política */}
        {discountBlocked && (
          <div className="rounded-xl border border-red-300 bg-red-50 p-3.5 space-y-2.5">
            <div className="flex items-start gap-2 text-xs font-bold text-red-900">
              <Lock className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
              <span>
                Emisión bloqueada: {discountPct}% supera el tope máximo permitido (
                {state.policy.maxDiscountPct}%). Solicita aprobación a Gerencia / Dueño.
              </span>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                value={discountReason}
                onChange={(e) => setDiscountReason(e.target.value)}
                placeholder="Justificación comercial para Gerencia..."
                className="flex-1 rounded-xl border border-red-200 bg-white px-3 py-2 text-xs"
              />
              <button
                type="button"
                onClick={handleRequestApproval}
                className="rounded-xl bg-red-700 px-4 py-2 text-xs font-bold text-white hover:bg-red-800"
              >
                Solicitar Aprobación
              </button>
            </div>
          </div>
        )}

        {approvedRequest && toDecimal(discountPct).gt(toDecimal(state.policy.maxDiscountPct)) && !discountBlocked && (
          <div className="flex items-center gap-2 rounded-xl border border-emerald-300 bg-emerald-50 p-2.5 text-xs font-semibold text-emerald-900">
            <CheckCircle2 className="h-4 w-4 text-emerald-700" />
            <span>
              Descuento excepcional aprobado ({approvedRequest.requestedPct}%) por{" "}
              {approvedRequest.reviewedByName}.
            </span>
          </div>
        )}

        {paymentMode === "Financiado" && (
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-xs">
              <span className="font-semibold text-zinc-700">
                Inicial USD (mín. {formatUsd(calc.minDownUsd)})
              </span>
              <input
                type="number"
                step="0.01"
                min="0"
                value={calc.downUsd}
                onChange={(e) => setDownPaymentOverride(e.target.value)}
                className="mt-1 w-full rounded-xl border border-zinc-300 px-3 py-2 font-mono text-xs font-bold tabular-nums"
              />
              {calc.downBelowMin && (
                <span className="mt-1 block text-[11px] font-semibold text-red-600">
                  Por debajo del mínimo autorizado ({state.policy.minDownPaymentPct}%).
                </span>
              )}
            </label>
            <div className="rounded-xl border border-zinc-200 bg-[#f4f3ef] px-3 py-2 text-xs flex flex-col justify-center">
              <span className="text-zinc-500">Monto a Financiar</span>
              <span className="font-mono text-sm font-bold tabular-nums text-zinc-900">
                {formatUsd(calc.financedUsd)}
              </span>
            </div>
          </div>
        )}

        {/* Cliente y Lead vinculado */}
        <div className="border-t border-zinc-100 pt-3 space-y-3">
          <label className="block text-xs">
            <span className="font-semibold text-zinc-700">Vincular Lead del CRM (opcional)</span>
            <select
              value={selectedLeadId}
              onChange={(e) => setSelectedLeadId(e.target.value)}
              className="mt-1 w-full rounded-xl border border-zinc-300 bg-white px-3 py-2 text-xs"
            >
              <option value="">Cliente nuevo directo / Sin vincular</option>
              {scopedLeads
                .filter((l) => l.stage !== "Perdido" && l.stage !== "Cerrado Ganado")
                .map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.customerName} ({l.stage})
                  </option>
                ))}
            </select>
          </label>

          <div className="grid gap-3 sm:grid-cols-3">
            <label className="text-xs">
              <span className="font-semibold text-zinc-700">Comprador *</span>
              <input
                required
                value={effectiveCustomerName}
                onChange={(e) => setCustomerName(e.target.value)}
                className="field-control mt-1 w-full rounded-xl border border-zinc-300 px-3 py-2 text-xs"
              />
            </label>
            <label className="text-xs">
              <span className="font-semibold text-zinc-700">Cédula / RIF</span>
              <input
                value={customerDoc}
                onChange={(e) => setCustomerDoc(e.target.value)}
                placeholder="V-18.500.210"
                className="mt-1 w-full rounded-xl border border-zinc-300 px-3 py-2 font-mono text-xs"
              />
            </label>
            <label className="text-xs">
              <span className="font-semibold text-zinc-700">WhatsApp *</span>
              <input
                required
                value={effectiveCustomerPhone}
                onChange={(e) => setCustomerPhone(e.target.value)}
                placeholder="+58 414-..."
                className="field-control mt-1 w-full rounded-xl border border-zinc-300 px-3 py-2 text-xs"
              />
            </label>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <label className="text-xs">
              <span className="font-semibold text-zinc-700">Moneda Pago Inicial</span>
              <select
                value={paymentCurrency}
                onChange={(e) =>
                  setPaymentCurrency(e.target.value as "USD" | "LOCAL")
                }
                className="mt-1 w-full rounded-xl border border-zinc-300 bg-white px-2.5 py-2 text-xs font-semibold"
              >
                <option value="USD">Dólares (USD)</option>
                <option value="LOCAL">
                  {state.policy.localCurrencyLabel} (Tasa {state.policy.exchangeRateLocalPerUsd})
                </option>
              </select>
            </label>
            <label className="text-xs">
              <span className="font-semibold text-zinc-700">Método</span>
              <input
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value)}
                className="mt-1 w-full rounded-xl border border-zinc-300 px-3 py-2 text-xs"
              />
            </label>
            <label className="text-xs">
              <span className="font-semibold text-zinc-700">Comprobante / Ref.</span>
              <input
                value={paymentRef}
                onChange={(e) => setPaymentRef(e.target.value)}
                placeholder="TRF-00123"
                className="mt-1 w-full rounded-xl border border-zinc-300 px-3 py-2 font-mono text-xs"
              />
            </label>
          </div>
        </div>

        {/* Botones de Acción */}
        <div className="flex flex-wrap items-center gap-2 pt-2">
          <button
            type="button"
            disabled={!selectedVehicle || isAlreadyReserved || discountBlocked}
            onClick={handleReserve}
            className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-900 bg-white px-4 py-2.5 text-xs font-bold text-zinc-900 hover:bg-zinc-100 disabled:opacity-40"
          >
            <Timer className="h-4 w-4" />
            <span>Reservar ({state.policy.reservationHours}h)</span>
          </button>

          <button
            type="submit"
            disabled={
              !selectedVehicle ||
              isReservedByAnother ||
              discountBlocked ||
              calc.downBelowMin
            }
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#ff8400] px-5 py-2.5 text-xs font-bold text-zinc-950 hover:bg-[#e97800] disabled:opacity-40"
          >
            <CheckCircle2 className="h-4 w-4" />
            <span>Cerrar Venta (Enviar a Finanzas)</span>
          </button>
        </div>
      </form>

      {/* Vista Previa Cotización Profesional */}
      <aside className="lg:col-span-5 space-y-4">
        {selectedVehicle && (
          <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-xs space-y-4">
            <div className="flex items-start justify-between border-b border-zinc-100 pb-3">
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wide text-zinc-400">
                  Cotización Oficial · {state.dealershipName}
                </div>
                <h2 className="mt-0.5 font-display text-base font-bold text-zinc-900">
                  {selectedVehicle.brand} {selectedVehicle.model} ({selectedVehicle.year})
                </h2>
                <p className="text-xs text-zinc-500">
                  {selectedVehicle.version} · VIN {selectedVehicle.vin}
                </p>
              </div>
              <span className="rounded-lg bg-[#f4f3ef] px-2 py-1 font-mono text-[11px] font-bold">
                {selectedVehicle.stockCode}
              </span>
            </div>

            <div className="rounded-2xl bg-[#18181b] p-4 text-white">
              {paymentMode === "Financiado" ? (
                <>
                  <div className="text-[11px] text-zinc-400">
                    Cuota Mensual Estimada ({months} meses @ {state.policy.monthlyInterestRatePct}%/m)
                  </div>
                  <div className="mt-1 font-display text-3xl font-bold tabular-nums text-[#ff8400]">
                    {formatUsd(calc.monthlyQuotaUsd)}
                    <span className="ml-1 text-xs font-normal text-zinc-300">/ mes</span>
                  </div>
                  <div className="mt-1 font-mono text-xs tabular-nums text-zinc-300">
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
              ) : (
                <>
                  <div className="text-[11px] text-zinc-400">
                    Total Contado (con gastos administrativos)
                  </div>
                  <div className="mt-1 font-display text-3xl font-bold tabular-nums text-[#ff8400]">
                    {formatUsd(calc.finalPriceUsd)}
                  </div>
                  <div className="mt-1 font-mono text-xs tabular-nums text-zinc-300">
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
                <dt className="text-zinc-500">Precio base unidad</dt>
                <dd className="font-mono font-semibold tabular-nums">
                  {formatUsd(calc.basePrice)}
                </dd>
              </div>
              {Number(calc.discountUsd) > 0 && (
                <div className="flex justify-between text-emerald-700">
                  <dt>Descuento ({discountPct}%)</dt>
                  <dd className="font-mono font-semibold tabular-nums">
                    -{formatUsd(calc.discountUsd)}
                  </dd>
                </div>
              )}
              <div className="flex justify-between">
                <dt className="text-zinc-500">Gastos administrativos y gestoría</dt>
                <dd className="font-mono font-semibold tabular-nums">
                  +{formatUsd(calc.adminFeeUsd)}
                </dd>
              </div>
              <div className="flex justify-between border-t border-zinc-200 pt-2 font-bold text-zinc-900">
                <dt>Total Operación</dt>
                <dd className="font-mono tabular-nums">{formatUsd(calc.finalPriceUsd)}</dd>
              </div>
              {paymentMode === "Financiado" && (
                <div className="flex justify-between text-zinc-700">
                  <dt>Inicial requerida hoy</dt>
                  <dd className="font-mono font-bold tabular-nums">
                    {formatUsd(calc.downUsd)}
                  </dd>
                </div>
              )}
            </dl>

            <div className="no-print flex flex-wrap gap-2 pt-2">
              <button
                type="button"
                disabled={discountBlocked}
                onClick={() => void handleCopyWhatsApp()}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-40"
              >
                <Copy className="h-3.5 w-3.5" />
                <span>{copiedWa ? "Copiado para WhatsApp" : "Copiar WhatsApp"}</span>
              </button>

              <button
                type="button"
                disabled={discountBlocked}
                onClick={() => window.print()}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-zinc-300 bg-white px-3.5 py-2 text-xs font-semibold text-zinc-800 hover:bg-zinc-100 disabled:opacity-40"
              >
                <Printer className="h-3.5 w-3.5" />
                <span>PDF</span>
              </button>
            </div>

            {currentUser.role !== "sales" && (
              <div className="no-print rounded-xl border border-zinc-200 bg-[#f4f3ef] p-3 text-[11px] text-zinc-600 flex items-center justify-between">
                <span>¿Deseas revisar pagos o entregas?</span>
                <button
                  type="button"
                  onClick={() => onNavigate("delivery")}
                  className="font-bold text-zinc-900 underline"
                >
                  Ir a Compuerta de Entrega
                </button>
              </div>
            )}

            {isReservedByAnother && (
              <div className="no-print flex items-center gap-2 rounded-xl bg-amber-50 p-2.5 text-[11px] text-amber-900">
                <ShieldAlert className="h-4 w-4 shrink-0 text-amber-700" />
                <span>Esta unidad está bloqueada por reserva activa de otro vendedor.</span>
              </div>
            )}

            {calc.downBelowMin && (
              <div className="no-print flex items-center gap-2 rounded-xl bg-red-50 p-2.5 text-[11px] text-red-700">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>Ajusta la inicial para alcanzar el {state.policy.minDownPaymentPct}% mínimo.</span>
              </div>
            )}
          </div>
        )}
      </aside>
    </div>
  );
}
