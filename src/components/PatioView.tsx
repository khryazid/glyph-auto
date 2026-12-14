"use client";

import { useMemo, useState } from "react";
import {
  ArrowRight,
  MessageCircle,
  Plus,
  Search,
  Trash2,
  Warehouse,
} from "lucide-react";
import Decimal from "decimal.js";
import {
  calcUnitMargin,
  formatUsd,
  formatVes,
  round2,
  toDecimal,
  usdToVes,
} from "@/lib/auto/money";
import { updateWorkspace } from "@/lib/auto/storage";
import {
  COST_CATEGORIES,
  VEHICLE_STATUSES,
  type AutoWorkspaceState,
  type CostCategory,
  type DealerMode,
  type VehicleCondition,
  type VehicleCostItem,
  type VehicleStatus,
  type VehicleUnit,
} from "@/lib/auto/types";
import { buildVehicleShareWhatsApp } from "@/lib/auto/whatsapp";
import { NativeDialog } from "./NativeDialog";

interface PatioViewProps {
  state: AutoWorkspaceState;
  activeMode: DealerMode;
  onGoToSale: (vehicleId: string) => void;
}

const STATUS_BADGE: Record<VehicleStatus, string> = {
  "En Patio": "bg-emerald-100 text-emerald-800 border-emerald-200",
  "En Taller": "bg-amber-100 text-amber-800 border-amber-200",
  Reservado: "bg-sky-100 text-sky-800 border-sky-200",
  Vendido: "bg-zinc-200 text-zinc-700 border-zinc-300",
};

export function PatioView({ state, activeMode, onGoToSale }: PatioViewProps) {
  const [showAllModes, setShowAllModes] = useState(false);
  const [statusFilter, setStatusFilter] = useState<VehicleStatus | "Todos">("Todos");
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);

  // Formulario costo adicional en detalle
  const [costCategory, setCostCategory] = useState<CostCategory>("Latonería y Pintura");
  const [costDesc, setCostDesc] = useState("");
  const [costAmount, setCostAmount] = useState("");
  const [recordCashOut, setRecordCashOut] = useState(true);
  const [costFormKey, setCostFormKey] = useState(0);

  // Formulario nueva unidad
  const [newMode, setNewMode] = useState<DealerMode>(activeMode);
  const [newCondition, setNewCondition] = useState<VehicleCondition>("Usado");
  const [newStockCode, setNewStockCode] = useState("");
  const [newBrand, setNewBrand] = useState("");
  const [newModel, setNewModel] = useState("");
  const [newYear, setNewYear] = useState("2025");
  const [newColor, setNewColor] = useState("");
  const [newVin, setNewVin] = useState("");
  const [newPlate, setNewPlate] = useState("");
  const [newKm, setNewKm] = useState("0");
  const [newPurchase, setNewPurchase] = useState("");
  const [newList, setNewList] = useState("");
  const [newStatus, setNewStatus] = useState<VehicleStatus>("En Patio");
  const [newNotes, setNewNotes] = useState("");

  const costsByVehicle = useMemo(() => {
    const map = new Map<string, VehicleCostItem[]>();
    for (const cost of state.vehicleCosts) {
      const list = map.get(cost.vehicleId) ?? [];
      list.push(cost);
      map.set(cost.vehicleId, list);
    }
    return map;
  }, [state.vehicleCosts]);

  const modeScopedUnits = useMemo(() => {
    return showAllModes
      ? state.vehicles
      : state.vehicles.filter((v) => v.mode === activeMode);
  }, [state.vehicles, activeMode, showAllModes]);

  const filteredUnits = useMemo(() => {
    const q = query.trim().toLowerCase();
    return modeScopedUnits.filter((unit) => {
      if (statusFilter !== "Todos" && unit.status !== statusFilter) return false;
      if (!q) return true;
      return `${unit.stockCode} ${unit.brand} ${unit.model} ${unit.plate} ${unit.vin} ${unit.year}`
        .toLowerCase()
        .includes(q);
    });
  }, [modeScopedUnits, statusFilter, query]);

  const kpis = useMemo(() => {
    const activeUnits = modeScopedUnits.filter((v) => v.status !== "Vendido");
    let invested = new Decimal(0);
    let listTotal = new Decimal(0);

    for (const unit of activeUnits) {
      const unitCosts = costsByVehicle.get(unit.id) ?? [];
      const margin = calcUnitMargin(unit, unitCosts);
      invested = invested.plus(toDecimal(margin.realCostUsd));
      listTotal = listTotal.plus(toDecimal(unit.listPriceUsd));
    }

    const projectedProfit = listTotal.minus(invested);
    return {
      availableCount: activeUnits.length,
      inPatioCount: activeUnits.filter((u) => u.status === "En Patio").length,
      inTallerCount: activeUnits.filter((u) => u.status === "En Taller").length,
      investedUsd: round2(invested),
      listTotalUsd: round2(listTotal),
      projectedProfitUsd: round2(projectedProfit),
    };
  }, [modeScopedUnits, costsByVehicle]);

  const selectedUnit = useMemo(
    () => state.vehicles.find((v) => v.id === selectedId) ?? null,
    [state.vehicles, selectedId]
  );

  const selectedUnitCosts = useMemo(
    () => (selectedUnit ? costsByVehicle.get(selectedUnit.id) ?? [] : []),
    [selectedUnit, costsByVehicle]
  );

  const selectedMargin = useMemo(
    () => (selectedUnit ? calcUnitMargin(selectedUnit, selectedUnitCosts) : null),
    [selectedUnit, selectedUnitCosts]
  );

  const handleStatusChange = (vehicleId: string, nextStatus: VehicleStatus) => {
    updateWorkspace((prev) => ({
      ...prev,
      vehicles: prev.vehicles.map((v) =>
        v.id === vehicleId ? { ...v, status: nextStatus } : v
      ),
    }));
  };

  const handleAddCost = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedUnit) return;
    const amt = toDecimal(costAmount);
    if (amt.lte(0) || costDesc.trim().length < 2) return;

    const cleanAmt = round2(amt);
    const costId = `CST-${Date.now().toString().slice(-6)}`;
    const today = new Date().toISOString().slice(0, 10);

    updateWorkspace((prev) => ({
      ...prev,
      vehicleCosts: [
        {
          id: costId,
          vehicleId: selectedUnit.id,
          category: costCategory,
          description: costDesc.trim(),
          amountUsd: cleanAmt,
          incurredOn: today,
        },
        ...prev.vehicleCosts,
      ],
      cashMovements: recordCashOut
        ? [
            {
              id: `CAJ-${Date.now().toString().slice(-6)}`,
              movementType: "Egreso",
              category: `Gasto Unidad · ${costCategory}`,
              description: `${selectedUnit.stockCode} (${selectedUnit.brand} ${selectedUnit.model}): ${costDesc.trim()}`,
              amountUsd: cleanAmt,
              currency: "USD",
              amountOriginal: cleanAmt,
              exchangeRate: "1.0000",
              relatedEntityType: "vehicle_cost",
              relatedEntityId: costId,
              occurredAt: new Date().toISOString(),
            },
            ...prev.cashMovements,
          ]
        : prev.cashMovements,
    }));

    setCostDesc("");
    setCostAmount("");
    setCostFormKey((prev) => prev + 1);
  };

  const handleRemoveCost = (costId: string) => {
    updateWorkspace((prev) => ({
      ...prev,
      vehicleCosts: prev.vehicleCosts.filter((c) => c.id !== costId),
    }));
  };

  const openCreateDialog = () => {
    setNewMode(activeMode);
    const prefix = activeMode === "autos" ? "AUT" : "MOT";
    const count = state.vehicles.filter((v) => v.mode === activeMode).length + 1;
    setNewStockCode(`${prefix}-${String(count).padStart(2, "0")}`);
    setCreateOpen(true);
  };

  const handleCreateUnit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanPurchase = round2(toDecimal(newPurchase));
    const cleanList = round2(toDecimal(newList));
    const unit: VehicleUnit = {
      id: `VH-${Date.now().toString().slice(-6)}`,
      stockCode:
        newStockCode.trim().toUpperCase() ||
        `${newMode === "autos" ? "AUT" : "MOT"}-${Date.now().toString().slice(-3)}`,
      mode: newMode,
      condition: newCondition,
      brand: newBrand.trim(),
      model: newModel.trim(),
      year: Number(newYear) || 2025,
      color: newColor.trim() || "Por definir",
      vin: newVin.trim().toUpperCase() || "PENDIENTE",
      plate: newPlate.trim().toUpperCase() || "SIN PLACA",
      mileageKm: Math.max(0, Number(newKm) || 0),
      purchasePriceUsd: cleanPurchase,
      listPriceUsd: cleanList,
      status: newStatus,
      notes: newNotes.trim(),
      createdAt: new Date().toISOString(),
    };

    updateWorkspace((prev) => ({
      ...prev,
      vehicles: [unit, ...prev.vehicles],
    }));

    setNewBrand("");
    setNewModel("");
    setNewColor("");
    setNewVin("");
    setNewPlate("");
    setNewKm("0");
    setNewPurchase("");
    setNewList("");
    setNewNotes("");
    setCreateOpen(false);
    setSelectedId(unit.id);
  };

  return (
    <div className="space-y-5">
      {/* KPIs de Patio */}
      <section aria-label="Resumen de Patio" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <article className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-xs">
          <div className="text-xs font-medium text-zinc-500">
            Unidades Disponibles ({showAllModes ? "Todo" : activeMode === "autos" ? "Autos" : "Motos"})
          </div>
          <div className="mt-1 font-display text-2xl font-bold text-zinc-900">
            {kpis.availableCount}
          </div>
          <div className="mt-1 text-[11px] text-zinc-500">
            {kpis.inPatioCount} en patio · {kpis.inTallerCount} en taller
          </div>
        </article>

        <article className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-xs">
          <div className="text-xs font-medium text-zinc-500">Capital Real Invertido</div>
          <div className="mt-1 font-display text-2xl font-bold text-zinc-900">
            {formatUsd(kpis.investedUsd)}
          </div>
          <div className="mt-1 font-mono text-[11px] text-zinc-500">
            {formatVes(usdToVes(kpis.investedUsd, state.config.bcvRate))}
          </div>
        </article>

        <article className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-xs">
          <div className="text-xs font-medium text-zinc-500">Valor Comercial de Patio</div>
          <div className="mt-1 font-display text-2xl font-bold text-zinc-900">
            {formatUsd(kpis.listTotalUsd)}
          </div>
          <div className="mt-1 font-mono text-[11px] text-zinc-500">
            {formatVes(usdToVes(kpis.listTotalUsd, state.config.bcvRate))}
          </div>
        </article>

        <article className="rounded-2xl border border-zinc-200 bg-[#18181b] p-4 text-white shadow-xs">
          <div className="text-xs font-medium text-zinc-400">Utilidad Proyectada</div>
          <div className="mt-1 font-display text-2xl font-bold text-[#ff8400]">
            {formatUsd(kpis.projectedProfitUsd)}
          </div>
          <div className="mt-1 text-[11px] text-zinc-300">
            Precio lista menos compra y alistamiento
          </div>
        </article>
      </section>

      {/* Barra de controles */}
      <section className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-xs">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-56 flex-1 sm:flex-none">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
              <input
                type="search"
                aria-label="Buscar por modelo, VIN o placa"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Buscar modelo, placa o VIN..."
                className="w-full rounded-xl border border-zinc-200 bg-[#fafafa] py-2 pl-9 pr-3 text-xs text-zinc-900 placeholder:text-zinc-400"
              />
            </div>

            <div className="flex flex-wrap gap-1">
              {(["Todos", ...VEHICLE_STATUSES] as const).map((status) => (
                <button
                  key={status}
                  type="button"
                  onClick={() => setStatusFilter(status)}
                  className={`rounded-xl px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                    statusFilter === status
                      ? "bg-[#18181b] text-white"
                      : "bg-[#f4f3ef] text-zinc-700 hover:bg-zinc-200/70"
                  }`}
                >
                  {status}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowAllModes((prev) => !prev)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-[#f4f3ef] px-3 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-200/70 transition-colors"
            >
              <Warehouse className="h-3.5 w-3.5" />
              <span>
                {showAllModes
                  ? "Viendo: Autos + Motos"
                  : `Solo ${activeMode === "autos" ? "Autos" : "Motos"}`}
              </span>
            </button>

            <button
              type="button"
              onClick={openCreateDialog}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#ff8400] px-3.5 py-2 text-xs font-bold text-zinc-950 hover:bg-[#e97800] transition-colors"
            >
              <Plus className="h-4 w-4" />
              <span>Ingresar Unidad</span>
            </button>
          </div>
        </div>

        {/* Tabla responsiva de Patio */}
        <div
          tabIndex={0}
          role="region"
          aria-labelledby="patio-table-caption"
          className="table-wrapper mt-4 rounded-xl border border-zinc-200"
        >
          <table>
            <caption id="patio-table-caption" className="sr-only">
              Inventario de unidades y costo real acumulado del concesionario
            </caption>
            <thead>
              <tr className="border-b border-zinc-200 text-left text-[11px] font-semibold uppercase tracking-wide text-zinc-500">
                <th className="px-3 py-3">Unidad</th>
                <th className="px-3 py-3">Placa / VIN</th>
                <th className="px-3 py-3 text-right">Costo Real</th>
                <th className="px-3 py-3 text-right">Precio Lista</th>
                <th className="px-3 py-3 text-right">Margen Est.</th>
                <th className="px-3 py-3">Estado</th>
                <th className="px-3 py-3 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 text-xs">
              {filteredUnits.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-zinc-500">
                    No hay unidades con ese filtro. Prueba cambiar de estado o ingresar una nueva unidad.
                  </td>
                </tr>
              ) : (
                filteredUnits.map((unit) => {
                  const costs = costsByVehicle.get(unit.id) ?? [];
                  const margin = calcUnitMargin(unit, costs);
                  const bcvEquiv = usdToVes(unit.listPriceUsd, state.config.bcvRate);
                  return (
                    <tr key={unit.id} className="hover:bg-zinc-50/80 transition-colors">
                      <th className="px-3 py-3 text-left font-normal">
                        <div className="flex items-center gap-2">
                          <span className="rounded-md bg-[#f4f3ef] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-zinc-700">
                            {unit.stockCode}
                          </span>
                          <span className="font-bold text-zinc-900">
                            {unit.brand} {unit.model} ({unit.year})
                          </span>
                        </div>
                        <div className="mt-0.5 text-[11px] text-zinc-500">
                          {unit.condition} · {unit.color} ·{" "}
                          {unit.mileageKm.toLocaleString("es-VE")} km
                        </div>
                      </th>
                      <td data-label="Placa / VIN" className="px-3 py-3 font-mono text-[11px] text-zinc-700">
                        <div className="font-semibold text-zinc-900">{unit.plate}</div>
                        <div className="text-[10px] text-zinc-500">{unit.vin}</div>
                      </td>
                      <td data-label="Costo Real" className="px-3 py-3 text-right">
                        <div className="font-mono font-bold text-zinc-900">
                          {formatUsd(margin.realCostUsd)}
                        </div>
                        <div className="text-[10px] text-zinc-500">
                          Compra {formatUsd(unit.purchasePriceUsd)} +{" "}
                          {formatUsd(margin.extraCostsUsd)} ({costs.length})
                        </div>
                      </td>
                      <td data-label="Precio Lista" className="px-3 py-3 text-right">
                        <div className="font-mono font-bold text-zinc-900">
                          {formatUsd(unit.listPriceUsd)}
                        </div>
                        <div className="font-mono text-[10px] text-zinc-500">
                          {formatVes(bcvEquiv)}
                        </div>
                      </td>
                      <td data-label="Margen Est." className="px-3 py-3 text-right">
                        <div
                          className={`font-mono font-bold ${
                            Number(margin.profitUsd) >= 0
                              ? "text-emerald-700"
                              : "text-red-600"
                          }`}
                        >
                          {formatUsd(margin.profitUsd)}
                        </div>
                        <div className="text-[10px] text-zinc-500">
                          {margin.marginOnSalePct}% s/venta · ROI {margin.roiOnCostPct}%
                        </div>
                      </td>
                      <td data-label="Estado" className="px-3 py-3">
                        <span
                          className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${STATUS_BADGE[unit.status]}`}
                        >
                          {unit.status}
                        </span>
                      </td>
                      <td data-label="Acciones" className="px-3 py-3 text-right">
                        <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setSelectedId(unit.id)}
                            className="rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-zinc-800 hover:bg-zinc-100 transition-colors"
                          >
                            Ver / Costos
                          </button>
                          {unit.status !== "Vendido" && (
                            <button
                              type="button"
                              onClick={() => onGoToSale(unit.id)}
                              className="inline-flex items-center gap-1 rounded-lg bg-[#18181b] px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-zinc-800 transition-colors"
                            >
                              <span>Vender</span>
                              <ArrowRight className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Dialog Detalle y Costo Real de Unidad */}
      <NativeDialog
        open={Boolean(selectedUnit)}
        onClose={() => setSelectedId(null)}
        title={
          selectedUnit
            ? `${selectedUnit.stockCode} · ${selectedUnit.brand} ${selectedUnit.model} (${selectedUnit.year})`
            : "Detalle de Unidad"
        }
        subtitle={
          selectedUnit
            ? `VIN: ${selectedUnit.vin} · Placa: ${selectedUnit.plate} · ${selectedUnit.color}`
            : undefined
        }
      >
        {selectedUnit && selectedMargin && (
          <div className="space-y-5">
            {/* Estado y acciones públicas */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-[#f4f3ef] p-3.5">
              <label className="text-xs">
                <span className="block font-semibold text-zinc-600">Estado de la Unidad</span>
                <select
                  value={selectedUnit.status}
                  onChange={(e) =>
                    handleStatusChange(selectedUnit.id, e.target.value as VehicleStatus)
                  }
                  className="mt-1 rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-zinc-900"
                >
                  {VEHICLE_STATUSES.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </label>

              <div className="flex flex-wrap items-center gap-2">
                <a
                  href={buildVehicleShareWhatsApp(selectedUnit, state.config)}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 transition-colors"
                >
                  <MessageCircle className="h-3.5 w-3.5" />
                  <span>Ficha WhatsApp</span>
                </a>

                {selectedUnit.status !== "Vendido" && (
                  <button
                    type="button"
                    onClick={() => {
                      const id = selectedUnit.id;
                      setSelectedId(null);
                      onGoToSale(id);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#ff8400] px-3.5 py-2 text-xs font-bold text-zinc-950 hover:bg-[#e97800] transition-colors"
                  >
                    <span>Cotizar / Vender</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>

            {/* Desglose Costo Real vs Margen */}
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <div className="rounded-xl border border-zinc-200 bg-white p-3">
                <div className="text-[11px] text-zinc-500">Compra Base</div>
                <div className="mt-0.5 font-mono text-sm font-bold text-zinc-900">
                  {formatUsd(selectedUnit.purchasePriceUsd)}
                </div>
              </div>
              <div className="rounded-xl border border-zinc-200 bg-white p-3">
                <div className="text-[11px] text-zinc-500">Gastos Cargados</div>
                <div className="mt-0.5 font-mono text-sm font-bold text-amber-700">
                  {formatUsd(selectedMargin.extraCostsUsd)}
                </div>
              </div>
              <div className="rounded-xl border border-zinc-200 bg-zinc-900 p-3 text-white">
                <div className="text-[11px] text-zinc-400">Costo Real Total</div>
                <div className="mt-0.5 font-mono text-sm font-bold text-white">
                  {formatUsd(selectedMargin.realCostUsd)}
                </div>
              </div>
              <div className="rounded-xl border border-zinc-200 bg-emerald-50 p-3">
                <div className="text-[11px] text-emerald-700">Utilidad Proyectada</div>
                <div className="mt-0.5 font-mono text-sm font-bold text-emerald-800">
                  {formatUsd(selectedMargin.profitUsd)}
                </div>
                <div className="text-[10px] text-emerald-700">
                  ROI {selectedMargin.roiOnCostPct}%
                </div>
              </div>
            </div>

            {/* Lista de gastos de la unidad */}
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wide text-zinc-600">
                Historial de Costos de Esta Unidad ({selectedUnitCosts.length})
              </h3>
              <div className="mt-2 space-y-2">
                {selectedUnitCosts.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-zinc-200 p-3 text-xs text-zinc-500">
                    Sin gastos adicionales registrados todavía. Agrega latonería, repuestos o gestoría abajo.
                  </p>
                ) : (
                  selectedUnitCosts.map((cost) => (
                    <div
                      key={cost.id}
                      className="flex items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-white px-3 py-2 text-xs"
                    >
                      <div>
                        <span className="font-semibold text-zinc-900">{cost.category}</span>
                        <span className="mx-1.5 text-zinc-300">·</span>
                        <span className="text-zinc-600">{cost.description}</span>
                        <div className="text-[10px] text-zinc-400">{cost.incurredOn}</div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="font-mono font-bold text-zinc-900">
                          {formatUsd(cost.amountUsd)}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleRemoveCost(cost.id)}
                          aria-label={`Eliminar gasto ${cost.description}`}
                          className="rounded-lg p-1 text-zinc-400 hover:bg-red-50 hover:text-red-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Agregar nuevo gasto */}
            <form
              key={costFormKey}
              onSubmit={handleAddCost}
              className="rounded-xl border border-zinc-200 bg-[#fafafa] p-4 space-y-3"
            >
              <h3 className="text-xs font-bold text-zinc-900">
                + Cargar Costo / Alistamiento a Esta Unidad
              </h3>
              <div className="grid gap-3 sm:grid-cols-3">
                <label className="text-xs">
                  <span className="font-semibold text-zinc-700">Categoría</span>
                  <select
                    value={costCategory}
                    onChange={(e) => setCostCategory(e.target.value as CostCategory)}
                    className="mt-1 w-full rounded-xl border border-zinc-300 bg-white px-2.5 py-2 text-xs text-zinc-900"
                  >
                    {COST_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="text-xs sm:col-span-2">
                  <span className="font-semibold text-zinc-700">Descripción *</span>
                  <input
                    required
                    minLength={2}
                    value={costDesc}
                    onChange={(e) => setCostDesc(e.target.value)}
                    placeholder="Ej: Pulitura, cambio de cauchos o traspaso"
                    className="field-control mt-1 w-full rounded-xl border border-zinc-300 bg-white px-3 py-2 text-xs text-zinc-900"
                  />
                  <span className="error-msg">Ingresa al menos 2 caracteres.</span>
                </label>
              </div>

              <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                <label className="text-xs sm:w-44">
                  <span className="font-semibold text-zinc-700">Monto USD *</span>
                  <input
                    required
                    type="number"
                    step="0.01"
                    min="0.01"
                    value={costAmount}
                    onChange={(e) => setCostAmount(e.target.value)}
                    placeholder="250.00"
                    className="field-control mt-1 w-full rounded-xl border border-zinc-300 bg-white px-3 py-2 font-mono text-xs font-bold text-zinc-900"
                  />
                  <span className="error-msg">Debe ser mayor a 0.</span>
                </label>

                <label className="inline-flex items-center gap-2 text-xs text-zinc-700">
                  <input
                    type="checkbox"
                    checked={recordCashOut}
                    onChange={(e) => setRecordCashOut(e.target.checked)}
                    className="h-4 w-4 rounded border-zinc-300 accent-[#ff8400]"
                  />
                  <span>Registrar también como Egreso en Caja</span>
                </label>

                <button
                  type="submit"
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#18181b] px-4 py-2 text-xs font-semibold text-white hover:bg-zinc-800 transition-colors"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Agregar Costo</span>
                </button>
              </div>
            </form>
          </div>
        )}
      </NativeDialog>

      {/* Dialog Ingresar Nueva Unidad */}
      <NativeDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Ingresar Nueva Unidad al Patio"
        subtitle="Registra compra base, VIN/placa y precio objetivo sin menús contables complejos."
      >
        <form onSubmit={handleCreateUnit} className="grid gap-3 sm:grid-cols-2">
          <label className="text-xs">
            <span className="font-semibold text-zinc-700">Tipo *</span>
            <select
              value={newMode}
              onChange={(e) => setNewMode(e.target.value as DealerMode)}
              className="mt-1 w-full rounded-xl border border-zinc-300 bg-white px-3 py-2 text-xs text-zinc-900"
            >
              <option value="autos">Automóvil / Camioneta</option>
              <option value="motos">Motocicleta</option>
            </select>
          </label>

          <label className="text-xs">
            <span className="font-semibold text-zinc-700">Condición *</span>
            <select
              value={newCondition}
              onChange={(e) => setNewCondition(e.target.value as VehicleCondition)}
              className="mt-1 w-full rounded-xl border border-zinc-300 bg-white px-3 py-2 text-xs text-zinc-900"
            >
              <option value="Usado">Usado</option>
              <option value="Nuevo">Nuevo (0 km)</option>
            </select>
          </label>

          <label className="text-xs">
            <span className="font-semibold text-zinc-700">Marca *</span>
            <input
              required
              value={newBrand}
              onChange={(e) => setNewBrand(e.target.value)}
              placeholder={newMode === "autos" ? "Ej: Andina" : "Ej: Sierra"}
              className="field-control mt-1 w-full rounded-xl border border-zinc-300 px-3 py-2 text-xs"
            />
          </label>

          <label className="text-xs">
            <span className="font-semibold text-zinc-700">Modelo / Versión *</span>
            <input
              required
              value={newModel}
              onChange={(e) => setNewModel(e.target.value)}
              placeholder={newMode === "autos" ? "Ej: Pickup 4x4" : "Ej: Trail 150"}
              className="field-control mt-1 w-full rounded-xl border border-zinc-300 px-3 py-2 text-xs"
            />
          </label>

          <div className="grid grid-cols-2 gap-2">
            <label className="text-xs">
              <span className="font-semibold text-zinc-700">Año *</span>
              <input
                required
                type="number"
                min="1970"
                max="2035"
                value={newYear}
                onChange={(e) => setNewYear(e.target.value)}
                className="field-control mt-1 w-full rounded-xl border border-zinc-300 px-3 py-2 font-mono text-xs"
              />
            </label>
            <label className="text-xs">
              <span className="font-semibold text-zinc-700">Código Stock *</span>
              <input
                required
                value={newStockCode}
                onChange={(e) => setNewStockCode(e.target.value)}
                className="field-control mt-1 w-full rounded-xl border border-zinc-300 px-3 py-2 font-mono text-xs uppercase"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <label className="text-xs">
              <span className="font-semibold text-zinc-700">Color</span>
              <input
                value={newColor}
                onChange={(e) => setNewColor(e.target.value)}
                placeholder="Blanco"
                className="mt-1 w-full rounded-xl border border-zinc-300 px-3 py-2 text-xs"
              />
            </label>
            <label className="text-xs">
              <span className="font-semibold text-zinc-700">Kilometraje</span>
              <input
                type="number"
                min="0"
                value={newKm}
                onChange={(e) => setNewKm(e.target.value)}
                className="mt-1 w-full rounded-xl border border-zinc-300 px-3 py-2 font-mono text-xs"
              />
            </label>
          </div>

          <label className="text-xs">
            <span className="font-semibold text-zinc-700">VIN / Serial Motor</span>
            <input
              value={newVin}
              onChange={(e) => setNewVin(e.target.value)}
              placeholder="8AJEX8CD..."
              className="mt-1 w-full rounded-xl border border-zinc-300 px-3 py-2 font-mono text-xs uppercase"
            />
          </label>

          <div className="grid grid-cols-2 gap-2">
            <label className="text-xs">
              <span className="font-semibold text-zinc-700">Placa</span>
              <input
                value={newPlate}
                onChange={(e) => setNewPlate(e.target.value)}
                placeholder="SIN PLACA"
                className="mt-1 w-full rounded-xl border border-zinc-300 px-3 py-2 font-mono text-xs uppercase"
              />
            </label>
            <label className="text-xs">
              <span className="font-semibold text-zinc-700">Estado Inicial</span>
              <select
                value={newStatus}
                onChange={(e) => setNewStatus(e.target.value as VehicleStatus)}
                className="mt-1 w-full rounded-xl border border-zinc-300 bg-white px-2.5 py-2 text-xs"
              >
                <option value="En Patio">En Patio</option>
                <option value="En Taller">En Taller</option>
                <option value="Reservado">Reservado</option>
              </select>
            </label>
          </div>

          <label className="text-xs">
            <span className="font-semibold text-zinc-700">Precio Compra Base (USD) *</span>
            <input
              required
              type="number"
              step="0.01"
              min="0"
              value={newPurchase}
              onChange={(e) => setNewPurchase(e.target.value)}
              placeholder="15000.00"
              className="field-control mt-1 w-full rounded-xl border border-zinc-300 px-3 py-2 font-mono text-xs font-bold"
            />
          </label>

          <label className="text-xs">
            <span className="font-semibold text-zinc-700">Precio Venta Objetivo (USD) *</span>
            <input
              required
              type="number"
              step="0.01"
              min="0"
              value={newList}
              onChange={(e) => setNewList(e.target.value)}
              placeholder="18500.00"
              className="field-control mt-1 w-full rounded-xl border border-zinc-300 px-3 py-2 font-mono text-xs font-bold"
            />
          </label>

          <label className="text-xs sm:col-span-2">
            <span className="font-semibold text-zinc-700">Notas visibles en ficha</span>
            <textarea
              rows={2}
              value={newNotes}
              onChange={(e) => setNewNotes(e.target.value)}
              placeholder="Cauchos nuevos, mantenimiento al día..."
              className="mt-1 w-full rounded-xl border border-zinc-300 p-2.5 text-xs"
            />
          </label>

          <div className="sm:col-span-2 flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="rounded-xl border border-zinc-300 px-4 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-100"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="rounded-xl bg-[#ff8400] px-5 py-2 text-xs font-bold text-zinc-950 hover:bg-[#e97800]"
            >
              Guardar Unidad
            </button>
          </div>
        </form>
      </NativeDialog>
    </div>
  );
}
