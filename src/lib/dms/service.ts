import Decimal from "decimal.js";
import {
  calcCommissionAmount,
  calcMonthlyInstallment,
  calcVehicleFinancials,
  convertLocalToUsd,
  formatLocal,
  formatUsd,
  round2,
  toDecimal,
} from "./money";
import {
  canAddVehicleExpense,
  canApproveDiscounts,
  canCancelOperations,
  canCreateVehicle,
  canEditLegalAndDeliver,
  canEditPdi,
  canEditVehicleDetails,
  canEditVehiclePrice,
  canManagePricingPolicy,
  canReassignLeads,
  canRecordPayments,
  canReleaseReservation,
  canUseQuoter,
  canVerifyPayments,
} from "./rbac";
import { dmsRepository } from "./repository";
import {
  assertCanCloseSale,
  assertCanReserveVehicle,
  assertDiscountAuthorized,
  assertLossReason,
  assertUniqueVin,
  assertValidVehicleTransition,
  evaluateDeliveryGate,
} from "./rules";
import type {
  AuditCategory,
  AuditEvent,
  BodyType,
  CancellationFundsAction,
  CancellationReason,
  DmsState,
  ExpenseKind,
  Installment,
  LeadStage,
  LegalDossier,
  LossReason,
  PaymentMode,
  PaymentRecord,
  PdiChecklist,
  PricingPolicy,
  SaleExtraItem,
  SaleOperation,
  TradeInInfo,
  UserProfile,
  Vehicle,
  VehicleCondition,
  VehicleOwnership,
  VehicleStatus,
} from "./types";
import { ADVISORS } from "./types";

function makeAudit(
  actor: UserProfile,
  category: AuditCategory,
  action: string,
  entityType: string,
  entityId: string,
  previousValue: string,
  newValue: string
): AuditEvent {
  return {
    id: `AUD-${Date.now().toString().slice(-6)}-${Math.floor(Math.random() * 90 + 10)}`,
    category,
    action,
    actorName: actor.name,
    actorRole: actor.role,
    entityType,
    entityId,
    previousValue,
    newValue,
    createdAt: new Date().toISOString(),
  };
}

function nextStockCode(vehicles: Vehicle[]): string {
  let maxNum = 100;
  for (const v of vehicles) {
    const parsed = Number.parseInt(v.stockCode.replace(/^UND-/, ""), 10);
    if (Number.isFinite(parsed) && parsed > maxNum) {
      maxNum = parsed;
    }
  }
  return `UND-${maxNum + 1}`;
}

export function createVehicleService(
  actor: UserProfile,
  input: {
    brand: string;
    model: string;
    version: string;
    year: number;
    color: string;
    bodyType: BodyType;
    vin: string;
    plate: string;
    condition: VehicleCondition;
    mileageKm: number;
    location: string;
    initialStatus: "En Tránsito" | "En preparación";
    ownershipType: VehicleOwnership;
    consignorName?: string;
    consignorPayoutUsd?: string;
    acquisitionCostUsd: string;
    listPriceUsd: string;
    notes: string;
  }
): Vehicle {
  if (!canCreateVehicle(actor.role)) {
    throw new Error("Tu cargo no tiene permiso para agregar vehículos.");
  }

  const isConsignment = input.ownershipType === "En consignación";
  if (isConsignment && (!input.consignorName || input.consignorName.trim().length < 2)) {
    throw new Error(
      "Indica el nombre del propietario del vehículo en consignación."
    );
  }

  let created: Vehicle | null = null;
  dmsRepository.update((prev) => {
    assertUniqueVin(prev.vehicles, input.vin);

    const stockCode = nextStockCode(prev.vehicles);
    const vehicleId = `VH-${Date.now().toString().slice(-5)}`;
    const now = new Date().toISOString();

    const unit: Vehicle = {
      id: vehicleId,
      stockCode,
      brand: input.brand.trim(),
      model: input.model.trim(),
      version: input.version.trim() || "Estándar",
      year: input.year,
      color: input.color.trim() || "Por definir",
      bodyType: input.bodyType,
      vin: input.vin.trim().toUpperCase(),
      plate: input.plate.trim().toUpperCase() || "SIN PLACA",
      condition: input.condition,
      mileageKm: Math.max(0, input.mileageKm),
      location: input.location.trim() || "Patio Recepción",
      status: input.initialStatus,
      ownershipType: input.ownershipType,
      consignorName: isConsignment ? input.consignorName?.trim() || null : null,
      consignorPayoutUsd: isConsignment
        ? round2(input.consignorPayoutUsd || "0")
        : null,
      enteredPatioAt: now,
      acquisitionCostUsd: isConsignment
        ? "0.00"
        : round2(input.acquisitionCostUsd),
      listPriceUsd: round2(input.listPriceUsd),
      reservedByAdvisorId: null,
      reservedByName: null,
      reservedForLeadId: null,
      reservedUntil: null,
      soldOperationId: null,
      notes: input.notes.trim(),
    };
    created = unit;

    const emptyPdi: PdiChecklist = {
      vehicleId,
      operationId: null,
      mechanicalInspection: false,
      detailingClean: false,
      gpsInstall: false,
      accessoriesCheck: false,
      roadTest: false,
      notes: "",
      approved: false,
      approvedByName: null,
      approvedAt: null,
    };

    const audit = makeAudit(
      actor,
      "Vehículo",
      isConsignment
        ? "Registro de vehículo en consignación"
        : "Registro de vehículo nuevo en inventario",
      "Vehículo",
      stockCode,
      "Nuevo ingreso",
      `${unit.brand} ${unit.model} · Serial ${unit.vin} (${unit.ownershipType} · ${unit.status})`
    );

    return {
      ...prev,
      vehicles: [unit, ...prev.vehicles],
      pdiChecklists: [emptyPdi, ...prev.pdiChecklists],
      auditLogs: [audit, ...prev.auditLogs],
    };
  });

  if (!created) throw new Error("No se pudo crear la unidad.");
  return created;
}

export function transitionVehicleStatusService(
  actor: UserProfile,
  vehicleId: string,
  nextStatus: VehicleStatus
): void {
  dmsRepository.update((prev) => {
    const vehicle = prev.vehicles.find((v) => v.id === vehicleId);
    if (!vehicle) throw new Error("Vehículo no encontrado.");

    assertValidVehicleTransition(vehicle.status, nextStatus);

    if (nextStatus === "Disponible" && !canEditPdi(actor.role)) {
      throw new Error(
        "Solo Patio y Taller, Gerencia o Dirección pueden marcar un vehículo como Disponible."
      );
    }

    if (
      (vehicle.status === "En preparación" || vehicle.status === "En Tránsito") &&
      nextStatus === "Disponible"
    ) {
      const pdi = prev.pdiChecklists.find((p) => p.vehicleId === vehicleId);
      if (pdi && !pdi.approved) {
        throw new Error(
          "Para pasar este vehículo a Disponible, primero marca y aprueba los 5 puntos en Taller."
        );
      }
    }

    const audit = makeAudit(
      actor,
      "Vehículo",
      "Cambio de estado de vehículo",
      "Vehículo",
      vehicle.stockCode,
      vehicle.status,
      nextStatus
    );

    return {
      ...prev,
      vehicles: prev.vehicles.map((v) =>
        v.id === vehicleId
          ? {
              ...v,
              status: nextStatus,
              ...(nextStatus === "Disponible"
                ? {
                    reservedByAdvisorId: null,
                    reservedByName: null,
                    reservedForLeadId: null,
                    reservedUntil: null,
                  }
                : {}),
            }
          : v
      ),
      auditLogs: [audit, ...prev.auditLogs],
    };
  });
}

export function updateVehiclePriceService(
  actor: UserProfile,
  vehicleId: string,
  nextPriceUsd: string
): void {
  updateVehicleDetailsService(actor, vehicleId, { listPriceUsd: nextPriceUsd });
}

export function updateVehicleDetailsService(
  actor: UserProfile,
  vehicleId: string,
  input: {
    location?: string;
    plate?: string;
    mileageKm?: number;
    notes?: string;
    listPriceUsd?: string;
    ownershipType?: VehicleOwnership;
    consignorName?: string | null;
    consignorPayoutUsd?: string | null;
    acquisitionCostUsd?: string;
  }
): void {
  const wantsPriceOrOwnership =
    input.listPriceUsd !== undefined ||
    input.ownershipType !== undefined ||
    input.consignorName !== undefined ||
    input.consignorPayoutUsd !== undefined ||
    input.acquisitionCostUsd !== undefined;

  if (wantsPriceOrOwnership && !canEditVehiclePrice(actor.role)) {
    throw new Error(
      "Solo Gerencia o Dirección pueden modificar precios o propiedad del vehículo."
    );
  }
  if (!wantsPriceOrOwnership && !canEditVehicleDetails(actor.role)) {
    throw new Error("Tu cargo no tiene permiso para editar datos del vehículo.");
  }

  if (input.listPriceUsd !== undefined && toDecimal(input.listPriceUsd).lte(0)) {
    throw new Error("El precio de venta debe ser mayor a 0.");
  }

  dmsRepository.update((prev) => {
    const vehicle = prev.vehicles.find((v) => v.id === vehicleId);
    if (!vehicle) throw new Error("Vehículo no encontrado.");

    const nextOwnership = input.ownershipType ?? vehicle.ownershipType;
    if (
      nextOwnership === "En consignación" &&
      !(input.consignorName ?? vehicle.consignorName)?.trim()
    ) {
      throw new Error(
        "Indica el nombre del propietario del vehículo en consignación."
      );
    }

    const updated: Vehicle = {
      ...vehicle,
      location:
        input.location !== undefined
          ? input.location.trim() || vehicle.location
          : vehicle.location,
      plate:
        input.plate !== undefined
          ? input.plate.trim().toUpperCase() || "SIN PLACA"
          : vehicle.plate,
      mileageKm:
        input.mileageKm !== undefined
          ? Math.max(0, input.mileageKm)
          : vehicle.mileageKm,
      notes: input.notes !== undefined ? input.notes.trim() : vehicle.notes,
      listPriceUsd:
        input.listPriceUsd !== undefined
          ? round2(input.listPriceUsd)
          : vehicle.listPriceUsd,
      ownershipType: nextOwnership,
      consignorName:
        nextOwnership === "En consignación"
          ? (input.consignorName !== undefined
              ? input.consignorName?.trim() || null
              : vehicle.consignorName)
          : null,
      consignorPayoutUsd:
        nextOwnership === "En consignación"
          ? round2(
              input.consignorPayoutUsd ??
                vehicle.consignorPayoutUsd ??
                vehicle.acquisitionCostUsd
            )
          : null,
      acquisitionCostUsd:
        nextOwnership === "En consignación"
          ? "0.00"
          : input.acquisitionCostUsd !== undefined
            ? round2(input.acquisitionCostUsd)
            : vehicle.acquisitionCostUsd === "0.00" &&
                vehicle.consignorPayoutUsd
              ? vehicle.consignorPayoutUsd
              : vehicle.acquisitionCostUsd,
    };

    const changes: string[] = [];
    if (updated.listPriceUsd !== vehicle.listPriceUsd) {
      changes.push(`Precio ${formatUsd(updated.listPriceUsd)}`);
    }
    if (updated.plate !== vehicle.plate) {
      changes.push(`Placa ${updated.plate}`);
    }
    if (updated.location !== vehicle.location) {
      changes.push(`Ubicación ${updated.location}`);
    }
    if (updated.mileageKm !== vehicle.mileageKm) {
      changes.push(`${updated.mileageKm.toLocaleString("es-VE")} km`);
    }
    if (updated.ownershipType !== vehicle.ownershipType) {
      changes.push(updated.ownershipType);
    }

    const audit = makeAudit(
      actor,
      input.listPriceUsd !== undefined ? "Precio" : "Vehículo",
      "Actualización de ficha del vehículo",
      "Vehículo",
      vehicle.stockCode,
      `${formatUsd(vehicle.listPriceUsd)} · ${vehicle.plate} · ${vehicle.location}`,
      changes.length > 0 ? changes.join(" · ") : "Ficha actualizada"
    );

    return {
      ...prev,
      vehicles: prev.vehicles.map((v) => (v.id === vehicleId ? updated : v)),
      auditLogs: [audit, ...prev.auditLogs],
    };
  });
}

export function addVehicleExpenseService(
  actor: UserProfile,
  input: {
    vehicleId: string;
    kind: ExpenseKind;
    category: string;
    description: string;
    amountUsd: string;
    expenseDate?: string;
  }
): void {
  if (!canAddVehicleExpense(actor.role)) {
    throw new Error("Tu rol no tiene permiso para cargar gastos de vehículo.");
  }
  const amt = toDecimal(input.amountUsd);
  if (amt.lte(0) || input.description.trim().length < 2) {
    throw new Error("Indica una descripción válida y un monto mayor a 0.");
  }
  const cleanAmt = round2(amt);

  dmsRepository.update((prev) => {
    const vehicle = prev.vehicles.find((v) => v.id === input.vehicleId);
    if (!vehicle) throw new Error("Vehículo no encontrado.");

    const nowIso = new Date().toISOString();
    const dateStr = input.expenseDate?.trim() || nowIso.slice(0, 10);
    const exp = {
      id: `EXP-${Date.now().toString().slice(-6)}`,
      vehicleId: vehicle.id,
      kind: input.kind,
      category: input.category.trim() || input.kind,
      description: input.description.trim(),
      amountUsd: cleanAmt,
      expenseDate: dateStr,
      addedByName: actor.name,
      addedByRole: actor.role,
      createdAt: `${dateStr}T${nowIso.slice(11)}`,
    };

    const nextExpenses = [exp, ...prev.expenses];
    const nextFinancials = calcVehicleFinancials(vehicle, nextExpenses);

    const updatedOperations = prev.operations.map((op) => {
      if (op.vehicleId !== vehicle.id || op.cancelledAt) return op;
      const comm = prev.commissions.find((c) => c.operationId === op.id);
      const commAmt = toDecimal(comm?.amountUsd ?? "0");
      const nextProfit = toDecimal(op.finalPriceUsd)
        .minus(toDecimal(nextFinancials.totalRealCostUsd))
        .minus(commAmt);
      return {
        ...op,
        totalCostSnapshotUsd: nextFinancials.totalRealCostUsd,
        netProfitSnapshotUsd: round2(nextProfit),
      };
    });

    const audit = makeAudit(
      actor,
      input.kind === "Preparación y taller" ? "Taller" : "Precio",
      `Gasto cargado al vehículo (${input.kind})`,
      "Vehículo",
      vehicle.stockCode,
      `${vehicle.brand} ${vehicle.model}`,
      `${exp.description}: +${formatUsd(cleanAmt)}`
    );

    return {
      ...prev,
      expenses: nextExpenses,
      operations: updatedOperations,
      auditLogs: [audit, ...prev.auditLogs],
    };
  });
}

export function createLeadService(
  actor: UserProfile,
  input: {
    customerName: string;
    phone: string;
    email: string;
    source: "Sala de ventas" | "Redes sociales" | "Referido" | "Web";
    interestedVehicleId: string | null;
    advisorId?: string;
    initialNote?: string;
  }
): void {
  const advisorId = actor.advisorId ?? input.advisorId ?? ADVISORS[0].id;
  const now = new Date().toISOString();

  dmsRepository.update((prev) => {
    const leadId = `LD-${Date.now().toString().slice(-5)}`;
    const newLead = {
      id: leadId,
      customerName: input.customerName.trim(),
      phone: input.phone.trim(),
      email: input.email.trim(),
      source: input.source,
      interestedVehicleId: input.interestedVehicleId,
      stage: "Nuevo interesado" as const,
      lossReason: null,
      advisorId,
      lastInteractionAt: now,
      createdAt: now,
      interactions: [
        {
          id: `INT-${Date.now().toString().slice(-5)}`,
          channel: "Sistema" as const,
          summary:
            input.initialNote?.trim() ||
            "Cliente interesado registrado en seguimiento.",
          actorName: actor.name,
          createdAt: now,
        },
      ],
    };

    const audit = makeAudit(
      actor,
      "Clientes",
      "Nuevo cliente interesado registrado",
      "Cliente",
      leadId,
      "—",
      `${newLead.customerName} (${newLead.source})`
    );

    return {
      ...prev,
      leads: [newLead, ...prev.leads],
      auditLogs: [audit, ...prev.auditLogs],
    };
  });
}

export function addLeadInteractionService(
  actor: UserProfile,
  leadId: string,
  channel: "WhatsApp" | "Llamada" | "Visita",
  summary: string
): void {
  if (summary.trim().length < 2) {
    throw new Error("Escribe una nota breve de seguimiento.");
  }
  const now = new Date().toISOString();

  dmsRepository.update((prev) => {
    const target = prev.leads.find((l) => l.id === leadId);
    if (!target) throw new Error("Cliente no encontrado.");

    const audit = makeAudit(
      actor,
      "Clientes",
      `Nota de seguimiento registrada (${channel})`,
      "Cliente",
      leadId,
      target.customerName,
      summary.trim()
    );

    return {
      ...prev,
      leads: prev.leads.map((lead) =>
        lead.id === leadId
          ? {
              ...lead,
              lastInteractionAt: now,
              interactions: [
                {
                  id: `INT-${Date.now().toString().slice(-6)}`,
                  channel,
                  summary: summary.trim(),
                  actorName: actor.name,
                  createdAt: now,
                },
                ...lead.interactions,
              ],
            }
          : lead
      ),
      auditLogs: [audit, ...prev.auditLogs],
    };
  });
}

export function moveLeadStageService(
  actor: UserProfile,
  leadId: string,
  nextStage: LeadStage,
  lossReason?: LossReason | null
): void {
  assertLossReason(nextStage, lossReason);
  const now = new Date().toISOString();

  dmsRepository.update((prev) => {
    const current = prev.leads.find((l) => l.id === leadId);
    if (!current) throw new Error("Cliente no encontrado.");

    const audit = makeAudit(
      actor,
      "Clientes",
      "Cambio de etapa del cliente",
      "Cliente",
      leadId,
      current.stage,
      nextStage === "Perdido" ? `Perdido (${lossReason})` : nextStage
    );

    return {
      ...prev,
      leads: prev.leads.map((l) =>
        l.id === leadId
          ? {
              ...l,
              stage: nextStage,
              lossReason: nextStage === "Perdido" ? lossReason ?? null : null,
              lastInteractionAt: now,
              interactions: [
                {
                  id: `INT-${Date.now().toString().slice(-6)}`,
                  channel: "Sistema",
                  summary:
                    nextStage === "Perdido"
                      ? `Cerrado como Perdido · Motivo: ${lossReason}`
                      : `Movido a etapa: ${nextStage}`,
                  actorName: actor.name,
                  createdAt: now,
                },
                ...l.interactions,
              ],
            }
          : l
      ),
      auditLogs: [audit, ...prev.auditLogs],
    };
  });
}

export function updateLeadInterestedVehicleService(
  actor: UserProfile,
  leadId: string,
  vehicleId: string | null
): void {
  const now = new Date().toISOString();
  dmsRepository.update((prev) => {
    const lead = prev.leads.find((l) => l.id === leadId);
    if (!lead) throw new Error("Cliente no encontrado.");
    const veh = vehicleId
      ? prev.vehicles.find((v) => v.id === vehicleId)
      : undefined;

    return {
      ...prev,
      leads: prev.leads.map((l) =>
        l.id === leadId
          ? {
              ...l,
              interestedVehicleId: vehicleId,
              lastInteractionAt: now,
              interactions: [
                {
                  id: `INT-${Date.now().toString().slice(-6)}`,
                  channel: "Sistema",
                  summary: veh
                    ? `Vehículo de interés actualizado a ${veh.brand} ${veh.model} (${veh.stockCode}).`
                    : "Vehículo de interés marcado por definir.",
                  actorName: actor.name,
                  createdAt: now,
                },
                ...l.interactions,
              ],
            }
          : l
      ),
    };
  });
}

export function reassignLeadService(
  actor: UserProfile,
  leadId: string,
  nextAdvisorId: string
): void {
  if (!canReassignLeads(actor.role)) {
    throw new Error("Solo Gerencia o Dirección pueden reasignar clientes.");
  }
  const advisor = ADVISORS.find((a) => a.id === nextAdvisorId);
  if (!advisor) throw new Error("Vendedor de destino no válido.");

  const now = new Date().toISOString();
  dmsRepository.update((prev) => {
    const current = prev.leads.find((l) => l.id === leadId);
    if (!current) throw new Error("Cliente no encontrado.");
    const prevAdv =
      ADVISORS.find((a) => a.id === current.advisorId)?.name ??
      current.advisorId;

    const audit = makeAudit(
      actor,
      "Clientes",
      "Reasignación de vendedor",
      "Cliente",
      leadId,
      prevAdv,
      advisor.name
    );

    return {
      ...prev,
      leads: prev.leads.map((l) =>
        l.id === leadId
          ? {
              ...l,
              advisorId: nextAdvisorId,
              interactions: [
                {
                  id: `INT-${Date.now().toString().slice(-6)}`,
                  channel: "Sistema",
                  summary: `Cliente reasignado de ${prevAdv} a ${advisor.name}.`,
                  actorName: actor.name,
                  createdAt: now,
                },
                ...l.interactions,
              ],
            }
          : l
      ),
      auditLogs: [audit, ...prev.auditLogs],
    };
  });
}

export function requestDiscountApprovalService(
  actor: UserProfile,
  input: {
    vehicleId: string;
    leadId: string | null;
    requestedPct: string;
    reason: string;
  }
): void {
  const pct = toDecimal(input.requestedPct);
  if (pct.lte(0) || input.reason.trim().length < 5) {
    throw new Error(
      "Indica el porcentaje solicitado y una justificación clara."
    );
  }

  dmsRepository.update((prev) => {
    const vehicle = prev.vehicles.find((v) => v.id === input.vehicleId);
    if (!vehicle) throw new Error("Vehículo no encontrado.");

    const basePrice = toDecimal(vehicle.listPriceUsd);
    const requestedPrice = basePrice.times(new Decimal(1).minus(pct.div(100)));
    const reqId = `DSC-${Date.now().toString().slice(-5)}`;
    const advisorId = actor.advisorId ?? ADVISORS[0].id;

    const req = {
      id: reqId,
      vehicleId: vehicle.id,
      leadId: input.leadId,
      advisorId,
      advisorName: actor.name,
      requestedPct: round2(pct),
      basePriceUsd: round2(basePrice),
      requestedPriceUsd: round2(requestedPrice),
      reason: input.reason.trim(),
      status: "Pendiente" as const,
      reviewedByName: null,
      reviewedAt: null,
      createdAt: new Date().toISOString(),
    };

    const audit = makeAudit(
      actor,
      "Descuento",
      "Solicitud de descuento excepcional",
      "Descuento",
      reqId,
      `Tope ${prev.policy.maxDiscountPct}%`,
      `Solicitado ${req.requestedPct}% en ${vehicle.brand} ${vehicle.model}`
    );

    return {
      ...prev,
      discountRequests: [req, ...prev.discountRequests],
      auditLogs: [audit, ...prev.auditLogs],
    };
  });
}

export function reviewDiscountRequestService(
  actor: UserProfile,
  requestId: string,
  decision: "Aprobada" | "Rechazada"
): void {
  if (!canApproveDiscounts(actor.role)) {
    throw new Error(
      "Acceso denegado: Solo Gerencia Comercial o Dueño pueden aprobar o rechazar descuentos."
    );
  }

  const now = new Date().toISOString();
  dmsRepository.update((prev) => {
    const req = prev.discountRequests.find((r) => r.id === requestId);
    if (!req) throw new Error("Solicitud no encontrada.");

    const audit = makeAudit(
      actor,
      "Descuento",
      `Solicitud de descuento ${decision.toLowerCase()}`,
      "Descuento",
      req.id,
      "Pendiente",
      `${decision} (${req.requestedPct}% · ${req.advisorName})`
    );

    return {
      ...prev,
      discountRequests: prev.discountRequests.map((r) =>
        r.id === requestId
          ? {
              ...r,
              status: decision,
              reviewedByName: actor.name,
              reviewedAt: now,
            }
          : r
      ),
      auditLogs: [audit, ...prev.auditLogs],
    };
  });
}

export function reserveVehicleService(
  actor: UserProfile,
  params: {
    vehicleId: string;
    leadId: string | null;
    discountPct: string;
  }
): void {
  if (!canUseQuoter(actor.role)) {
    throw new Error("Tu rol no puede generar reservas comerciales.");
  }

  dmsRepository.update((prev) => {
    const vehicle = prev.vehicles.find((v) => v.id === params.vehicleId);
    if (!vehicle) throw new Error("Vehículo no encontrado.");

    assertCanReserveVehicle(vehicle);

    const reserverId = actor.advisorId ?? actor.id;
    const approvedReq = prev.discountRequests.find(
      (r) =>
        r.vehicleId === vehicle.id &&
        r.advisorId === reserverId &&
        r.status === "Aprobada"
    );

    assertDiscountAuthorized({
      discountPct: params.discountPct,
      policy: prev.policy,
      role: actor.role,
      approvedRequest: approvedReq,
    });

    const baseNow = Math.max(Date.now(), Date.parse(prev.referenceNowIso));
    const expiresMs = baseNow + prev.policy.reservationHours * 60 * 60 * 1000;
    const reservedUntil = new Date(expiresMs).toISOString();

    const audit = makeAudit(
      actor,
      "Reserva",
      `Unidad reservada por ${prev.policy.reservationHours} horas`,
      "Vehículo",
      vehicle.stockCode,
      "Disponible",
      `Reservado por ${actor.name} hasta ${reservedUntil.slice(0, 16).replace("T", " ")}`
    );

    return {
      ...prev,
      vehicles: prev.vehicles.map((v) =>
        v.id === vehicle.id
          ? {
              ...v,
              status: "Reservado",
              reservedByAdvisorId: reserverId,
              reservedByName: actor.name,
              reservedForLeadId: params.leadId,
              reservedUntil,
            }
          : v
      ),
      leads: params.leadId
        ? prev.leads.map((l) =>
            l.id === params.leadId
              ? {
                  ...l,
                  stage: "Reservado",
                  lastInteractionAt: new Date().toISOString(),
                }
              : l
          )
        : prev.leads,
      auditLogs: [audit, ...prev.auditLogs],
    };
  });
}

export function releaseReservationService(
  actor: UserProfile,
  vehicleId: string
): void {
  dmsRepository.update((prev) => {
    const vehicle = prev.vehicles.find((v) => v.id === vehicleId);
    if (!vehicle) throw new Error("Vehículo no encontrado.");
    if (vehicle.status !== "Reservado") {
      throw new Error("Este vehículo no tiene un apartado activo.");
    }
    const actorAdvId = actor.advisorId ?? actor.id;
    if (!canReleaseReservation(actor.role, vehicle, actorAdvId)) {
      throw new Error(
        `Solo ${vehicle.reservedByName ?? "el vendedor que apartó"}, Gerencia o Dirección pueden liberar este apartado.`
      );
    }

    const now = new Date().toISOString();
    const audit = makeAudit(
      actor,
      "Reserva",
      "Apartado liberado — vehículo disponible",
      "Vehículo",
      vehicle.stockCode,
      `Reservado por ${vehicle.reservedByName ?? "Vendedor"}`,
      "Disponible"
    );

    return {
      ...prev,
      vehicles: prev.vehicles.map((v) =>
        v.id === vehicle.id
          ? {
              ...v,
              status: "Disponible",
              reservedByAdvisorId: null,
              reservedByName: null,
              reservedForLeadId: null,
              reservedUntil: null,
            }
          : v
      ),
      leads: vehicle.reservedForLeadId
        ? prev.leads.map((l) =>
            l.id === vehicle.reservedForLeadId && l.stage === "Reservado"
              ? {
                  ...l,
                  stage: "Cotizado",
                  lastInteractionAt: now,
                  interactions: [
                    {
                      id: `INT-${Date.now().toString().slice(-6)}`,
                      channel: "Sistema",
                      summary: `Se liberó el apartado de ${vehicle.brand} ${vehicle.model} (${vehicle.stockCode}).`,
                      actorName: actor.name,
                      createdAt: now,
                    },
                    ...l.interactions,
                  ],
                }
              : l
          )
        : prev.leads,
      auditLogs: [audit, ...prev.auditLogs],
    };
  });
}

export function closeSaleOperationService(
  actor: UserProfile,
  params: {
    vehicleId: string;
    leadId: string | null;
    customerName: string;
    customerDoc: string;
    customerPhone: string;
    paymentMode: PaymentMode;
    bankEntityName?: string;
    discountPct: string;
    downPaymentUsd: string;
    months: number;
    extras?: SaleExtraItem[];
    tradeIn?: Omit<TradeInInfo, "createdVehicleId" | "createdStockCode"> | null;
    initialPaidTodayOriginal?: string;
    paymentCurrency: "USD" | "LOCAL";
    paymentMethod: string;
    paymentReference: string;
  }
): string {
  if (!canUseQuoter(actor.role)) {
    throw new Error("Tu rol no puede cerrar operaciones comerciales.");
  }

  let createdOpId = "";
  const now = new Date().toISOString();

  dmsRepository.update((prev) => {
    const vehicle = prev.vehicles.find((v) => v.id === params.vehicleId);
    if (!vehicle) throw new Error("Vehículo no encontrado.");

    const advisorId = actor.advisorId ?? actor.id;
    assertCanCloseSale(vehicle, actor.role, advisorId);

    const approvedReq = prev.discountRequests.find(
      (r) =>
        r.vehicleId === vehicle.id &&
        r.advisorId === advisorId &&
        r.status === "Aprobada"
    );

    assertDiscountAuthorized({
      discountPct: params.discountPct,
      policy: prev.policy,
      role: actor.role,
      approvedRequest: approvedReq,
    });

    const cleanExtras: SaleExtraItem[] = (params.extras ?? [])
      .filter((ex) => ex.label.trim().length > 0 && toDecimal(ex.amountUsd).gt(0))
      .map((ex) => ({
        id: ex.id,
        label: ex.label.trim(),
        amountUsd: round2(ex.amountUsd),
      }));

    const extrasTotal = cleanExtras.reduce(
      (acc, ex) => acc.plus(toDecimal(ex.amountUsd)),
      new Decimal(0)
    );

    const basePrice = toDecimal(vehicle.listPriceUsd);
    const discPct = Decimal.max(0, toDecimal(params.discountPct));
    const discUsd = basePrice.times(discPct).div(100);
    const adminFee = toDecimal(prev.policy.adminFeeUsd);
    const finalPrice = basePrice.minus(discUsd).plus(extrasTotal).plus(adminFee);

    let tradeInValue = new Decimal(0);
    let tradeInRecord: TradeInInfo | null = null;
    let tradeInVehicle: Vehicle | null = null;
    let tradeInPdi: PdiChecklist | null = null;

    if (params.tradeIn) {
      if (
        params.tradeIn.brand.trim().length < 2 ||
        params.tradeIn.model.trim().length < 1
      ) {
        throw new Error(
          "Completa marca y modelo del carro recibido en parte de pago."
        );
      }
      assertUniqueVin(prev.vehicles, params.tradeIn.vin);
      tradeInValue = toDecimal(params.tradeIn.agreedValueUsd);
      if (tradeInValue.lte(0)) {
        throw new Error(
          "El valor acordado del carro en parte de pago debe ser mayor a 0."
        );
      }
      if (tradeInValue.gte(finalPrice)) {
        throw new Error(
          "El valor de la retoma no puede ser igual o mayor al total de la venta."
        );
      }
    }

    let downPaymentTotal = finalPrice;
    let clientCashRequired = Decimal.max(0, finalPrice.minus(tradeInValue));
    let financed = new Decimal(0);
    let effectiveMonths = 0;
    let monthlyQuota = "0.00";
    let bankEntityName: string | null = null;
    let bankDisbursementUsd = "0.00";
    let bankDisbursementStatus: SaleOperation["bankDisbursementStatus"] =
      "No aplica";
    let requiredBeforeDelivery = clientCashRequired;

    if (params.paymentMode === "Crédito directo") {
      const minInitial = finalPrice
        .times(toDecimal(prev.policy.minDownPaymentPct))
        .div(100);
      const givenDown = toDecimal(params.downPaymentUsd);
      if (givenDown.lt(minInitial)) {
        throw new Error(
          `Inicial insuficiente: el mínimo autorizado es ${prev.policy.minDownPaymentPct}% (${formatUsd(round2(minInitial))}).`
        );
      }
      downPaymentTotal = Decimal.min(finalPrice, givenDown);
      if (tradeInValue.gt(downPaymentTotal)) {
        throw new Error(
          `La retoma (${formatUsd(round2(tradeInValue))}) supera la inicial acordada (${formatUsd(round2(downPaymentTotal))}). Sube la inicial o elige Contado.`
        );
      }
      clientCashRequired = Decimal.max(0, downPaymentTotal.minus(tradeInValue));
      financed = Decimal.max(0, finalPrice.minus(downPaymentTotal));
      effectiveMonths = Math.max(1, params.months);
      monthlyQuota = calcMonthlyInstallment(
        financed.toString(),
        effectiveMonths,
        prev.policy.monthlyInterestRatePct
      );
      requiredBeforeDelivery = clientCashRequired;
    } else if (params.paymentMode === "Banco / Financiera") {
      if (!params.bankEntityName || params.bankEntityName.trim().length < 2) {
        throw new Error(
          "Indica el nombre del banco o financiera que desembolsará el saldo."
        );
      }
      const minInitial = finalPrice
        .times(toDecimal(prev.policy.minDownPaymentPct))
        .div(100);
      const givenDown = toDecimal(params.downPaymentUsd);
      if (givenDown.lt(minInitial)) {
        throw new Error(
          `Inicial insuficiente: el mínimo autorizado es ${prev.policy.minDownPaymentPct}% (${formatUsd(round2(minInitial))}).`
        );
      }
      downPaymentTotal = Decimal.min(finalPrice, givenDown);
      if (tradeInValue.gt(downPaymentTotal)) {
        throw new Error(
          `La retoma (${formatUsd(round2(tradeInValue))}) supera la inicial acordada (${formatUsd(round2(downPaymentTotal))}).`
        );
      }
      clientCashRequired = Decimal.max(0, downPaymentTotal.minus(tradeInValue));
      financed = Decimal.max(0, finalPrice.minus(downPaymentTotal));
      if (financed.lte(0)) {
        throw new Error(
          "Si el cliente cubre el 100%, selecciona la modalidad Contado."
        );
      }
      bankEntityName = params.bankEntityName.trim();
      bankDisbursementUsd = round2(financed);
      bankDisbursementStatus = "Pendiente";
      requiredBeforeDelivery = clientCashRequired.plus(financed);
    }

    const opId = `OP-${Date.now().toString().slice(-4)}`;
    createdOpId = opId;

    if (params.tradeIn) {
      const tradeInStock = nextStockCode(prev.vehicles);
      const tradeInVehId = `VH-R${Date.now().toString().slice(-5)}`;
      const agreedRounded = round2(tradeInValue);
      const suggestedSale = round2(
        tradeInValue.times("1.20").toDecimalPlaces(0, Decimal.ROUND_HALF_UP)
      );

      tradeInVehicle = {
        id: tradeInVehId,
        stockCode: tradeInStock,
        brand: params.tradeIn.brand.trim(),
        model: params.tradeIn.model.trim(),
        version: "Retoma recibida",
        year: params.tradeIn.year || 2022,
        color: "Por inspeccionar",
        bodyType: vehicle.bodyType,
        vin: params.tradeIn.vin.trim().toUpperCase(),
        plate: params.tradeIn.plate.trim().toUpperCase() || "SIN PLACA",
        condition: "Usado (Retoma)",
        mileageKm: Math.max(0, params.tradeIn.mileageKm || 0),
        location: "Taller Bahía Recepción",
        status: "En preparación",
        ownershipType: "Propio",
        consignorName: null,
        consignorPayoutUsd: null,
        enteredPatioAt: now,
        acquisitionCostUsd: agreedRounded,
        listPriceUsd: suggestedSale,
        reservedByAdvisorId: null,
        reservedByName: null,
        reservedForLeadId: null,
        reservedUntil: null,
        soldOperationId: null,
        notes: `Recibido en parte de pago en venta ${opId} de ${params.customerName.trim()}.`,
      };

      tradeInPdi = {
        vehicleId: tradeInVehId,
        operationId: null,
        mechanicalInspection: false,
        detailingClean: false,
        gpsInstall: false,
        accessoriesCheck: false,
        roadTest: false,
        notes: `Ingreso por retoma en venta ${opId}. Pendiente inspección de taller.`,
        approved: false,
        approvedByName: null,
        approvedAt: null,
      };

      tradeInRecord = {
        brand: tradeInVehicle.brand,
        model: tradeInVehicle.model,
        year: tradeInVehicle.year,
        vin: tradeInVehicle.vin,
        plate: tradeInVehicle.plate,
        mileageKm: tradeInVehicle.mileageKm,
        agreedValueUsd: agreedRounded,
        createdVehicleId: tradeInVehId,
        createdStockCode: tradeInStock,
      };
    }

    const financials = calcVehicleFinancials(vehicle, prev.expenses);
    const commissionUsd = calcCommissionAmount(round2(finalPrice), prev.policy);
    const netProfit = finalPrice
      .minus(toDecimal(financials.totalRealCostUsd))
      .minus(toDecimal(commissionUsd));

    const operation: SaleOperation = {
      id: opId,
      vehicleId: vehicle.id,
      leadId: params.leadId,
      advisorId,
      advisorName: actor.name,
      customerName: params.customerName.trim(),
      customerDoc: params.customerDoc.trim() || "Por completar",
      customerPhone: params.customerPhone.trim(),
      paymentMode: params.paymentMode,
      basePriceUsd: round2(basePrice),
      discountPct: round2(discPct),
      discountUsd: round2(discUsd),
      extras: cleanExtras,
      extrasTotalUsd: round2(extrasTotal),
      adminFeeUsd: round2(adminFee),
      finalPriceUsd: round2(finalPrice),
      tradeIn: tradeInRecord,
      tradeInValueUsd: round2(tradeInValue),
      downPaymentTotalUsd: round2(downPaymentTotal),
      requiredInitialOrCashUsd: round2(requiredBeforeDelivery),
      financedAmountUsd: round2(financed),
      months: effectiveMonths,
      monthlyRatePct:
        params.paymentMode === "Crédito directo"
          ? prev.policy.monthlyInterestRatePct
          : "0.00",
      monthlyInstallmentUsd: monthlyQuota,
      bankEntityName,
      bankDisbursementUsd,
      bankDisbursementStatus,
      totalCostSnapshotUsd: financials.totalRealCostUsd,
      netProfitSnapshotUsd: round2(netProfit),
      createdAt: now,
      deliveredAt: null,
      cancelledAt: null,
      cancellationReason: null,
      cancellationFundsAction: null,
    };

    const createdPayments: PaymentRecord[] = [];
    if (clientCashRequired.gt(0)) {
      const rateApplied =
        params.paymentCurrency === "LOCAL"
          ? prev.policy.exchangeRateLocalPerUsd
          : "1.00";
      const defaultOrig =
        params.paymentCurrency === "LOCAL"
          ? clientCashRequired.times(toDecimal(rateApplied))
          : clientCashRequired;
      const chosenOrig =
        params.initialPaidTodayOriginal !== undefined &&
        params.initialPaidTodayOriginal.trim() !== ""
          ? toDecimal(params.initialPaidTodayOriginal)
          : defaultOrig;

      if (chosenOrig.gt(0)) {
        const conv = convertLocalToUsd(
          chosenOrig.toString(),
          params.paymentCurrency,
          prev.policy.exchangeRateLocalPerUsd
        );
        const isPartial = toDecimal(conv.amountUsd).lt(clientCashRequired);
        createdPayments.push({
          id: `PAY-${Date.now().toString().slice(-5)}`,
          operationId: opId,
          installmentId: null,
          kind: "cliente",
          bankEntityName: null,
          concept:
            params.paymentMode === "Contado"
              ? isPartial
                ? "Abono parcial de contado"
                : "Pago Total Contado"
              : isPartial
                ? "Abono parcial de inicial"
                : "Inicial + Gastos Admin",
          amountUsd: conv.amountUsd,
          currency: params.paymentCurrency,
          amountOriginal: round2(chosenOrig),
          exchangeRateApplied: conv.rateApplied,
          method: params.paymentMethod.trim() || "Transferencia USD",
          reference: params.paymentReference.trim() || `REF-${opId}`,
          status: "Pendiente de Verificación",
          rejectionReason: null,
          recordedByName: actor.name,
          verifiedByName: null,
          createdAt: now,
          verifiedAt: null,
        });
      }
    }

    if (params.paymentMode === "Banco / Financiera" && financed.gt(0)) {
      createdPayments.push({
        id: `PAY-B${Date.now().toString().slice(-4)}`,
        operationId: opId,
        installmentId: null,
        kind: "desembolso_bancario",
        bankEntityName,
        concept: `Desembolso bancario — ${bankEntityName}`,
        amountUsd: bankDisbursementUsd,
        currency: "USD",
        amountOriginal: bankDisbursementUsd,
        exchangeRateApplied: "1.00",
        method: "Desembolso bancario",
        reference: `BNC-${opId}`,
        status: "Pendiente de Verificación",
        rejectionReason: null,
        recordedByName: actor.name,
        verifiedByName: null,
        createdAt: now,
        verifiedAt: null,
      });
    }

    const newInstallments: Installment[] = [];
    if (params.paymentMode === "Crédito directo" && financed.gt(0)) {
      const baseDate = new Date(
        Math.max(Date.now(), Date.parse(prev.referenceNowIso))
      );
      const count = Math.min(effectiveMonths, 6);
      for (let i = 1; i <= count; i++) {
        const d = new Date(baseDate);
        d.setUTCMonth(d.getUTCMonth() + i);
        newInstallments.push({
          id: `INS-${opId}-${i}`,
          operationId: opId,
          number: i,
          dueDate: d.toISOString().slice(0, 10),
          amountUsd: monthlyQuota,
          paidUsd: "0.00",
          status: "Al día",
        });
      }
    }

    const commission = {
      id: `COM-${opId}`,
      operationId: opId,
      vehicleId: vehicle.id,
      advisorId,
      advisorName: actor.name,
      salePriceUsd: operation.finalPriceUsd,
      amountUsd: commissionUsd,
      status: "Proyectada" as const,
      paidAt: null,
      paymentReference: null,
      paidByName: null,
      updatedAt: now,
    };

    const hasPdi = prev.pdiChecklists.some((p) => p.vehicleId === vehicle.id);
    const nextPdiList = hasPdi
      ? prev.pdiChecklists.map((p) =>
          p.vehicleId === vehicle.id ? { ...p, operationId: opId } : p
        )
      : [
          {
            vehicleId: vehicle.id,
            operationId: opId,
            mechanicalInspection: true,
            detailingClean: true,
            gpsInstall: false,
            accessoriesCheck: true,
            roadTest: false,
            notes: "",
            approved: false,
            approvedByName: null,
            approvedAt: null,
          },
          ...prev.pdiChecklists,
        ];

    const newLegal: LegalDossier = {
      operationId: opId,
      vehicleId: vehicle.id,
      factura: true,
      certificadoOrigen: false,
      polizaSeguro: false,
      placas: false,
      tituloNotaria: false,
      notes: "",
      updatedAt: now,
    };

    const auditLogs: AuditEvent[] = [
      makeAudit(
        actor,
        "Vehículo",
        `Venta registrada (${params.paymentMode}) — enviada a Administración, Taller y Trámites`,
        "Operación",
        opId,
        vehicle.status,
        `Vendido (En Trámite) · ${vehicle.stockCode} · ${operation.customerName}`
      ),
      ...prev.auditLogs,
    ];

    if (tradeInVehicle) {
      auditLogs.unshift(
        makeAudit(
          actor,
          "Vehículo",
          "Ingreso automático de carro recibido en parte de pago",
          "Vehículo",
          tradeInVehicle.stockCode,
          `Retoma de venta ${opId}`,
          `${tradeInVehicle.brand} ${tradeInVehicle.model} (${tradeInVehicle.year}) · En preparación`
        )
      );
    }

    const updatedVehicles = prev.vehicles.map((v) =>
      v.id === vehicle.id
        ? {
            ...v,
            status: "Vendido (En Trámite)" as const,
            soldOperationId: opId,
            reservedByAdvisorId: null,
            reservedByName: null,
            reservedForLeadId: null,
            reservedUntil: null,
          }
        : v
    );
    if (tradeInVehicle) {
      updatedVehicles.unshift(tradeInVehicle);
    }

    const updatedPdis = tradeInPdi ? [tradeInPdi, ...nextPdiList] : nextPdiList;

    return {
      ...prev,
      vehicles: updatedVehicles,
      leads: params.leadId
        ? prev.leads.map((l) =>
            l.id === params.leadId
              ? { ...l, stage: "Cerrado Ganado", lastInteractionAt: now }
              : l
          )
        : prev.leads,
      operations: [operation, ...prev.operations],
      payments: [...createdPayments, ...prev.payments],
      installments: [...newInstallments, ...prev.installments],
      commissions: [commission, ...prev.commissions],
      pdiChecklists: updatedPdis,
      legalDossiers: [newLegal, ...prev.legalDossiers],
      auditLogs,
    };
  });

  return createdOpId;
}

export function verifyPaymentService(
  actor: UserProfile,
  paymentId: string,
  approved: boolean,
  opts?: { rejectionReason?: string; referenceOverride?: string }
): void {
  if (!canVerifyPayments(actor.role)) {
    throw new Error("Solo Administración o Dirección pueden confirmar pagos.");
  }
  if (!approved && (!opts?.rejectionReason || opts.rejectionReason.trim().length < 3)) {
    throw new Error("Indica un motivo breve para rechazar el pago.");
  }

  const now = new Date().toISOString();

  dmsRepository.update((prev) => {
    const pay = prev.payments.find((p) => p.id === paymentId);
    if (!pay) throw new Error("Registro de pago no encontrado.");

    const nextStatus = approved ? ("Verificado" as const) : ("Rechazado" as const);
    const nextRef = opts?.referenceOverride?.trim() || pay.reference;
    const isBank = pay.kind === "desembolso_bancario";

    const audit = makeAudit(
      actor,
      "Pago",
      isBank
        ? approved
          ? `Desembolso bancario confirmado (${pay.bankEntityName ?? "Banco"})`
          : `Desembolso bancario rechazado (${pay.bankEntityName ?? "Banco"})`
        : `Pago ${approved ? "confirmado" : "rechazado"} (${pay.concept})`,
      "Pago",
      pay.id,
      pay.status,
      approved
        ? `Confirmado · ${formatUsd(pay.amountUsd)} (Ref. ${nextRef})`
        : `Rechazado · ${opts?.rejectionReason?.trim()}`
    );

    return {
      ...prev,
      payments: prev.payments.map((p) =>
        p.id === paymentId
          ? {
              ...p,
              reference: nextRef,
              status: nextStatus,
              rejectionReason: approved ? null : opts?.rejectionReason?.trim() || null,
              verifiedByName: actor.name,
              verifiedAt: now,
            }
          : p
      ),
      operations: isBank
        ? prev.operations.map((op) =>
            op.id === pay.operationId
              ? {
                  ...op,
                  bankDisbursementStatus: approved ? "Confirmado" : "Pendiente",
                }
              : op
          )
        : prev.operations,
      installments:
        approved && pay.installmentId
          ? prev.installments.map((ins) => {
              if (ins.id !== pay.installmentId) return ins;
              const newPaid = Decimal.min(
                toDecimal(ins.amountUsd),
                toDecimal(ins.paidUsd).plus(toDecimal(pay.amountUsd))
              );
              const fullyPaid = newPaid.gte(toDecimal(ins.amountUsd));
              return {
                ...ins,
                paidUsd: round2(newPaid),
                status: fullyPaid ? "Pagada" : ins.status,
              };
            })
          : prev.installments,
      auditLogs: [audit, ...prev.auditLogs],
    };
  });
}

export function recordPaymentService(
  actor: UserProfile,
  input: {
    operationId: string;
    installmentId: string | null;
    concept: string;
    currency: "USD" | "LOCAL";
    amountOriginal: string;
    method: string;
    reference: string;
    autoVerify?: boolean;
  }
): void {
  if (!canRecordPayments(actor.role)) {
    throw new Error("Solo Administración o Dirección pueden registrar pagos.");
  }

  const now = new Date().toISOString();
  dmsRepository.update((prev) => {
    const conv = convertLocalToUsd(
      input.amountOriginal,
      input.currency,
      prev.policy.exchangeRateLocalPerUsd
    );
    if (toDecimal(conv.amountUsd).lte(0)) {
      throw new Error("El monto del pago debe ser mayor a 0.");
    }

    const payId = `PAY-${Date.now().toString().slice(-6)}`;
    const isVerified = input.autoVerify !== false && canVerifyPayments(actor.role);
    const pay: PaymentRecord = {
      id: payId,
      operationId: input.operationId,
      installmentId: input.installmentId,
      kind: "cliente",
      bankEntityName: null,
      concept: input.concept.trim() || "Abono a Operación",
      amountUsd: conv.amountUsd,
      currency: input.currency,
      amountOriginal: round2(input.amountOriginal),
      exchangeRateApplied: conv.rateApplied,
      method: input.method.trim() || "Transferencia Bancaria",
      reference: input.reference.trim() || payId,
      status: isVerified ? "Verificado" : "Pendiente de Verificación",
      rejectionReason: null,
      recordedByName: actor.name,
      verifiedByName: isVerified ? actor.name : null,
      createdAt: now,
      verifiedAt: isVerified ? now : null,
    };

    const formattedOriginal =
      input.currency === "LOCAL"
        ? formatLocal(pay.amountOriginal, prev.policy.localCurrencyLabel)
        : formatUsd(pay.amountOriginal);
    const audit = makeAudit(
      actor,
      "Pago",
      `Pago registrado en ${input.currency === "LOCAL" ? prev.policy.localCurrencyLabel : "USD"}`,
      "Pago",
      payId,
      "Nuevo abono",
      `${formatUsd(pay.amountUsd)} (${formattedOriginal} · tasa ${pay.exchangeRateApplied})`
    );

    return {
      ...prev,
      payments: [pay, ...prev.payments],
      installments:
        isVerified && input.installmentId
          ? prev.installments.map((ins) => {
              if (ins.id !== input.installmentId) return ins;
              const newPaid = Decimal.min(
                toDecimal(ins.amountUsd),
                toDecimal(ins.paidUsd).plus(toDecimal(pay.amountUsd))
              );
              const fullyPaid = newPaid.gte(toDecimal(ins.amountUsd));
              return {
                ...ins,
                paidUsd: round2(newPaid),
                status: fullyPaid ? "Pagada" : ins.status,
              };
            })
          : prev.installments,
      auditLogs: [audit, ...prev.auditLogs],
    };
  });
}

export function markCommissionPaidService(
  actor: UserProfile,
  input: {
    commissionId: string;
    paidDate: string;
    paymentReference: string;
  }
): void {
  if (!canRecordPayments(actor.role)) {
    throw new Error("Solo Administración o Dirección pueden pagar comisiones.");
  }
  if (input.paymentReference.trim().length < 2) {
    throw new Error("Indica la referencia de pago de la comisión.");
  }

  const now = new Date().toISOString();
  const paidAt = input.paidDate.trim() || now.slice(0, 10);

  dmsRepository.update((prev) => {
    const comm = prev.commissions.find((c) => c.id === input.commissionId);
    if (!comm) throw new Error("Registro de comisión no encontrado.");
    if (comm.status !== "Aprobada para pago") {
      throw new Error(
        "Solo pueden pagarse comisiones cuyo vehículo ya fue entregado (Aprobada para pago)."
      );
    }

    const audit = makeAudit(
      actor,
      "Pago",
      `Comisión pagada a ${comm.advisorName}`,
      "Comisión",
      comm.id,
      "Aprobada para pago",
      `Pagada (${formatUsd(comm.amountUsd)} · Ref. ${input.paymentReference.trim()})`
    );

    return {
      ...prev,
      commissions: prev.commissions.map((c) =>
        c.id === input.commissionId
          ? {
              ...c,
              status: "Pagada",
              paidAt,
              paymentReference: input.paymentReference.trim(),
              paidByName: actor.name,
              updatedAt: now,
            }
          : c
      ),
      auditLogs: [audit, ...prev.auditLogs],
    };
  });
}

export function cancelOperationOrReservationService(
  actor: UserProfile,
  input: {
    vehicleId: string;
    operationId?: string | null;
    reason: CancellationReason;
    fundsAction?: CancellationFundsAction;
    note?: string;
  }
): void {
  if (!canCancelOperations(actor.role)) {
    throw new Error(
      "Solo Gerencia Comercial o Dirección pueden cancelar operaciones o cambiar vehículos."
    );
  }

  const now = new Date().toISOString();
  dmsRepository.update((prev) => {
    const vehicle = prev.vehicles.find((v) => v.id === input.vehicleId);
    if (!vehicle) throw new Error("Vehículo no encontrado.");

    const op = input.operationId
      ? prev.operations.find((o) => o.id === input.operationId)
      : vehicle.soldOperationId
        ? prev.operations.find((o) => o.id === vehicle.soldOperationId)
        : undefined;

    if (!op) {
      if (vehicle.status !== "Reservado") {
        throw new Error(
          "Solo se pueden cancelar apartados activos o ventas aún sin entregar."
        );
      }

      const audit = makeAudit(
        actor,
        "Reserva",
        `Apartado cancelado (${input.reason})`,
        "Vehículo",
        vehicle.stockCode,
        `Reservado (${vehicle.reservedByName ?? "Vendedor"})`,
        `Disponible · ${input.note?.trim() || input.reason}`
      );

      return {
        ...prev,
        vehicles: prev.vehicles.map((v) =>
          v.id === vehicle.id
            ? {
                ...v,
                status: "Disponible",
                reservedByAdvisorId: null,
                reservedByName: null,
                reservedForLeadId: null,
                reservedUntil: null,
              }
            : v
        ),
        leads: vehicle.reservedForLeadId
          ? prev.leads.map((l) =>
              l.id === vehicle.reservedForLeadId
                ? {
                    ...l,
                    stage: "Cotizado",
                    lastInteractionAt: now,
                    interactions: [
                      {
                        id: `INT-${Date.now().toString().slice(-6)}`,
                        channel: "Sistema",
                        summary: `Apartado de ${vehicle.brand} ${vehicle.model} cancelado (${input.reason}).`,
                        actorName: actor.name,
                        createdAt: now,
                      },
                      ...l.interactions,
                    ],
                  }
                : l
            )
          : prev.leads,
        auditLogs: [audit, ...prev.auditLogs],
      };
    }

    if (op.deliveredAt || vehicle.status === "Entregado") {
      throw new Error("No se puede cancelar un vehículo ya entregado.");
    }
    if (op.cancelledAt) {
      throw new Error("Esta operación ya fue cancelada previamente.");
    }

    const clientPays = prev.payments.filter(
      (p) =>
        p.operationId === op.id &&
        p.kind !== "desembolso_bancario" &&
        p.status !== "Rechazado" &&
        p.status !== "Devuelto"
    );
    const verifiedClientUsd = clientPays
      .filter((p) => p.status === "Verificado")
      .reduce((acc, p) => acc.plus(toDecimal(p.amountUsd)), new Decimal(0));

    const effectiveFundsAction: CancellationFundsAction =
      clientPays.length === 0
        ? "Sin pagos"
        : input.fundsAction && input.fundsAction !== "Sin pagos"
          ? input.fundsAction
          : (() => {
              throw new Error(
                "El cliente tiene pagos registrados: elige si devolver el dinero o dejarlo como saldo a favor."
              );
            })();

    assertValidVehicleTransition(vehicle.status, "Disponible");

    const updatedPayments = prev.payments.map((p) => {
      if (p.operationId !== op.id) return p;
      if (p.kind === "desembolso_bancario") {
        if (p.status === "Pendiente de Verificación") {
          return {
            ...p,
            status: "Rechazado" as const,
            rejectionReason: `Operación ${op.id} cancelada`,
            verifiedByName: actor.name,
            verifiedAt: now,
          };
        }
        return p;
      }

      if (effectiveFundsAction === "Devolver dinero al cliente") {
        if (p.status === "Verificado") {
          return {
            ...p,
            status: "Devuelto" as const,
            concept: `${p.concept} (Devuelto)`,
            verifiedByName: actor.name,
            verifiedAt: now,
          };
        }
        if (p.status === "Pendiente de Verificación") {
          return {
            ...p,
            status: "Rechazado" as const,
            rejectionReason: `Venta cancelada: ${input.reason}`,
            verifiedByName: actor.name,
            verifiedAt: now,
          };
        }
      } else if (effectiveFundsAction === "Dejar como saldo a favor") {
        if (p.status === "Verificado") {
          return {
            ...p,
            concept: `${p.concept} (Saldo a favor)`,
          };
        }
        if (p.status === "Pendiente de Verificación") {
          return {
            ...p,
            status: "Rechazado" as const,
            rejectionReason: `Venta cancelada (${input.reason})`,
            verifiedByName: actor.name,
            verifiedAt: now,
          };
        }
      }
      return p;
    });

    const audit = makeAudit(
      actor,
      "Vehículo",
      `Operación cancelada (${input.reason}) — carro devuelto a Disponible`,
      "Operación",
      op.id,
      `Vendido (En Trámite) · ${vehicle.stockCode}`,
      clientPays.length > 0
        ? `Disponible · ${effectiveFundsAction} (${formatUsd(verifiedClientUsd.toString())})`
        : "Disponible · Sin abonos previos"
    );

    return {
      ...prev,
      vehicles: prev.vehicles.map((v) =>
        v.id === vehicle.id
          ? {
              ...v,
              status: "Disponible",
              soldOperationId: null,
              reservedByAdvisorId: null,
              reservedByName: null,
              reservedForLeadId: null,
              reservedUntil: null,
            }
          : v
      ),
      operations: prev.operations.map((o) =>
        o.id === op.id
          ? {
              ...o,
              bankDisbursementStatus:
                o.bankDisbursementStatus === "Pendiente"
                  ? "No aplica"
                  : o.bankDisbursementStatus,
              cancelledAt: now,
              cancellationReason: input.reason,
              cancellationFundsAction: effectiveFundsAction,
            }
          : o
      ),
      payments: updatedPayments,
      installments: prev.installments.filter(
        (ins) => !(ins.operationId === op.id && ins.status !== "Pagada")
      ),
      commissions: prev.commissions.map((c) =>
        c.operationId === op.id
          ? { ...c, status: "Cancelada", updatedAt: now }
          : c
      ),
      pdiChecklists: prev.pdiChecklists.map((p) =>
        p.vehicleId === vehicle.id && p.operationId === op.id
          ? { ...p, operationId: null }
          : p
      ),
      leads: op.leadId
        ? prev.leads.map((l) =>
            l.id === op.leadId
              ? {
                  ...l,
                  stage: "Cotizado",
                  lastInteractionAt: now,
                  interactions: [
                    {
                      id: `INT-${Date.now().toString().slice(-6)}`,
                      channel: "Sistema",
                      summary: `Venta ${op.id} cancelada (${input.reason}). ${
                        clientPays.length > 0
                          ? `${effectiveFundsAction} por ${formatUsd(verifiedClientUsd.toString())}.`
                          : ""
                      }${input.note?.trim() ? ` Nota: ${input.note.trim()}` : ""}`,
                      actorName: actor.name,
                      createdAt: now,
                    },
                    ...l.interactions,
                  ],
                }
              : l
          )
        : prev.leads,
      auditLogs: [audit, ...prev.auditLogs],
    };
  });
}

export function updatePdiChecklistService(
  actor: UserProfile,
  vehicleId: string,
  patch: Partial<
    Pick<
      PdiChecklist,
      | "mechanicalInspection"
      | "detailingClean"
      | "gpsInstall"
      | "accessoriesCheck"
      | "roadTest"
      | "notes"
      | "approved"
    >
  >
): { movedToAvailable: boolean } {
  if (!canEditPdi(actor.role)) {
    throw new Error("Tu cargo no puede modificar la revisión de taller.");
  }

  let movedToAvailable = false;
  const now = new Date().toISOString();

  dmsRepository.update((prev) => {
    const current = prev.pdiChecklists.find((p) => p.vehicleId === vehicleId);
    if (!current) throw new Error("Lista de revisión de taller no encontrada.");

    const merged: PdiChecklist = {
      ...current,
      ...patch,
    };

    const allDone =
      merged.mechanicalInspection &&
      merged.detailingClean &&
      merged.gpsInstall &&
      merged.accessoriesCheck &&
      merged.roadTest;

    if (patch.approved === true) {
      if (!allDone) {
        throw new Error(
          "Completa primero los 5 puntos de revisión antes de aprobar la preparación."
        );
      }
      merged.approvedByName = actor.name;
      merged.approvedAt = now;
    } else if (patch.approved === false || !allDone) {
      merged.approved = false;
      merged.approvedByName = null;
      merged.approvedAt = null;
    }

    const veh = prev.vehicles.find((v) => v.id === vehicleId);
    const shouldMoveToAvailable = Boolean(
      patch.approved === true &&
        veh &&
        (veh.status === "En preparación" || veh.status === "En Tránsito")
    );
    movedToAvailable = shouldMoveToAvailable;

    const nextVehicles = shouldMoveToAvailable
      ? prev.vehicles.map((v) =>
          v.id === vehicleId
            ? {
                ...v,
                status: "Disponible" as const,
                location:
                  v.location.toLowerCase().includes("taller") ||
                  v.location.toLowerCase().includes("puerto")
                    ? "Patio disponible"
                    : v.location,
              }
            : v
        )
      : prev.vehicles;

    const nextAudit =
      patch.approved === true
        ? [
            makeAudit(
              actor,
              "Taller",
              shouldMoveToAvailable
                ? "Revisión de taller aprobada — vehículo pasó a Disponible"
                : "Revisión de taller aprobada",
              "Vehículo",
              veh?.stockCode ?? vehicleId,
              veh?.status ?? "En preparación",
              shouldMoveToAvailable
                ? "Disponible (5 de 5 listos y aprobados)"
                : "5 de 5 listos y aprobados"
            ),
            ...prev.auditLogs,
          ]
        : prev.auditLogs;

    return {
      ...prev,
      vehicles: nextVehicles,
      pdiChecklists: prev.pdiChecklists.map((p) =>
        p.vehicleId === vehicleId ? merged : p
      ),
      auditLogs: nextAudit,
    };
  });

  return { movedToAvailable };
}

export function updateLegalDossierService(
  actor: UserProfile,
  operationId: string,
  patch: Partial<
    Pick<
      LegalDossier,
      | "factura"
      | "certificadoOrigen"
      | "polizaSeguro"
      | "placas"
      | "tituloNotaria"
      | "notes"
    >
  > & { plate?: string }
): void {
  if (!canEditLegalAndDeliver(actor.role)) {
    throw new Error(
      "Solo Trámites, Gerencia o Dirección pueden actualizar documentos legales."
    );
  }

  const now = new Date().toISOString();
  dmsRepository.update((prev) => {
    const current = prev.legalDossiers.find((l) => l.operationId === operationId);
    if (!current) throw new Error("Carpeta de trámites no encontrada.");

    const { plate: nextPlateRaw, ...dossierPatch } = patch;
    const updated: LegalDossier = {
      ...current,
      ...dossierPatch,
      updatedAt: now,
    };

    const vehicle = prev.vehicles.find((v) => v.id === current.vehicleId);
    const nextPlate =
      nextPlateRaw !== undefined
        ? nextPlateRaw.trim().toUpperCase() || "SIN PLACA"
        : undefined;
    const plateChanged =
      nextPlate !== undefined && vehicle && nextPlate !== vehicle.plate;

    const audit = makeAudit(
      actor,
      "Trámites",
      plateChanged
        ? "Placa definitiva y notas de trámite actualizadas"
        : "Actualización de documentos legales",
      "Operación",
      operationId,
      plateChanged && vehicle ? `Placa ${vehicle.plate}` : "Documentos en trámite",
      plateChanged
        ? `Placa ${nextPlate} · Placas: ${updated.placas ? "Listo" : "Pendiente"}`
        : `Título y notaría: ${updated.tituloNotaria ? "Listo" : "Pendiente"} · Placas: ${updated.placas ? "Listo" : "Pendiente"}`
    );

    return {
      ...prev,
      vehicles:
        nextPlate !== undefined
          ? prev.vehicles.map((v) =>
              v.id === current.vehicleId ? { ...v, plate: nextPlate } : v
            )
          : prev.vehicles,
      legalDossiers: prev.legalDossiers.map((l) =>
        l.operationId === operationId ? updated : l
      ),
      auditLogs: [audit, ...prev.auditLogs],
    };
  });
}

export function completeVehicleDeliveryService(
  actor: UserProfile,
  operationId: string
): void {
  if (!canEditLegalAndDeliver(actor.role)) {
    throw new Error(
      "Solo Trámites, Gerencia o Dirección pueden entregar el vehículo y emitir el acta."
    );
  }

  const now = new Date().toISOString();
  dmsRepository.update((prev) => {
    const op = prev.operations.find((o) => o.id === operationId);
    if (!op) throw new Error("Operación no encontrada.");
    const vehicle = prev.vehicles.find((v) => v.id === op.vehicleId);
    if (!vehicle) throw new Error("Vehículo asociado no encontrado.");

    const pdi = prev.pdiChecklists.find((p) => p.vehicleId === vehicle.id);
    const legal = prev.legalDossiers.find((l) => l.operationId === op.id);

    const gate = evaluateDeliveryGate(op, prev.payments, pdi, legal);
    if (!gate.canDeliver) {
      throw new Error(
        gate.blockers[0]
          ? `Aún no se puede entregar este carro: ${gate.blockers[0]}`
          : "Faltan requisitos por completar antes de entregar."
      );
    }

    assertValidVehicleTransition(vehicle.status, "Entregado");

    const auditDelivery = makeAudit(
      actor,
      "Entrega",
      "Acta de Entrega emitida — unidad marcada Entregado",
      "Operación",
      op.id,
      "Vendido (En Trámite)",
      `Entregado · ${vehicle.stockCode} (${op.customerName})`
    );

    const auditCommission = makeAudit(
      actor,
      "Pago",
      "Comisión aprobada automáticamente por entrega",
      "Comisión",
      `COM-${op.id}`,
      "Proyectada",
      "Aprobada para pago"
    );

    return {
      ...prev,
      vehicles: prev.vehicles.map((v) =>
        v.id === vehicle.id
          ? { ...v, status: "Entregado", location: "Entregado al Cliente" }
          : v
      ),
      operations: prev.operations.map((o) =>
        o.id === op.id ? { ...o, deliveredAt: now } : o
      ),
      commissions: prev.commissions.map((c) =>
        c.operationId === op.id
          ? { ...c, status: "Aprobada para pago", updatedAt: now }
          : c
      ),
      auditLogs: [auditDelivery, auditCommission, ...prev.auditLogs],
    };
  });
}

export function updatePricingPolicyService(
  actor: UserProfile,
  patch: Partial<PricingPolicy>
): void {
  const onlyRate =
    Object.keys(patch).length === 1 && "exchangeRateLocalPerUsd" in patch;
  if (
    !canManagePricingPolicy(actor.role) &&
    !(onlyRate && canRecordPayments(actor.role))
  ) {
    throw new Error(
      "Acceso denegado: Tu rol no puede modificar las políticas comerciales."
    );
  }

  dmsRepository.update((prev) => {
    const nextPolicy = {
      ...prev.policy,
      ...patch,
    };

    const audit = makeAudit(
      actor,
      "Política",
      onlyRate
        ? "Actualización de tasa de cambio del día"
        : "Actualización de política comercial y financiamiento",
      "Política",
      "GLOBAL",
      `Tasa ${prev.policy.exchangeRateLocalPerUsd} · Tope desc ${prev.policy.maxDiscountPct}%`,
      `Tasa ${nextPolicy.exchangeRateLocalPerUsd} · Tope desc ${nextPolicy.maxDiscountPct}%`
    );

    return {
      ...prev,
      policy: nextPolicy,
      auditLogs: [audit, ...prev.auditLogs],
    };
  });
}

export function resetDmsDemoService(): DmsState {
  return dmsRepository.reset();
}
