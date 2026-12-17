"use client";

import { useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Ban,
  Car,
  Download,
  Lock,
  Plus,
  Search,
  Unlock,
} from "lucide-react";
import { HorizontalScrollStrip } from "@/components/HorizontalScrollStrip";
import { ListPaginationBar } from "@/components/ListPaginationBar";
import { NativeDialog } from "@/components/NativeDialog";
import { SlideOverDrawer } from "@/components/SlideOverDrawer";
import { exportInventoryToCsv } from "@/lib/dms/csv";
import { pluralize } from "@/lib/dms/format";
import { formatLocal, formatUsd, usdToLocal } from "@/lib/dms/money";
import { consultarVehiculos, filtrarVehiculos } from "@/lib/dms/queries";
import {
  canAddVehicleExpense,
  canCancelOperations,
  canCreateVehicle,
  canEditPdi,
  canEditVehicleDetails,
  canEditVehiclePrice,
  canReleaseReservation,
  canUseQuoter,
  canViewFinancialCosts,
  projectVehicleForRole,
} from "@/lib/dms/rbac";
import { ALLOWED_VEHICLE_TRANSITIONS } from "@/lib/dms/rules";
import {
  addVehicleExpenseService,
  cancelOperationOrReservationService,
  createVehicleService,
  releaseReservationService,
  transitionVehicleStatusService,
  updateVehicleDetailsService,
} from "@/lib/dms/service";
import { VEHICLE_STATUS_BADGE } from "@/lib/dms/statusStyles";
import {
  CANCELLATION_REASONS,
  type BodyType,
  type CancellationFundsAction,
  type CancellationReason,
  type DmsState,
  type ExpenseKind,
  type RoleProjectedVehicle,
  type UserProfile,
  type VehicleCondition,
  type VehicleOwnership,
  type VehicleStatus,
} from "@/lib/dms/types";
import type { ModulePreset } from "./DmsApp";
import { VehicleIllustration } from "./VehicleIllustration";

interface InventoryViewProps {
  state: DmsState;
  currentUser: UserProfile;
  initialPreset?: ModulePreset | null;
  onGoToQuoter: (vehicleId: string) => void;
  onNotify: (msg: string, isErr?: boolean) => void;
}

const ACTIVE_STATUS_OPTIONS: Array<VehicleStatus | "Todos"> = [
  "Todos",
  "En Tránsito",
  "En preparación",
  "Disponible",
  "Reservado",
  "Vendido (En Trámite)",
];

const DESKTOP_PAGE_LIMIT = 20;
const MOBILE_BATCH_SIZE = 12;

export function InventoryView({
  state,
  currentUser,
  initialPreset,
  onGoToQuoter,
  onNotify,
}: InventoryViewProps) {
  const [pestana, setPestana] = useState<"activos" | "entregados">(
    initialPreset?.inventoryTab ?? "activos"
  );
  const [statusFilter, setStatusFilter] = useState<VehicleStatus | "Todos">(
    "Todos"
  );
  const [bodyFilter, setBodyFilter] = useState<BodyType | "Todas">("Todas");
  const [soloEnvejecidos, setSoloEnvejecidos] = useState<boolean>(
    Boolean(initialPreset?.inventoryAgingOnly)
  );
  const [search, setSearch] = useState("");
  const [pagina, setPagina] = useState(1);
  const [mobileBatches, setMobileBatches] = useState(1);
  const [selectedId, setSelectedId] = useState<string | null>(
    initialPreset?.focusVehicleId ?? null
  );
  const listTopRef = useRef<HTMLElement>(null);

  const initialFocusVehicle = initialPreset?.focusVehicleId
    ? state.vehicles.find((v) => v.id === initialPreset.focusVehicleId)
    : undefined;

  const [priceDraft, setPriceDraft] = useState(
    initialFocusVehicle?.listPriceUsd ?? ""
  );
  const [locDraft, setLocDraft] = useState(
    initialFocusVehicle?.location ?? ""
  );
  const [plateDraft, setPlateDraft] = useState(
    initialFocusVehicle?.plate ?? ""
  );
  const [kmDraft, setKmDraft] = useState(
    initialFocusVehicle ? String(initialFocusVehicle.mileageKm) : "0"
  );
  const [ownershipDraft, setOwnershipDraft] = useState<VehicleOwnership>(
    initialFocusVehicle?.ownershipType ?? "Propio"
  );
  const [consignorDraft, setConsignorDraft] = useState(
    initialFocusVehicle?.consignorName ?? ""
  );
  const [payoutDraft, setPayoutDraft] = useState(
    initialFocusVehicle?.consignorPayoutUsd ?? ""
  );
  const [expKind, setExpKind] = useState<ExpenseKind>("Preparación y taller");
  const [expDesc, setExpDesc] = useState("");
  const [expAmount, setExpAmount] = useState("");
  const [expDate, setExpDate] = useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [expKey, setExpKey] = useState(0);

  const [cancelModalOpen, setCancelModalOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState<CancellationReason>(
    "Cliente desistió"
  );
  const [cancelFundsAction, setCancelFundsAction] =
    useState<CancellationFundsAction>("Devolver dinero al cliente");
  const [cancelNote, setCancelNote] = useState("");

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
  const [nLocation, setNLocation] = useState("Patio de recepción");
  const [nStatus, setNStatus] = useState<"En Tránsito" | "En preparación">(
    "En preparación"
  );
  const [nOwnership, setNOwnership] = useState<VehicleOwnership>("Propio");
  const [nConsignorName, setNConsignorName] = useState("");
  const [nConsignorPayout, setNConsignorPayout] = useState("");
  const [nAcqCost, setNAcqCost] = useState("");
  const [nListPrice, setNListPrice] = useState("");
  const [nNotes, setNNotes] = useState("");

  const showCosts = canViewFinancialCosts(currentUser.role);

  const activeTotalCount = useMemo(
    () => state.vehicles.filter((v) => v.status !== "Entregado").length,
    [state.vehicles]
  );
  const deliveredTotalCount = useMemo(
    () => state.vehicles.filter((v) => v.status === "Entregado").length,
    [state.vehicles]
  );

  // Contrato preparado para BD: PC/Tablet usa 20 filas por página; Celular usa lotes de 12 tarjetas
  const desktopPage = useMemo(
    () =>
      consultarVehiculos(state, currentUser, {
        busqueda: search,
        filtros: {
          pestana,
          estado: pestana === "entregados" ? "Todos" : statusFilter,
          carroceria: bodyFilter,
          soloEnvejecidos: pestana === "entregados" ? false : soloEnvejecidos,
        },
        pagina,
        limitePorPagina: DESKTOP_PAGE_LIMIT,
        ordenarPor: soloEnvejecidos ? "antiguedad_desc" : undefined,
      }),
    [
      state,
      currentUser,
      search,
      pestana,
      statusFilter,
      bodyFilter,
      soloEnvejecidos,
      pagina,
    ]
  );

  const mobileBatch = useMemo(
    () =>
      consultarVehiculos(state, currentUser, {
        busqueda: search,
        filtros: {
          pestana,
          estado: pestana === "entregados" ? "Todos" : statusFilter,
          carroceria: bodyFilter,
          soloEnvejecidos: pestana === "entregados" ? false : soloEnvejecidos,
        },
        pagina: 1,
        limitePorPagina: MOBILE_BATCH_SIZE * mobileBatches,
        ordenarPor: soloEnvejecidos ? "antiguedad_desc" : undefined,
      }),
    [
      state,
      currentUser,
      search,
      pestana,
      statusFilter,
      bodyFilter,
      soloEnvejecidos,
      mobileBatches,
    ]
  );

  const selectedItem: RoleProjectedVehicle | null = useMemo(() => {
    if (!selectedId) return null;
    const raw = state.vehicles.find((v) => v.id === selectedId);
    if (!raw) return null;
    return projectVehicleForRole(
      raw,
      state.expenses,
      currentUser.role,
      state.referenceNowIso
    );
  }, [selectedId, state.vehicles, state.expenses, currentUser.role, state.referenceNowIso]);

  const selectedOperation = useMemo(() => {
    if (!selectedItem?.vehicle.soldOperationId) return null;
    return (
      state.operations.find(
        (o) => o.id === selectedItem.vehicle.soldOperationId && !o.cancelledAt
      ) ?? null
    );
  }, [selectedItem, state.operations]);

  const selectedHasClientPayments = useMemo(() => {
    if (!selectedOperation) return false;
    return state.payments.some(
      (p) =>
        p.operationId === selectedOperation.id &&
        p.kind !== "desembolso_bancario" &&
        p.status !== "Rechazado" &&
        p.status !== "Devuelto"
    );
  }, [selectedOperation, state.payments]);

  const resetPaging = () => {
    setPagina(1);
    setMobileBatches(1);
  };

  const resetFilters = () => {
    setStatusFilter("Todos");
    setBodyFilter("Todas");
    setSoloEnvejecidos(false);
    setSearch("");
    resetPaging();
  };

  const openDetail = (item: RoleProjectedVehicle) => {
    setSelectedId(item.vehicle.id);
    setPriceDraft(item.vehicle.listPriceUsd);
    setLocDraft(item.vehicle.location);
    setPlateDraft(item.vehicle.plate);
    setKmDraft(String(item.vehicle.mileageKm));
    setOwnershipDraft(item.vehicle.ownershipType);
    setConsignorDraft(item.vehicle.consignorName ?? "");
    setPayoutDraft(item.vehicle.consignorPayoutUsd ?? "");
    setExpKind("Preparación y taller");
    setExpDate(new Date().toISOString().slice(0, 10));
  };

  const handleExportCsv = () => {
    const items = filtrarVehiculos(state, currentUser, {
      busqueda: search,
      filtros: {
        pestana,
        estado: pestana === "entregados" ? "Todos" : statusFilter,
        carroceria: bodyFilter,
        soloEnvejecidos: pestana === "entregados" ? false : soloEnvejecidos,
      },
      ordenarPor: soloEnvejecidos ? "antiguedad_desc" : undefined,
    });
    exportInventoryToCsv(items, state, currentUser.role);
    onNotify(`Archivo CSV descargado (${items.length} vehículos).`);
  };

  const handleTransition = (vehicleId: string, nextStatus: VehicleStatus) => {
    try {
      transitionVehicleStatusService(currentUser, vehicleId, nextStatus);
      onNotify(`Estado actualizado a "${nextStatus}".`);
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "No se pudo cambiar el estado.",
        true
      );
    }
  };

  const handleReleaseReservation = (vehicleId: string) => {
    try {
      releaseReservationService(currentUser, vehicleId);
      onNotify("Apartado liberado: el vehículo vuelve a estar Disponible.");
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "No se pudo liberar el apartado.",
        true
      );
    }
  };

  const handleUpdateDetails = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedItem) return;
    try {
      updateVehicleDetailsService(currentUser, selectedItem.vehicle.id, {
        location: locDraft,
        plate: plateDraft,
        mileageKm: Number(kmDraft) || 0,
      });
      onNotify("Datos operativos del vehículo guardados.");
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "No se pudo actualizar la ficha.",
        true
      );
    }
  };

  const handleUpdatePriceAndOwnership = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedItem) return;
    try {
      updateVehicleDetailsService(currentUser, selectedItem.vehicle.id, {
        listPriceUsd: priceDraft || selectedItem.vehicle.listPriceUsd,
        ownershipType: ownershipDraft,
        consignorName:
          ownershipDraft === "En consignación" ? consignorDraft : null,
        consignorPayoutUsd:
          ownershipDraft === "En consignación" ? payoutDraft : null,
      });
      onNotify("Precio y condición de propiedad actualizados.");
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "Error al actualizar precio.",
        true
      );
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
        expenseDate: expDate,
      });
      setExpDesc("");
      setExpAmount("");
      setExpKey((prev) => prev + 1);
      onNotify("Gasto registrado y sumado al vehículo.");
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "Error al registrar gasto.",
        true
      );
    }
  };

  const handleConfirmCancelOperation = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedItem) return;
    try {
      cancelOperationOrReservationService(currentUser, {
        vehicleId: selectedItem.vehicle.id,
        operationId: selectedOperation?.id ?? null,
        reason: cancelReason,
        fundsAction: selectedHasClientPayments
          ? cancelFundsAction
          : "Sin pagos",
        note: cancelNote,
      });
      setCancelModalOpen(false);
      setCancelNote("");
      onNotify(
        "Operación cancelada: el vehículo quedó Disponible y se registró en el Historial."
      );
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "No se pudo cancelar la operación.",
        true
      );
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
        ownershipType: nOwnership,
        consignorName:
          nOwnership === "En consignación" ? nConsignorName : undefined,
        consignorPayoutUsd:
          nOwnership === "En consignación"
            ? showCosts
              ? nConsignorPayout
              : "0"
            : undefined,
        acquisitionCostUsd:
          showCosts && nOwnership === "Propio" ? nAcqCost : "0",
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
      setNConsignorName("");
      setNConsignorPayout("");
      setNOwnership("Propio");
      setNListPrice("");
      setNNotes("");
      setCreateOpen(false);
      setPestana("activos");
      openDetail(
        projectVehicleForRole(
          created,
          state.expenses,
          currentUser.role,
          state.referenceNowIso
        )
      );
      onNotify(
        `Vehículo ${created.stockCode} registrado con serial ${created.vin}.`
      );
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "No se pudo guardar el vehículo.";
      setCreateError(msg);
    }
  };

  return (
    <div className="space-y-5 min-w-0">
      <section
        ref={listTopRef}
        className="min-w-0 scroll-mt-20 rounded-2xl border border-slate-200/80 bg-white p-4 sm:p-5 space-y-4"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="font-display text-lg font-bold text-slate-900">
              Inventario de vehículos ({desktopPage.totalRegistros})
            </h1>
            <p className="text-xs text-slate-500">
              {showCosts
                ? "Control por serial de carrocería (VIN) con costos reales y ganancia esperada."
                : "Consulta disponibilidad, serial de carrocería (VIN) y precios al público."}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 transition-colors"
            >
              <Download className="h-4 w-4" />
              <span>Descargar CSV</span>
            </button>

            {canCreateVehicle(currentUser.role) && (
              <button
                type="button"
                onClick={() => {
                  setCreateError(null);
                  setCreateOpen(true);
                }}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-4 text-xs font-semibold text-white hover:bg-slate-800 transition-colors"
              >
                <Plus className="h-4 w-4" />
                <span>Agregar vehículo</span>
              </button>
            )}
          </div>
        </div>

        {/* Pestañas claras: En patio y proceso vs Historial de entregados */}
        <div
          role="tablist"
          aria-label="Vistas de inventario"
          className="flex gap-5 border-b border-slate-200"
        >
          <button
            type="button"
            role="tab"
            aria-selected={pestana === "activos"}
            onClick={() => {
              setPestana("activos");
              resetPaging();
            }}
            className={`tab-indicator-btn min-h-[44px] pb-2.5 text-xs font-semibold transition-colors ${
              pestana === "activos"
                ? "text-slate-900"
                : "text-slate-500 hover:text-slate-800"
            }`}
          >
            En patio y proceso ({activeTotalCount})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={pestana === "entregados"}
            onClick={() => {
              setPestana("entregados");
              setSoloEnvejecidos(false);
              resetPaging();
            }}
            className={`tab-indicator-btn min-h-[44px] pb-2.5 text-xs font-semibold transition-colors ${
              pestana === "entregados"
                ? "text-slate-900"
                : "text-slate-500 hover:text-slate-800"
            }`}
          >
            Historial de entregados ({deliveredTotalCount})
          </button>
        </div>

        {/* Buscador y filtros en 2 filas limpias */}
        <div className="space-y-2.5">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="relative flex-1 sm:max-w-md">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                aria-label="Buscar por marca, modelo, placa o serial (VIN)"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  resetPaging();
                }}
                placeholder="Buscar marca, modelo, placa o serial (VIN)..."
                className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 text-xs focus:border-slate-900 focus:bg-white focus:outline-none"
              />
            </div>

            <select
              aria-label="Filtrar por tipo"
              value={bodyFilter}
              onChange={(e) => {
                setBodyFilter(e.target.value as BodyType | "Todas");
                resetPaging();
              }}
              className="min-h-[44px] sm:w-48 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-slate-700"
            >
              <option value="Todas">Todos los tipos</option>
              <option value="SUV">SUV</option>
              <option value="Sedán">Sedán</option>
              <option value="Pickup">Pickup</option>
              <option value="Compacto">Compacto</option>
            </select>
          </div>

          {pestana === "activos" && (
            <HorizontalScrollStrip className="flex w-full min-w-0 items-center gap-1.5 overflow-x-auto pr-8 pb-0.5 md:flex-wrap md:overflow-visible md:pr-0">
              <button
                type="button"
                onClick={() => {
                  setStatusFilter("Todos");
                  setSoloEnvejecidos(false);
                  resetPaging();
                }}
                className={`min-h-[38px] shrink-0 whitespace-nowrap rounded-xl px-3 text-xs font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400/60 ${
                  statusFilter === "Todos" && !soloEnvejecidos
                    ? "bg-slate-900 text-white"
                    : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                }`}
              >
                Todos
              </button>

              <button
                type="button"
                onClick={() => {
                  setSoloEnvejecidos((prev) => !prev);
                  resetPaging();
                }}
                className={`min-h-[38px] shrink-0 whitespace-nowrap rounded-xl border px-3 text-xs font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400/60 ${
                  soloEnvejecidos
                    ? "border-rose-300 bg-rose-100 text-rose-900"
                    : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                }`}
              >
                +45 días en patio
              </button>

              {ACTIVE_STATUS_OPTIONS.filter((st) => st !== "Todos").map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => {
                    setStatusFilter(st);
                    resetPaging();
                  }}
                  className={`min-h-[38px] shrink-0 whitespace-nowrap rounded-xl px-3 text-xs font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400/60 ${
                    statusFilter === st
                      ? "bg-slate-900 text-white"
                      : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                  }`}
                >
                  {st}
                </button>
              ))}
            </HorizontalScrollStrip>
          )}
        </div>

        {/* Estado vacío amigable */}
        {desktopPage.totalRegistros === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/70 p-8 text-center space-y-3">
            <Car className="mx-auto h-7 w-7 text-slate-400" />
            <div className="text-sm font-semibold text-slate-800">
              No encontramos vehículos con esos filtros
            </div>
            <p className="text-xs text-slate-500">
              Prueba limpiando la búsqueda o seleccionando otra pestaña.
            </p>
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-800 hover:bg-slate-100"
            >
              Limpiar filtros
            </button>
          </div>
        ) : (
          <>
            {/* CELULAR (<768px): 12 tarjetas por lote + botón Mostrar más */}
            <div className="grid grid-cols-1 gap-3 md:hidden">
              {mobileBatch.elementos.map((item) => {
                const { vehicle: v, financials, patioAgeDays, agingAlert } =
                  item;
                return (
                  <article
                    key={v.id}
                    className="min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white p-4 space-y-3"
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-bold text-slate-700">
                            {v.stockCode}
                          </span>
                          {v.ownershipType === "En consignación" && (
                            <span className="rounded-full border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-800">
                              Consignación
                            </span>
                          )}
                        </div>
                        <span
                          className={`shrink-0 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${VEHICLE_STATUS_BADGE[v.status]}`}
                        >
                          {v.status}
                        </span>
                      </div>

                      <div className="flex min-w-0 items-center gap-3">
                        <VehicleIllustration
                          bodyType={v.bodyType}
                          className="h-10 w-16 shrink-0"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-bold leading-snug text-slate-900">
                            {v.brand} {v.model} ({v.year})
                          </div>
                          <div className="truncate font-mono text-[11px] text-slate-500">
                            {v.vin} · {v.plate}
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-baseline justify-between gap-2 border-t border-slate-100 pt-2.5">
                      <div className="min-w-0">
                        <div className="font-display text-lg font-bold tabular-nums text-slate-900">
                          {formatUsd(v.listPriceUsd)}
                        </div>
                        <div className="text-[11px] tabular-nums text-slate-500">
                          {formatLocal(
                            usdToLocal(
                              v.listPriceUsd,
                              state.policy.exchangeRateLocalPerUsd
                            ),
                            state.policy.localCurrencyLabel
                          )}
                        </div>
                      </div>

                      {(patioAgeDays > 0 || (showCosts && financials)) && (
                        <div className="shrink-0 text-right text-[11px]">
                          {patioAgeDays > 0 && (
                            <span
                              className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 font-semibold tabular-nums ${
                                agingAlert === "red"
                                  ? "bg-rose-100 text-rose-800"
                                  : agingAlert === "yellow"
                                    ? "bg-amber-100 text-amber-800"
                                    : "bg-slate-100 text-slate-700"
                              }`}
                            >
                              {agingAlert !== "none" && (
                                <AlertTriangle className="h-3 w-3" />
                              )}
                              {pluralize(patioAgeDays, "día", "días")}
                            </span>
                          )}
                          {showCosts && financials && (
                            <div className="mt-1 font-semibold text-emerald-700 tabular-nums">
                              Margen {formatUsd(financials.projectedProfitUsd)}
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => openDetail(item)}
                        className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-800 hover:bg-slate-100 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400/60"
                      >
                        Ver detalle
                      </button>

                      {v.status === "Disponible" &&
                        canUseQuoter(currentUser.role) && (
                          <button
                            type="button"
                            onClick={() => onGoToQuoter(v.id)}
                            className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-slate-900 text-xs font-semibold text-white hover:bg-slate-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400/60"
                          >
                            <span>Cotizar</span>
                            <ArrowRight className="h-3.5 w-3.5" />
                          </button>
                        )}
                    </div>
                  </article>
                );
              })}
            </div>

            {/* TABLET Y PC (>=768px): 20 filas por página */}
            <div className="hidden md:block overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full border-collapse text-left">
                <caption className="sr-only">
                  Inventario de vehículos con serial de carrocería y estado
                </caption>
                <thead className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-4 py-3.5">Vehículo</th>
                    <th className="px-4 py-3.5">Serial (VIN) y ubicación</th>
                    <th className="px-4 py-3.5 text-right">Días en patio</th>
                    <th className="px-4 py-3.5 text-right">Precio de venta</th>
                    {showCosts && (
                      <th className="px-4 py-3.5 text-right">
                        Costo real y margen
                      </th>
                    )}
                    <th className="px-4 py-3.5">Estado</th>
                    <th className="px-4 py-3.5 text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs bg-white">
                  {desktopPage.elementos.map((item) => {
                    const { vehicle: v, financials, patioAgeDays, agingAlert } =
                      item;
                    return (
                      <tr
                        key={v.id}
                        className="hover:bg-slate-50/80 transition-colors"
                      >
                        <td className="px-4 py-3.5">
                          <div className="flex items-center gap-3">
                            <VehicleIllustration
                              bodyType={v.bodyType}
                              className="h-9 w-16 shrink-0"
                            />
                            <div>
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-700">
                                  {v.stockCode}
                                </span>
                                {v.ownershipType === "En consignación" && (
                                  <span className="rounded-full border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-800">
                                    En consignación
                                  </span>
                                )}
                                <span className="font-bold text-slate-900">
                                  {v.brand} {v.model} ({v.year})
                                </span>
                              </div>
                              <div className="mt-0.5 text-[11px] text-slate-500">
                                {v.version} · {v.condition} · {v.color}
                              </div>
                            </div>
                          </div>
                        </td>

                        <td className="px-4 py-3.5">
                          <div className="font-mono text-[11px] font-semibold text-slate-900">
                            {v.vin}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {v.location} · Placa {v.plate}
                          </div>
                        </td>

                        <td className="px-4 py-3.5 text-right whitespace-nowrap">
                          {patioAgeDays > 0 ? (
                            <span
                              className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums ${
                                agingAlert === "red"
                                  ? "bg-rose-100 text-rose-800"
                                  : agingAlert === "yellow"
                                    ? "bg-amber-100 text-amber-800"
                                    : "bg-slate-100 text-slate-700"
                              }`}
                            >
                              {agingAlert !== "none" && (
                                <AlertTriangle className="h-3 w-3" />
                              )}
                              {pluralize(patioAgeDays, "día", "días")}
                            </span>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>

                        <td className="px-4 py-3.5 text-right whitespace-nowrap">
                          <div className="font-bold tabular-nums text-slate-900">
                            {formatUsd(v.listPriceUsd)}
                          </div>
                          <div className="text-[10px] tabular-nums text-slate-500">
                            {formatLocal(
                              usdToLocal(
                                v.listPriceUsd,
                                state.policy.exchangeRateLocalPerUsd
                              ),
                              state.policy.localCurrencyLabel
                            )}
                          </div>
                        </td>

                        {showCosts && (
                          <td className="px-4 py-3.5 text-right whitespace-nowrap">
                            {financials ? (
                              <>
                                <div className="font-semibold tabular-nums text-slate-800">
                                  {formatUsd(financials.totalRealCostUsd)}
                                </div>
                                <div
                                  className={`text-[11px] font-bold tabular-nums ${
                                    Number(financials.projectedProfitUsd) >= 0
                                      ? "text-emerald-700"
                                      : "text-rose-600"
                                  }`}
                                >
                                  Ganancia{" "}
                                  {formatUsd(financials.projectedProfitUsd)} (
                                  {financials.marginPct}%)
                                </div>
                              </>
                            ) : null}
                          </td>
                        )}

                        <td className="px-4 py-3.5 whitespace-nowrap">
                          <span
                            className={`inline-flex whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${VEHICLE_STATUS_BADGE[v.status]}`}
                          >
                            {v.status}
                          </span>
                          {v.status === "Reservado" && v.reservedByName && (
                            <div className="mt-0.5 text-[10px] text-blue-800">
                              Por {v.reservedByName}
                            </div>
                          )}
                        </td>

                        <td className="px-4 py-3.5 text-right whitespace-nowrap">
                          <div className="inline-flex flex-nowrap items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => openDetail(item)}
                              className="min-h-[36px] whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 text-[11px] font-semibold text-slate-800 hover:bg-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400/60"
                            >
                              Ver detalle
                            </button>
                            {v.status === "Disponible" &&
                              canUseQuoter(currentUser.role) && (
                                <button
                                  type="button"
                                  onClick={() => onGoToQuoter(v.id)}
                                  className="inline-flex min-h-[36px] whitespace-nowrap items-center gap-1 rounded-lg bg-slate-900 px-3 text-[11px] font-semibold text-white hover:bg-slate-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400/60"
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

            <ListPaginationBar
              paginaActual={desktopPage.paginaActual}
              totalPaginas={desktopPage.totalPaginas}
              totalRegistros={desktopPage.totalRegistros}
              limitePorPagina={DESKTOP_PAGE_LIMIT}
              mostradosEnMovil={mobileBatch.elementos.length}
              etiqueta="vehículos"
              scrollTargetRef={listTopRef}
              onCambiarPagina={setPagina}
              onMostrarMasMovil={() => setMobileBatches((prev) => prev + 1)}
            />
          </>
        )}
      </section>

      {/* Panel lateral derecho / Hoja inferior: Detalle del vehículo (preserva filtros y página) */}
      <SlideOverDrawer
        open={Boolean(selectedItem)}
        onClose={() => setSelectedId(null)}
        title={
          selectedItem
            ? `${selectedItem.vehicle.brand} ${selectedItem.vehicle.model} (${selectedItem.vehicle.year})`
            : "Detalle del vehículo"
        }
        subtitle={
          selectedItem
            ? `${selectedItem.vehicle.stockCode} · Serial: ${selectedItem.vehicle.vin} · Placa: ${selectedItem.vehicle.plate}`
            : undefined
        }
        footer={
          selectedItem &&
          selectedItem.vehicle.status === "Disponible" &&
          canUseQuoter(currentUser.role) ? (
            <button
              type="button"
              onClick={() => {
                const vId = selectedItem.vehicle.id;
                setSelectedId(null);
                onGoToQuoter(vId);
              }}
              className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-slate-900 text-xs font-semibold text-white hover:bg-slate-800"
            >
              <span>Cotizar este vehículo</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          ) : undefined
        }
      >
        {selectedItem && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
              <div className="flex items-center gap-3">
                <VehicleIllustration
                  bodyType={selectedItem.vehicle.bodyType}
                  className="h-12 w-24"
                />
                <div className="text-xs">
                  <div className="font-bold text-slate-900">
                    {selectedItem.vehicle.version} · {selectedItem.vehicle.color}
                  </div>
                  <div className="text-slate-600">
                    {selectedItem.vehicle.condition} ·{" "}
                    {selectedItem.vehicle.mileageKm.toLocaleString("es-VE")} km ·{" "}
                    {selectedItem.vehicle.location}
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                    <span
                      className={`inline-flex rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${VEHICLE_STATUS_BADGE[selectedItem.vehicle.status]}`}
                    >
                      {selectedItem.vehicle.status}
                    </span>
                    <span
                      className={`inline-flex rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${
                        selectedItem.vehicle.ownershipType === "En consignación"
                          ? "border-indigo-200 bg-indigo-50 text-indigo-800"
                          : "border-slate-200 bg-white text-slate-700"
                      }`}
                    >
                      {selectedItem.vehicle.ownershipType}
                    </span>
                  </div>
                </div>
              </div>

              <div className="text-right">
                <div className="text-[11px] text-slate-500">Precio de venta</div>
                <div className="font-display text-xl font-bold tabular-nums text-slate-900">
                  {formatUsd(selectedItem.vehicle.listPriceUsd)}
                </div>
                <div className="text-[11px] tabular-nums text-slate-500">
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

            {/* Datos operativos editables según cargo (Dueño, Gerente, Taller, Trámites) */}
            {canEditVehicleDetails(currentUser.role) && (
              <form
                key={`ops-${selectedItem.vehicle.id}`}
                onSubmit={handleUpdateDetails}
                className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2.5"
              >
                <div className="text-xs font-bold text-slate-900">
                  Ubicación, placa y kilometraje
                </div>
                <div className="grid gap-2.5 sm:grid-cols-3">
                  <label className="text-[11px]">
                    <span className="font-semibold text-slate-600">
                      Ubicación
                    </span>
                    <input
                      value={locDraft}
                      onChange={(e) => setLocDraft(e.target.value)}
                      className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-300 px-2.5 text-xs"
                    />
                  </label>
                  <label className="text-[11px]">
                    <span className="font-semibold text-slate-600">Placa</span>
                    <input
                      value={plateDraft}
                      onChange={(e) => setPlateDraft(e.target.value)}
                      className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-300 px-2.5 font-mono text-xs uppercase"
                    />
                  </label>
                  <label className="text-[11px]">
                    <span className="font-semibold text-slate-600">
                      Kilometraje
                    </span>
                    <input
                      type="number"
                      min="0"
                      value={kmDraft}
                      onChange={(e) => setKmDraft(e.target.value)}
                      className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-300 px-2.5 text-xs tabular-nums"
                    />
                  </label>
                </div>
                <div className="flex justify-end">
                  <button
                    type="submit"
                    className="min-h-[38px] rounded-xl border border-slate-300 bg-slate-50 px-3.5 text-xs font-semibold text-slate-800 hover:bg-slate-100"
                  >
                    Guardar ficha
                  </button>
                </div>
              </form>
            )}

            {/* Liberar apartado o Cancelar operación */}
            {(selectedItem.vehicle.status === "Reservado" ||
              selectedItem.vehicle.status === "Vendido (En Trámite)") && (
              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
                {selectedItem.vehicle.status === "Reservado" &&
                  canReleaseReservation(
                    currentUser.role,
                    selectedItem.vehicle,
                    currentUser.advisorId
                  ) && (
                    <button
                      type="button"
                      onClick={() =>
                        handleReleaseReservation(selectedItem.vehicle.id)
                      }
                      className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-blue-300 bg-blue-50 px-3.5 text-xs font-semibold text-blue-900 hover:bg-blue-100"
                    >
                      <Unlock className="h-3.5 w-3.5" />
                      Liberar apartado
                    </button>
                  )}

                {canCancelOperations(currentUser.role) && (
                  <button
                    type="button"
                    onClick={() => {
                      setCancelReason("Cliente desistió");
                      setCancelFundsAction("Devolver dinero al cliente");
                      setCancelNote("");
                      setCancelModalOpen(true);
                    }}
                    className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-rose-300 bg-rose-50 px-3.5 text-xs font-semibold text-rose-800 hover:bg-rose-100"
                  >
                    <Ban className="h-3.5 w-3.5" />
                    Cancelar o cambiar carro
                  </button>
                )}
              </div>
            )}

            {ALLOWED_VEHICLE_TRANSITIONS[selectedItem.vehicle.status].filter(
              (nextSt) =>
                nextSt !== "Vendido (En Trámite)" &&
                nextSt !== "Entregado" &&
                !(
                  selectedItem.vehicle.status === "Vendido (En Trámite)" &&
                  nextSt === "Disponible"
                )
            ).length > 0 && (
              <div className="rounded-xl border border-slate-200 bg-white p-3.5 flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-700">
                  Siguiente paso permitido:
                </span>
                <div className="flex flex-wrap gap-2">
                  {ALLOWED_VEHICLE_TRANSITIONS[
                    selectedItem.vehicle.status
                  ].map((nextSt) => {
                    if (
                      nextSt === "Vendido (En Trámite)" ||
                      nextSt === "Entregado" ||
                      (selectedItem.vehicle.status === "Vendido (En Trámite)" &&
                        nextSt === "Disponible")
                    ) {
                      return null;
                    }
                    const disabledByRole =
                      (nextSt === "Disponible" &&
                        !canEditPdi(currentUser.role)) ||
                      (nextSt === "Reservado" &&
                        !canUseQuoter(currentUser.role));
                    return (
                      <button
                        key={nextSt}
                        type="button"
                        disabled={disabledByRole}
                        onClick={() =>
                          handleTransition(selectedItem.vehicle.id, nextSt)
                        }
                        className="min-h-[44px] rounded-xl bg-slate-900 px-3.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-40"
                      >
                        Pasar a {nextSt}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {selectedItem.financials ? (
              <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-slate-600">
                    Resumen financiero interno
                  </h3>
                  {selectedItem.financials.isConsignment && (
                    <span className="text-[11px] font-semibold text-indigo-800">
                      Propietario: {selectedItem.vehicle.consignorName}
                    </span>
                  )}
                </div>

                {canEditVehiclePrice(currentUser.role) && (
                  <form
                    onSubmit={handleUpdatePriceAndOwnership}
                    className="grid gap-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3 sm:grid-cols-2"
                  >
                    <label className="text-[11px]">
                      <span className="font-semibold text-slate-600">
                        Precio de venta (USD)
                      </span>
                      <input
                        type="number"
                        step="0.01"
                        min="1"
                        aria-label="Editar precio de venta USD"
                        value={priceDraft}
                        onChange={(e) => setPriceDraft(e.target.value)}
                        className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-bold tabular-nums"
                      />
                    </label>
                    <label className="text-[11px]">
                      <span className="font-semibold text-slate-600">
                        Propiedad del carro
                      </span>
                      <select
                        value={ownershipDraft}
                        onChange={(e) =>
                          setOwnershipDraft(e.target.value as VehicleOwnership)
                        }
                        className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold"
                      >
                        <option value="Propio">Propio</option>
                        <option value="En consignación">En consignación</option>
                      </select>
                    </label>

                    {ownershipDraft === "En consignación" && (
                      <>
                        <label className="text-[11px]">
                          <span className="font-semibold text-slate-600">
                            Nombre del propietario *
                          </span>
                          <input
                            required
                            value={consignorDraft}
                            onChange={(e) => setConsignorDraft(e.target.value)}
                            className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs"
                          />
                        </label>
                        <label className="text-[11px]">
                          <span className="font-semibold text-slate-600">
                            Liquidación acordada (USD) *
                          </span>
                          <input
                            required
                            type="number"
                            step="0.01"
                            min="1"
                            value={payoutDraft}
                            onChange={(e) => setPayoutDraft(e.target.value)}
                            className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-bold tabular-nums"
                          />
                        </label>
                      </>
                    )}

                    <div className="sm:col-span-2 flex justify-end">
                      <button
                        type="submit"
                        className="min-h-[38px] rounded-xl bg-slate-900 px-3.5 text-xs font-semibold text-white hover:bg-slate-800"
                      >
                        Guardar precio / propiedad
                      </button>
                    </div>
                  </form>
                )}

                <div className="grid grid-cols-2 gap-2.5">
                  <div className="rounded-xl bg-slate-50 p-3">
                    <div className="text-[11px] text-slate-500">
                      {selectedItem.financials.baseCostLabel}
                    </div>
                    <div className="text-sm font-bold tabular-nums">
                      {formatUsd(selectedItem.financials.acquisitionCostUsd)}
                    </div>
                  </div>
                  <div className="rounded-xl bg-slate-50 p-3">
                    <div className="text-[11px] text-slate-500">
                      Gastos de taller
                    </div>
                    <div className="text-sm font-bold tabular-nums text-amber-700">
                      {formatUsd(selectedItem.financials.pdiExpensesUsd)}
                    </div>
                  </div>
                  <div className="rounded-xl bg-slate-50 p-3">
                    <div className="text-[11px] text-slate-500">
                      Trámites y otros
                    </div>
                    <div className="text-sm font-bold tabular-nums text-amber-700">
                      {formatUsd(selectedItem.financials.legalAndOpsExpensesUsd)}
                    </div>
                  </div>
                  <div className="rounded-xl bg-slate-900 p-3 text-white">
                    <div className="text-[11px] text-slate-300">
                      {selectedItem.financials.isConsignment
                        ? "Liquidación + gastos y ganancia"
                        : "Costo total y ganancia"}
                    </div>
                    <div className="text-sm font-bold tabular-nums">
                      {formatUsd(selectedItem.financials.totalRealCostUsd)}
                    </div>
                    <div className="text-[10px] font-semibold text-emerald-400 tabular-nums">
                      +{formatUsd(selectedItem.financials.projectedProfitUsd)} (
                      {selectedItem.financials.marginPct}%)
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-600">
                <Lock className="h-4 w-4 shrink-0 text-slate-500" />
                <span>
                  Los costos internos, montos de consignación y ganancias solo están disponibles para
                  Dirección, Gerencia y Administración.
                </span>
              </div>
            )}

            {canAddVehicleExpense(currentUser.role) && (
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
                <h3 className="text-xs font-bold text-slate-900">
                  {showCosts
                    ? `Gastos asociados al vehículo (${selectedItem.expenses.length})`
                    : "Cargar gasto de preparación o taller"}
                </h3>
                {showCosts && selectedItem.expenses.length > 0 && (
                  <div className="space-y-1.5">
                    {selectedItem.expenses.map((exp) => (
                      <div
                        key={exp.id}
                        className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
                      >
                        <div className="min-w-0">
                          <span className="font-semibold">{exp.kind}:</span>{" "}
                          {exp.description}
                          <div className="text-[10px] text-slate-400 tabular-nums">
                            {exp.expenseDate ?? exp.createdAt.slice(0, 10)} ·{" "}
                            {exp.addedByName}
                          </div>
                        </div>
                        <span className="shrink-0 font-bold tabular-nums">
                          {formatUsd(exp.amountUsd)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                <form
                  key={expKey}
                  onSubmit={handleAddExpense}
                  className="grid gap-2.5 sm:grid-cols-2"
                >
                  <select
                    aria-label="Tipo de gasto"
                    value={expKind}
                    onChange={(e) => setExpKind(e.target.value as ExpenseKind)}
                    className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-xs"
                  >
                    <option value="Preparación y taller">
                      Preparación y taller
                    </option>
                    {currentUser.role !== "pdi" && (
                      <>
                        <option value="Legal">Legal / Trámites</option>
                        <option value="Operativo">Gasto operativo</option>
                      </>
                    )}
                  </select>
                  <input
                    required
                    type="number"
                    step="0.01"
                    min="0.01"
                    value={expAmount}
                    onChange={(e) => setExpAmount(e.target.value)}
                    placeholder="Monto en USD"
                    className="field-control min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-xs font-bold tabular-nums"
                  />
                  <input
                    required
                    type="date"
                    aria-label="Fecha del gasto"
                    value={expDate}
                    onChange={(e) => setExpDate(e.target.value)}
                    className="field-control min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-xs tabular-nums"
                  />
                  <input
                    required
                    minLength={2}
                    value={expDesc}
                    onChange={(e) => setExpDesc(e.target.value)}
                    placeholder="Concepto del gasto..."
                    className="field-control min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-xs"
                  />
                  <button
                    type="submit"
                    className="min-h-[44px] sm:col-span-2 rounded-xl border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-900 hover:bg-slate-100"
                  >
                    Cargar gasto al vehículo
                  </button>
                </form>
              </div>
            )}
          </div>
        )}
      </SlideOverDrawer>

      {/* Modal Agregar Vehículo */}
      <NativeDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Agregar vehículo nuevo o usado"
        subtitle="El sistema verifica automáticamente que el serial de carrocería (VIN) no esté repetido."
      >
        <form onSubmit={handleCreateVehicle} className="grid gap-3 sm:grid-cols-2">
          {createError && (
            <div
              role="alert"
              className="sm:col-span-2 rounded-xl border border-rose-300 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-800"
            >
              {createError}
            </div>
          )}

          <label className="text-xs">
            <span className="font-semibold text-slate-700">Marca *</span>
            <input
              required
              value={nBrand}
              onChange={(e) => setNBrand(e.target.value)}
              placeholder="Ej: Andina"
              className="field-control mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 px-3 text-xs"
            />
          </label>
          <label className="text-xs">
            <span className="font-semibold text-slate-700">Modelo *</span>
            <input
              required
              value={nModel}
              onChange={(e) => setNModel(e.target.value)}
              placeholder="Ej: SUV Touring"
              className="field-control mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 px-3 text-xs"
            />
          </label>
          <label className="text-xs">
            <span className="font-semibold text-slate-700">Versión</span>
            <input
              value={nVersion}
              onChange={(e) => setNVersion(e.target.value)}
              placeholder="Ej: 4x4 Automático"
              className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 px-3 text-xs"
            />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="text-xs">
              <span className="font-semibold text-slate-700">Año *</span>
              <input
                required
                type="number"
                value={nYear}
                onChange={(e) => setNYear(e.target.value)}
                className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 px-3 text-xs tabular-nums"
              />
            </label>
            <label className="text-xs">
              <span className="font-semibold text-slate-700">Tipo *</span>
              <select
                value={nBody}
                onChange={(e) => setNBody(e.target.value as BodyType)}
                className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-2.5 text-xs"
              >
                <option value="SUV">SUV</option>
                <option value="Sedán">Sedán</option>
                <option value="Pickup">Pickup</option>
                <option value="Compacto">Compacto</option>
              </select>
            </label>
          </div>

          <label className="text-xs">
            <span className="font-semibold text-slate-700">
              Serial de carrocería (VIN) *
            </span>
            <input
              required
              minLength={6}
              value={nVin}
              onChange={(e) => setNVin(e.target.value)}
              placeholder="Ej: 9GA99SUV260000999"
              className="field-control mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 px-3 font-mono text-xs uppercase"
            />
          </label>

          <div className="grid grid-cols-2 gap-2">
            <label className="text-xs">
              <span className="font-semibold text-slate-700">Placa</span>
              <input
                value={nPlate}
                onChange={(e) => setNPlate(e.target.value)}
                placeholder="SIN PLACA"
                className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 px-3 font-mono text-xs uppercase"
              />
            </label>
            <label className="text-xs">
              <span className="font-semibold text-slate-700">Condición</span>
              <select
                value={nCond}
                onChange={(e) => setNCond(e.target.value as VehicleCondition)}
                className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-2.5 text-xs"
              >
                <option value="Nuevo">Nuevo</option>
                <option value="Usado (Retoma)">Usado (Retoma)</option>
              </select>
            </label>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <label className="text-xs">
              <span className="font-semibold text-slate-700">Color</span>
              <input
                value={nColor}
                onChange={(e) => setNColor(e.target.value)}
                placeholder="Blanco"
                className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 px-3 text-xs"
              />
            </label>
            <label className="text-xs">
              <span className="font-semibold text-slate-700">Kilometraje</span>
              <input
                type="number"
                min="0"
                value={nKm}
                onChange={(e) => setNKm(e.target.value)}
                className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 px-3 text-xs tabular-nums"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <label className="text-xs">
              <span className="font-semibold text-slate-700">Ubicación</span>
              <input
                value={nLocation}
                onChange={(e) => setNLocation(e.target.value)}
                className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 px-3 text-xs"
              />
            </label>
            <label className="text-xs">
              <span className="font-semibold text-slate-700">Estado inicial</span>
              <select
                value={nStatus}
                onChange={(e) =>
                  setNStatus(
                    e.target.value as "En Tránsito" | "En preparación"
                  )
                }
                className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-2.5 text-xs"
              >
                <option value="En preparación">En preparación</option>
                <option value="En Tránsito">En Tránsito</option>
              </select>
            </label>
          </div>

          <label className="text-xs sm:col-span-2">
            <span className="font-semibold text-slate-700">
              Propiedad del vehículo *
            </span>
            <select
              value={nOwnership}
              onChange={(e) => setNOwnership(e.target.value as VehicleOwnership)}
              className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold"
            >
              <option value="Propio">Propio (comprado por el concesionario)</option>
              <option value="En consignación">
                En consignación (de tercero / propietario)
              </option>
            </select>
          </label>

          {nOwnership === "En consignación" && (
            <label className="text-xs sm:col-span-2">
              <span className="font-semibold text-slate-700">
                Nombre del propietario (consignante) *
              </span>
              <input
                required
                minLength={2}
                value={nConsignorName}
                onChange={(e) => setNConsignorName(e.target.value)}
                placeholder="Ej. María Fernanda Colmenares"
                className="field-control mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 px-3 text-xs"
              />
            </label>
          )}

          {showCosts ? (
            nOwnership === "En consignación" ? (
              <label className="text-xs">
                <span className="font-semibold text-slate-700">
                  Monto acordado a liquidar al dueño (USD) *
                </span>
                <input
                  required
                  type="number"
                  step="0.01"
                  min="1"
                  value={nConsignorPayout}
                  onChange={(e) => setNConsignorPayout(e.target.value)}
                  className="field-control mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 px-3 text-xs font-bold tabular-nums"
                />
              </label>
            ) : (
              <label className="text-xs">
                <span className="font-semibold text-slate-700">
                  Costo de compra (USD) *
                </span>
                <input
                  required
                  type="number"
                  step="0.01"
                  min="1"
                  value={nAcqCost}
                  onChange={(e) => setNAcqCost(e.target.value)}
                  className="field-control mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 px-3 text-xs font-bold tabular-nums"
                />
              </label>
            )
          ) : (
            <div className="flex items-center rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-500">
              El monto interno será completado por Administración o Dirección.
            </div>
          )}

          <label className="text-xs">
            <span className="font-semibold text-slate-700">
              Precio de venta (USD) *
            </span>
            <input
              required
              type="number"
              step="0.01"
              min="1"
              value={nListPrice}
              onChange={(e) => setNListPrice(e.target.value)}
              className="field-control mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 px-3 text-xs font-bold tabular-nums"
            />
          </label>

          <label className="text-xs sm:col-span-2">
            <span className="font-semibold text-slate-700">Notas</span>
            <textarea
              rows={2}
              value={nNotes}
              onChange={(e) => setNNotes(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 p-2.5 text-xs"
            />
          </label>

          <div className="sm:col-span-2 flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="min-h-[44px] rounded-xl border border-slate-300 px-4 text-xs font-semibold text-slate-700"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="min-h-[44px] rounded-xl bg-slate-900 px-5 text-xs font-semibold text-white hover:bg-slate-800"
            >
              Guardar vehículo
            </button>
          </div>
        </form>
      </NativeDialog>

      {/* Modal Cancelar operación o cambiar vehículo (Dueño / Gerente) */}
      <NativeDialog
        open={cancelModalOpen && Boolean(selectedItem)}
        onClose={() => setCancelModalOpen(false)}
        title="Cancelar operación o cambiar vehículo"
        subtitle={
          selectedItem
            ? `${selectedItem.vehicle.brand} ${selectedItem.vehicle.model} (${selectedItem.vehicle.stockCode})`
            : undefined
        }
        maxWidthClass="md:max-w-lg"
      >
        <form onSubmit={handleConfirmCancelOperation} className="space-y-4">
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
            El vehículo volverá automáticamente a estado <strong>Disponible</strong> y si había cuotas pendientes quedarán anuladas.
          </div>

          <label className="block text-xs">
            <span className="font-semibold text-slate-700">
              Motivo de cancelación *
            </span>
            <select
              required
              value={cancelReason}
              onChange={(e) =>
                setCancelReason(e.target.value as CancellationReason)
              }
              className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold"
            >
              {CANCELLATION_REASONS.map((reason) => (
                <option key={reason} value={reason}>
                  {reason}
                </option>
              ))}
            </select>
          </label>

          {selectedHasClientPayments && (
            <div className="space-y-2 text-xs">
              <span className="font-semibold text-slate-700">
                ¿Qué hacemos con el dinero abonado por el cliente? *
              </span>
              <div className="grid gap-2 sm:grid-cols-2">
                {(
                  [
                    "Devolver dinero al cliente",
                    "Dejar como saldo a favor",
                  ] as const
                ).map((opt) => (
                  <label
                    key={opt}
                    className={`flex min-h-[44px] cursor-pointer items-center gap-2 rounded-xl border px-3 text-xs font-semibold ${
                      cancelFundsAction === opt
                        ? "border-slate-900 bg-slate-900 text-white"
                        : "border-slate-200 bg-white text-slate-700"
                    }`}
                  >
                    <input
                      type="radio"
                      name="cancelFunds"
                      value={opt}
                      checked={cancelFundsAction === opt}
                      onChange={() => setCancelFundsAction(opt)}
                      className="sr-only"
                    />
                    <span>{opt}</span>
                  </label>
                ))}
              </div>
            </div>
          )}

          <label className="block text-xs">
            <span className="font-semibold text-slate-700">
              Observación (opcional)
            </span>
            <textarea
              rows={2}
              value={cancelNote}
              onChange={(e) => setCancelNote(e.target.value)}
              placeholder="Ej. El cliente eligió otro color o modelo disponible..."
              className="mt-1 w-full rounded-xl border border-slate-300 p-2.5 text-xs"
            />
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setCancelModalOpen(false)}
              className="min-h-[44px] rounded-xl border border-slate-300 px-4 text-xs font-semibold text-slate-700"
            >
              Volver
            </button>
            <button
              type="submit"
              className="min-h-[44px] rounded-xl bg-rose-600 px-4 text-xs font-semibold text-white hover:bg-rose-700"
            >
              Confirmar y liberar carro
            </button>
          </div>
        </form>
      </NativeDialog>
    </div>
  );
}
