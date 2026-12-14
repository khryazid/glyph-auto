"use client";

import { useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  CreditCard,
  MessageCircle,
  Printer,
} from "lucide-react";
import Decimal from "decimal.js";
import {
  calcSaleSummary,
  calcUnitRealCost,
  convertCurrencyToUsd,
  formatCop,
  formatUsd,
  formatVes,
  round2,
  toDecimal,
  usdToCop,
  usdToVes,
} from "@/lib/auto/money";
import { updateWorkspace } from "@/lib/auto/storage";
import type {
  AutoWorkspaceState,
  CurrencyCode,
  DealerMode,
  DocumentChecklist,
  PaymentMode,
  SaleRecord,
} from "@/lib/auto/types";
import { buildQuoteWhatsApp } from "@/lib/auto/whatsapp";
import { NativeDialog } from "./NativeDialog";

interface VentasViewProps {
  state: AutoWorkspaceState;
  activeMode: DealerMode;
  preselectedVehicleId: string | null;
  onClearPreselected: () => void;
}

const CHECKLIST_LABELS: { key: keyof DocumentChecklist; label: string }[] = [
  { key: "titulo", label: "Título" },
  { key: "intt", label: "INTT/RCV" },
  { key: "notaria", label: "Notaría" },
  { key: "entrega", label: "Entrega" },
];

export function VentasView({
  state,
  activeMode,
  preselectedVehicleId,
  onClearPreselected,
}: VentasViewProps) {
  const availableUnits = useMemo(() => {
    const notSold = state.vehicles.filter((v) => v.status !== "Vendido");
    return [...notSold].sort((a, b) => {
      if (a.mode === activeMode && b.mode !== activeMode) return -1;
      if (a.mode !== activeMode && b.mode === activeMode) return 1;
      return a.stockCode.localeCompare(b.stockCode);
    });
  }, [state.vehicles, activeMode]);

  const [manualVehicleId, setManualVehicleId] = useState<string>("");
  const activeUnit = useMemo(() => {
    const targetId = preselectedVehicleId || manualVehicleId;
    return (
      availableUnits.find((v) => v.id === targetId) ??
      availableUnits[0] ??
      null
    );
  }, [availableUnits, preselectedVehicleId, manualVehicleId]);

  const [paymentMode, setPaymentMode] = useState<PaymentMode>("Financiamiento");
  const [salePriceOverride, setSalePriceOverride] = useState<string>("");
  const [downPaymentOverride, setDownPaymentOverride] = useState<string | null>(null);
  const [saleFormKey, setSaleFormKey] = useState<number>(0);
  const [months, setMonths] = useState<number>(12);
  const [monthlyRatePct, setMonthlyRatePct] = useState<string>("1.8");
  const [commissionPct, setCommissionPct] = useState<string>("2.5");
  const [tradeInDesc, setTradeInDesc] = useState<string>("");
  const [tradeInValueUsd, setTradeInValueUsd] = useState<string>("0");
  const [ingestTradeInToPatio, setIngestTradeInToPatio] = useState<boolean>(true);

  const [customerName, setCustomerName] = useState("");
  const [customerDoc, setCustomerDoc] = useState("");
  const [customerWhatsapp, setCustomerWhatsapp] = useState("");
  const [checklist, setChecklist] = useState<DocumentChecklist>({
    titulo: true,
    intt: false,
    notaria: false,
    entrega: false,
  });
  const [saleNotice, setSaleNotice] = useState<string | null>(null);

  // Dialog Registrar Abono
  const [payingSaleId, setPayingSaleId] = useState<string | null>(null);
  const [abonoCurrency, setAbonoCurrency] = useState<CurrencyCode>("USD");
  const [abonoOriginalAmount, setAbonoOriginalAmount] = useState<string>("");
  const [abonoMethod, setAbonoMethod] = useState("Transferencia USD / Zelle");
  const [abonoRef, setAbonoRef] = useState("");

  const effectiveSalePrice =
    salePriceOverride !== ""
      ? salePriceOverride
      : activeUnit?.listPriceUsd ?? "0.00";

  const downPaymentUsd =
    downPaymentOverride !== null
      ? downPaymentOverride
      : activeUnit
        ? toDecimal(activeUnit.listPriceUsd)
            .times(0.35)
            .toDecimalPlaces(0)
            .toString()
        : "0";

  const activeUnitRealCost = useMemo(() => {
    if (!activeUnit) return "0.00";
    const costs = state.vehicleCosts.filter((c) => c.vehicleId === activeUnit.id);
    return calcUnitRealCost(activeUnit, costs);
  }, [activeUnit, state.vehicleCosts]);

  const summary = useMemo(() => {
    return calcSaleSummary({
      salePriceUsd: effectiveSalePrice,
      realUnitCostUsd: activeUnitRealCost,
      paymentMode,
      downPaymentUsd,
      tradeInValueUsd,
      commissionPct,
      months,
      monthlyRatePct,
    });
  }, [
    effectiveSalePrice,
    activeUnitRealCost,
    paymentMode,
    downPaymentUsd,
    tradeInValueUsd,
    commissionPct,
    months,
    monthlyRatePct,
  ]);

  const handleSelectUnit = (id: string) => {
    onClearPreselected();
    setManualVehicleId(id);
    setSalePriceOverride("");
    setDownPaymentOverride(null);
    setSaleNotice(null);
  };

  const handleRegisterSale = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeUnit) return;

    const nowIso = new Date().toISOString();
    const saleId = `VTA-${Date.now().toString().slice(-5)}`;
    const cashTodayNum = Number(summary.cashTodayUsd);
    const balanceNum = Number(summary.balanceUsd);
    const initialPaymentId = `PAY-${Date.now().toString().slice(-6)}`;

    const newSale: SaleRecord = {
      id: saleId,
      vehicleId: activeUnit.id,
      vehicleLabel: `${activeUnit.brand} ${activeUnit.model} (${activeUnit.year})`,
      mode: activeUnit.mode,
      customerName: customerName.trim(),
      customerDoc: customerDoc.trim(),
      customerWhatsapp: customerWhatsapp.trim(),
      paymentMode,
      salePriceUsd: summary.salePriceUsd,
      unitCostSnapshotUsd: summary.realUnitCostUsd,
      tradeInDescription: paymentMode === "Parte de Pago" ? tradeInDesc.trim() : "",
      tradeInValueUsd: summary.tradeInValueUsd,
      downPaymentUsd: summary.cashTodayUsd,
      months: summary.effectiveMonths,
      monthlyRatePct: round2(monthlyRatePct),
      monthlyInstallmentUsd: summary.monthlyInstallmentUsd,
      commissionPct: round2(commissionPct),
      commissionUsd: summary.commissionUsd,
      netProfitUsd: summary.netProfitUsd,
      paidTotalUsd: summary.paidTotalUsd,
      balanceUsd: summary.balanceUsd,
      checklist,
      status: balanceNum > 0 ? "En Cuotas" : "Pagada",
      soldAt: nowIso,
      payments:
        cashTodayNum > 0
          ? [
              {
                id: initialPaymentId,
                saleId,
                amountUsd: summary.cashTodayUsd,
                currency: "USD",
                amountOriginal: summary.cashTodayUsd,
                exchangeRate: "1.0000",
                paymentMethod:
                  paymentMode === "Contado"
                    ? "Pago de Contado"
                    : "Inicial de Cierre",
                reference: `CIERRE-${saleId}`,
                paidAt: nowIso,
              },
            ]
          : [],
    };

    updateWorkspace((prev) => {
      const nextVehicles = prev.vehicles.map((v) =>
        v.id === activeUnit.id ? { ...v, status: "Vendido" as const } : v
      );

      if (
        paymentMode === "Parte de Pago" &&
        ingestTradeInToPatio &&
        Number(summary.tradeInValueUsd) > 0
      ) {
        const tradePurchase = toDecimal(summary.tradeInValueUsd);
        const tradeTargetList = round2(tradePurchase.times(1.18));
        nextVehicles.unshift({
          id: `VH-TP-${Date.now().toString().slice(-5)}`,
          stockCode: `REC-${Date.now().toString().slice(-3)}`,
          mode: activeUnit.mode,
          condition: "Usado",
          brand: tradeInDesc.trim() || "Vehículo Recibido",
          model: "(Parte de Pago)",
          year: new Date().getFullYear() - 2,
          color: "Por inspeccionar",
          vin: "POR VERIFICAR",
          plate: "SIN PLACA",
          mileageKm: 0,
          purchasePriceUsd: summary.tradeInValueUsd,
          listPriceUsd: tradeTargetList,
          status: "En Taller",
          notes: `Recibido en parte de pago por ${activeUnit.stockCode} (${customerName.trim()}).`,
          createdAt: nowIso,
        });
      }

      const nextMovements = [...prev.cashMovements];
      if (cashTodayNum > 0) {
        nextMovements.unshift({
          id: `CAJ-IN-${Date.now().toString().slice(-5)}`,
          movementType: "Ingreso",
          category:
            paymentMode === "Contado" ? "Venta de Contado" : "Inicial Venta Unidad",
          description: `${activeUnit.brand} ${activeUnit.model} — ${customerName.trim()}`,
          amountUsd: summary.cashTodayUsd,
          currency: "USD",
          amountOriginal: summary.cashTodayUsd,
          exchangeRate: "1.0000",
          relatedEntityType: "sale",
          relatedEntityId: saleId,
          occurredAt: nowIso,
        });
      }
      if (Number(summary.commissionUsd) > 0) {
        nextMovements.unshift({
          id: `CAJ-COM-${Date.now().toString().slice(-5)}`,
          movementType: "Egreso",
          category: "Comisión Asesor",
          description: `Comisión (${round2(commissionPct)}%) venta ${activeUnit.stockCode}`,
          amountUsd: summary.commissionUsd,
          currency: "USD",
          amountOriginal: summary.commissionUsd,
          exchangeRate: "1.0000",
          relatedEntityType: "sale",
          relatedEntityId: saleId,
          occurredAt: nowIso,
        });
      }

      return {
        ...prev,
        vehicles: nextVehicles,
        sales: [newSale, ...prev.sales],
        cashMovements: nextMovements,
      };
    });

    onClearPreselected();
    setManualVehicleId("");
    setSalePriceOverride("");
    setDownPaymentOverride(null);
    setCustomerName("");
    setCustomerDoc("");
    setCustomerWhatsapp("");
    setTradeInDesc("");
    setTradeInValueUsd("0");
    setSaleFormKey((prev) => prev + 1);
    setSaleNotice(
      `Venta ${saleId} registrada correctamente (${newSale.status}). Reflejada en Caja y Utilidad.`
    );
  };

  const handleToggleChecklist = (saleId: string, key: keyof DocumentChecklist) => {
    updateWorkspace((prev) => ({
      ...prev,
      sales: prev.sales.map((s) =>
        s.id === saleId
          ? {
              ...s,
              checklist: {
                ...s.checklist,
                [key]: !s.checklist[key],
              },
            }
          : s
      ),
    }));
  };

  const payingSale = useMemo(
    () => state.sales.find((s) => s.id === payingSaleId) ?? null,
    [state.sales, payingSaleId]
  );

  const openPaymentDialog = (sale: SaleRecord) => {
    setPayingSaleId(sale.id);
    setAbonoCurrency("USD");
    const suggested =
      Number(sale.monthlyInstallmentUsd) > 0 &&
      Number(sale.monthlyInstallmentUsd) <= Number(sale.balanceUsd)
        ? sale.monthlyInstallmentUsd
        : sale.balanceUsd;
    setAbonoOriginalAmount(suggested);
    setAbonoMethod("Transferencia USD / Zelle");
    setAbonoRef(`CUOTA-${sale.payments.length + 1}`);
  };

  const abonoConversion = useMemo(
    () =>
      convertCurrencyToUsd(
        abonoOriginalAmount,
        abonoCurrency,
        state.config.bcvRate,
        state.config.copRate
      ),
    [abonoOriginalAmount, abonoCurrency, state.config.bcvRate, state.config.copRate]
  );

  const handleRegisterPayment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!payingSale) return;
    const paidUsd = toDecimal(abonoConversion.amountUsd);
    if (paidUsd.lte(0)) return;

    const currentBalance = toDecimal(payingSale.balanceUsd);
    const appliedUsd = Decimal.min(currentBalance, paidUsd);
    const appliedStr = round2(appliedUsd);
    const nextBalance = Decimal.max(0, currentBalance.minus(appliedUsd));
    const nextPaidTotal = toDecimal(payingSale.paidTotalUsd).plus(appliedUsd);
    const nowIso = new Date().toISOString();
    const payId = `PAY-${Date.now().toString().slice(-6)}`;

    updateWorkspace((prev) => ({
      ...prev,
      sales: prev.sales.map((s) =>
        s.id === payingSale.id
          ? {
              ...s,
              paidTotalUsd: round2(nextPaidTotal),
              balanceUsd: round2(nextBalance),
              status: nextBalance.lte(0) ? "Pagada" : "En Cuotas",
              payments: [
                ...s.payments,
                {
                  id: payId,
                  saleId: s.id,
                  amountUsd: appliedStr,
                  currency: abonoCurrency,
                  amountOriginal: round2(abonoOriginalAmount),
                  exchangeRate: abonoConversion.exchangeRateUsed,
                  paymentMethod: abonoMethod.trim() || "Transferencia",
                  reference: abonoRef.trim(),
                  paidAt: nowIso,
                },
              ],
            }
          : s
      ),
      cashMovements: [
        {
          id: `CAJ-CUO-${Date.now().toString().slice(-5)}`,
          movementType: "Ingreso",
          category: "Cobro de Cuota",
          description: `Abono ${payingSale.vehicleLabel} — ${payingSale.customerName}${abonoRef ? ` (${abonoRef.trim()})` : ""}`,
          amountUsd: appliedStr,
          currency: abonoCurrency,
          amountOriginal: round2(abonoOriginalAmount),
          exchangeRate: abonoConversion.exchangeRateUsed,
          relatedEntityType: "payment",
          relatedEntityId: payId,
          occurredAt: nowIso,
        },
        ...prev.cashMovements,
      ],
    }));

    setPayingSaleId(null);
  };

  return (
    <div className="space-y-6">
      {saleNotice && (
        <div
          role="status"
          className="no-print flex items-center gap-2 rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-900"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
          <span>{saleNotice}</span>
        </div>
      )}

      {/* Cotizador y Cierre en 3 Minutos */}
      <section className="grid gap-5 lg:grid-cols-12">
        <form
          key={saleFormKey}
          onSubmit={handleRegisterSale}
          className="no-print lg:col-span-7 rounded-2xl border border-zinc-200 bg-white p-5 shadow-xs space-y-4"
        >
          <div>
            <h1 className="font-display text-lg font-bold text-zinc-900">
              Cotizador y Cierre en 3 Minutos
            </h1>
            <p className="text-xs text-zinc-500">
              Elige la unidad, calcula cuotas BCV o parte de pago y cierra con checklist de documentos.
            </p>
          </div>

          {!activeUnit ? (
            <div className="rounded-xl border border-dashed border-zinc-300 p-4 text-xs text-zinc-600">
              Todas las unidades actuales están vendidas. Ingresa una nueva unidad en{" "}
              <strong>1. Patio</strong> para cotizar o cerrar una venta.
            </div>
          ) : (
            <>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="text-xs sm:col-span-2">
                  <span className="font-semibold text-zinc-700">Unidad Disponible *</span>
                  <select
                    value={activeUnit.id}
                    onChange={(e) => handleSelectUnit(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-zinc-300 bg-white px-3 py-2 text-xs font-semibold text-zinc-900"
                  >
                    {availableUnits.map((u) => (
                      <option key={u.id} value={u.id}>
                        [{u.stockCode}] {u.brand} {u.model} ({u.year}) — {u.status} · Lista{" "}
                        {formatUsd(u.listPriceUsd)}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="text-xs">
                  <span className="font-semibold text-zinc-700">Modalidad de Cierre *</span>
                  <select
                    value={paymentMode}
                    onChange={(e) => setPaymentMode(e.target.value as PaymentMode)}
                    className="mt-1 w-full rounded-xl border border-zinc-300 bg-white px-3 py-2 text-xs font-semibold text-zinc-900"
                  >
                    <option value="Contado">Contado (100%)</option>
                    <option value="Financiamiento">Financiamiento (Inicial + Cuotas)</option>
                    <option value="Parte de Pago">Parte de Pago (Recibe Unidad)</option>
                  </select>
                </label>

                <div className="grid grid-cols-2 gap-2">
                  <label className="text-xs">
                    <span className="font-semibold text-zinc-700">Precio Venta USD *</span>
                    <input
                      required
                      type="number"
                      step="0.01"
                      min="1"
                      value={effectiveSalePrice}
                      onChange={(e) => setSalePriceOverride(e.target.value)}
                      className="field-control mt-1 w-full rounded-xl border border-zinc-300 px-2.5 py-2 font-mono text-xs font-bold"
                    />
                  </label>
                  <label className="text-xs">
                    <span className="font-semibold text-zinc-700">Comisión (%)</span>
                    <input
                      type="number"
                      step="0.1"
                      min="0"
                      max="100"
                      value={commissionPct}
                      onChange={(e) => setCommissionPct(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-zinc-300 px-2.5 py-2 font-mono text-xs font-bold"
                    />
                  </label>
                </div>
              </div>

              {paymentMode === "Parte de Pago" && (
                <div className="rounded-xl border border-zinc-200 bg-[#f4f3ef] p-3.5 space-y-3">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="text-xs">
                      <span className="font-semibold text-zinc-700">
                        Vehículo / Moto Recibida *
                      </span>
                      <input
                        required
                        value={tradeInDesc}
                        onChange={(e) => setTradeInDesc(e.target.value)}
                        placeholder="Ej: Sedán Compacto 2019 Automático"
                        className="field-control mt-1 w-full rounded-xl border border-zinc-300 bg-white px-3 py-2 text-xs"
                      />
                    </label>
                    <label className="text-xs">
                      <span className="font-semibold text-zinc-700">
                        Valor Reconocido USD *
                      </span>
                      <input
                        required
                        type="number"
                        step="0.01"
                        min="0"
                        value={tradeInValueUsd}
                        onChange={(e) => setTradeInValueUsd(e.target.value)}
                        className="field-control mt-1 w-full rounded-xl border border-zinc-300 bg-white px-3 py-2 font-mono text-xs font-bold"
                      />
                    </label>
                  </div>
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-zinc-800">
                    <input
                      type="checkbox"
                      checked={ingestTradeInToPatio}
                      onChange={(e) => setIngestTradeInToPatio(e.target.checked)}
                      className="h-4 w-4 accent-[#ff8400]"
                    />
                    <span>Ingresar automáticamente al Patio (estado: En Taller)</span>
                  </label>
                </div>
              )}

              {paymentMode !== "Contado" && (
                <div className="grid gap-3 sm:grid-cols-3">
                  <label className="text-xs">
                    <span className="font-semibold text-zinc-700">
                      {paymentMode === "Parte de Pago"
                        ? "Inicial Efectivo USD"
                        : "Inicial USD *"}
                    </span>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={downPaymentUsd}
                      onChange={(e) => setDownPaymentOverride(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-zinc-300 px-3 py-2 font-mono text-xs font-bold"
                    />
                  </label>

                  <label className="text-xs">
                    <span className="font-semibold text-zinc-700">Plazo de Saldo</span>
                    <select
                      value={months}
                      onChange={(e) => setMonths(Number(e.target.value))}
                      className="mt-1 w-full rounded-xl border border-zinc-300 bg-white px-3 py-2 text-xs font-semibold"
                    >
                      {paymentMode === "Parte de Pago" && (
                        <option value={0}>Liquida diferencia hoy</option>
                      )}
                      <option value={3}>3 meses</option>
                      <option value={6}>6 meses</option>
                      <option value={12}>12 meses</option>
                      <option value={18}>18 meses</option>
                      <option value={24}>24 meses</option>
                      <option value={36}>36 meses</option>
                    </select>
                  </label>

                  <label className="text-xs">
                    <span className="font-semibold text-zinc-700">Interés Mensual (%)</span>
                    <input
                      type="number"
                      step="0.1"
                      min="0"
                      value={monthlyRatePct}
                      onChange={(e) => setMonthlyRatePct(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-zinc-300 px-3 py-2 font-mono text-xs font-bold"
                    />
                  </label>
                </div>
              )}

              <div className="grid gap-3 sm:grid-cols-3 border-t border-zinc-100 pt-3">
                <label className="text-xs">
                  <span className="font-semibold text-zinc-700">Nombre Comprador *</span>
                  <input
                    required
                    minLength={2}
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="Ej: Rafael Morales"
                    className="field-control mt-1 w-full rounded-xl border border-zinc-300 px-3 py-2 text-xs"
                  />
                  <span className="error-msg">Ingresa el nombre completo.</span>
                </label>

                <label className="text-xs">
                  <span className="font-semibold text-zinc-700">Cédula / RIF</span>
                  <input
                    value={customerDoc}
                    onChange={(e) => setCustomerDoc(e.target.value)}
                    placeholder="V-19.450.210"
                    className="mt-1 w-full rounded-xl border border-zinc-300 px-3 py-2 font-mono text-xs"
                  />
                </label>

                <label className="text-xs">
                  <span className="font-semibold text-zinc-700">WhatsApp *</span>
                  <input
                    required
                    minLength={6}
                    value={customerWhatsapp}
                    onChange={(e) => setCustomerWhatsapp(e.target.value)}
                    placeholder="+58 414-..."
                    className="field-control mt-1 w-full rounded-xl border border-zinc-300 px-3 py-2 text-xs"
                  />
                  <span className="error-msg">Ingresa un número válido.</span>
                </label>
              </div>

              <div>
                <div className="text-xs font-semibold text-zinc-700">
                  Checklist de Entrega y Documentación
                </div>
                <div className="mt-2 flex flex-wrap gap-3">
                  {CHECKLIST_LABELS.map((item) => (
                    <label
                      key={item.key}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-[#fafafa] px-2.5 py-1.5 text-xs font-medium text-zinc-800"
                    >
                      <input
                        type="checkbox"
                        checked={checklist[item.key]}
                        onChange={(e) =>
                          setChecklist((prev) => ({
                            ...prev,
                            [item.key]: e.target.checked,
                          }))
                        }
                        className="h-3.5 w-3.5 accent-[#ff8400]"
                      />
                      <span>{item.label}</span>
                    </label>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-2">
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#ff8400] px-5 py-2.5 text-xs font-bold text-zinc-950 hover:bg-[#e97800] transition-colors"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  <span>Registrar Venta</span>
                </button>

                <a
                  href={buildQuoteWhatsApp(
                    activeUnit,
                    {
                      customerName,
                      customerWhatsapp,
                      paymentMode,
                      salePriceUsd: summary.salePriceUsd,
                      downPaymentUsd: summary.cashTodayUsd,
                      tradeInDescription: tradeInDesc,
                      tradeInValueUsd: summary.tradeInValueUsd,
                      months: summary.effectiveMonths,
                      monthlyInstallmentUsd: summary.monthlyInstallmentUsd,
                    },
                    state.config
                  )}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3.5 py-2.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 transition-colors"
                >
                  <MessageCircle className="h-4 w-4" />
                  <span>Enviar Cotización WhatsApp</span>
                </a>

                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-300 bg-white px-3.5 py-2.5 text-xs font-semibold text-zinc-800 hover:bg-zinc-100 transition-colors"
                >
                  <Printer className="h-4 w-4" />
                  <span>Imprimir Cotización PDF</span>
                </button>
              </div>
            </>
          )}
        </form>

        {/* Tarjeta resumen derecha (también sirve como hoja imprimible al cliente) */}
        <aside className="lg:col-span-5 space-y-4">
          {activeUnit && (
            <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-xs space-y-4">
              <div className="flex items-start justify-between border-b border-zinc-100 pb-3">
                <div>
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-zinc-400">
                    Resumen de Cotización · {state.config.name}
                  </span>
                  <h2 className="mt-0.5 font-display text-base font-bold text-zinc-900">
                    {activeUnit.brand} {activeUnit.model} ({activeUnit.year})
                  </h2>
                  <p className="text-xs text-zinc-500">
                    {customerName ? `Cliente: ${customerName} · ` : ""}
                    Modalidad: {paymentMode}
                  </p>
                </div>
                <span className="rounded-lg bg-[#f4f3ef] px-2 py-1 font-mono text-[11px] font-semibold text-zinc-800">
                  {activeUnit.stockCode}
                </span>
              </div>

              {/* Destacado de cuota o contado */}
              <div className="rounded-2xl bg-[#18181b] p-4 text-white">
                {summary.effectiveMonths > 0 && Number(summary.monthlyInstallmentUsd) > 0 ? (
                  <>
                    <div className="text-[11px] font-medium text-zinc-400">
                      Cuota Mensual Estimada ({summary.effectiveMonths} meses)
                    </div>
                    <div className="mt-1 font-display text-3xl font-bold text-[#ff8400]">
                      {formatUsd(summary.monthlyInstallmentUsd)}
                      <span className="ml-1 text-xs font-normal text-zinc-300">/ mes</span>
                    </div>
                    <div className="mt-1 font-mono text-xs text-zinc-300">
                      {formatVes(usdToVes(summary.monthlyInstallmentUsd, state.config.bcvRate))} ·{" "}
                      {formatCop(usdToCop(summary.monthlyInstallmentUsd, state.config.copRate))}
                    </div>
                  </>
                ) : (
                  <>
                    <div className="text-[11px] font-medium text-zinc-400">
                      Total Acuerdo Comercial
                    </div>
                    <div className="mt-1 font-display text-3xl font-bold text-[#ff8400]">
                      {formatUsd(summary.salePriceUsd)}
                    </div>
                    <div className="mt-1 font-mono text-xs text-zinc-300">
                      {formatVes(usdToVes(summary.salePriceUsd, state.config.bcvRate))} ·{" "}
                      {formatCop(usdToCop(summary.salePriceUsd, state.config.copRate))}
                    </div>
                  </>
                )}
              </div>

              <dl className="grid grid-cols-2 gap-2.5 text-xs">
                <div className="rounded-xl border border-zinc-100 bg-[#fafafa] p-3">
                  <dt className="text-zinc-500">Precio Acordado</dt>
                  <dd className="mt-0.5 font-mono font-bold text-zinc-900">
                    {formatUsd(summary.salePriceUsd)}
                  </dd>
                </div>
                <div className="rounded-xl border border-zinc-100 bg-[#fafafa] p-3">
                  <dt className="text-zinc-500">Cobro Efectivo Hoy</dt>
                  <dd className="mt-0.5 font-mono font-bold text-zinc-900">
                    {formatUsd(summary.cashTodayUsd)}
                  </dd>
                </div>
                {paymentMode === "Parte de Pago" && (
                  <div className="rounded-xl border border-zinc-100 bg-[#fafafa] p-3">
                    <dt className="text-zinc-500">Unidad Recibida</dt>
                    <dd className="mt-0.5 font-mono font-bold text-zinc-900">
                      {formatUsd(summary.tradeInValueUsd)}
                    </dd>
                  </div>
                )}
                <div className="rounded-xl border border-zinc-100 bg-[#fafafa] p-3">
                  <dt className="text-zinc-500">Saldo a Cuotas</dt>
                  <dd className="mt-0.5 font-mono font-bold text-zinc-900">
                    {formatUsd(summary.balanceUsd)}
                  </dd>
                </div>
              </dl>

              {/* Bloque interno oculto al imprimir cotización al cliente */}
              <div className="no-print rounded-xl border border-zinc-200 bg-[#f4f3ef] p-3.5 space-y-2">
                <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wide text-zinc-600">
                  <span>Control Interno de Rentabilidad</span>
                  <span>No visible al cliente</span>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-zinc-600">Costo Real Unidad (Compra + Gastos)</span>
                  <span className="font-mono font-semibold text-zinc-900">
                    {formatUsd(summary.realUnitCostUsd)}
                  </span>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-zinc-600">Comisión Asesor</span>
                  <span className="font-mono font-semibold text-zinc-900">
                    {formatUsd(summary.commissionUsd)}
                  </span>
                </div>
                <div className="flex items-center justify-between border-t border-zinc-200 pt-2 text-xs font-bold">
                  <span className="text-zinc-900">Utilidad Neta Real del Cierre</span>
                  <span
                    className={`font-mono text-sm ${
                      summary.belowCost ? "text-red-600" : "text-emerald-700"
                    }`}
                  >
                    {formatUsd(summary.netProfitUsd)}
                  </span>
                </div>
                {summary.belowCost && (
                  <div className="flex items-center gap-1.5 rounded-lg bg-red-50 px-2.5 py-1.5 text-[11px] font-semibold text-red-700">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                    <span>Alerta: este precio deja margen negativo frente al costo real.</span>
                  </div>
                )}
              </div>
            </div>
          )}
        </aside>
      </section>

      {/* Tabla de Ventas y Cuentas por Cobrar */}
      <section className="no-print rounded-2xl border border-zinc-200 bg-white p-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-base font-bold text-zinc-900">
              Ventas Registradas y Cuentas por Cobrar ({state.sales.length})
            </h2>
            <p className="text-xs text-zinc-500">
              Registra abonos de cuotas en USD, Bolívares BCV o Pesos y marca documentos entregados.
            </p>
          </div>
        </div>

        <div
          tabIndex={0}
          role="region"
          aria-labelledby="ventas-table-caption"
          className="table-wrapper mt-4 rounded-xl border border-zinc-200"
        >
          <table>
            <caption id="ventas-table-caption" className="sr-only">
              Historial de ventas y cobranza de cuotas
            </caption>
            <thead>
              <tr className="border-b border-zinc-200 text-left text-[11px] font-semibold uppercase tracking-wide text-zinc-500">
                <th className="px-3 py-3">Venta / Unidad</th>
                <th className="px-3 py-3">Comprador</th>
                <th className="px-3 py-3 text-right">Cobrado / Precio</th>
                <th className="px-3 py-3 text-right">Saldo Pendiente</th>
                <th className="px-3 py-3 text-right">Utilidad Neta</th>
                <th className="px-3 py-3">Documentos</th>
                <th className="px-3 py-3 text-right">Cobranza</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 text-xs">
              {state.sales.map((sale) => (
                <tr key={sale.id} className="hover:bg-zinc-50/70">
                  <th className="px-3 py-3 text-left font-normal">
                    <div className="font-bold text-zinc-900">{sale.vehicleLabel}</div>
                    <div className="text-[11px] text-zinc-500">
                      {sale.id} · {sale.paymentMode} · {sale.soldAt.slice(0, 10)}
                    </div>
                  </th>
                  <td data-label="Comprador" className="px-3 py-3">
                    <div className="font-semibold text-zinc-900">{sale.customerName}</div>
                    <div className="text-[11px] text-zinc-500">{sale.customerWhatsapp || sale.customerDoc}</div>
                  </td>
                  <td data-label="Cobrado / Precio" className="px-3 py-3 text-right">
                    <div className="font-mono font-bold text-zinc-900">
                      {formatUsd(sale.paidTotalUsd)}
                    </div>
                    <div className="font-mono text-[10px] text-zinc-500">
                      de {formatUsd(sale.salePriceUsd)}
                    </div>
                  </td>
                  <td data-label="Saldo Pendiente" className="px-3 py-3 text-right">
                    <div
                      className={`font-mono font-bold ${
                        Number(sale.balanceUsd) > 0 ? "text-amber-700" : "text-emerald-700"
                      }`}
                    >
                      {formatUsd(sale.balanceUsd)}
                    </div>
                    {sale.months > 0 && Number(sale.balanceUsd) > 0 && (
                      <div className="text-[10px] text-zinc-500">
                        Cuota ref: {formatUsd(sale.monthlyInstallmentUsd)}
                      </div>
                    )}
                  </td>
                  <td data-label="Utilidad Neta" className="px-3 py-3 text-right">
                    <div
                      className={`font-mono font-bold ${
                        Number(sale.netProfitUsd) >= 0 ? "text-emerald-700" : "text-red-600"
                      }`}
                    >
                      {formatUsd(sale.netProfitUsd)}
                    </div>
                  </td>
                  <td data-label="Documentos" className="px-3 py-3">
                    <div className="flex flex-wrap gap-1.5">
                      {CHECKLIST_LABELS.map((doc) => (
                        <label
                          key={doc.key}
                          className="inline-flex items-center gap-1 rounded border border-zinc-200 bg-white px-1.5 py-0.5 text-[10px] font-medium text-zinc-700"
                        >
                          <input
                            type="checkbox"
                            checked={sale.checklist[doc.key]}
                            onChange={() => handleToggleChecklist(sale.id, doc.key)}
                            className="h-3 w-3 accent-[#ff8400]"
                          />
                          <span>{doc.label}</span>
                        </label>
                      ))}
                    </div>
                  </td>
                  <td data-label="Cobranza" className="px-3 py-3 text-right">
                    {Number(sale.balanceUsd) > 0 ? (
                      <button
                        type="button"
                        onClick={() => openPaymentDialog(sale)}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#18181b] px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-zinc-800"
                      >
                        <CreditCard className="h-3 w-3 text-[#ff8400]" />
                        <span>Registrar Abono</span>
                      </button>
                    ) : (
                      <span className="inline-flex rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800">
                        Pagada
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Dialog Registrar Abono */}
      <NativeDialog
        open={Boolean(payingSale)}
        onClose={() => setPayingSaleId(null)}
        title={payingSale ? `Registrar Abono · ${payingSale.id}` : "Registrar Abono"}
        subtitle={
          payingSale
            ? `${payingSale.customerName} · Saldo actual: ${formatUsd(payingSale.balanceUsd)}`
            : undefined
        }
        maxWidthClass="max-w-lg"
      >
        {payingSale && (
          <form onSubmit={handleRegisterPayment} className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <label className="text-xs">
                <span className="font-semibold text-zinc-700">Moneda de Pago *</span>
                <select
                  value={abonoCurrency}
                  onChange={(e) => setAbonoCurrency(e.target.value as CurrencyCode)}
                  className="mt-1 w-full rounded-xl border border-zinc-300 bg-white px-3 py-2 text-xs font-semibold"
                >
                  <option value="USD">Dólares (USD)</option>
                  <option value="VES">Bolívares (Tasa BCV {state.config.bcvRate})</option>
                  <option value="COP">Pesos COP (Tasa {state.config.copRate})</option>
                </select>
              </label>

              <label className="text-xs">
                <span className="font-semibold text-zinc-700">
                  Monto Recibido ({abonoCurrency}) *
                </span>
                <input
                  required
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={abonoOriginalAmount}
                  onChange={(e) => setAbonoOriginalAmount(e.target.value)}
                  className="field-control mt-1 w-full rounded-xl border border-zinc-300 px-3 py-2 font-mono text-xs font-bold"
                />
              </label>
            </div>

            <div className="rounded-xl border border-zinc-200 bg-[#f4f3ef] p-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-zinc-600">Abono aplicado en USD:</span>
                <span className="font-mono font-bold text-zinc-900">
                  {formatUsd(abonoConversion.amountUsd)}
                </span>
              </div>
              <div className="mt-1 flex items-center justify-between">
                <span className="text-zinc-600">Nuevo saldo pendiente estimado:</span>
                <span className="font-mono font-bold text-emerald-700">
                  {formatUsd(
                    Decimal.max(
                      0,
                      toDecimal(payingSale.balanceUsd).minus(
                        toDecimal(abonoConversion.amountUsd)
                      )
                    ).toString()
                  )}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="text-xs">
                <span className="font-semibold text-zinc-700">Método de Pago</span>
                <input
                  value={abonoMethod}
                  onChange={(e) => setAbonoMethod(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-zinc-300 px-3 py-2 text-xs"
                />
              </label>
              <label className="text-xs">
                <span className="font-semibold text-zinc-700">Referencia</span>
                <input
                  value={abonoRef}
                  onChange={(e) => setAbonoRef(e.target.value)}
                  placeholder="CUOTA-02"
                  className="mt-1 w-full rounded-xl border border-zinc-300 px-3 py-2 font-mono text-xs"
                />
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPayingSaleId(null)}
                className="rounded-xl border border-zinc-300 px-4 py-2 text-xs font-semibold text-zinc-700"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="rounded-xl bg-[#ff8400] px-5 py-2 text-xs font-bold text-zinc-950 hover:bg-[#e97800]"
              >
                Confirmar Abono
              </button>
            </div>
          </form>
        )}
      </NativeDialog>
    </div>
  );
}
