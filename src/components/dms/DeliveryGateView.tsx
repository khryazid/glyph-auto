"use client";

import { useMemo, useRef, useState } from "react";
import {
  AlertOctagon,
  Banknote,
  CheckCircle2,
  ChevronDown,
  ClipboardCheck,
  FileCheck2,
  Lock,
  Plus,
  Printer,
  Search,
  ShieldAlert,
  ShieldCheck,
  Wrench,
} from "lucide-react";
import { ListPaginationBar } from "@/components/ListPaginationBar";
import { NativeDialog } from "@/components/NativeDialog";
import { pluralize } from "@/lib/dms/format";
import { formatLocal, formatUsd } from "@/lib/dms/money";
import { consultarEntregasEntregadas } from "@/lib/dms/queries";
import {
  canAddVehicleExpense,
  canEditLegalAndDeliver,
  canEditPdi,
  canVerifyPayments,
} from "@/lib/dms/rbac";
import { evaluateDeliveryGate } from "@/lib/dms/rules";
import {
  addVehicleExpenseService,
  completeVehicleDeliveryService,
  updateLegalDossierService,
  updatePdiChecklistService,
  verifyPaymentService,
} from "@/lib/dms/service";
import type {
  DmsState,
  ExpenseKind,
  LegalDossier,
  PdiChecklist,
  SaleOperation,
  UserProfile,
} from "@/lib/dms/types";
import type { ModulePreset } from "./DmsApp";

interface DeliveryGateViewProps {
  state: DmsState;
  currentUser: UserProfile;
  initialPreset?: ModulePreset | null;
  onNotify: (msg: string, isErr?: boolean) => void;
}

const WORKSHOP_ITEMS: Array<{
  key: keyof Pick<
    PdiChecklist,
    | "mechanicalInspection"
    | "detailingClean"
    | "gpsInstall"
    | "accessoriesCheck"
    | "roadTest"
  >;
  label: string;
}> = [
  { key: "mechanicalInspection", label: "Revisión mecánica y niveles" },
  { key: "detailingClean", label: "Lavado y limpieza general" },
  { key: "gpsInstall", label: "Instalación y prueba de rastreador GPS" },
  {
    key: "accessoriesCheck",
    label: "Caucho de repuesto, herramientas y llaves",
  },
  { key: "roadTest", label: "Prueba de manejo y entrega" },
];

const LEGAL_ITEMS: Array<{
  key: keyof Pick<
    LegalDossier,
    "factura" | "certificadoOrigen" | "polizaSeguro" | "placas" | "tituloNotaria"
  >;
  label: string;
}> = [
  { key: "factura", label: "Factura de venta emitida" },
  { key: "certificadoOrigen", label: "Certificado de origen o título previo" },
  { key: "polizaSeguro", label: "Póliza de seguro vigente" },
  { key: "placas", label: "Asignación de placas" },
  { key: "tituloNotaria", label: "Título y firma en notaría" },
];

const DELIVERED_PAGE_LIMIT = 20;
const DELIVERED_MOBILE_BATCH = 12;

export function DeliveryGateView({
  state,
  currentUser,
  initialPreset,
  onNotify,
}: DeliveryGateViewProps) {
  const [pestana, setPestana] = useState<"activa" | "entregados">(
    initialPreset?.deliveryTab ?? "activa"
  );
  const [deliveredSearch, setDeliveredSearch] = useState("");
  const [deliveredPage, setDeliveredPage] = useState(1);
  const [deliveredMobileBatches, setDeliveredMobileBatches] = useState(1);
  const [expandedOpId, setExpandedOpId] = useState<string | null>(null);
  const [expandedPrepId, setExpandedPrepId] = useState<string | null>(null);
  const topRef = useRef<HTMLDivElement>(null);

  const [actaOpId, setActaOpId] = useState<string | null>(null);
  const [expenseVehicleId, setExpenseVehicleId] = useState<string | null>(null);
  const [expKind, setExpKind] = useState<ExpenseKind>("Preparación y taller");
  const [expCategory, setExpCategory] = useState("Taller y preparación");
  const [expDescription, setExpDescription] = useState("");
  const [expAmount, setExpAmount] = useState("150");

  const canWorkshop = canEditPdi(currentUser.role);
  const canExpense = canAddVehicleExpense(currentUser.role);
  const canLegal = canEditLegalAndDeliver(currentUser.role);
  const canVerify = canVerifyPayments(currentUser.role);

  const vehicleById = useMemo(
    () => new Map(state.vehicles.map((v) => [v.id, v])),
    [state.vehicles]
  );
  const pdiByVehicleId = useMemo(
    () => new Map(state.pdiChecklists.map((p) => [p.vehicleId, p])),
    [state.pdiChecklists]
  );
  const legalByOpId = useMemo(
    () => new Map(state.legalDossiers.map((l) => [l.operationId, l])),
    [state.legalDossiers]
  );

  // Cola activa: solo vehículos vendidos sin entregar y carros en preparación de taller
  const inTransitDeliveries = useMemo(() => {
    return state.operations.filter((op) => {
      const veh = vehicleById.get(op.vehicleId);
      return veh?.status === "Vendido (En Trámite)";
    });
  }, [state.operations, vehicleById]);

  const patioPrepUnits = useMemo(() => {
    return state.vehicles.filter(
      (v) =>
        v.status === "En preparación" ||
        (v.status === "En Tránsito" && pdiByVehicleId.has(v.id))
    );
  }, [pdiByVehicleId, state.vehicles]);

  const effectiveExpandedOpId = useMemo(() => {
    if (expandedOpId === "__none__") return null;
    if (
      expandedOpId &&
      inTransitDeliveries.some((o) => o.id === expandedOpId)
    ) {
      return expandedOpId;
    }
    return inTransitDeliveries[0]?.id ?? null;
  }, [expandedOpId, inTransitDeliveries]);

  const effectiveExpandedPrepId = useMemo(() => {
    if (expandedPrepId === "__none__") return null;
    if (
      expandedPrepId &&
      patioPrepUnits.some((v) => v.id === expandedPrepId)
    ) {
      return expandedPrepId;
    }
    return patioPrepUnits[0]?.id ?? null;
  }, [expandedPrepId, patioPrepUnits]);

  const deliveredDesktop = useMemo(
    () =>
      consultarEntregasEntregadas(state, {
        busqueda: deliveredSearch,
        pagina: deliveredPage,
        limitePorPagina: DELIVERED_PAGE_LIMIT,
      }),
    [state, deliveredSearch, deliveredPage]
  );

  const deliveredMobile = useMemo(
    () =>
      consultarEntregasEntregadas(state, {
        busqueda: deliveredSearch,
        pagina: 1,
        limitePorPagina: DELIVERED_MOBILE_BATCH * deliveredMobileBatches,
      }),
    [state, deliveredSearch, deliveredMobileBatches]
  );

  const deliveredTotal = useMemo(
    () => state.operations.filter((op) => op.deliveredAt !== null).length,
    [state.operations]
  );

  const actaOperation: SaleOperation | undefined = useMemo(
    () => state.operations.find((o) => o.id === actaOpId),
    [actaOpId, state.operations]
  );

  const handleToggleWorkshop = (
    vehicleId: string,
    key: (typeof WORKSHOP_ITEMS)[number]["key"],
    value: boolean
  ) => {
    try {
      updatePdiChecklistService(currentUser, vehicleId, { [key]: value });
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "No tienes permiso para editar.",
        true
      );
    }
  };

  const handleApproveWorkshop = (vehicleId: string) => {
    try {
      updatePdiChecklistService(currentUser, vehicleId, { approved: true });
      onNotify("Revisión de taller aprobada (5 de 5 listos).");
    } catch (err) {
      onNotify(
        err instanceof Error
          ? err.message
          : "Marca primero los 5 puntos de revisión.",
        true
      );
    }
  };

  const handleToggleLegal = (
    operationId: string,
    key: (typeof LEGAL_ITEMS)[number]["key"],
    value: boolean
  ) => {
    try {
      updateLegalDossierService(currentUser, operationId, { [key]: value });
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "No tienes permiso para editar.",
        true
      );
    }
  };

  const handleVerifyPending = (paymentId: string) => {
    try {
      verifyPaymentService(currentUser, paymentId, true);
      onNotify("Pago confirmado. Ya quedó listo el paso de Administración.");
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "No tienes permiso.",
        true
      );
    }
  };

  const handleCompleteDelivery = (op: SaleOperation) => {
    try {
      completeVehicleDeliveryService(currentUser, op.id);
      setActaOpId(op.id);
      onNotify(
        `Vehículo entregado a ${op.customerName}. Pasó a la pestaña Entregados.`
      );
    } catch (err) {
      onNotify(
        err instanceof Error
          ? err.message
          : "Faltan pasos por completar antes de entregar.",
        true
      );
    }
  };

  const handleSubmitExpense = (e: React.FormEvent) => {
    e.preventDefault();
    if (!expenseVehicleId) return;
    try {
      addVehicleExpenseService(currentUser, {
        vehicleId: expenseVehicleId,
        kind: expKind,
        category: expCategory,
        description: expDescription,
        amountUsd: expAmount,
      });
      setExpenseVehicleId(null);
      setExpDescription("");
      onNotify("Gasto guardado y sumado al vehículo.");
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "Error al guardar gasto.",
        true
      );
    }
  };

  return (
    <div ref={topRef} className="space-y-6 scroll-mt-20">
      {/* Cabecera */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-xl font-bold tracking-tight text-slate-900">
            Preparación de taller, trámites y entregas
          </h1>
          <p className="text-xs text-slate-500">
            Cola de trabajo activa con verificación completa de pago, taller y
            documentos legales.
          </p>
        </div>
      </div>

      {/* Pestañas: Cola activa vs Entregados */}
      <div
        role="tablist"
        aria-label="Colas de entrega y taller"
        className="flex gap-5 border-b border-slate-200"
      >
        <button
          type="button"
          role="tab"
          aria-selected={pestana === "activa"}
          onClick={() => setPestana("activa")}
          className={`tab-indicator-btn min-h-[44px] pb-2.5 text-xs font-semibold transition-colors ${
            pestana === "activa"
              ? "text-slate-900"
              : "text-slate-500 hover:text-slate-800"
          }`}
        >
          Cola activa ({inTransitDeliveries.length + patioPrepUnits.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={pestana === "entregados"}
          onClick={() => setPestana("entregados")}
          className={`tab-indicator-btn min-h-[44px] pb-2.5 text-xs font-semibold transition-colors ${
            pestana === "entregados"
              ? "text-slate-900"
              : "text-slate-500 hover:text-slate-800"
          }`}
        >
          Entregados ({deliveredTotal})
        </button>
      </div>

      {/* PESTAÑA 1: COLA ACTIVA */}
      {pestana === "activa" && (
        <div className="space-y-6">
          <div className="space-y-3.5">
            {inTransitDeliveries.map((op) => {
              const vehicle = vehicleById.get(op.vehicleId);
              const pdi = pdiByVehicleId.get(op.vehicleId);
              const legal = legalByOpId.get(op.id);
              const gate = evaluateDeliveryGate(
                op,
                state.payments,
                pdi,
                legal
              );
              const opPayments = state.payments.filter(
                (p) => p.operationId === op.id
              );
              const pendingPays = opPayments.filter(
                (p) => p.status === "Pendiente de Verificación"
              );
              const verifiedPays = opPayments.filter(
                (p) => p.status === "Verificado"
              );
              const vehExpenses = state.expenses.filter(
                (e) => e.vehicleId === op.vehicleId
              );

              const workshopPct = Math.round(
                (gate.pdiCompletedCount / 5) * 100
              );
              const legalPct = Math.round((gate.legalCompletedCount / 5) * 100);
              const isExpanded = effectiveExpandedOpId === op.id;

              return (
                <section
                  key={op.id}
                  className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white"
                >
                  <button
                    type="button"
                    aria-expanded={isExpanded}
                    onClick={() =>
                      setExpandedOpId(isExpanded ? "__none__" : op.id)
                    }
                    className="flex w-full items-start justify-between gap-3 p-4 sm:p-5 text-left hover:bg-slate-50/70 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400/60"
                  >
                    <div className="min-w-0 flex-1 space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-lg bg-amber-100 px-2.5 py-0.5 font-mono text-xs font-bold text-amber-900">
                          {op.id}
                        </span>
                        <h2 className="text-sm sm:text-base font-bold text-slate-900">
                          {vehicle
                            ? `${vehicle.brand} ${vehicle.model} ${vehicle.version} (${vehicle.year})`
                            : op.vehicleId}
                        </h2>
                        {vehicle && (
                          <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[11px] text-slate-700">
                            {vehicle.stockCode}
                          </span>
                        )}
                      </div>

                      <p className="text-xs text-slate-600">
                        Cliente:{" "}
                        <strong className="text-slate-900">
                          {op.customerName}
                        </strong>{" "}
                        · Pago: <strong>{op.paymentMode}</strong>
                      </p>

                      {/* 3 Píldoras de avance siempre visibles */}
                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                            gate.financeOk
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-amber-100 text-amber-800"
                          }`}
                        >
                          Pago: {gate.financeOk ? "Confirmado" : "Pendiente"}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold tabular-nums ${
                            gate.pdiOk
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-slate-100 text-slate-700"
                          }`}
                        >
                          Taller: {gate.pdiCompletedCount}/5
                          {pdi?.approved ? " listo" : ""}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold tabular-nums ${
                            gate.legalOk
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-slate-100 text-slate-700"
                          }`}
                        >
                          Documentos: {gate.legalCompletedCount}/5
                        </span>
                      </div>
                    </div>

                    <div className="flex shrink-0 flex-col items-end gap-2">
                      <div className="flex items-center gap-2">
                        {gate.canDeliver ? (
                          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-300 bg-emerald-100 px-2.5 py-1 text-[11px] font-bold text-emerald-800 whitespace-nowrap">
                            <ShieldCheck className="h-3.5 w-3.5" />
                            <span className="hidden sm:inline">
                              Listo para entregar
                            </span>
                            <span className="sm:hidden">Listo</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-100 px-2.5 py-1 text-[11px] font-bold text-amber-800 whitespace-nowrap tabular-nums">
                            <ShieldAlert className="h-3.5 w-3.5" />
                            {gate.blockers.length === 1
                              ? "Falta 1 paso"
                              : `Faltan ${gate.blockers.length} pasos`}
                          </span>
                        )}
                        <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-600">
                          <ChevronDown
                            className={`h-4 w-4 transition-transform duration-200 ${
                              isExpanded ? "rotate-180" : ""
                            }`}
                          />
                        </span>
                      </div>
                    </div>
                  </button>

                  {isExpanded && (
                    <div className="border-t border-slate-100 p-4 sm:p-5 space-y-4">
                      {vehicle && (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 px-3.5 py-2 text-[11px] text-slate-600">
                          <span>
                            Doc: <span className="font-mono">{op.customerDoc}</span>{" "}
                            · Vendedor: <strong>{op.advisorName}</strong>
                          </span>
                          <span>
                            Serial (VIN):{" "}
                            <span className="font-mono font-semibold text-slate-800">
                              {vehicle.vin}
                            </span>
                          </span>
                        </div>
                      )}

                      {/* 3 Pasos Obligatorios */}
                      <div className="grid gap-4 lg:grid-cols-3">
                        {/* 1. PAGO EN ADMINISTRACIÓN */}
                        <div
                          className={`rounded-2xl border p-4 space-y-3 ${
                            gate.financeOk
                              ? "border-emerald-200 bg-emerald-50/40"
                              : "border-amber-200 bg-amber-50/40"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                              <Banknote className="h-4 w-4 text-slate-700" />
                              1. Pago confirmado
                            </span>
                            <span
                              className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                                gate.financeOk
                                  ? "bg-emerald-100 text-emerald-800"
                                  : "bg-amber-100 text-amber-800"
                              }`}
                            >
                              {gate.financeOk ? "Confirmado" : "Pendiente"}
                            </span>
                          </div>

                          <div className="space-y-1 text-xs text-slate-700 tabular-nums">
                            <div className="flex justify-between">
                              <span>Requerido ({op.paymentMode}):</span>
                              <strong className="font-bold text-slate-900">
                                {formatUsd(gate.requiredAmountUsd)}
                              </strong>
                            </div>
                            <div className="flex justify-between">
                              <span>Confirmado en banco:</span>
                              <strong
                                className={`font-bold ${
                                  gate.financeOk
                                    ? "text-emerald-700"
                                    : "text-amber-700"
                                }`}
                              >
                                {formatUsd(gate.verifiedAmountUsd)}
                              </strong>
                            </div>
                          </div>

                          {verifiedPays.length > 0 && (
                            <div className="space-y-1.5 border-t border-emerald-200/70 pt-2.5">
                              <div className="text-[11px] font-bold text-emerald-900">
                                Respaldo de pago confirmado
                              </div>
                              {verifiedPays.map((p) => (
                                <div
                                  key={p.id}
                                  className="rounded-xl border border-emerald-200/80 bg-white px-2.5 py-2 text-[11px] space-y-0.5"
                                >
                                  <div className="flex items-center justify-between font-semibold text-slate-900">
                                    <span>{p.method}</span>
                                    <span className="tabular-nums">
                                      {formatUsd(p.amountUsd)}
                                    </span>
                                  </div>
                                  {p.currency === "LOCAL" && (
                                    <div className="text-[10px] text-slate-500 tabular-nums">
                                      {formatLocal(
                                        p.amountOriginal,
                                        state.policy.localCurrencyLabel
                                      )}{" "}
                                      (tasa {p.exchangeRateApplied})
                                    </div>
                                  )}
                                  <div className="text-[10px] text-slate-500">
                                    Ref:{" "}
                                    <span className="font-mono text-slate-700">
                                      {p.reference}
                                    </span>{" "}
                                    ·{" "}
                                    {(p.verifiedAt ?? p.createdAt).slice(0, 10)}
                                  </div>
                                  <div className="text-[10px] text-emerald-700 font-medium">
                                    Confirmó: {p.verifiedByName ?? p.recordedByName}
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}

                          {pendingPays.length > 0 && (
                            <div className="space-y-2 border-t border-amber-200/70 pt-2.5">
                              {pendingPays.map((p) => (
                                <div
                                  key={p.id}
                                  className="flex items-center justify-between gap-2 rounded-xl bg-white p-2.5 text-xs"
                                >
                                  <div>
                                    <div className="font-bold text-slate-900 tabular-nums">
                                      {formatUsd(p.amountUsd)}
                                    </div>
                                    <div className="text-[11px] text-slate-500">
                                      Ref:{" "}
                                      <span className="font-mono">
                                        {p.reference}
                                      </span>
                                    </div>
                                  </div>
                                  {canVerify ? (
                                    <button
                                      type="button"
                                      onClick={() => handleVerifyPending(p.id)}
                                      className="min-h-[40px] rounded-xl bg-emerald-600 px-3 text-xs font-semibold text-white hover:bg-emerald-700"
                                    >
                                      Confirmar
                                    </button>
                                  ) : (
                                    <span className="text-[11px] text-slate-500">
                                      Lo confirma Administración
                                    </span>
                                  )}
                                </div>
                              ))}
                            </div>
                          )}
                        </div>

                        {/* 2. REVISIÓN DE TALLER */}
                        <div
                          className={`rounded-2xl border p-4 space-y-3 ${
                            gate.pdiOk
                              ? "border-emerald-200 bg-emerald-50/40"
                              : "border-slate-200 bg-slate-50/60"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                              <Wrench className="h-4 w-4 text-slate-700" />
                              2. Revisión de taller
                            </span>
                            <span
                              className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold tabular-nums ${
                                gate.pdiOk
                                  ? "bg-emerald-100 text-emerald-800"
                                  : "bg-slate-200 text-slate-700"
                              }`}
                            >
                              {gate.pdiCompletedCount} de 5 listos
                            </span>
                          </div>

                          <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200">
                            <div
                              className={`h-full transition-all duration-200 ${
                                gate.pdiOk ? "bg-emerald-600" : "bg-slate-900"
                              }`}
                              style={{ width: `${workshopPct}%` }}
                            />
                          </div>

                          {pdi ? (
                            <div className="space-y-2">
                              {WORKSHOP_ITEMS.map((item) => {
                                const checked = Boolean(pdi[item.key]);
                                return (
                                  <label
                                    key={item.key}
                                    className={`flex min-h-[44px] cursor-pointer items-center gap-3 rounded-xl border px-3 py-2 text-xs transition-colors ${
                                      checked
                                        ? "border-emerald-200 bg-white text-slate-900 font-medium"
                                        : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                                    } ${!canWorkshop ? "cursor-default opacity-80" : ""}`}
                                  >
                                    <input
                                      type="checkbox"
                                      disabled={!canWorkshop}
                                      checked={checked}
                                      onChange={(e) =>
                                        handleToggleWorkshop(
                                          op.vehicleId,
                                          item.key,
                                          e.target.checked
                                        )
                                      }
                                      className="h-5 w-5 shrink-0 rounded border-slate-300 accent-slate-900"
                                    />
                                    <span className="flex-1">{item.label}</span>
                                  </label>
                                );
                              })}

                              <div className="space-y-2 pt-1">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  {canExpense && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setExpenseVehicleId(op.vehicleId);
                                        setExpKind("Preparación y taller");
                                        setExpCategory("Taller y preparación");
                                      }}
                                      className="inline-flex min-h-[40px] items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                                    >
                                      <Plus className="h-3.5 w-3.5" />
                                      Agregar gasto ({vehExpenses.length})
                                    </button>
                                  )}
                                  {canWorkshop && !pdi.approved && (
                                    <button
                                      type="button"
                                      disabled={gate.pdiCompletedCount < 5}
                                      onClick={() =>
                                        handleApproveWorkshop(op.vehicleId)
                                      }
                                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500"
                                    >
                                      <ClipboardCheck className="h-4 w-4" />
                                      Aprobar revisión
                                    </button>
                                  )}
                                  {pdi.approved && (
                                    <span className="text-[11px] font-semibold text-emerald-700">
                                      Aprobado por {pdi.approvedByName}
                                    </span>
                                  )}
                                </div>
                                {canWorkshop &&
                                  !pdi.approved &&
                                  gate.pdiCompletedCount < 5 && (
                                    <p className="text-[11px] font-medium text-amber-800">
                                      {5 - gate.pdiCompletedCount === 1
                                        ? "Falta"
                                        : "Faltan"}{" "}
                                      {pluralize(
                                        5 - gate.pdiCompletedCount,
                                        "punto",
                                        "puntos"
                                      )}{" "}
                                      por marcar para aprobar.
                                    </p>
                                  )}
                              </div>
                            </div>
                          ) : (
                            <p className="text-xs text-slate-500">
                              Revisión de taller aún no iniciada.
                            </p>
                          )}
                        </div>

                        {/* 3. TRÁMITES Y DOCUMENTOS */}
                        <div
                          className={`rounded-2xl border p-4 space-y-3 ${
                            gate.legalOk
                              ? "border-emerald-200 bg-emerald-50/40"
                              : "border-slate-200 bg-slate-50/60"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                              <FileCheck2 className="h-4 w-4 text-slate-700" />
                              3. Trámites y documentos
                            </span>
                            <span
                              className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold tabular-nums ${
                                gate.legalOk
                                  ? "bg-emerald-100 text-emerald-800"
                                  : "bg-slate-200 text-slate-700"
                              }`}
                            >
                              {gate.legalCompletedCount} de 5 listos
                            </span>
                          </div>

                          <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200">
                            <div
                              className={`h-full transition-all duration-200 ${
                                gate.legalOk ? "bg-emerald-600" : "bg-slate-900"
                              }`}
                              style={{ width: `${legalPct}%` }}
                            />
                          </div>

                          {legal ? (
                            <div className="space-y-2">
                              {LEGAL_ITEMS.map((item) => {
                                const checked = Boolean(legal[item.key]);
                                return (
                                  <label
                                    key={item.key}
                                    className={`flex min-h-[44px] cursor-pointer items-center gap-3 rounded-xl border px-3 py-2 text-xs transition-colors ${
                                      checked
                                        ? "border-emerald-200 bg-white text-slate-900 font-medium"
                                        : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                                    } ${!canLegal ? "cursor-default opacity-80" : ""}`}
                                  >
                                    <input
                                      type="checkbox"
                                      disabled={!canLegal}
                                      checked={checked}
                                      onChange={(e) =>
                                        handleToggleLegal(
                                          op.id,
                                          item.key,
                                          e.target.checked
                                        )
                                      }
                                      className="h-5 w-5 shrink-0 rounded border-slate-300 accent-slate-900"
                                    />
                                    <span className="flex-1">{item.label}</span>
                                  </label>
                                );
                              })}
                              {legal.notes && (
                                <p className="pt-1 text-[11px] text-slate-500">
                                  Nota: {legal.notes}
                                </p>
                              )}
                            </div>
                          ) : (
                            <p className="text-xs text-slate-500">
                              Carpeta legal aún sin abrir.
                            </p>
                          )}
                        </div>
                      </div>

                      {/* Pie de entrega */}
                      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:flex-row sm:items-center sm:justify-between">
                        <div className="space-y-1 text-xs">
                          {gate.canDeliver ? (
                            <p className="flex items-center gap-1.5 font-semibold text-emerald-800">
                              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                              Todo está completo y aprobado. Ya puedes entregar
                              el vehículo al cliente.
                            </p>
                          ) : (
                            <div className="space-y-1">
                              <p className="flex items-center gap-1.5 font-bold text-rose-800">
                                <AlertOctagon className="h-4 w-4 shrink-0 text-rose-600" />
                                Aún no se puede entregar este carro:
                              </p>
                              <ul className="list-disc pl-5 text-rose-700 space-y-0.5">
                                {gate.blockers.map((b) => (
                                  <li key={b}>{b}</li>
                                ))}
                              </ul>
                            </div>
                          )}
                        </div>

                        <button
                          type="button"
                          disabled={!gate.canDeliver || !canLegal}
                          onClick={() => handleCompleteDelivery(op)}
                          className="inline-flex min-h-[48px] shrink-0 items-center justify-center gap-2 rounded-xl bg-slate-900 px-5 text-xs font-semibold text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-600"
                        >
                          {!gate.canDeliver || !canLegal ? (
                            <Lock className="h-4 w-4" />
                          ) : (
                            <FileCheck2 className="h-4 w-4" />
                          )}
                          Generar acta y entregar vehículo
                        </button>
                      </div>
                    </div>
                  )}
                </section>
              );
            })}

            {inTransitDeliveries.length === 0 && (
              <div className="rounded-2xl border border-dashed border-slate-200 bg-white p-8 text-center text-xs text-slate-500">
                No hay entregas pendientes en cola activa en este momento.
              </div>
            )}
          </div>

          {patioPrepUnits.length > 0 && (
            <div className="rounded-2xl border border-slate-200/80 bg-white p-4 sm:p-5 space-y-3.5">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  Vehículos en preparación de taller ({patioPrepUnits.length})
                </h2>
                <p className="text-xs text-slate-500">
                  Despliega cada vehículo para marcar puntos de taller y anotar
                  gastos.
                </p>
              </div>

              <div className="space-y-3">
                {patioPrepUnits.map((v) => {
                  const pdi = pdiByVehicleId.get(v.id);
                  const unitExpenses = state.expenses.filter(
                    (e) => e.vehicleId === v.id
                  );
                  const expensesSum = unitExpenses.reduce(
                    (acc, e) => acc + Number(e.amountUsd || 0),
                    0
                  );
                  const doneCount = pdi
                    ? [
                        pdi.mechanicalInspection,
                        pdi.detailingClean,
                        pdi.gpsInstall,
                        pdi.accessoriesCheck,
                        pdi.roadTest,
                      ].filter(Boolean).length
                    : 0;
                  const pct = Math.round((doneCount / 5) * 100);
                  const isPrepOpen = effectiveExpandedPrepId === v.id;

                  return (
                    <div
                      key={v.id}
                      className="overflow-hidden rounded-2xl border border-slate-200 bg-slate-50/50"
                    >
                      <button
                        type="button"
                        aria-expanded={isPrepOpen}
                        onClick={() =>
                          setExpandedPrepId(isPrepOpen ? "__none__" : v.id)
                        }
                        className="flex w-full items-center justify-between gap-3 p-4 text-left hover:bg-slate-100/60 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400/60"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs font-bold text-slate-900">
                              {v.stockCode}
                            </span>
                            <span className="text-sm font-bold text-slate-900">
                              {v.brand} {v.model} {v.version}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                            <span
                              className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold tabular-nums ${
                                pdi?.approved
                                  ? "border-emerald-300 bg-emerald-100 text-emerald-800"
                                  : "border-amber-300 bg-amber-100 text-amber-800"
                              }`}
                            >
                              Taller {doneCount}/5
                            </span>
                            <span className="tabular-nums">
                              Gastos: {formatUsd(expensesSum)}
                            </span>
                            <span>{v.location}</span>
                          </div>
                        </div>

                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600">
                          <ChevronDown
                            className={`h-4 w-4 transition-transform duration-200 ${
                              isPrepOpen ? "rotate-180" : ""
                            }`}
                          />
                        </span>
                      </button>

                      {isPrepOpen && (
                        <div className="border-t border-slate-200/80 bg-white p-4 space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="font-mono text-[11px] text-slate-500">
                              Serial {v.vin} · {v.location}
                            </p>
                            {canExpense && (
                              <button
                                type="button"
                                onClick={() => {
                                  setExpenseVehicleId(v.id);
                                  setExpKind("Preparación y taller");
                                  setExpCategory("Taller y preparación");
                                }}
                                className="inline-flex min-h-[40px] items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-100"
                              >
                                <Plus className="h-3.5 w-3.5" />
                                Cargar gasto
                              </button>
                            )}
                          </div>

                          <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200">
                            <div
                              className="h-full bg-slate-900 transition-all duration-200"
                              style={{ width: `${pct}%` }}
                            />
                          </div>

                          {pdi && (
                            <div className="grid gap-1.5 sm:grid-cols-2">
                              {WORKSHOP_ITEMS.map((item) => (
                                <label
                                  key={item.key}
                                  className="flex min-h-[44px] cursor-pointer items-center gap-3 rounded-xl border border-slate-200 bg-slate-50/50 px-3 text-xs text-slate-800"
                                >
                                  <input
                                    type="checkbox"
                                    disabled={!canWorkshop}
                                    checked={Boolean(pdi[item.key])}
                                    onChange={(e) =>
                                      handleToggleWorkshop(
                                        v.id,
                                        item.key,
                                        e.target.checked
                                      )
                                    }
                                    className="h-5 w-5 shrink-0 rounded border-slate-300 accent-slate-900"
                                  />
                                  <span>{item.label}</span>
                                </label>
                              ))}
                            </div>
                          )}

                          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-xs text-slate-600 tabular-nums">
                            <span>
                              Gastos de taller:{" "}
                              <strong className="font-bold text-slate-900">
                                {formatUsd(expensesSum)}
                              </strong>
                            </span>
                            {pdi && canWorkshop && !pdi.approved && (
                              <div className="flex flex-col items-end gap-1">
                                <button
                                  type="button"
                                  disabled={doneCount < 5}
                                  onClick={() => handleApproveWorkshop(v.id)}
                                  className="min-h-[40px] rounded-xl bg-slate-900 px-3.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500"
                                >
                                  Aprobar revisión
                                </button>
                                {doneCount < 5 && (
                                  <span className="text-[11px] font-medium text-amber-800">
                                    {5 - doneCount === 1 ? "Falta" : "Faltan"}{" "}
                                    {pluralize(
                                      5 - doneCount,
                                      "punto",
                                      "puntos"
                                    )}{" "}
                                    por marcar para aprobar.
                                  </span>
                                )}
                              </div>
                            )}
                            {pdi?.approved && (
                              <span className="font-semibold text-emerald-700">
                                Revisión aprobada
                              </span>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* PESTAÑA 2: HISTORIAL DE ENTREGADOS (PAGINADO Y BUSCABLE) */}
      {pestana === "entregados" && (
        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 sm:p-5 space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Vehículos entregados ({deliveredDesktop.totalRegistros})
              </h2>
              <p className="text-xs text-slate-500">
                Busca por cliente, cédula, modelo o serial para consultar o
                reimprimir su acta.
              </p>
            </div>
            <div className="relative sm:w-72">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                aria-label="Buscar entrega realizada"
                value={deliveredSearch}
                onChange={(e) => {
                  setDeliveredSearch(e.target.value);
                  setDeliveredPage(1);
                  setDeliveredMobileBatches(1);
                }}
                placeholder="Buscar cliente, cédula o serial (VIN)..."
                className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 text-xs focus:border-slate-900 focus:bg-white focus:outline-none"
              />
            </div>
          </div>

          {deliveredDesktop.totalRegistros === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/70 p-8 text-center space-y-3">
              <div className="text-sm font-semibold text-slate-800">
                No hay entregas con esa búsqueda
              </div>
              <button
                type="button"
                onClick={() => {
                  setDeliveredSearch("");
                  setDeliveredPage(1);
                  setDeliveredMobileBatches(1);
                }}
                className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-800"
              >
                Ver todas las entregas
              </button>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 gap-3 md:hidden">
                {deliveredMobile.elementos.map((op) => {
                  const veh = vehicleById.get(op.vehicleId);
                  return (
                    <article
                      key={op.id}
                      className="min-w-0 rounded-2xl border border-slate-200 bg-slate-50/70 p-4 space-y-2 text-xs"
                    >
                      <div className="flex justify-between font-bold text-slate-900">
                        <span>
                          {veh ? `${veh.brand} ${veh.model}` : op.vehicleId}
                        </span>
                        <span className="tabular-nums text-slate-500">
                          {op.deliveredAt?.slice(0, 10) ?? "—"}
                        </span>
                      </div>
                      <div className="text-slate-600">
                        {op.customerName} · {op.customerDoc}
                      </div>
                      <button
                        type="button"
                        onClick={() => setActaOpId(op.id)}
                        className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-800"
                      >
                        <Printer className="h-4 w-4" />
                        Ver e imprimir acta
                      </button>
                    </article>
                  );
                })}
              </div>

              <div className="hidden md:block overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full border-collapse text-left">
                  <caption className="sr-only">
                    Historial de vehículos entregados con acta emitida
                  </caption>
                  <thead className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="px-4 py-3.5">Venta</th>
                      <th className="px-4 py-3.5">Vehículo / Serial (VIN)</th>
                      <th className="px-4 py-3.5">Cliente</th>
                      <th className="px-4 py-3.5">Fecha de entrega</th>
                      <th className="px-4 py-3.5 text-right">Acta</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {deliveredDesktop.elementos.map((op) => {
                      const veh = vehicleById.get(op.vehicleId);
                      return (
                        <tr key={op.id} className="hover:bg-slate-50/70">
                          <td className="px-4 py-3.5 font-mono font-bold text-slate-900">
                            {op.id}
                          </td>
                          <td className="px-4 py-3.5">
                            <div className="font-semibold text-slate-900">
                              {veh
                                ? `${veh.brand} ${veh.model} (${veh.stockCode})`
                                : op.vehicleId}
                            </div>
                            <div className="font-mono text-[11px] text-slate-500">
                              {veh?.vin ?? ""}
                            </div>
                          </td>
                          <td className="px-4 py-3.5 text-slate-700">
                            {op.customerName} · {op.customerDoc}
                          </td>
                          <td className="px-4 py-3.5 tabular-nums text-slate-600">
                            {op.deliveredAt?.slice(0, 10) ?? "—"}
                          </td>
                          <td className="px-4 py-3.5 text-right">
                            <button
                              type="button"
                              onClick={() => setActaOpId(op.id)}
                              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                            >
                              <Printer className="h-3.5 w-3.5" />
                              Ver / Imprimir acta
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <ListPaginationBar
                paginaActual={deliveredDesktop.paginaActual}
                totalPaginas={deliveredDesktop.totalPaginas}
                totalRegistros={deliveredDesktop.totalRegistros}
                limitePorPagina={DELIVERED_PAGE_LIMIT}
                mostradosEnMovil={deliveredMobile.elementos.length}
                etiqueta="entregas"
                scrollTargetRef={topRef}
                onCambiarPagina={setDeliveredPage}
                onMostrarMasMovil={() =>
                  setDeliveredMobileBatches((prev) => prev + 1)
                }
              />
            </>
          )}
        </div>
      )}

      {/* Modal: Cargar Gasto */}
      <NativeDialog
        open={expenseVehicleId !== null}
        onClose={() => setExpenseVehicleId(null)}
        title="Registrar gasto del vehículo"
        subtitle="Este monto se suma automáticamente al costo del vehículo."
      >
        <form onSubmit={handleSubmitExpense} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-xs">
              <span className="font-semibold text-slate-700">Tipo</span>
              <select
                value={expKind}
                onChange={(e) => setExpKind(e.target.value as ExpenseKind)}
                className="field-control min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-xs"
              >
                <option value="Preparación y taller">
                  Preparación y taller
                </option>
                <option value="Legal">Trámites legales</option>
                <option value="Operativo">Gasto operativo</option>
              </select>
            </label>

            <label className="space-y-1 text-xs">
              <span className="font-semibold text-slate-700">Monto (USD)</span>
              <input
                type="number"
                step="0.01"
                min="1"
                required
                value={expAmount}
                onChange={(e) => setExpAmount(e.target.value)}
                className="field-control min-h-[44px] w-full rounded-xl border border-slate-300 px-3 text-xs tabular-nums"
              />
            </label>
          </div>

          <label className="block space-y-1 text-xs">
            <span className="font-semibold text-slate-700">Categoría</span>
            <input
              type="text"
              required
              value={expCategory}
              onChange={(e) => setExpCategory(e.target.value)}
              className="field-control min-h-[44px] w-full rounded-xl border border-slate-300 px-3 text-xs"
            />
          </label>

          <label className="block space-y-1 text-xs">
            <span className="font-semibold text-slate-700">
              Trabajo realizado
            </span>
            <input
              type="text"
              required
              placeholder="Ej. Cambio de filtro, alineación y lavado"
              value={expDescription}
              onChange={(e) => setExpDescription(e.target.value)}
              className="field-control min-h-[44px] w-full rounded-xl border border-slate-300 px-3 text-xs"
            />
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setExpenseVehicleId(null)}
              className="min-h-[44px] rounded-xl border border-slate-200 px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="min-h-[44px] rounded-xl bg-slate-900 px-5 text-xs font-semibold text-white hover:bg-slate-800"
            >
              Guardar gasto
            </button>
          </div>
        </form>
      </NativeDialog>

      {/* Modal: Acta de Entrega Formal */}
      <NativeDialog
        open={actaOperation !== undefined}
        onClose={() => setActaOpId(null)}
        title="Acta de Entrega del Vehículo"
        subtitle={
          actaOperation
            ? `${state.dealershipName} · Operación ${actaOperation.id}`
            : undefined
        }
        maxWidthClass="md:max-w-2xl"
      >
        {actaOperation &&
          (() => {
            const veh = vehicleById.get(actaOperation.vehicleId);
            return (
              <div className="space-y-4 text-xs text-slate-700">
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-emerald-900">
                  <div className="font-bold">
                    Entrega autorizada — los 3 requisitos están completos:
                  </div>
                  <div className="mt-1">
                    Pago confirmado en Administración · Revisión de taller (5 de
                    5) · Documentos legales (5 de 5).
                  </div>
                </div>

                <div className="grid gap-3 rounded-xl border border-slate-200 p-4 sm:grid-cols-2">
                  <div>
                    <span className="text-slate-500">Concesionario:</span>
                    <div className="font-bold text-slate-900">
                      {state.dealershipName}
                    </div>
                    <div className="font-mono text-[11px] text-slate-500">
                      {state.dealershipRif} · {state.city}
                    </div>
                  </div>
                  <div>
                    <span className="text-slate-500">Comprador:</span>
                    <div className="font-bold text-slate-900">
                      {actaOperation.customerName}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Doc:{" "}
                      <span className="font-mono">
                        {actaOperation.customerDoc}
                      </span>{" "}
                      · Tel: {actaOperation.customerPhone}
                    </div>
                  </div>
                  <div>
                    <span className="text-slate-500">
                      Vehículo y serial (VIN):
                    </span>
                    <div className="font-bold text-slate-900">
                      {veh
                        ? `${veh.brand} ${veh.model} ${veh.version} ${veh.year}`
                        : actaOperation.vehicleId}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Serial: <span className="font-mono">{veh?.vin ?? "—"}</span>{" "}
                      · Color: {veh?.color ?? "—"} · Placa:{" "}
                      <span className="font-mono">{veh?.plate ?? "—"}</span>
                    </div>
                  </div>
                  <div>
                    <span className="text-slate-500">Forma de pago:</span>
                    <div className="font-bold text-slate-900 tabular-nums">
                      {actaOperation.paymentMode} · Total{" "}
                      {formatUsd(actaOperation.finalPriceUsd)}
                    </div>
                    <div className="text-[11px] text-slate-500 tabular-nums">
                      Fecha de entrega:{" "}
                      {actaOperation.deliveredAt?.slice(0, 10) ?? "Hoy"}
                    </div>
                  </div>
                </div>

                <p className="text-[11px] leading-relaxed text-slate-500">
                  El comprador declara recibir el vehículo arriba descrito en
                  óptimas condiciones mecánicas y estéticas, junto con su
                  factura fiscal, certificado de origen, póliza y documentos de
                  traspaso notariado correspondientes a la venta{" "}
                  {actaOperation.id}.
                </p>

                <div className="grid grid-cols-2 gap-6 pt-4 text-center">
                  <div className="border-t border-slate-300 pt-2">
                    <div className="font-semibold text-slate-900">
                      {state.dealershipName}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Entrega autorizada
                    </div>
                  </div>
                  <div className="border-t border-slate-300 pt-2">
                    <div className="font-semibold text-slate-900">
                      {actaOperation.customerName}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Firma conforme del comprador
                    </div>
                  </div>
                </div>

                <div className="flex justify-end gap-2 pt-2 print:hidden">
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-slate-900 px-4 text-xs font-semibold text-white hover:bg-slate-800"
                  >
                    <Printer className="h-4 w-4" />
                    Imprimir o guardar acta
                  </button>
                </div>
              </div>
            );
          })()}
      </NativeDialog>
    </div>
  );
}
