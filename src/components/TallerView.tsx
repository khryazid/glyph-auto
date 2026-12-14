"use client";

import { useMemo, useState } from "react";
import {
  CheckCircle2,
  Cog,
  MessageCircle,
  Plus,
  Wrench,
} from "lucide-react";
import Decimal from "decimal.js";
import {
  formatUsd,
  formatVes,
  round2,
  toDecimal,
  usdToVes,
} from "@/lib/auto/money";
import { updateWorkspace } from "@/lib/auto/storage";
import {
  PARTS_STATUSES,
  WORKSHOP_STATUSES,
  type AutoWorkspaceState,
  type DealerMode,
  type PartsRequest,
  type PartsStatus,
  type WorkshopOrder,
  type WorkshopStatus,
} from "@/lib/auto/types";
import {
  buildPartsQuoteWhatsApp,
  buildWorkshopReadyWhatsApp,
} from "@/lib/auto/whatsapp";
import { NativeDialog } from "./NativeDialog";

interface TallerViewProps {
  state: AutoWorkspaceState;
  activeMode: DealerMode;
}

export function TallerView({ state, activeMode }: TallerViewProps) {
  const [subTab, setSubTab] = useState<"ordenes" | "repuestos">("ordenes");
  const [showAllModes, setShowAllModes] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);

  // Dialog Nueva Orden Taller
  const [orderOpen, setOrderOpen] = useState(false);
  const [oInternal, setOInternal] = useState(false);
  const [oVehicleId, setOVehicleId] = useState("");
  const [oOwnerName, setOOwnerName] = useState("");
  const [oOwnerPhone, setOOwnerPhone] = useState("");
  const [oVehicleLabel, setOVehicleLabel] = useState("");
  const [oPlate, setOPlate] = useState("");
  const [oKm, setOKm] = useState("25000");
  const [oServiceType, setOServiceType] = useState("Mantenimiento Preventivo");
  const [oTech, setOTech] = useState("Marcos Villamizar");
  const [oLabor, setOLabor] = useState("65.00");
  const [oParts, setOParts] = useState("85.00");
  const [oDate, setODate] = useState("2026-12-14");
  const [oTime, setOTime] = useState("09:00");

  // Dialog Nueva Solicitud Repuestos VIN
  const [partOpen, setPartOpen] = useState(false);
  const [pCustomer, setPCustomer] = useState("");
  const [pPhone, setPPhone] = useState("");
  const [pModel, setPModel] = useState("");
  const [pYear, setPYEAR] = useState("2022");
  const [pVin, setPVin] = useState("");
  const [pDesc, setPDesc] = useState("");
  const [pUrgency, setPUrgency] = useState<"Normal" | "Urgente (Vehículo varado)">("Normal");
  const [pEst, setPEst] = useState("0");

  const patioCandidates = useMemo(
    () => state.vehicles.filter((v) => v.status !== "Vendido"),
    [state.vehicles]
  );

  const visibleOrders = useMemo(
    () =>
      showAllModes
        ? state.workshopOrders
        : state.workshopOrders.filter((o) => o.mode === activeMode),
    [state.workshopOrders, showAllModes, activeMode]
  );

  const visibleParts = useMemo(
    () =>
      showAllModes
        ? state.partsRequests
        : state.partsRequests.filter((p) => p.mode === activeMode),
    [state.partsRequests, showAllModes, activeMode]
  );

  const handleOrderStatusChange = (orderId: string, status: WorkshopStatus) => {
    updateWorkspace((prev) => ({
      ...prev,
      workshopOrders: prev.workshopOrders.map((o) =>
        o.id === orderId ? { ...o, status } : o
      ),
    }));
  };

  const handlePostOrderToLedger = (order: WorkshopOrder) => {
    if (order.postedToLedger) return;
    const totalNum = Number(order.totalUsd);
    if (totalNum <= 0) return;

    const nowIso = new Date().toISOString();
    const today = nowIso.slice(0, 10);

    updateWorkspace((prev) => {
      if (order.isInternalPatio && order.vehicleId) {
        return {
          ...prev,
          vehicleCosts: [
            {
              id: `CST-OT-${Date.now().toString().slice(-5)}`,
              vehicleId: order.vehicleId,
              category: "Mecánica y Alistamiento",
              description: `Orden Taller ${order.id}: ${order.serviceType}`,
              amountUsd: order.totalUsd,
              incurredOn: today,
            },
            ...prev.vehicleCosts,
          ],
          cashMovements: [
            {
              id: `CAJ-OT-${Date.now().toString().slice(-5)}`,
              movementType: "Egreso",
              category: "Alistamiento Patio",
              description: `${order.id} (${order.vehicleLabel}): ${order.serviceType}`,
              amountUsd: order.totalUsd,
              currency: "USD",
              amountOriginal: order.totalUsd,
              exchangeRate: "1.0000",
              relatedEntityType: "workshop",
              relatedEntityId: order.id,
              occurredAt: nowIso,
            },
            ...prev.cashMovements,
          ],
          workshopOrders: prev.workshopOrders.map((o) =>
            o.id === order.id ? { ...o, postedToLedger: true } : o
          ),
        };
      }

      return {
        ...prev,
        cashMovements: [
          {
            id: `CAJ-SRV-${Date.now().toString().slice(-5)}`,
            movementType: "Ingreso",
            category: "Servicio Postventa Taller",
            description: `${order.id} · ${order.ownerName} (${order.vehicleLabel})`,
            amountUsd: order.totalUsd,
            currency: "USD",
            amountOriginal: order.totalUsd,
            exchangeRate: "1.0000",
            relatedEntityType: "workshop",
            relatedEntityId: order.id,
            occurredAt: nowIso,
          },
          ...prev.cashMovements,
        ],
        workshopOrders: prev.workshopOrders.map((o) =>
          o.id === order.id
            ? { ...o, status: "Entregada y Cobrada", postedToLedger: true }
            : o
        ),
      };
    });

    setNotice(
      order.isInternalPatio
        ? `Costo de ${formatUsd(order.totalUsd)} sumado al Costo Real de la unidad en Patio y registrado en Caja.`
        : `Orden ${order.id} cobrada por ${formatUsd(order.totalUsd)} e ingresada en Caja.`
    );
  };

  const handleCreateOrder = (e: React.FormEvent) => {
    e.preventDefault();
    const linked = oInternal
      ? patioCandidates.find((v) => v.id === oVehicleId) ?? patioCandidates[0] ?? null
      : null;

    const total = Decimal.max(0, toDecimal(oLabor).plus(toDecimal(oParts)));
    const newOrder: WorkshopOrder = {
      id: `OT-${Date.now().toString().slice(-4)}`,
      vehicleId: linked ? linked.id : null,
      mode: linked ? linked.mode : activeMode,
      isInternalPatio: Boolean(linked),
      ownerName: linked ? "Inventario Interno Patio" : oOwnerName.trim(),
      ownerPhone: linked ? state.config.whatsappPhone : oOwnerPhone.trim(),
      vehicleLabel: linked
        ? `${linked.brand} ${linked.model} (${linked.year})`
        : oVehicleLabel.trim(),
      plate: linked ? linked.plate : oPlate.trim().toUpperCase() || "SIN PLACA",
      mileageKm: linked ? linked.mileageKm : Math.max(0, Number(oKm) || 0),
      serviceType: oServiceType.trim(),
      technicianName: oTech.trim() || "Por asignar",
      laborUsd: round2(oLabor),
      partsUsd: round2(oParts),
      totalUsd: round2(total),
      scheduledDate: oDate,
      scheduledTime: oTime,
      status: linked ? "En Taller" : "Agendada",
      postedToLedger: false,
    };

    updateWorkspace((prev) => ({
      ...prev,
      workshopOrders: [newOrder, ...prev.workshopOrders],
    }));

    setOOwnerName("");
    setOOwnerPhone("");
    setOVehicleLabel("");
    setOPlate("");
    setOrderOpen(false);
    setNotice(`Orden ${newOrder.id} creada correctamente.`);
  };

  const handleUpdatePart = (
    partId: string,
    patch: Partial<Pick<PartsRequest, "status" | "estimatedUsd">>
  ) => {
    updateWorkspace((prev) => ({
      ...prev,
      partsRequests: prev.partsRequests.map((p) =>
        p.id === partId ? { ...p, ...patch } : p
      ),
    }));
  };

  const handleCreatePart = (e: React.FormEvent) => {
    e.preventDefault();
    const newPart: PartsRequest = {
      id: `REP-${Date.now().toString().slice(-4)}`,
      mode: activeMode,
      customerName: pCustomer.trim(),
      customerPhone: pPhone.trim(),
      vehicleModel: pModel.trim(),
      year: Number(pYear) || 2022,
      vinOrSerial: pVin.trim().toUpperCase(),
      partDescription: pDesc.trim(),
      urgency: pUrgency,
      estimatedUsd: round2(toDecimal(pEst)),
      status: Number(pEst) > 0 ? "Cotizado" : "Por Cotizar",
      createdAt: new Date().toISOString(),
    };

    updateWorkspace((prev) => ({
      ...prev,
      partsRequests: [newPart, ...prev.partsRequests],
    }));

    setPCustomer("");
    setPPhone("");
    setPModel("");
    setPVin("");
    setPDesc("");
    setPEst("0");
    setPartOpen(false);
    setNotice(`Solicitud VIN ${newPart.id} registrada.`);
  };

  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      e.preventDefault();
      setSubTab((prev) => (prev === "ordenes" ? "repuestos" : "ordenes"));
    }
  };

  return (
    <div className="space-y-5">
      {notice && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-900"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
          <span>{notice}</span>
        </div>
      )}

      <section className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Sub-pestañas accesibles con indicador de borde inferior */}
          <div
            role="tablist"
            aria-label="Submódulos de Taller y Repuestos"
            onKeyDown={handleTabKeyDown}
            className="flex items-center gap-2 border-b border-zinc-200"
          >
            <button
              type="button"
              role="tab"
              id="tab-ordenes"
              aria-selected={subTab === "ordenes"}
              onClick={() => setSubTab("ordenes")}
              className={`tab-indicator-btn inline-flex items-center gap-2 px-3 py-2.5 text-xs font-bold transition-colors ${
                subTab === "ordenes"
                  ? "text-zinc-900"
                  : "text-zinc-500 hover:text-zinc-800"
              }`}
            >
              <Wrench className="h-3.5 w-3.5" />
              <span>Órdenes de Taller ({visibleOrders.length})</span>
            </button>
            <button
              type="button"
              role="tab"
              id="tab-repuestos"
              aria-selected={subTab === "repuestos"}
              onClick={() => setSubTab("repuestos")}
              className={`tab-indicator-btn inline-flex items-center gap-2 px-3 py-2.5 text-xs font-bold transition-colors ${
                subTab === "repuestos"
                  ? "text-zinc-900"
                  : "text-zinc-500 hover:text-zinc-800"
              }`}
            >
              <Cog className="h-3.5 w-3.5" />
              <span>Repuestos por VIN ({visibleParts.length})</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowAllModes((prev) => !prev)}
              className="rounded-xl border border-zinc-200 bg-[#f4f3ef] px-3 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-200/70"
            >
              {showAllModes
                ? "Viendo: Autos + Motos"
                : `Solo ${activeMode === "autos" ? "Autos" : "Motos"}`}
            </button>

            {subTab === "ordenes" ? (
              <button
                type="button"
                onClick={() => {
                  if (patioCandidates[0]) setOVehicleId(patioCandidates[0].id);
                  setOrderOpen(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#ff8400] px-3.5 py-2 text-xs font-bold text-zinc-950 hover:bg-[#e97800]"
              >
                <Plus className="h-4 w-4" />
                <span>Nueva Orden / Cita</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setPartOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#ff8400] px-3.5 py-2 text-xs font-bold text-zinc-950 hover:bg-[#e97800]"
              >
                <Plus className="h-4 w-4" />
                <span>Nueva Solicitud VIN</span>
              </button>
            )}
          </div>
        </div>

        {/* Panel 1: Órdenes de Taller */}
        <div
          role="tabpanel"
          aria-labelledby="tab-ordenes"
          hidden={subTab !== "ordenes"}
        >
          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
            {visibleOrders.map((order) => (
              <article
                key={order.id}
                className="flex flex-col justify-between rounded-2xl border border-zinc-200 bg-[#fafafa] p-4 space-y-3"
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] font-bold text-zinc-500">
                      {order.id} · {order.scheduledDate} {order.scheduledTime}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        order.isInternalPatio
                          ? "bg-amber-100 text-amber-900"
                          : "bg-sky-100 text-sky-900"
                      }`}
                    >
                      {order.isInternalPatio ? "Alistamiento Patio" : "Cliente Externo"}
                    </span>
                  </div>

                  <h3 className="font-display text-sm font-bold text-zinc-900">
                    {order.vehicleLabel}
                  </h3>
                  <p className="text-xs text-zinc-600">
                    {order.ownerName} · Placa <span className="font-mono">{order.plate}</span> ·{" "}
                    {order.mileageKm.toLocaleString("es-VE")} km
                  </p>
                  <p className="rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-800">
                    {order.serviceType}
                  </p>
                </div>

                <div className="space-y-2.5 border-t border-zinc-200 pt-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-zinc-500">
                      Mano {formatUsd(order.laborUsd)} + Rep. {formatUsd(order.partsUsd)}
                    </span>
                    <span className="font-mono text-sm font-bold text-zinc-900">
                      {formatUsd(order.totalUsd)}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <select
                      aria-label={`Estado de orden ${order.id}`}
                      value={order.status}
                      onChange={(e) =>
                        handleOrderStatusChange(order.id, e.target.value as WorkshopStatus)
                      }
                      className="rounded-lg border border-zinc-300 bg-white px-2 py-1.5 text-[11px] font-semibold text-zinc-900"
                    >
                      {WORKSHOP_STATUSES.map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </select>

                    {!order.isInternalPatio && (
                      <a
                        href={buildWorkshopReadyWhatsApp(order, state.config)}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100"
                      >
                        <MessageCircle className="h-3.5 w-3.5" />
                        <span>Avisar</span>
                      </a>
                    )}
                  </div>

                  {order.postedToLedger ? (
                    <div className="rounded-lg bg-emerald-50 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-800">
                      {order.isInternalPatio
                        ? "Costo imputado al vehículo y Caja"
                        : "Servicio cobrado e ingresado en Caja"}
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handlePostOrderToLedger(order)}
                      className="w-full rounded-xl bg-[#18181b] px-3 py-2 text-[11px] font-semibold text-white hover:bg-zinc-800 transition-colors"
                    >
                      {order.isInternalPatio
                        ? "Sumar costo al vehículo en Patio"
                        : "Cobrar y Enviar a Caja"}
                    </button>
                  )}
                </div>
              </article>
            ))}
          </div>
        </div>

        {/* Panel 2: Repuestos por VIN */}
        <div
          role="tabpanel"
          aria-labelledby="tab-repuestos"
          hidden={subTab !== "repuestos"}
        >
          <div
            tabIndex={0}
            role="region"
            aria-labelledby="parts-table-caption"
            className="table-wrapper rounded-xl border border-zinc-200"
          >
            <table>
              <caption id="parts-table-caption" className="sr-only">
                Solicitudes de repuestos identificadas por VIN o serial
              </caption>
              <thead>
                <tr className="border-b border-zinc-200 text-left text-[11px] font-semibold uppercase tracking-wide text-zinc-500">
                  <th className="px-3 py-3">Cliente / Vehículo</th>
                  <th className="px-3 py-3">VIN / Serial</th>
                  <th className="px-3 py-3">Pieza Solicitada</th>
                  <th className="px-3 py-3">Urgencia</th>
                  <th className="px-3 py-3 text-right">Precio Est. (USD)</th>
                  <th className="px-3 py-3">Estado</th>
                  <th className="px-3 py-3 text-right">WhatsApp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 text-xs">
                {visibleParts.map((part) => (
                  <tr key={part.id} className="hover:bg-zinc-50/80">
                    <th className="px-3 py-3 text-left font-normal">
                      <div className="font-bold text-zinc-900">{part.customerName}</div>
                      <div className="text-[11px] text-zinc-500">
                        {part.vehicleModel} ({part.year}) · {part.id}
                      </div>
                    </th>
                    <td data-label="VIN / Serial" className="px-3 py-3 font-mono text-[11px] font-semibold text-zinc-800">
                      {part.vinOrSerial}
                    </td>
                    <td data-label="Pieza Solicitada" className="px-3 py-3 text-zinc-700">
                      {part.partDescription}
                    </td>
                    <td data-label="Urgencia" className="px-3 py-3">
                      <span
                        className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          part.urgency.startsWith("Urgente")
                            ? "bg-red-100 text-red-800"
                            : "bg-zinc-100 text-zinc-700"
                        }`}
                      >
                        {part.urgency}
                      </span>
                    </td>
                    <td data-label="Precio Est. (USD)" className="px-3 py-3 text-right">
                      <div className="inline-flex flex-col items-end">
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          aria-label={`Precio estimado para ${part.id}`}
                          value={part.estimatedUsd}
                          onChange={(e) =>
                            handleUpdatePart(part.id, {
                              estimatedUsd: e.target.value,
                            })
                          }
                          className="w-24 rounded-lg border border-zinc-300 bg-white px-2 py-1 text-right font-mono text-xs font-bold text-zinc-900"
                        />
                        <span className="mt-0.5 font-mono text-[10px] text-zinc-500">
                          {formatVes(usdToVes(part.estimatedUsd, state.config.bcvRate))}
                        </span>
                      </div>
                    </td>
                    <td data-label="Estado" className="px-3 py-3">
                      <select
                        aria-label={`Estado repuesto ${part.id}`}
                        value={part.status}
                        onChange={(e) =>
                          handleUpdatePart(part.id, {
                            status: e.target.value as PartsStatus,
                          })
                        }
                        className="rounded-lg border border-zinc-300 bg-white px-2 py-1.5 text-[11px] font-semibold text-zinc-900"
                      >
                        {PARTS_STATUSES.map((st) => (
                          <option key={st} value={st}>
                            {st}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td data-label="WhatsApp" className="px-3 py-3 text-right">
                      <a
                        href={buildPartsQuoteWhatsApp(part, state.config)}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100"
                      >
                        <MessageCircle className="h-3.5 w-3.5" />
                        <span>Cotizar</span>
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* Dialog Nueva Orden de Taller */}
      <NativeDialog
        open={orderOpen}
        onClose={() => setOrderOpen(false)}
        title="Nueva Orden de Taller o Alistamiento"
        subtitle="Vincula una unidad del Patio para sumar su costo o registra una cita de cliente externo."
      >
        <form onSubmit={handleCreateOrder} className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2 rounded-xl border border-zinc-200 bg-[#f4f3ef] p-3">
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-zinc-900">
              <input
                type="checkbox"
                checked={oInternal}
                onChange={(e) => setOInternal(e.target.checked)}
                className="h-4 w-4 accent-[#ff8400]"
              />
              <span>Es alistamiento interno de una unidad de nuestro Patio</span>
            </label>
          </div>

          {oInternal ? (
            <label className="text-xs sm:col-span-2">
              <span className="font-semibold text-zinc-700">Unidad del Patio *</span>
              <select
                value={oVehicleId}
                onChange={(e) => setOVehicleId(e.target.value)}
                className="mt-1 w-full rounded-xl border border-zinc-300 bg-white px-3 py-2 text-xs font-semibold"
              >
                {patioCandidates.map((v) => (
                  <option key={v.id} value={v.id}>
                    [{v.stockCode}] {v.brand} {v.model} ({v.year}) · {v.plate}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <>
              <label className="text-xs">
                <span className="font-semibold text-zinc-700">Nombre Propietario *</span>
                <input
                  required
                  value={oOwnerName}
                  onChange={(e) => setOOwnerName(e.target.value)}
                  className="field-control mt-1 w-full rounded-xl border border-zinc-300 px-3 py-2 text-xs"
                />
              </label>
              <label className="text-xs">
                <span className="font-semibold text-zinc-700">WhatsApp *</span>
                <input
                  required
                  value={oOwnerPhone}
                  onChange={(e) => setOOwnerPhone(e.target.value)}
                  placeholder="+58 414-..."
                  className="field-control mt-1 w-full rounded-xl border border-zinc-300 px-3 py-2 text-xs"
                />
              </label>
              <label className="text-xs">
                <span className="font-semibold text-zinc-700">Vehículo / Moto *</span>
                <input
                  required
                  value={oVehicleLabel}
                  onChange={(e) => setOVehicleLabel(e.target.value)}
                  placeholder="Ej: Sedán Compacto 2020"
                  className="field-control mt-1 w-full rounded-xl border border-zinc-300 px-3 py-2 text-xs"
                />
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label className="text-xs">
                  <span className="font-semibold text-zinc-700">Placa</span>
                  <input
                    value={oPlate}
                    onChange={(e) => setOPlate(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-zinc-300 px-3 py-2 font-mono text-xs uppercase"
                  />
                </label>
                <label className="text-xs">
                  <span className="font-semibold text-zinc-700">Km</span>
                  <input
                    type="number"
                    value={oKm}
                    onChange={(e) => setOKm(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-zinc-300 px-3 py-2 font-mono text-xs"
                  />
                </label>
              </div>
            </>
          )}

          <label className="text-xs">
            <span className="font-semibold text-zinc-700">Tipo de Servicio *</span>
            <input
              required
              value={oServiceType}
              onChange={(e) => setOServiceType(e.target.value)}
              className="field-control mt-1 w-full rounded-xl border border-zinc-300 px-3 py-2 text-xs"
            />
          </label>

          <label className="text-xs">
            <span className="font-semibold text-zinc-700">Técnico Responsable</span>
            <input
              value={oTech}
              onChange={(e) => setOTech(e.target.value)}
              className="mt-1 w-full rounded-xl border border-zinc-300 px-3 py-2 text-xs"
            />
          </label>

          <div className="grid grid-cols-2 gap-2">
            <label className="text-xs">
              <span className="font-semibold text-zinc-700">Mano de Obra USD</span>
              <input
                type="number"
                step="0.01"
                min="0"
                value={oLabor}
                onChange={(e) => setOLabor(e.target.value)}
                className="mt-1 w-full rounded-xl border border-zinc-300 px-3 py-2 font-mono text-xs font-bold"
              />
            </label>
            <label className="text-xs">
              <span className="font-semibold text-zinc-700">Repuestos USD</span>
              <input
                type="number"
                step="0.01"
                min="0"
                value={oParts}
                onChange={(e) => setOParts(e.target.value)}
                className="mt-1 w-full rounded-xl border border-zinc-300 px-3 py-2 font-mono text-xs font-bold"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <label className="text-xs">
              <span className="font-semibold text-zinc-700">Fecha</span>
              <input
                type="date"
                value={oDate}
                onChange={(e) => setODate(e.target.value)}
                className="mt-1 w-full rounded-xl border border-zinc-300 px-3 py-2 text-xs"
              />
            </label>
            <label className="text-xs">
              <span className="font-semibold text-zinc-700">Hora</span>
              <input
                type="time"
                value={oTime}
                onChange={(e) => setOTime(e.target.value)}
                className="mt-1 w-full rounded-xl border border-zinc-300 px-3 py-2 text-xs"
              />
            </label>
          </div>

          <div className="sm:col-span-2 flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setOrderOpen(false)}
              className="rounded-xl border border-zinc-300 px-4 py-2 text-xs font-semibold text-zinc-700"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="rounded-xl bg-[#ff8400] px-5 py-2 text-xs font-bold text-zinc-950 hover:bg-[#e97800]"
            >
              Guardar Orden
            </button>
          </div>
        </form>
      </NativeDialog>

      {/* Dialog Nueva Solicitud de Repuesto VIN */}
      <NativeDialog
        open={partOpen}
        onClose={() => setPartOpen(false)}
        title="Nueva Solicitud de Repuesto por VIN"
        subtitle="Captura el serial completo una sola vez para cotizar exacto sin idas y vueltas."
      >
        <form onSubmit={handleCreatePart} className="grid gap-3 sm:grid-cols-2">
          <label className="text-xs">
            <span className="font-semibold text-zinc-700">Cliente / Taller *</span>
            <input
              required
              value={pCustomer}
              onChange={(e) => setPCustomer(e.target.value)}
              className="field-control mt-1 w-full rounded-xl border border-zinc-300 px-3 py-2 text-xs"
            />
          </label>
          <label className="text-xs">
            <span className="font-semibold text-zinc-700">WhatsApp *</span>
            <input
              required
              value={pPhone}
              onChange={(e) => setPPhone(e.target.value)}
              placeholder="+58 414-..."
              className="field-control mt-1 w-full rounded-xl border border-zinc-300 px-3 py-2 text-xs"
            />
          </label>
          <label className="text-xs">
            <span className="font-semibold text-zinc-700">Modelo *</span>
            <input
              required
              value={pModel}
              onChange={(e) => setPModel(e.target.value)}
              placeholder={activeMode === "autos" ? "Ej: SUV 4x4" : "Ej: Trail 150"}
              className="field-control mt-1 w-full rounded-xl border border-zinc-300 px-3 py-2 text-xs"
            />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="text-xs">
              <span className="font-semibold text-zinc-700">Año *</span>
              <input
                required
                type="number"
                value={pYear}
                onChange={(e) => setPYEAR(e.target.value)}
                className="field-control mt-1 w-full rounded-xl border border-zinc-300 px-3 py-2 font-mono text-xs"
              />
            </label>
            <label className="text-xs">
              <span className="font-semibold text-zinc-700">Serial / VIN *</span>
              <input
                required
                minLength={4}
                value={pVin}
                onChange={(e) => setPVin(e.target.value)}
                className="field-control mt-1 w-full rounded-xl border border-zinc-300 px-3 py-2 font-mono text-xs uppercase"
              />
            </label>
          </div>
          <label className="text-xs sm:col-span-2">
            <span className="font-semibold text-zinc-700">Pieza Solicitada *</span>
            <textarea
              required
              rows={2}
              value={pDesc}
              onChange={(e) => setPDesc(e.target.value)}
              placeholder="Ej: Kit de empacadura + bomba de aceite original"
              className="field-control mt-1 w-full rounded-xl border border-zinc-300 p-2.5 text-xs"
            />
          </label>
          <label className="text-xs">
            <span className="font-semibold text-zinc-700">Urgencia</span>
            <select
              value={pUrgency}
              onChange={(e) =>
                setPUrgency(e.target.value as "Normal" | "Urgente (Vehículo varado)")
              }
              className="mt-1 w-full rounded-xl border border-zinc-300 bg-white px-3 py-2 text-xs"
            >
              <option value="Normal">Normal</option>
              <option value="Urgente (Vehículo varado)">Urgente (Vehículo varado)</option>
            </select>
          </label>
          <label className="text-xs">
            <span className="font-semibold text-zinc-700">Cotización Inicial USD</span>
            <input
              type="number"
              step="0.01"
              min="0"
              value={pEst}
              onChange={(e) => setPEst(e.target.value)}
              className="mt-1 w-full rounded-xl border border-zinc-300 px-3 py-2 font-mono text-xs font-bold"
            />
          </label>
          <div className="sm:col-span-2 flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setPartOpen(false)}
              className="rounded-xl border border-zinc-300 px-4 py-2 text-xs font-semibold text-zinc-700"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="rounded-xl bg-[#ff8400] px-5 py-2 text-xs font-bold text-zinc-950 hover:bg-[#e97800]"
            >
              Guardar Solicitud
            </button>
          </div>
        </form>
      </NativeDialog>
    </div>
  );
}
