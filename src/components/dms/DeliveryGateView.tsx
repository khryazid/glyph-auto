"use client";

import { useMemo, useState } from "react";
import {
  AlertOctagon,
  Banknote,
  CheckCircle2,
  ClipboardCheck,
  FileCheck2,
  Lock,
  Plus,
  Printer,
  ShieldAlert,
  ShieldCheck,
  Wrench,
} from "lucide-react";
import { NativeDialog } from "@/components/NativeDialog";
import { formatUsd } from "@/lib/dms/money";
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

interface DeliveryGateViewProps {
  state: DmsState;
  currentUser: UserProfile;
  onNotify: (msg: string, isErr?: boolean) => void;
}

const PDI_ITEMS: Array<{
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
  { key: "mechanicalInspection", label: "Inspección mecánica y fluidos" },
  { key: "detailingClean", label: "Lavado, pulitura y detailing" },
  { key: "gpsInstall", label: "Instalación y prueba de GPS" },
  { key: "accessoriesCheck", label: "Kit herramientas, caucho y llaves" },
  { key: "roadTest", label: "Prueba de ruta y calibración" },
];

const LEGAL_ITEMS: Array<{
  key: keyof Pick<
    LegalDossier,
    "factura" | "certificadoOrigen" | "polizaSeguro" | "placas" | "tituloNotaria"
  >;
  label: string;
}> = [
  { key: "factura", label: "Factura fiscal emitida" },
  { key: "certificadoOrigen", label: "Certificado de origen / Registro" },
  { key: "polizaSeguro", label: "Póliza de seguro vigente" },
  { key: "placas", label: "Asignación de placas" },
  { key: "tituloNotaria", label: "Título / Documento notariado" },
];

export function DeliveryGateView({
  state,
  currentUser,
  onNotify,
}: DeliveryGateViewProps) {
  const [actaOpId, setActaOpId] = useState<string | null>(null);
  const [expenseVehicleId, setExpenseVehicleId] = useState<string | null>(null);
  const [expKind, setExpKind] = useState<ExpenseKind>("Alistamiento PDI");
  const [expCategory, setExpCategory] = useState("Reacondicionamiento Taller");
  const [expDescription, setExpDescription] = useState("");
  const [expAmount, setExpAmount] = useState("150");

  const canPdi = canEditPdi(currentUser.role);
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

  const inTransitDeliveries = useMemo(() => {
    return state.operations.filter((op) => {
      const veh = vehicleById.get(op.vehicleId);
      return veh?.status === "Vendido (En Trámite)";
    });
  }, [state.operations, vehicleById]);

  const deliveredOperations = useMemo(() => {
    return state.operations.filter((op) => op.deliveredAt !== null);
  }, [state.operations]);

  const patioPdiUnits = useMemo(() => {
    return state.vehicles.filter(
      (v) =>
        v.status === "En Alistamiento (PDI)" ||
        (v.status === "En Tránsito" && pdiByVehicleId.has(v.id))
    );
  }, [pdiByVehicleId, state.vehicles]);

  const actaOperation: SaleOperation | undefined = useMemo(
    () => state.operations.find((o) => o.id === actaOpId),
    [actaOpId, state.operations]
  );

  const handleTogglePdi = (
    vehicleId: string,
    key: (typeof PDI_ITEMS)[number]["key"],
    value: boolean
  ) => {
    try {
      updatePdiChecklistService(currentUser, vehicleId, { [key]: value });
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "No autorizado.", true);
    }
  };

  const handleApprovePdi = (vehicleId: string) => {
    try {
      updatePdiChecklistService(currentUser, vehicleId, { approved: true });
      onNotify("Checklist PDI aprobado (5/5) para entrega.");
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "Completa los 5 puntos PDI primero.",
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
      onNotify(err instanceof Error ? err.message : "No autorizado.", true);
    }
  };

  const handleVerifyPending = (paymentId: string) => {
    try {
      verifyPaymentService(currentUser, paymentId, true);
      onNotify("Pago verificado. Compuerta financiera actualizada.");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "No autorizado.", true);
    }
  };

  const handleCompleteDelivery = (op: SaleOperation) => {
    try {
      completeVehicleDeliveryService(currentUser, op.id);
      setActaOpId(op.id);
      onNotify(
        `Acta de Entrega emitida. Operación ${op.id} marcada Entregado y comisión aprobada.`
      );
    } catch (err) {
      onNotify(
        err instanceof Error
          ? err.message
          : "La entrega está bloqueada por compuertas pendientes.",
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
      onNotify(
        "Gasto de taller/trámite cargado e imputado automáticamente al vehículo."
      );
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "Error al cargar el gasto.",
        true
      );
    }
  };

  return (
    <div className="space-y-6">
      {/* Cabecera */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-display text-xl font-bold tracking-tight text-zinc-900">
            Compuerta de Trámites, PDI y Entrega (Cero Errores)
          </h2>
          <p className="text-sm text-zinc-500">
            Ningún vehículo puede salir del concesionario sin validar Finanzas
            (100%), Taller/PDI (5/5) y Gestoría Legal (5/5).
          </p>
        </div>
        <div className="rounded-xl border border-zinc-200 bg-white px-3 py-1.5 text-xs text-zinc-600">
          En compuerta:{" "}
          <strong className="font-mono text-zinc-900">
            {inTransitDeliveries.length}
          </strong>{" "}
          · Entregadas:{" "}
          <strong className="font-mono text-emerald-700">
            {deliveredOperations.length}
          </strong>
        </div>
      </div>

      {/* Operaciones en Compuerta */}
      <div className="space-y-5">
        {inTransitDeliveries.map((op) => {
          const vehicle = vehicleById.get(op.vehicleId);
          const pdi = pdiByVehicleId.get(op.vehicleId);
          const legal = legalByOpId.get(op.id);
          const gate = evaluateDeliveryGate(op, state.payments, pdi, legal);
          const pendingPays = state.payments.filter(
            (p) =>
              p.operationId === op.id &&
              p.status === "Pendiente de Verificación"
          );
          const vehExpenses = state.expenses.filter(
            (e) => e.vehicleId === op.vehicleId
          );

          return (
            <section
              key={op.id}
              className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-2xs"
            >
              {/* Encabezado Operación */}
              <div className="flex flex-col gap-3 border-b border-zinc-100 pb-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-lg bg-orange-100 px-2 py-0.5 font-mono text-xs font-bold text-orange-800">
                      {op.id}
                    </span>
                    <h3 className="text-base font-bold text-zinc-900">
                      {vehicle
                        ? `${vehicle.brand} ${vehicle.model} ${vehicle.version} (${vehicle.year})`
                        : op.vehicleId}
                    </h3>
                    {vehicle && (
                      <span className="rounded bg-zinc-100 px-2 py-0.5 font-mono text-[11px] text-zinc-700">
                        {vehicle.stockCode} · VIN {vehicle.vin}
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-xs text-zinc-600">
                    Cliente: <strong className="text-zinc-900">{op.customerName}</strong>{" "}
                    ({op.customerDoc}) · Asesor: {op.advisorName} · Modalidad:{" "}
                    <strong>{op.paymentMode}</strong>
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {gate.canDeliver ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-300 bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-800">
                      <ShieldCheck className="h-4 w-4" />
                      3/3 Compuertas Listas
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-300 bg-amber-100 px-3 py-1 text-xs font-bold text-amber-800">
                      <ShieldAlert className="h-4 w-4" />
                      Bloqueada ({gate.blockers.length} pendiente
                      {gate.blockers.length === 1 ? "" : "s"})
                    </span>
                  )}
                </div>
              </div>

              {/* 3 Barreras Obligatorias */}
              <div className="mt-4 grid gap-4 lg:grid-cols-3">
                {/* BARRERA 1: FINANZAS */}
                <div
                  className={`rounded-xl border p-4 ${
                    gate.financeOk
                      ? "border-emerald-200 bg-emerald-50/40"
                      : "border-amber-200 bg-amber-50/40"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5 text-xs font-bold text-zinc-900">
                      <Banknote className="h-4 w-4 text-zinc-700" />
                      1. Finanzas (Inicial / Contado)
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        gate.financeOk
                          ? "bg-emerald-100 text-emerald-800"
                          : "bg-amber-100 text-amber-800"
                      }`}
                    >
                      {gate.financeOk ? "VERIFICADO" : "PENDIENTE"}
                    </span>
                  </div>

                  <div className="mt-3 space-y-1 text-xs text-zinc-700 tabular-nums">
                    <div className="flex justify-between">
                      <span>Requerido ({op.paymentMode}):</span>
                      <strong className="font-mono">
                        {formatUsd(gate.requiredAmountUsd)}
                      </strong>
                    </div>
                    <div className="flex justify-between">
                      <span>Verificado en caja:</span>
                      <strong
                        className={`font-mono ${
                          gate.financeOk ? "text-emerald-700" : "text-amber-700"
                        }`}
                      >
                        {formatUsd(gate.verifiedAmountUsd)}
                      </strong>
                    </div>
                  </div>

                  {pendingPays.length > 0 && (
                    <div className="mt-3 space-y-2 border-t border-amber-200/70 pt-2.5">
                      {pendingPays.map((p) => (
                        <div
                          key={p.id}
                          className="flex items-center justify-between gap-2 rounded-lg bg-white p-2 text-[11px]"
                        >
                          <div>
                            <div className="font-mono font-bold text-zinc-900">
                              {formatUsd(p.amountUsd)}
                            </div>
                            <div className="text-zinc-500">Ref: {p.reference}</div>
                          </div>
                          {canVerify ? (
                            <button
                              type="button"
                              onClick={() => handleVerifyPending(p.id)}
                              className="rounded-lg bg-emerald-600 px-2.5 py-1 font-semibold text-white hover:bg-emerald-700"
                            >
                              Verificar
                            </button>
                          ) : (
                            <span className="text-[10px] text-zinc-500">
                              Solo Finanzas
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* BARRERA 2: TALLER / PDI */}
                <div
                  className={`rounded-xl border p-4 ${
                    gate.pdiOk
                      ? "border-emerald-200 bg-emerald-50/40"
                      : "border-zinc-200 bg-zinc-50/70"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5 text-xs font-bold text-zinc-900">
                      <Wrench className="h-4 w-4 text-zinc-700" />
                      2. Taller / Patio (PDI)
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        gate.pdiOk
                          ? "bg-emerald-100 text-emerald-800"
                          : "bg-zinc-200 text-zinc-700"
                      }`}
                    >
                      {gate.pdiCompletedCount}/5 {gate.pdiOk ? "APROBADO" : "PUNTOS"}
                    </span>
                  </div>

                  {pdi ? (
                    <div className="mt-3 space-y-2">
                      {PDI_ITEMS.map((item) => (
                        <label
                          key={item.key}
                          className="flex items-center gap-2 text-xs text-zinc-700"
                        >
                          <input
                            type="checkbox"
                            disabled={!canPdi}
                            checked={Boolean(pdi[item.key])}
                            onChange={(e) =>
                              handleTogglePdi(op.vehicleId, item.key, e.target.checked)
                            }
                            className="h-4 w-4 rounded border-zinc-300 accent-zinc-900 disabled:opacity-60"
                          />
                          <span>{item.label}</span>
                        </label>
                      ))}

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                        {canExpense && (
                          <button
                            type="button"
                            onClick={() => {
                              setExpenseVehicleId(op.vehicleId);
                              setExpKind("Alistamiento PDI");
                              setExpCategory("Alistamiento PDI");
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-zinc-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-zinc-700 hover:bg-zinc-100"
                          >
                            <Plus className="h-3 w-3" />
                            Gasto PDI ({vehExpenses.length})
                          </button>
                        )}
                        {canPdi && !pdi.approved && (
                          <button
                            type="button"
                            onClick={() => handleApprovePdi(op.vehicleId)}
                            className="inline-flex items-center gap-1 rounded-lg bg-zinc-900 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-zinc-800"
                          >
                            <ClipboardCheck className="h-3.5 w-3.5" />
                            Aprobar PDI
                          </button>
                        )}
                        {pdi.approved && (
                          <span className="text-[11px] font-medium text-emerald-700">
                            Aprobado por {pdi.approvedByName}
                          </span>
                        )}
                      </div>
                    </div>
                  ) : (
                    <p className="mt-3 text-xs text-zinc-500">
                      Checklist PDI pendiente de inicialización.
                    </p>
                  )}
                </div>

                {/* BARRERA 3: GESTORÍA LEGAL */}
                <div
                  className={`rounded-xl border p-4 ${
                    gate.legalOk
                      ? "border-emerald-200 bg-emerald-50/40"
                      : "border-zinc-200 bg-zinc-50/70"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5 text-xs font-bold text-zinc-900">
                      <FileCheck2 className="h-4 w-4 text-zinc-700" />
                      3. Gestoría / Trámites Legales
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        gate.legalOk
                          ? "bg-emerald-100 text-emerald-800"
                          : "bg-zinc-200 text-zinc-700"
                      }`}
                    >
                      {gate.legalCompletedCount}/5 DOCS
                    </span>
                  </div>

                  {legal ? (
                    <div className="mt-3 space-y-2">
                      {LEGAL_ITEMS.map((item) => (
                        <label
                          key={item.key}
                          className="flex items-center gap-2 text-xs text-zinc-700"
                        >
                          <input
                            type="checkbox"
                            disabled={!canLegal}
                            checked={Boolean(legal[item.key])}
                            onChange={(e) =>
                              handleToggleLegal(op.id, item.key, e.target.checked)
                            }
                            className="h-4 w-4 rounded border-zinc-300 accent-zinc-900 disabled:opacity-60"
                          />
                          <span>{item.label}</span>
                        </label>
                      ))}
                      {legal.notes && (
                        <p className="pt-1 text-[11px] text-zinc-500">
                          Nota: {legal.notes}
                        </p>
                      )}
                    </div>
                  ) : (
                    <p className="mt-3 text-xs text-zinc-500">
                      Expediente documental pendiente.
                    </p>
                  )}
                </div>
              </div>

              {/* Pie de Compuerta: Bloqueos exactos + Botón Acta de Entrega */}
              <div className="mt-4 flex flex-col gap-3 rounded-xl border border-zinc-200 bg-zinc-50 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="space-y-1 text-xs">
                  {gate.canDeliver ? (
                    <p className="flex items-center gap-1.5 font-semibold text-emerald-800">
                      <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                      Todas las compuertas aprobadas. Listo para emitir el Acta
                      de Entrega.
                    </p>
                  ) : (
                    <div className="space-y-1">
                      <p className="flex items-center gap-1.5 font-bold text-rose-800">
                        <AlertOctagon className="h-4 w-4 text-rose-600" />
                        Botón de entrega deshabilitado por seguridad:
                      </p>
                      <ul className="list-disc pl-5 text-rose-700">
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
                  className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-zinc-900 px-4 py-2.5 text-xs font-bold text-white shadow-xs transition hover:bg-zinc-800 disabled:cursor-not-allowed disabled:bg-zinc-300 disabled:text-zinc-600"
                >
                  {!gate.canDeliver || !canLegal ? (
                    <Lock className="h-4 w-4" />
                  ) : (
                    <FileCheck2 className="h-4 w-4" />
                  )}
                  Generar Acta de Entrega y Marcar Entregado
                </button>
              </div>
            </section>
          );
        })}

        {inTransitDeliveries.length === 0 && (
          <div className="rounded-2xl border border-zinc-200 bg-white p-8 text-center text-xs text-zinc-500">
            No hay vehículos pendientes en Compuerta de Entrega en este momento.
          </div>
        )}
      </div>

      {/* Alistamiento Pre-Entrega en Patio (Unidades en Taller antes de venderse) */}
      {patioPdiUnits.length > 0 && (
        <div className="rounded-2xl border border-zinc-200 bg-white p-5 space-y-4">
          <div>
            <h3 className="text-sm font-bold text-zinc-900">
              Taller / Alistamiento PDI en Patio ({patioPdiUnits.length})
            </h3>
            <p className="text-xs text-zinc-500">
              Preparación mecánica y estética previa a la venta. Los gastos
              registrados aquí se suman al costo real sin exponer el costo base
              al personal de patio.
            </p>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            {patioPdiUnits.map((v) => {
              const pdi = pdiByVehicleId.get(v.id);
              const unitExpenses = state.expenses.filter(
                (e) => e.vehicleId === v.id
              );
              const expensesSum = unitExpenses.reduce(
                (acc, e) => acc + Number(e.amountUsd || 0),
                0
              );

              return (
                <div
                  key={v.id}
                  className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-4 space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-bold text-zinc-900">
                          {v.stockCode}
                        </span>
                        <span className="rounded-full border border-amber-300 bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                          {v.status}
                        </span>
                      </div>
                      <h4 className="mt-1 text-sm font-bold text-zinc-900">
                        {v.brand} {v.model} {v.version}
                      </h4>
                      <p className="font-mono text-[11px] text-zinc-500">
                        VIN {v.vin} · Ubicación: {v.location}
                      </p>
                    </div>

                    {canExpense && (
                      <button
                        type="button"
                        onClick={() => {
                          setExpenseVehicleId(v.id);
                          setExpKind("Alistamiento PDI");
                          setExpCategory("Reacondicionamiento PDI");
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-zinc-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-zinc-800 hover:bg-zinc-100"
                      >
                        <Plus className="h-3 w-3" />
                        Cargar Gasto
                      </button>
                    )}
                  </div>

                  {pdi && (
                    <div className="grid gap-1.5 sm:grid-cols-2">
                      {PDI_ITEMS.map((item) => (
                        <label
                          key={item.key}
                          className="flex items-center gap-2 text-xs text-zinc-700"
                        >
                          <input
                            type="checkbox"
                            disabled={!canPdi}
                            checked={Boolean(pdi[item.key])}
                            onChange={(e) =>
                              handleTogglePdi(v.id, item.key, e.target.checked)
                            }
                            className="h-4 w-4 rounded border-zinc-300 accent-zinc-900"
                          />
                          <span>{item.label}</span>
                        </label>
                      ))}
                    </div>
                  )}

                  <div className="flex items-center justify-between border-t border-zinc-200 pt-2 text-[11px] text-zinc-600 tabular-nums">
                    <span>
                      Gastos registrados en unidad:{" "}
                      <strong className="font-mono text-zinc-900">
                        {formatUsd(expensesSum)}
                      </strong>
                    </span>
                    {pdi && canPdi && !pdi.approved && (
                      <button
                        type="button"
                        onClick={() => handleApprovePdi(v.id)}
                        className="rounded-lg bg-zinc-900 px-2.5 py-1 font-semibold text-white hover:bg-zinc-800"
                      >
                        Aprobar PDI
                      </button>
                    )}
                    {pdi?.approved && (
                      <span className="font-semibold text-emerald-700">
                        PDI Aprobado
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Historial de Unidades Entregadas */}
      {deliveredOperations.length > 0 && (
        <div className="rounded-2xl border border-zinc-200 bg-white p-5 space-y-3">
          <h3 className="text-sm font-bold text-zinc-900">
            Actas de Entrega Emitidas ({deliveredOperations.length})
          </h3>
          <div className="table-wrapper">
            <table>
              <caption className="sr-only">
                Historial de vehículos entregados con acta emitida
              </caption>
              <thead>
                <tr>
                  <th>Operación</th>
                  <th>Vehículo / VIN</th>
                  <th>Cliente</th>
                  <th>Fecha Entrega</th>
                  <th>Acta</th>
                </tr>
              </thead>
              <tbody>
                {deliveredOperations.map((op) => {
                  const veh = vehicleById.get(op.vehicleId);
                  return (
                    <tr key={op.id}>
                      <td
                        data-label="Operación"
                        className="font-mono text-xs font-bold text-zinc-900"
                      >
                        {op.id}
                      </td>
                      <td data-label="Vehículo / VIN">
                        <div className="text-xs font-semibold text-zinc-900">
                          {veh
                            ? `${veh.brand} ${veh.model} (${veh.stockCode})`
                            : op.vehicleId}
                        </div>
                        <div className="font-mono text-[11px] text-zinc-500">
                          {veh?.vin ?? ""}
                        </div>
                      </td>
                      <td data-label="Cliente" className="text-xs text-zinc-700">
                        {op.customerName} · {op.customerDoc}
                      </td>
                      <td
                        data-label="Fecha Entrega"
                        className="font-mono text-xs text-zinc-600"
                      >
                        {op.deliveredAt?.slice(0, 10) ?? "—"}
                      </td>
                      <td data-label="Acta">
                        <button
                          type="button"
                          onClick={() => setActaOpId(op.id)}
                          className="inline-flex items-center gap-1 rounded-lg border border-zinc-300 bg-white px-2.5 py-1 text-xs font-semibold text-zinc-800 hover:bg-zinc-50"
                        >
                          <Printer className="h-3.5 w-3.5" />
                          Ver / Imprimir Acta
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Modal: Cargar Gasto PDI / Legal */}
      <NativeDialog
        open={expenseVehicleId !== null}
        onClose={() => setExpenseVehicleId(null)}
        title="Registrar Gasto de Reacondicionamiento / Trámite"
        subtitle="Se suma automáticamente al costo operativo de la unidad."
      >
        <form onSubmit={handleSubmitExpense} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-xs">
              <span className="font-semibold text-zinc-700">Tipo</span>
              <select
                value={expKind}
                onChange={(e) => setExpKind(e.target.value as ExpenseKind)}
                className="field-control w-full rounded-xl border border-zinc-300 bg-white px-3 py-2 text-xs"
              >
                <option value="Alistamiento PDI">Alistamiento PDI</option>
                <option value="Legal">Legal / Gestoría</option>
                <option value="Operativo">Operativo</option>
              </select>
            </label>

            <label className="space-y-1 text-xs">
              <span className="font-semibold text-zinc-700">Monto (USD)</span>
              <input
                type="number"
                step="0.01"
                min="1"
                required
                value={expAmount}
                onChange={(e) => setExpAmount(e.target.value)}
                className="field-control w-full rounded-xl border border-zinc-300 px-3 py-2 font-mono text-xs"
              />
            </label>
          </div>

          <label className="block space-y-1 text-xs">
            <span className="font-semibold text-zinc-700">Categoría</span>
            <input
              type="text"
              required
              value={expCategory}
              onChange={(e) => setExpCategory(e.target.value)}
              className="field-control w-full rounded-xl border border-zinc-300 px-3 py-2 text-xs"
            />
          </label>

          <label className="block space-y-1 text-xs">
            <span className="font-semibold text-zinc-700">
              Descripción del trabajo / comprobante
            </span>
            <input
              type="text"
              required
              placeholder="Ej. Cambio de filtro, balanceo y programación de llave"
              value={expDescription}
              onChange={(e) => setExpDescription(e.target.value)}
              className="field-control w-full rounded-xl border border-zinc-300 px-3 py-2 text-xs"
            />
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setExpenseVehicleId(null)}
              className="rounded-xl border border-zinc-200 px-3.5 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="rounded-xl bg-zinc-900 px-4 py-2 text-xs font-semibold text-white hover:bg-zinc-800"
            >
              Imputar Gasto
            </button>
          </div>
        </form>
      </NativeDialog>

      {/* Modal: Acta de Entrega Formal */}
      <NativeDialog
        open={actaOperation !== undefined}
        onClose={() => setActaOpId(null)}
        title="Acta de Entrega Formal de Vehículo"
        subtitle={
          actaOperation
            ? `${state.dealershipName} · Operación ${actaOperation.id}`
            : undefined
        }
        maxWidthClass="max-w-2xl"
      >
        {actaOperation && (() => {
          const veh = vehicleById.get(actaOperation.vehicleId);
          return (
            <div className="space-y-4 text-xs text-zinc-700">
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-emerald-900">
                <div className="font-bold">
                  Entrega autorizada bajo cumplimiento 3/3 de compuertas:
                </div>
                <div className="mt-1">
                  Finanzas Verificadas · Checklist PDI Aprobado (5/5) ·
                  Expediente Legal Completo (5/5).
                </div>
              </div>

              <div className="grid gap-3 rounded-xl border border-zinc-200 p-4 sm:grid-cols-2">
                <div>
                  <span className="text-zinc-500">Concesionario:</span>
                  <div className="font-bold text-zinc-900">
                    {state.dealershipName}
                  </div>
                  <div className="font-mono text-[11px] text-zinc-500">
                    {state.dealershipRif} · {state.city}
                  </div>
                </div>
                <div>
                  <span className="text-zinc-500">Comprador:</span>
                  <div className="font-bold text-zinc-900">
                    {actaOperation.customerName}
                  </div>
                  <div className="font-mono text-[11px] text-zinc-500">
                    Doc: {actaOperation.customerDoc} · Tel:{" "}
                    {actaOperation.customerPhone}
                  </div>
                </div>
                <div>
                  <span className="text-zinc-500">Unidad / Serial VIN:</span>
                  <div className="font-bold text-zinc-900">
                    {veh
                      ? `${veh.brand} ${veh.model} ${veh.version} ${veh.year}`
                      : actaOperation.vehicleId}
                  </div>
                  <div className="font-mono text-[11px] text-zinc-500">
                    VIN: {veh?.vin ?? "—"} · Color: {veh?.color ?? "—"} · Placa:{" "}
                    {veh?.plate ?? "—"}
                  </div>
                </div>
                <div>
                  <span className="text-zinc-500">Operación & Modalidad:</span>
                  <div className="font-bold text-zinc-900 tabular-nums">
                    {actaOperation.paymentMode} · Total{" "}
                    {formatUsd(actaOperation.finalPriceUsd)}
                  </div>
                  <div className="font-mono text-[11px] text-zinc-500">
                    Fecha entrega:{" "}
                    {actaOperation.deliveredAt?.slice(0, 10) ?? "Hoy"}
                  </div>
                </div>
              </div>

              <p className="text-[11px] leading-relaxed text-zinc-500">
                El comprador declara recibir el vehículo arriba descrito a entera
                satisfacción mecánica y estética conforme al checklist PDI
                aprobado, junto con factura fiscal, certificado de origen,
                póliza y documentos notariados según expediente {actaOperation.id}.
              </p>

              <div className="grid grid-cols-2 gap-6 pt-4 text-center">
                <div className="border-t border-zinc-300 pt-2">
                  <div className="font-semibold text-zinc-900">
                    {state.dealershipName}
                  </div>
                  <div className="text-[11px] text-zinc-500">
                    Gestoría y Entrega Autorizada
                  </div>
                </div>
                <div className="border-t border-zinc-300 pt-2">
                  <div className="font-semibold text-zinc-900">
                    {actaOperation.customerName}
                  </div>
                  <div className="text-[11px] text-zinc-500">
                    Firma Conforme Comprador
                  </div>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2 print:hidden">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-zinc-900 px-4 py-2 text-xs font-semibold text-white hover:bg-zinc-800"
                >
                  <Printer className="h-3.5 w-3.5" />
                  Imprimir / Guardar PDF
                </button>
              </div>
            </div>
          );
        })()}
      </NativeDialog>
    </div>
  );
}
