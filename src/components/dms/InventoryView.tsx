"use client";

import { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Lock,
  Plus,
  Search,
} from "lucide-react";
import { formatLocal, formatUsd, usdToLocal } from "@/lib/dms/money";
import {
  canAddVehicleExpense,
  canCreateVehicle,
  canEditPdi,
  canEditVehiclePrice,
  canUseQuoter,
  canViewFinancialCosts,
  projectVehicleForRole,
} from "@/lib/dms/rbac";
import { ALLOWED_VEHICLE_TRANSITIONS } from "@/lib/dms/rules";
import {
  addVehicleExpenseService,
  createVehicleService,
  transitionVehicleStatusService,
  updateVehiclePriceService,
} from "@/lib/dms/service";
import {
  VEHICLE_STATUS_ORDER,
  type BodyType,
  type DmsState,
  type ExpenseKind,
  type RoleProjectedVehicle,
  type UserProfile,
  type VehicleCondition,
  type VehicleStatus,
} from "@/lib/dms/types";
import { NativeDialog } from "@/components/NativeDialog";
import { VehicleIllustration } from "./VehicleIllustration";

interface InventoryViewProps {
  state: DmsState;
  currentUser: UserProfile;
  onGoToQuoter: (vehicleId: string) => void;
  onNotify: (msg: string, isErr?: boolean) => void;
}

const STATUS_BADGE: Record<VehicleStatus, string> = {
  "En Tránsito": "bg-zinc-100 text-zinc-700 border-zinc-300",
  "En Alistamiento (PDI)": "bg-amber-100 text-amber-800 border-amber-300",
  Disponible: "bg-emerald-100 text-emerald-800 border-emerald-300",
  Reservado: "bg-sky-100 text-sky-800 border-sky-300",
  "Vendido (En Trámite)": "bg-orange-100 text-orange-800 border-orange-300",
  Entregado: "bg-zinc-200 text-zinc-700 border-zinc-300",
};

export function InventoryView({
  state,
  currentUser,
  onGoToQuoter,
  onNotify,
}: InventoryViewProps) {
  const [statusFilter, setStatusFilter] = useState<VehicleStatus | "Todos">("Todos");
  const [bodyFilter, setBodyFilter] = useState<BodyType | "Todas">("Todas");
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);

  // Modal Precio / Gasto
  const [priceDraft, setPriceDraft] = useState("");
  const [expKind, setExpKind] = useState<ExpenseKind>("Alistamiento PDI");
  const [expDesc, setExpDesc] = useState("");
  const [expAmount, setExpAmount] = useState("");
  const [expKey, setExpKey] = useState(0);

  // Modal Alta de Vehículo
  const [createOpen, setCreateOpen] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [nBrand, setNBrand] = useState("");
  const [nModel, setNModel] = useState("");
  const [nVersion, setNVersion] = useState("");
  const [nYear, setNYear] = useState("2026");
  const [nColor, setNColor] = useState("");
  const [nBody, setNBody] = useState<BodyType>("SUV");
  const [nVin, setNVin] = useState("");
  const [nPlate, setNPlate] = useState("");
  const [nCond, setNCond] = useState<VehicleCondition>("Nuevo");
  const [nKm, setNKm] = useState("0");
  const [nLocation, setNLocation] = useState("Patio Recepción");
  const [nStatus, setNStatus] = useState<"En Tránsito" | "En Alistamiento (PDI)">(
    "En Alistamiento (PDI)"
  );
  const [nAcqCost, setNAcqCost] = useState("");
  const [nListPrice, setNListPrice] = useState("");
  const [nNotes, setNNotes] = useState("");

  const projected = useMemo(
    () =>
      state.vehicles.map((v) =>
        projectVehicleForRole(v, state.expenses, currentUser.role, state.referenceNowIso)
      ),
    [state.vehicles, state.expenses, currentUser.role, state.referenceNowIso]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return projected.filter((item) => {
      if (statusFilter !== "Todos" && item.vehicle.status !== statusFilter) return false;
      if (bodyFilter !== "Todas" && item.vehicle.bodyType !== bodyFilter) return false;
      if (!q) return true;
      return `${item.vehicle.stockCode} ${item.vehicle.brand} ${item.vehicle.model} ${item.vehicle.vin} ${item.vehicle.plate}`
        .toLowerCase()
        .includes(q);
    });
  }, [projected, statusFilter, bodyFilter, search]);

  const selectedItem: RoleProjectedVehicle | null = useMemo(
    () => projected.find((p) => p.vehicle.id === selectedId) ?? null,
    [projected, selectedId]
  );

  const openDetail = (item: RoleProjectedVehicle) => {
    setSelectedId(item.vehicle.id);
    setPriceDraft(item.vehicle.listPriceUsd);
    setExpKind(currentUser.role === "pdi" ? "Alistamiento PDI" : "Alistamiento PDI");
  };

  const handleTransition = (vehicleId: string, nextStatus: VehicleStatus) => {
    try {
      transitionVehicleStatusService(currentUser, vehicleId, nextStatus);
      onNotify(`Estado actualizado a "${nextStatus}".`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Transición bloqueada", true);
    }
  };

  const handleUpdatePrice = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedItem) return;
    try {
      updateVehiclePriceService(currentUser, selectedItem.vehicle.id, priceDraft);
      onNotify("Precio base actualizado y registrado en Auditoría.");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Error al actualizar precio", true);
    }
  };

  const handleAddExpense = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedItem) return;
    try {
      addVehicleExpenseService(currentUser, {
        vehicleId: selectedItem.vehicle.id,
        kind: expKind,
        category: expKind,
        description: expDesc,
        amountUsd: expAmount,
      });
      setExpDesc("");
      setExpAmount("");
      setExpKey((prev) => prev + 1);
      onNotify("Gasto sumado al vehículo y auditado.");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Error al registrar gasto", true);
    }
  };

  const handleCreateVehicle = (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError(null);
    try {
      const created = createVehicleService(currentUser, {
        brand: nBrand,
        model: nModel,
        version: nVersion,
        year: Number(nYear) || 2026,
        color: nColor,
        bodyType: nBody,
        vin: nVin,
        plate: nPlate,
        condition: nCond,
        mileageKm: Number(nKm) || 0,
        location: nLocation,
        initialStatus: nStatus,
        acquisitionCostUsd: canViewFinancialCosts(currentUser.role) ? nAcqCost : "0",
        listPriceUsd: nListPrice,
        notes: nNotes,
      });
      setNBrand("");
      setNModel("");
      setNVersion("");
      setNColor("");
      setNVin("");
      setNPlate("");
      setNAcqCost("");
      setNListPrice("");
      setNNotes("");
      setCreateOpen(false);
      setSelectedId(created.id);
      onNotify(`Vehículo ${created.stockCode} registrado con VIN único ${created.vin}.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Error al registrar unidad.";
      setCreateError(msg);
    }
  };

  return (
    <div className="space-y-5">
      <section className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-xs space-y-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h1 className="font-display text-lg font-bold text-zinc-900">
              Inventario 360° por VIN / Chasis ({filtered.length} de {projected.length})
            </h1>
            <p className="text-xs text-zinc-500">
              {canViewFinancialCosts(currentUser.role)
                ? "Vista gerencial completa: incluye costo de adquisición, gastos reales y margen proyectado."
                : "Vista comercial/operativa blindada: costos de adquisición y márgenes ocultos por seguridad RBAC."}
            </p>
          </div>

          {canCreateVehicle(currentUser.role) && (
            <button
              type="button"
              onClick={() => {
                setCreateError(null);
                setCreateOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#ff8400] px-4 py-2 text-xs font-bold text-zinc-950 hover:bg-[#e97800]"
            >
              <Plus className="h-4 w-4" />
              <span>Alta de Vehículo (VIN Único)</span>
            </button>
          )}
        </div>

        {/* Filtros */}
        <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-56 flex-1 sm:flex-none">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
              <input
                type="search"
                aria-label="Buscar por VIN, marca, modelo o placa"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar VIN, marca, modelo o código..."
                className="w-full rounded-xl border border-zinc-200 bg-[#fafafa] py-2 pl-9 pr-3 text-xs"
              />
            </div>

            <select
              aria-label="Filtrar por carrocería"
              value={bodyFilter}
              onChange={(e) => setBodyFilter(e.target.value as BodyType | "Todas")}
              className="rounded-xl border border-zinc-200 bg-[#fafafa] px-3 py-2 text-xs font-semibold"
            >
              <option value="Todas">Todas las carrocerías</option>
              <option value="SUV">SUV</option>
              <option value="Sedán">Sedán</option>
              <option value="Pickup">Pickup</option>
              <option value="Compacto">Compacto</option>
            </select>
          </div>

          <div className="flex flex-wrap gap-1">
            {(["Todos", ...VEHICLE_STATUS_ORDER] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`rounded-xl px-2.5 py-1.5 text-[11px] font-semibold transition-colors ${
                  statusFilter === st
                    ? "bg-[#18181b] text-white"
                    : "bg-[#f4f3ef] text-zinc-700 hover:bg-zinc-200/70"
                }`}
              >
                {st}
              </button>
            ))}
          </div>
        </div>

        {/* Tabla responsiva de Inventario */}
        <div
          tabIndex={0}
          role="region"
          aria-labelledby="inventory-table-caption"
          className="table-wrapper rounded-xl border border-zinc-200"
        >
          <table>
            <caption id="inventory-table-caption" className="sr-only">
              Inventario de vehículos por VIN y estado operativo
            </caption>
            <thead>
              <tr className="border-b border-zinc-200 text-left text-[11px] font-semibold uppercase tracking-wide text-zinc-500">
                <th className="px-3 py-3">Vehículo / Carrocería</th>
                <th className="px-3 py-3">VIN / Ubicación</th>
                <th className="px-3 py-3 text-right">Días Patio</th>
                <th className="px-3 py-3 text-right">Precio Lista</th>
                {canViewFinancialCosts(currentUser.role) && (
                  <th className="px-3 py-3 text-right">Costo Real / Margen</th>
                )}
                <th className="px-3 py-3">Estado</th>
                <th className="px-3 py-3 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 text-xs">
              {filtered.map((item) => {
                const { vehicle: v, financials, patioAgeDays, agingAlert } = item;
                return (
                  <tr key={v.id} className="hover:bg-zinc-50/80 transition-colors">
                    <th className="px-3 py-3 text-left font-normal">
                      <div className="flex items-center gap-3">
                        <VehicleIllustration
                          bodyType={v.bodyType}
                          className="h-9 w-16 shrink-0"
                        />
                        <div>
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="rounded bg-[#f4f3ef] px-1.5 py-0.5 font-mono text-[10px] font-bold text-zinc-700">
                              {v.stockCode}
                            </span>
                            <span className="font-bold text-zinc-900">
                              {v.brand} {v.model} ({v.year})
                            </span>
                          </div>
                          <div className="mt-0.5 text-[11px] text-zinc-500">
                            {v.version} · {v.condition} · {v.color}
                          </div>
                        </div>
                      </div>
                    </th>

                    <td data-label="VIN / Ubicación" className="px-3 py-3">
                      <div className="font-mono text-[11px] font-semibold text-zinc-900">
                        {v.vin}
                      </div>
                      <div className="text-[11px] text-zinc-500">
                        {v.location} · Placa {v.plate}
                      </div>
                    </td>

                    <td data-label="Días Patio" className="px-3 py-3 text-right">
                      {patioAgeDays > 0 ? (
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-mono text-[11px] font-bold tabular-nums ${
                            agingAlert === "red"
                              ? "bg-red-100 text-red-800"
                              : agingAlert === "yellow"
                                ? "bg-amber-100 text-amber-800"
                                : "bg-zinc-100 text-zinc-700"
                          }`}
                        >
                          {agingAlert !== "none" && <AlertTriangle className="h-3 w-3" />}
                          {patioAgeDays}d
                        </span>
                      ) : (
                        <span className="text-zinc-400">—</span>
                      )}
                    </td>

                    <td data-label="Precio Lista" className="px-3 py-3 text-right">
                      <div className="font-mono font-bold tabular-nums text-zinc-900">
                        {formatUsd(v.listPriceUsd)}
                      </div>
                      <div className="font-mono text-[10px] tabular-nums text-zinc-500">
                        {formatLocal(
                          usdToLocal(v.listPriceUsd, state.policy.exchangeRateLocalPerUsd),
                          state.policy.localCurrencyLabel
                        )}
                      </div>
                    </td>

                    {canViewFinancialCosts(currentUser.role) && (
                      <td data-label="Costo Real / Margen" className="px-3 py-3 text-right">
                        {financials ? (
                          <>
                            <div className="font-mono font-semibold tabular-nums text-zinc-800">
                              {formatUsd(financials.totalRealCostUsd)}
                            </div>
                            <div
                              className={`font-mono text-[11px] font-bold tabular-nums ${
                                Number(financials.projectedProfitUsd) >= 0
                                  ? "text-emerald-700"
                                  : "text-red-600"
                              }`}
                            >
                              Margen {formatUsd(financials.projectedProfitUsd)} ({financials.marginPct}%)
                            </div>
                          </>
                        ) : null}
                      </td>
                    )}

                    <td data-label="Estado" className="px-3 py-3">
                      <span
                        className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${STATUS_BADGE[v.status]}`}
                      >
                        {v.status}
                      </span>
                      {v.status === "Reservado" && v.reservedByName && (
                        <div className="mt-0.5 text-[10px] text-sky-800">
                          Por {v.reservedByName}
                        </div>
                      )}
                    </td>

                    <td data-label="Acciones" className="px-3 py-3 text-right">
                      <div className="inline-flex flex-wrap justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => openDetail(item)}
                          className="rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-zinc-800 hover:bg-zinc-100"
                        >
                          Ficha 360°
                        </button>
                        {v.status === "Disponible" && canUseQuoter(currentUser.role) && (
                          <button
                            type="button"
                            onClick={() => onGoToQuoter(v.id)}
                            className="inline-flex items-center gap-1 rounded-lg bg-[#18181b] px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-zinc-800"
                          >
                            <span>Cotizar</span>
                            <ArrowRight className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Dialog Ficha 360° */}
      <NativeDialog
        open={Boolean(selectedItem)}
        onClose={() => setSelectedId(null)}
        title={
          selectedItem
            ? `${selectedItem.vehicle.stockCode} · ${selectedItem.vehicle.brand} ${selectedItem.vehicle.model} (${selectedItem.vehicle.year})`
            : "Ficha 360°"
        }
        subtitle={
          selectedItem
            ? `VIN: ${selectedItem.vehicle.vin} · Placa: ${selectedItem.vehicle.plate} · ${selectedItem.vehicle.location}`
            : undefined
        }
      >
        {selectedItem && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-zinc-200 bg-[#f4f3ef] p-4">
              <div className="flex items-center gap-3">
                <VehicleIllustration
                  bodyType={selectedItem.vehicle.bodyType}
                  className="h-12 w-24"
                />
                <div className="text-xs">
                  <div className="font-bold text-zinc-900">
                    {selectedItem.vehicle.version} · {selectedItem.vehicle.color}
                  </div>
                  <div className="text-zinc-600">
                    {selectedItem.vehicle.condition} ·{" "}
                    {selectedItem.vehicle.mileageKm.toLocaleString("es-VE")} km
                  </div>
                  <div className="mt-1">
                    <span
                      className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold ${STATUS_BADGE[selectedItem.vehicle.status]}`}
                    >
                      {selectedItem.vehicle.status}
                    </span>
                  </div>
                </div>
              </div>

              <div className="text-right">
                <div className="text-[11px] text-zinc-500">Precio Lista</div>
                <div className="font-display text-xl font-bold tabular-nums text-zinc-900">
                  {formatUsd(selectedItem.vehicle.listPriceUsd)}
                </div>
                <div className="font-mono text-[11px] tabular-nums text-zinc-500">
                  {formatLocal(
                    usdToLocal(
                      selectedItem.vehicle.listPriceUsd,
                      state.policy.exchangeRateLocalPerUsd
                    ),
                    state.policy.localCurrencyLabel
                  )}
                </div>
              </div>
            </div>

            {/* Máquina de estados estricta */}
            {ALLOWED_VEHICLE_TRANSITIONS[selectedItem.vehicle.status].length > 0 && (
              <div className="rounded-xl border border-zinc-200 bg-white p-3.5 flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-zinc-700">
                  Transiciones permitidas desde &ldquo;{selectedItem.vehicle.status}&rdquo;:
                </span>
                <div className="flex flex-wrap gap-2">
                  {ALLOWED_VEHICLE_TRANSITIONS[selectedItem.vehicle.status].map((nextSt) => {
                    const disabledByRole =
                      (nextSt === "Disponible" && !canEditPdi(currentUser.role)) ||
                      (nextSt === "Reservado" && !canUseQuoter(currentUser.role)) ||
                      nextSt === "Vendido (En Trámite)" ||
                      nextSt === "Entregado";
                    if (nextSt === "Vendido (En Trámite)" || nextSt === "Entregado") {
                      return null; // Esas transiciones solo ocurren desde Cotizador / Compuerta de Entrega
                    }
                    return (
                      <button
                        key={nextSt}
                        type="button"
                        disabled={disabledByRole}
                        onClick={() => handleTransition(selectedItem.vehicle.id, nextSt)}
                        className="rounded-xl bg-[#18181b] px-3 py-1.5 text-xs font-semibold text-white hover:bg-zinc-800 disabled:opacity-40"
                      >
                        Pasar a {nextSt}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Ficha Financiera Interna vs Blindaje RBAC */}
            {selectedItem.financials ? (
              <div className="rounded-xl border border-zinc-200 bg-white p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-zinc-600">
                    Ficha Financiera Interna (Solo Dirección / Gerencia / Finanzas)
                  </h3>
                  {canEditVehiclePrice(currentUser.role) && (
                    <form onSubmit={handleUpdatePrice} className="flex items-center gap-1.5">
                      <input
                        type="number"
                        step="0.01"
                        min="1"
                        aria-label="Editar precio base USD"
                        value={priceDraft}
                        onChange={(e) => setPriceDraft(e.target.value)}
                        className="w-28 rounded-lg border border-zinc-300 px-2 py-1 font-mono text-xs font-bold tabular-nums"
                      />
                      <button
                        type="submit"
                        className="rounded-lg bg-[#ff8400] px-2.5 py-1 text-[11px] font-bold text-zinc-950"
                      >
                        Actualizar Precio
                      </button>
                    </form>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  <div className="rounded-xl bg-[#fafafa] p-2.5">
                    <div className="text-[11px] text-zinc-500">Costo Adquisición</div>
                    <div className="font-mono text-sm font-bold tabular-nums">
                      {formatUsd(selectedItem.financials.acquisitionCostUsd)}
                    </div>
                  </div>
                  <div className="rounded-xl bg-[#fafafa] p-2.5">
                    <div className="text-[11px] text-zinc-500">Alistamiento PDI</div>
                    <div className="font-mono text-sm font-bold tabular-nums text-amber-700">
                      {formatUsd(selectedItem.financials.pdiExpensesUsd)}
                    </div>
                  </div>
                  <div className="rounded-xl bg-[#fafafa] p-2.5">
                    <div className="text-[11px] text-zinc-500">Legales / Operativos</div>
                    <div className="font-mono text-sm font-bold tabular-nums text-amber-700">
                      {formatUsd(selectedItem.financials.legalAndOpsExpensesUsd)}
                    </div>
                  </div>
                  <div className="rounded-xl bg-[#18181b] p-2.5 text-white">
                    <div className="text-[11px] text-zinc-400">Costo Real / Margen</div>
                    <div className="font-mono text-sm font-bold tabular-nums">
                      {formatUsd(selectedItem.financials.totalRealCostUsd)}
                    </div>
                    <div className="text-[10px] font-semibold text-emerald-400 tabular-nums">
                      +{formatUsd(selectedItem.financials.projectedProfitUsd)} ({selectedItem.financials.marginPct}%)
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-2 rounded-xl border border-zinc-200 bg-zinc-50 p-3 text-xs text-zinc-600">
                <Lock className="h-4 w-4 shrink-0 text-zinc-500" />
                <span>
                  Blindaje RBAC activo: los costos de adquisición y utilidades netas no son visibles para tu rol ({currentUser.shortLabel}).
                </span>
              </div>
            )}

            {/* Gastos asociados */}
            {canAddVehicleExpense(currentUser.role) && (
              <div className="rounded-xl border border-zinc-200 bg-[#fafafa] p-4 space-y-3">
                <h3 className="text-xs font-bold text-zinc-900">
                  Registrar Gasto de Reacondicionamiento / Legal ({selectedItem.expenses.length})
                </h3>
                {selectedItem.expenses.length > 0 && (
                  <div className="space-y-1.5">
                    {selectedItem.expenses.map((exp) => (
                      <div
                        key={exp.id}
                        className="flex items-center justify-between rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs"
                      >
                        <div>
                          <span className="font-semibold">{exp.kind}:</span> {exp.description}
                        </div>
                        <span className="font-mono font-bold tabular-nums">
                          {formatUsd(exp.amountUsd)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                <form key={expKey} onSubmit={handleAddExpense} className="grid gap-2.5 sm:grid-cols-4">
                  <select
                    aria-label="Tipo de gasto"
                    value={expKind}
                    onChange={(e) => setExpKind(e.target.value as ExpenseKind)}
                    className="rounded-xl border border-zinc-300 bg-white px-2.5 py-2 text-xs"
                  >
                    <option value="Alistamiento PDI">Alistamiento PDI</option>
                    {currentUser.role !== "pdi" && (
                      <>
                        <option value="Legal">Legal</option>
                        <option value="Operativo">Operativo</option>
                      </>
                    )}
                  </select>
                  <input
                    required
                    minLength={2}
                    value={expDesc}
                    onChange={(e) => setExpDesc(e.target.value)}
                    placeholder="Descripción del gasto..."
                    className="field-control sm:col-span-2 rounded-xl border border-zinc-300 bg-white px-3 py-2 text-xs"
                  />
                  <div className="flex gap-1.5">
                    <input
                      required
                      type="number"
                      step="0.01"
                      min="0.01"
                      value={expAmount}
                      onChange={(e) => setExpAmount(e.target.value)}
                      placeholder="USD"
                      className="field-control w-full rounded-xl border border-zinc-300 bg-white px-2.5 py-2 font-mono text-xs font-bold tabular-nums"
                    />
                    <button
                      type="submit"
                      className="shrink-0 rounded-xl bg-[#18181b] px-3 py-2 text-xs font-semibold text-white"
                    >
                      Sumar
                    </button>
                  </div>
                </form>
              </div>
            )}
          </div>
        )}
      </NativeDialog>

      {/* Dialog Alta de Vehículo (Integridad VIN) */}
      <NativeDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Alta de Vehículo con Integridad VIN"
        subtitle="El sistema bloquea automáticamente cualquier VIN / Serial de Chasis duplicado."
      >
        <form onSubmit={handleCreateVehicle} className="grid gap-3 sm:grid-cols-2">
          {createError && (
            <div
              role="alert"
              className="sm:col-span-2 rounded-xl border border-red-300 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-800"
            >
              {createError}
            </div>
          )}

          <label className="text-xs">
            <span className="font-semibold text-zinc-700">Marca *</span>
            <input
              required
              value={nBrand}
              onChange={(e) => setNBrand(e.target.value)}
              placeholder="Ej: Andina"
              className="field-control mt-1 w-full rounded-xl border border-zinc-300 px-3 py-2 text-xs"
            />
          </label>
          <label className="text-xs">
            <span className="font-semibold text-zinc-700">Modelo *</span>
            <input
              required
              value={nModel}
              onChange={(e) => setNModel(e.target.value)}
              placeholder="Ej: SUV Touring"
              className="field-control mt-1 w-full rounded-xl border border-zinc-300 px-3 py-2 text-xs"
            />
          </label>
          <label className="text-xs">
            <span className="font-semibold text-zinc-700">Versión</span>
            <input
              value={nVersion}
              onChange={(e) => setNVersion(e.target.value)}
              placeholder="Ej: 4x4 Automático"
              className="mt-1 w-full rounded-xl border border-zinc-300 px-3 py-2 text-xs"
            />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="text-xs">
              <span className="font-semibold text-zinc-700">Año *</span>
              <input
                required
                type="number"
                value={nYear}
                onChange={(e) => setNYear(e.target.value)}
                className="mt-1 w-full rounded-xl border border-zinc-300 px-3 py-2 font-mono text-xs"
              />
            </label>
            <label className="text-xs">
              <span className="font-semibold text-zinc-700">Carrocería *</span>
              <select
                value={nBody}
                onChange={(e) => setNBody(e.target.value as BodyType)}
                className="mt-1 w-full rounded-xl border border-zinc-300 bg-white px-2.5 py-2 text-xs"
              >
                <option value="SUV">SUV</option>
                <option value="Sedán">Sedán</option>
                <option value="Pickup">Pickup</option>
                <option value="Compacto">Compacto</option>
              </select>
            </label>
          </div>

          <label className="text-xs">
            <span className="font-semibold text-zinc-700">VIN / Chasis Único *</span>
            <input
              required
              minLength={6}
              value={nVin}
              onChange={(e) => setNVin(e.target.value)}
              placeholder="Ej: 9GA99SUV260000999"
              className="field-control mt-1 w-full rounded-xl border border-zinc-300 px-3 py-2 font-mono text-xs uppercase"
            />
          </label>

          <div className="grid grid-cols-2 gap-2">
            <label className="text-xs">
              <span className="font-semibold text-zinc-700">Placa</span>
              <input
                value={nPlate}
                onChange={(e) => setNPlate(e.target.value)}
                placeholder="SIN PLACA"
                className="mt-1 w-full rounded-xl border border-zinc-300 px-3 py-2 font-mono text-xs uppercase"
              />
            </label>
            <label className="text-xs">
              <span className="font-semibold text-zinc-700">Condición</span>
              <select
                value={nCond}
                onChange={(e) => setNCond(e.target.value as VehicleCondition)}
                className="mt-1 w-full rounded-xl border border-zinc-300 bg-white px-2.5 py-2 text-xs"
              >
                <option value="Nuevo">Nuevo</option>
                <option value="Usado-Retoma">Usado-Retoma</option>
              </select>
            </label>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <label className="text-xs">
              <span className="font-semibold text-zinc-700">Color</span>
              <input
                value={nColor}
                onChange={(e) => setNColor(e.target.value)}
                placeholder="Blanco"
                className="mt-1 w-full rounded-xl border border-zinc-300 px-3 py-2 text-xs"
              />
            </label>
            <label className="text-xs">
              <span className="font-semibold text-zinc-700">Kilometraje</span>
              <input
                type="number"
                min="0"
                value={nKm}
                onChange={(e) => setNKm(e.target.value)}
                className="mt-1 w-full rounded-xl border border-zinc-300 px-3 py-2 font-mono text-xs"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <label className="text-xs">
              <span className="font-semibold text-zinc-700">Ubicación</span>
              <input
                value={nLocation}
                onChange={(e) => setNLocation(e.target.value)}
                className="mt-1 w-full rounded-xl border border-zinc-300 px-3 py-2 text-xs"
              />
            </label>
            <label className="text-xs">
              <span className="font-semibold text-zinc-700">Estado Inicial</span>
              <select
                value={nStatus}
                onChange={(e) =>
                  setNStatus(e.target.value as "En Tránsito" | "En Alistamiento (PDI)")
                }
                className="mt-1 w-full rounded-xl border border-zinc-300 bg-white px-2.5 py-2 text-xs"
              >
                <option value="En Alistamiento (PDI)">En Alistamiento (PDI)</option>
                <option value="En Tránsito">En Tránsito</option>
              </select>
            </label>
          </div>

          {canViewFinancialCosts(currentUser.role) ? (
            <label className="text-xs">
              <span className="font-semibold text-zinc-700">Costo Adquisición USD *</span>
              <input
                required
                type="number"
                step="0.01"
                min="1"
                value={nAcqCost}
                onChange={(e) => setNAcqCost(e.target.value)}
                className="field-control mt-1 w-full rounded-xl border border-zinc-300 px-3 py-2 font-mono text-xs font-bold"
              />
            </label>
          ) : (
            <div className="flex items-center rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-2 text-[11px] text-zinc-500">
              El costo de adquisición será cargado por Administración / Dirección.
            </div>
          )}

          <label className="text-xs">
            <span className="font-semibold text-zinc-700">Precio Lista Comercial USD *</span>
            <input
              required
              type="number"
              step="0.01"
              min="1"
              value={nListPrice}
              onChange={(e) => setNListPrice(e.target.value)}
              className="field-control mt-1 w-full rounded-xl border border-zinc-300 px-3 py-2 font-mono text-xs font-bold"
            />
          </label>

          <label className="text-xs sm:col-span-2">
            <span className="font-semibold text-zinc-700">Notas de recepción</span>
            <textarea
              rows={2}
              value={nNotes}
              onChange={(e) => setNNotes(e.target.value)}
              className="mt-1 w-full rounded-xl border border-zinc-300 p-2.5 text-xs"
            />
          </label>

          <div className="sm:col-span-2 flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="rounded-xl border border-zinc-300 px-4 py-2 text-xs font-semibold text-zinc-700"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="rounded-xl bg-[#ff8400] px-5 py-2 text-xs font-bold text-zinc-950 hover:bg-[#e97800]"
            >
              Registrar Vehículo
            </button>
          </div>
        </form>
      </NativeDialog>
    </div>
  );
}
