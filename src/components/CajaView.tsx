"use client";

import { useMemo, useState } from "react";
import { Plus, Printer } from "lucide-react";
import Decimal from "decimal.js";
import {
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
  CashMovementType,
  CurrencyCode,
} from "@/lib/auto/types";
import { NativeDialog } from "./NativeDialog";

interface CajaViewProps {
  state: AutoWorkspaceState;
}

export function CajaView({ state }: CajaViewProps) {
  const [filterType, setFilterType] = useState<"Todos" | CashMovementType>("Todos");
  const [moveOpen, setMoveOpen] = useState(false);

  const [mType, setMType] = useState<CashMovementType>("Egreso");
  const [mCategory, setMCategory] = useState("Gasto Operativo");
  const [mDesc, setMDesc] = useState("");
  const [mCurrency, setMCurrency] = useState<CurrencyCode>("USD");
  const [mOriginal, setMOriginal] = useState("");

  const kpis = useMemo(() => {
    let inflows = new Decimal(0);
    let outflows = new Decimal(0);

    for (const m of state.cashMovements) {
      if (m.movementType === "Ingreso") {
        inflows = inflows.plus(toDecimal(m.amountUsd));
      } else {
        outflows = outflows.plus(toDecimal(m.amountUsd));
      }
    }

    const netCash = inflows.minus(outflows);
    const salesProfit = state.sales.reduce(
      (acc, s) => acc.plus(toDecimal(s.netProfitUsd)),
      new Decimal(0)
    );
    const receivable = state.sales.reduce(
      (acc, s) => acc.plus(toDecimal(s.balanceUsd)),
      new Decimal(0)
    );

    return {
      inflowsUsd: round2(inflows),
      outflowsUsd: round2(outflows),
      netCashUsd: round2(netCash),
      salesProfitUsd: round2(salesProfit),
      receivableUsd: round2(receivable),
    };
  }, [state.cashMovements, state.sales]);

  const filteredMovements = useMemo(() => {
    if (filterType === "Todos") return state.cashMovements;
    return state.cashMovements.filter((m) => m.movementType === filterType);
  }, [state.cashMovements, filterType]);

  const conversion = useMemo(
    () =>
      convertCurrencyToUsd(
        mOriginal,
        mCurrency,
        state.config.bcvRate,
        state.config.copRate
      ),
    [mOriginal, mCurrency, state.config.bcvRate, state.config.copRate]
  );

  const handleCreateMovement = (e: React.FormEvent) => {
    e.preventDefault();
    if (toDecimal(conversion.amountUsd).lte(0)) return;

    updateWorkspace((prev) => ({
      ...prev,
      cashMovements: [
        {
          id: `CAJ-${Date.now().toString().slice(-5)}`,
          movementType: mType,
          category: mCategory.trim(),
          description: mDesc.trim(),
          amountUsd: conversion.amountUsd,
          currency: mCurrency,
          amountOriginal: round2(mOriginal),
          exchangeRate: conversion.exchangeRateUsed,
          relatedEntityType: "manual",
          relatedEntityId: "",
          occurredAt: new Date().toISOString(),
        },
        ...prev.cashMovements,
      ],
    }));

    setMDesc("");
    setMOriginal("");
    setMoveOpen(false);
  };

  return (
    <div className="space-y-6">
      {/* 4 KPIs multimoneda */}
      <section aria-label="Indicadores de Caja y Rentabilidad" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <article className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-xs">
          <div className="text-xs font-medium text-zinc-500">Ingresos Cobrados</div>
          <div className="mt-1 font-display text-2xl font-bold text-emerald-700">
            {formatUsd(kpis.inflowsUsd)}
          </div>
          <div className="mt-1 font-mono text-[11px] text-zinc-500">
            {formatVes(usdToVes(kpis.inflowsUsd, state.config.bcvRate))}
          </div>
        </article>

        <article className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-xs">
          <div className="text-xs font-medium text-zinc-500">Egresos y Comisiones</div>
          <div className="mt-1 font-display text-2xl font-bold text-red-600">
            {formatUsd(kpis.outflowsUsd)}
          </div>
          <div className="mt-1 font-mono text-[11px] text-zinc-500">
            {formatVes(usdToVes(kpis.outflowsUsd, state.config.bcvRate))}
          </div>
        </article>

        <article className="rounded-2xl border border-zinc-200 bg-[#18181b] p-4 text-white shadow-xs">
          <div className="text-xs font-medium text-zinc-400">Flujo Neto en Caja</div>
          <div className="mt-1 font-display text-2xl font-bold text-[#ff8400]">
            {formatUsd(kpis.netCashUsd)}
          </div>
          <div className="mt-1 font-mono text-[11px] text-zinc-300">
            {formatVes(usdToVes(kpis.netCashUsd, state.config.bcvRate))} ·{" "}
            {formatCop(usdToCop(kpis.netCashUsd, state.config.copRate))}
          </div>
        </article>

        <article className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-xs">
          <div className="text-xs font-medium text-zinc-500">
            Utilidad Neta Real (Ventas)
          </div>
          <div className="mt-1 font-display text-2xl font-bold text-zinc-900">
            {formatUsd(kpis.salesProfitUsd)}
          </div>
          <div className="mt-1 text-[11px] text-amber-700 font-semibold">
            Por cobrar en cuotas: {formatUsd(kpis.receivableUsd)}
          </div>
        </article>
      </section>

      {/* Rentabilidad Real por Unidad Vendida */}
      <section className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="font-display text-base font-bold text-zinc-900">
              Rentabilidad Real por Unidad Vendida
            </h1>
            <p className="text-xs text-zinc-500">
              Compra + Alistamiento + Comisión frente a precio real de cierre (sin asientos contables manuales).
            </p>
          </div>
          <button
            type="button"
            onClick={() => window.print()}
            className="no-print inline-flex items-center gap-1.5 rounded-xl border border-zinc-300 bg-white px-3.5 py-2 text-xs font-semibold text-zinc-800 hover:bg-zinc-100"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>Imprimir Cierre PDF</span>
          </button>
        </div>

        <div
          tabIndex={0}
          role="region"
          aria-labelledby="profit-table-caption"
          className="table-wrapper mt-4 rounded-xl border border-zinc-200"
        >
          <table>
            <caption id="profit-table-caption" className="sr-only">
              Rentabilidad neta por cada unidad vendida
            </caption>
            <thead>
              <tr className="border-b border-zinc-200 text-left text-[11px] font-semibold uppercase tracking-wide text-zinc-500">
                <th className="px-3 py-3">Unidad Vendida</th>
                <th className="px-3 py-3 text-right">Costo Real (Compra+Gastos)</th>
                <th className="px-3 py-3 text-right">Comisión</th>
                <th className="px-3 py-3 text-right">Precio Venta</th>
                <th className="px-3 py-3 text-right">Utilidad Neta</th>
                <th className="px-3 py-3 text-right">ROI Real</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 text-xs">
              {state.sales.map((sale) => {
                const cost = toDecimal(sale.unitCostSnapshotUsd);
                const profit = toDecimal(sale.netProfitUsd);
                const roi = cost.gt(0)
                  ? profit.div(cost).times(100).toDecimalPlaces(1).toFixed(1)
                  : "0.0";
                return (
                  <tr key={sale.id} className="hover:bg-zinc-50/70">
                    <th className="px-3 py-3 text-left font-normal">
                      <div className="font-bold text-zinc-900">{sale.vehicleLabel}</div>
                      <div className="text-[11px] text-zinc-500">
                        {sale.id} · {sale.customerName}
                      </div>
                    </th>
                    <td data-label="Costo Real" className="px-3 py-3 text-right font-mono text-zinc-800">
                      {formatUsd(sale.unitCostSnapshotUsd)}
                    </td>
                    <td data-label="Comisión" className="px-3 py-3 text-right font-mono text-zinc-700">
                      {formatUsd(sale.commissionUsd)}
                    </td>
                    <td data-label="Precio Venta" className="px-3 py-3 text-right font-mono font-bold text-zinc-900">
                      {formatUsd(sale.salePriceUsd)}
                    </td>
                    <td
                      data-label="Utilidad Neta"
                      className={`px-3 py-3 text-right font-mono font-bold ${
                        profit.gte(0) ? "text-emerald-700" : "text-red-600"
                      }`}
                    >
                      {formatUsd(sale.netProfitUsd)}
                    </td>
                    <td data-label="ROI Real" className="px-3 py-3 text-right font-mono font-semibold text-zinc-700">
                      {roi}%
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Libro de Caja Multimoneda */}
      <section className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-bold text-zinc-900">
              Libro de Caja Multimoneda ({filteredMovements.length})
            </h2>
            <p className="text-xs text-zinc-500">
              Todos los movimientos convertidos a USD a la tasa oficial vigente de cada operación.
            </p>
          </div>

          <div className="no-print flex flex-wrap items-center gap-2">
            {(["Todos", "Ingreso", "Egreso"] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setFilterType(t)}
                className={`rounded-xl px-3 py-1.5 text-xs font-semibold ${
                  filterType === t
                    ? "bg-[#18181b] text-white"
                    : "bg-[#f4f3ef] text-zinc-700 hover:bg-zinc-200/70"
                }`}
              >
                {t}
              </button>
            ))}

            <button
              type="button"
              onClick={() => setMoveOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#ff8400] px-3.5 py-2 text-xs font-bold text-zinc-950 hover:bg-[#e97800]"
            >
              <Plus className="h-4 w-4" />
              <span>Registrar Movimiento</span>
            </button>
          </div>
        </div>

        <div
          tabIndex={0}
          role="region"
          aria-labelledby="caja-table-caption"
          className="table-wrapper mt-4 rounded-xl border border-zinc-200"
        >
          <table>
            <caption id="caja-table-caption" className="sr-only">
              Movimientos de caja del concesionario
            </caption>
            <thead>
              <tr className="border-b border-zinc-200 text-left text-[11px] font-semibold uppercase tracking-wide text-zinc-500">
                <th className="px-3 py-3">Categoría / Fecha</th>
                <th className="px-3 py-3">Descripción</th>
                <th className="px-3 py-3">Tipo</th>
                <th className="px-3 py-3 text-right">Original</th>
                <th className="px-3 py-3 text-right">Equivalente USD</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 text-xs">
              {filteredMovements.map((mov) => (
                <tr key={mov.id} className="hover:bg-zinc-50/70">
                  <th className="px-3 py-3 text-left font-normal">
                    <div className="font-bold text-zinc-900">{mov.category}</div>
                    <div className="font-mono text-[10px] text-zinc-500">
                      {mov.occurredAt.slice(0, 10)} · {mov.id}
                    </div>
                  </th>
                  <td data-label="Descripción" className="px-3 py-3 text-zinc-700">
                    {mov.description}
                  </td>
                  <td data-label="Tipo" className="px-3 py-3">
                    <span
                      className={`inline-flex rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                        mov.movementType === "Ingreso"
                          ? "bg-emerald-100 text-emerald-800"
                          : "bg-red-100 text-red-800"
                      }`}
                    >
                      {mov.movementType}
                    </span>
                  </td>
                  <td data-label="Original" className="px-3 py-3 text-right font-mono text-zinc-600">
                    {mov.amountOriginal} {mov.currency}
                  </td>
                  <td
                    data-label="Equivalente USD"
                    className={`px-3 py-3 text-right font-mono font-bold ${
                      mov.movementType === "Ingreso" ? "text-emerald-700" : "text-red-600"
                    }`}
                  >
                    {mov.movementType === "Ingreso" ? "+" : "-"}
                    {formatUsd(mov.amountUsd)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Dialog Registrar Movimiento Manual */}
      <NativeDialog
        open={moveOpen}
        onClose={() => setMoveOpen(false)}
        title="Registrar Movimiento de Caja"
        subtitle="Anota alquiler, servicios, aportes o ingresos varios en USD, Bs BCV o COP."
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={handleCreateMovement} className="space-y-3.5">
          <div className="grid grid-cols-2 gap-3">
            <label className="text-xs">
              <span className="font-semibold text-zinc-700">Tipo *</span>
              <select
                value={mType}
                onChange={(e) => setMType(e.target.value as CashMovementType)}
                className="mt-1 w-full rounded-xl border border-zinc-300 bg-white px-3 py-2 text-xs font-semibold"
              >
                <option value="Ingreso">Ingreso</option>
                <option value="Egreso">Egreso (Gasto)</option>
              </select>
            </label>

            <label className="text-xs">
              <span className="font-semibold text-zinc-700">Categoría *</span>
              <input
                required
                value={mCategory}
                onChange={(e) => setMCategory(e.target.value)}
                placeholder="Alquiler / Publicidad / Nómina"
                className="field-control mt-1 w-full rounded-xl border border-zinc-300 px-3 py-2 text-xs"
              />
            </label>
          </div>

          <label className="block text-xs">
            <span className="font-semibold text-zinc-700">Descripción *</span>
            <input
              required
              minLength={2}
              value={mDesc}
              onChange={(e) => setMDesc(e.target.value)}
              placeholder="Ej: Pago pauta Instagram o servicio eléctrico local"
              className="field-control mt-1 w-full rounded-xl border border-zinc-300 px-3 py-2 text-xs"
            />
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className="text-xs">
              <span className="font-semibold text-zinc-700">Moneda *</span>
              <select
                value={mCurrency}
                onChange={(e) => setMCurrency(e.target.value as CurrencyCode)}
                className="mt-1 w-full rounded-xl border border-zinc-300 bg-white px-3 py-2 text-xs font-semibold"
              >
                <option value="USD">Dólares (USD)</option>
                <option value="VES">Bolívares (BCV {state.config.bcvRate})</option>
                <option value="COP">Pesos COP ({state.config.copRate})</option>
              </select>
            </label>
            <label className="text-xs">
              <span className="font-semibold text-zinc-700">Monto ({mCurrency}) *</span>
              <input
                required
                type="number"
                step="0.01"
                min="0.01"
                value={mOriginal}
                onChange={(e) => setMOriginal(e.target.value)}
                className="field-control mt-1 w-full rounded-xl border border-zinc-300 px-3 py-2 font-mono text-xs font-bold"
              />
            </label>
          </div>

          <div className="rounded-xl border border-zinc-200 bg-[#f4f3ef] px-3 py-2 text-xs flex items-center justify-between">
            <span className="text-zinc-600">Se registrará en libro como:</span>
            <span className="font-mono font-bold text-zinc-900">
              {formatUsd(conversion.amountUsd)}
            </span>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setMoveOpen(false)}
              className="rounded-xl border border-zinc-300 px-4 py-2 text-xs font-semibold text-zinc-700"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="rounded-xl bg-[#ff8400] px-5 py-2 text-xs font-bold text-zinc-950 hover:bg-[#e97800]"
            >
              Guardar en Caja
            </button>
          </div>
        </form>
      </NativeDialog>
    </div>
  );
}
