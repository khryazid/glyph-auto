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
  canCreateVehicle,
  canEditLegalAndDeliver,
  canEditPdi,
  canEditVehiclePrice,
  canManagePricingPolicy,
  canReassignLeads,
  canRecordPayments,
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
  DmsState,
  ExpenseKind,
  Installment,
  LeadStage,
  LegalDossier,
  LossReason,
  PdiChecklist,
  PricingPolicy,
  UserProfile,
  Vehicle,
  VehicleCondition,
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
    acquisitionCostUsd: string;
    listPriceUsd: string;
    notes: string;
  }
): Vehicle {
  if (!canCreateVehicle(actor.role)) {
    throw new Error("Tu cargo no tiene permiso para agregar vehículos.");
  }

  let created: Vehicle | null = null;
  dmsRepository.update((prev) => {
    assertUniqueVin(prev.vehicles, input.vin);

    const nextNum = prev.vehicles.length + 101;
    const stockCode = `UND-${nextNum}`;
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
      enteredPatioAt: now,
      acquisitionCostUsd: round2(input.acquisitionCostUsd),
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
      "Registro de vehículo nuevo en inventario",
      "Vehículo",
      stockCode,
      "Nuevo ingreso",
      `${unit.brand} ${unit.model} · Serial ${unit.vin} (${unit.status})`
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
  if (!canEditVehiclePrice(actor.role)) {
    throw new Error("Solo Gerencia o Dirección pueden modificar precios base.");
  }
  const clean = toDecimal(nextPriceUsd);
  if (clean.lte(0)) {
    throw new Error("El precio de venta debe ser mayor a 0.");
  }
  const cleanStr = round2(clean);

  dmsRepository.update((prev) => {
    const vehicle = prev.vehicles.find((v) => v.id === vehicleId);
    if (!vehicle) throw new Error("Vehículo no encontrado.");

    const audit = makeAudit(
      actor,
      "Precio",
      "Actualización de precio base",
      "Vehículo",
      vehicle.stockCode,
      formatUsd(vehicle.listPriceUsd),
      formatUsd(cleanStr)
    );

    return {
      ...prev,
      vehicles: prev.vehicles.map((v) =>
        v.id === vehicleId ? { ...v, listPriceUsd: cleanStr } : v
      ),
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

    const exp = {
      id: `EXP-${Date.now().toString().slice(-6)}`,
      vehicleId: vehicle.id,
      kind: input.kind,
      category: input.category.trim() || input.kind,
      description: input.description.trim(),
      amountUsd: cleanAmt,
      addedByName: actor.name,
      addedByRole: actor.role,
      createdAt: new Date().toISOString(),
    };

    const audit = makeAudit(
      actor,
      input.kind === "Preparación y taller" ? "Taller" : "Precio",
      `Gasto cargado al vehículo (${input.kind})`,
      "Vehículo",
      vehicle.stockCode,
      vehicle.brand + " " + vehicle.model,
      `${exp.description}: +${formatUsd(cleanAmt)}`
    );

    return {
      ...prev,
      expenses: [exp, ...prev.expenses],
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

  dmsRepository.update((prev) => ({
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
  }));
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

  dmsRepository.update((prev) => {
    const current = prev.leads.find((l) => l.id === leadId);
    if (!current) throw new Error("Cliente no encontrado.");
    const prevAdv = ADVISORS.find((a) => a.id === current.advisorId)?.name ?? current.advisorId;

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
        l.id === leadId ? { ...l, advisorId: nextAdvisorId } : l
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
    throw new Error("Indica el porcentaje solicitado y una justificación clara.");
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

    const expiresMs =
      Date.parse(prev.referenceNowIso) +
      prev.policy.reservationHours * 60 * 60 * 1000;
    const reservedUntil = new Date(
      Number.isFinite(expiresMs) ? expiresMs : Date.now() + 48 * 3600 * 1000
    ).toISOString();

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
            l.id === params.leadId ? { ...l, stage: "Reservado" } : l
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
    paymentMode: "Contado" | "Financiado";
    discountPct: string;
    downPaymentUsd: string;
    months: number;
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

    const basePrice = toDecimal(vehicle.listPriceUsd);
    const discPct = Decimal.max(0, toDecimal(params.discountPct));
    const discUsd = basePrice.times(discPct).div(100);
    const adminFee = toDecimal(prev.policy.adminFeeUsd);
    const finalPrice = basePrice.minus(discUsd).plus(adminFee);

    let requiredInitial = finalPrice;
    let financed = new Decimal(0);
    let effectiveMonths = 0;
    let monthlyQuota = "0.00";

    if (params.paymentMode === "Financiado") {
      const minInitial = finalPrice.times(toDecimal(prev.policy.minDownPaymentPct)).div(100);
      const givenDown = toDecimal(params.downPaymentUsd);
      if (givenDown.lt(minInitial)) {
        throw new Error(
          `Inicial insuficiente: el mínimo autorizado es ${prev.policy.minDownPaymentPct}% (${formatUsd(round2(minInitial))}).`
        );
      }
      requiredInitial = Decimal.min(finalPrice, givenDown);
      financed = Decimal.max(0, finalPrice.minus(requiredInitial));
      effectiveMonths = Math.max(1, params.months);
      monthlyQuota = calcMonthlyInstallment(
        financed.toString(),
        effectiveMonths,
        prev.policy.monthlyInterestRatePct
      );
    }

    const financials = calcVehicleFinancials(vehicle, prev.expenses);
    const commissionUsd = calcCommissionAmount(round2(finalPrice), prev.policy);
    const netProfit = finalPrice
      .minus(toDecimal(financials.totalRealCostUsd))
      .minus(toDecimal(commissionUsd));

    const opId = `OP-${Date.now().toString().slice(-4)}`;
    createdOpId = opId;

    const operation = {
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
      adminFeeUsd: round2(adminFee),
      finalPriceUsd: round2(finalPrice),
      requiredInitialOrCashUsd: round2(requiredInitial),
      financedAmountUsd: round2(financed),
      months: effectiveMonths,
      monthlyRatePct:
        params.paymentMode === "Financiado"
          ? prev.policy.monthlyInterestRatePct
          : "0.00",
      monthlyInstallmentUsd: monthlyQuota,
      totalCostSnapshotUsd: financials.totalRealCostUsd,
      netProfitSnapshotUsd: round2(netProfit),
      createdAt: now,
      deliveredAt: null,
    };

    const rateApplied =
      params.paymentCurrency === "LOCAL"
        ? prev.policy.exchangeRateLocalPerUsd
        : "1.00";
    const originalAmt =
      params.paymentCurrency === "LOCAL"
        ? round2(requiredInitial.times(toDecimal(rateApplied)))
        : round2(requiredInitial);

    const payment = {
      id: `PAY-${Date.now().toString().slice(-5)}`,
      operationId: opId,
      installmentId: null,
      concept:
        params.paymentMode === "Contado"
          ? "Pago Total Contado"
          : "Inicial + Gastos Admin",
      amountUsd: round2(requiredInitial),
      currency: params.paymentCurrency,
      amountOriginal: originalAmt,
      exchangeRateApplied: rateApplied,
      method: params.paymentMethod.trim() || "Transferencia",
      reference: params.paymentReference.trim() || `REF-${opId}`,
      status: "Pendiente de Verificación" as const,
      recordedByName: actor.name,
      verifiedByName: null,
      createdAt: now,
      verifiedAt: null,
    };

    const newInstallments: Installment[] = [];
    if (params.paymentMode === "Financiado" && financed.gt(0)) {
      const baseDate = new Date(prev.referenceNowIso);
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
      updatedAt: now,
    };

    const hasPdi = prev.pdiChecklists.some((p) => p.vehicleId === vehicle.id);
    const nextPdi = hasPdi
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

    const audit = makeAudit(
      actor,
      "Vehículo",
      "Venta registrada — enviada a Administración, Taller y Trámites",
      "Operación",
      opId,
      vehicle.status,
      `Vendido (En Trámite) · ${vehicle.stockCode} · ${operation.customerName}`
    );

    return {
      ...prev,
      vehicles: prev.vehicles.map((v) =>
        v.id === vehicle.id
          ? {
              ...v,
              status: "Vendido (En Trámite)",
              soldOperationId: opId,
              reservedByAdvisorId: null,
              reservedByName: null,
              reservedUntil: null,
            }
          : v
      ),
      leads: params.leadId
        ? prev.leads.map((l) =>
            l.id === params.leadId ? { ...l, stage: "Cerrado Ganado" } : l
          )
        : prev.leads,
      operations: [operation, ...prev.operations],
      payments: [payment, ...prev.payments],
      installments: [...newInstallments, ...prev.installments],
      commissions: [commission, ...prev.commissions],
      pdiChecklists: nextPdi,
      legalDossiers: [newLegal, ...prev.legalDossiers],
      auditLogs: [audit, ...prev.auditLogs],
    };
  });

  return createdOpId;
}

export function verifyPaymentService(
  actor: UserProfile,
  paymentId: string,
  approved: boolean
): void {
  if (!canVerifyPayments(actor.role)) {
    throw new Error(
      "Solo Administración o Dirección pueden confirmar pagos."
    );
  }
  const now = new Date().toISOString();

  dmsRepository.update((prev) => {
    const pay = prev.payments.find((p) => p.id === paymentId);
    if (!pay) throw new Error("Registro de pago no encontrado.");

    const nextStatus = approved ? ("Verificado" as const) : ("Rechazado" as const);
    const audit = makeAudit(
      actor,
      "Pago",
      `Pago ${nextStatus.toLowerCase()} (${pay.concept})`,
      "Pago",
      pay.id,
      pay.status,
      `${nextStatus} · ${formatUsd(pay.amountUsd)} (tasa ${pay.exchangeRateApplied})`
    );

    return {
      ...prev,
      payments: prev.payments.map((p) =>
        p.id === paymentId
          ? {
              ...p,
              status: nextStatus,
              verifiedByName: actor.name,
              verifiedAt: now,
            }
          : p
      ),
      installments:
        approved && pay.installmentId
          ? prev.installments.map((ins) =>
              ins.id === pay.installmentId
                ? { ...ins, paidUsd: ins.amountUsd, status: "Pagada" }
                : ins
            )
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
    throw new Error(
      "Solo Administración o Dirección pueden registrar pagos."
    );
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
    const isVerified = input.autoVerify !== false;
    const pay = {
      id: payId,
      operationId: input.operationId,
      installmentId: input.installmentId,
      concept: input.concept.trim() || "Abono a Operación",
      amountUsd: conv.amountUsd,
      currency: input.currency,
      amountOriginal: round2(input.amountOriginal),
      exchangeRateApplied: conv.rateApplied,
      method: input.method.trim() || "Transferencia",
      reference: input.reference.trim() || payId,
      status: isVerified
        ? ("Verificado" as const)
        : ("Pendiente de Verificación" as const),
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
          ? prev.installments.map((ins) =>
              ins.id === input.installmentId
                ? { ...ins, paidUsd: ins.amountUsd, status: "Pagada" }
                : ins
            )
          : prev.installments,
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
): void {
  if (!canEditPdi(actor.role)) {
    throw new Error("Tu cargo no puede modificar la revisión de taller.");
  }

  const now = new Date().toISOString();
  dmsRepository.update((prev) => {
    const current = prev.pdiChecklists.find((p) => p.vehicleId === vehicleId);
    if (!current) throw new Error("Lista de revisión de taller no encontrada.");

    const merged: PdiChecklist = {
      ...current,
      ...patch,
    };

    if (patch.approved === true) {
      const allDone =
        merged.mechanicalInspection &&
        merged.detailingClean &&
        merged.gpsInstall &&
        merged.accessoriesCheck &&
        merged.roadTest;
      if (!allDone) {
        throw new Error(
          "Completa primero los 5 puntos de revisión antes de aprobar la preparación."
        );
      }
      merged.approvedByName = actor.name;
      merged.approvedAt = now;
    } else if (
      patch.approved === false ||
      !(
        merged.mechanicalInspection &&
        merged.detailingClean &&
        merged.gpsInstall &&
        merged.accessoriesCheck &&
        merged.roadTest
      )
    ) {
      merged.approved = false;
      merged.approvedByName = null;
      merged.approvedAt = null;
    }

    const veh = prev.vehicles.find((v) => v.id === vehicleId);
    const nextAudit =
      patch.approved === true
        ? [
            makeAudit(
              actor,
              "Taller",
              "Revisión de taller aprobada",
              "Vehículo",
              veh?.stockCode ?? vehicleId,
              "En preparación",
              "5 de 5 listos y aprobados"
            ),
            ...prev.auditLogs,
          ]
        : prev.auditLogs;

    return {
      ...prev,
      pdiChecklists: prev.pdiChecklists.map((p) =>
        p.vehicleId === vehicleId ? merged : p
      ),
      auditLogs: nextAudit,
    };
  });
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
  >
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

    const updated: LegalDossier = {
      ...current,
      ...patch,
      updatedAt: now,
    };

    const audit = makeAudit(
      actor,
      "Trámites",
      "Actualización de documentos legales",
      "Operación",
      operationId,
      "Documentos en trámite",
      `Título y notaría: ${updated.tituloNotaria ? "Listo" : "Pendiente"} · Placas: ${updated.placas ? "Listo" : "Pendiente"}`
    );

    return {
      ...prev,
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
  if (!canManagePricingPolicy(actor.role) && !(onlyRate && canRecordPayments(actor.role))) {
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
