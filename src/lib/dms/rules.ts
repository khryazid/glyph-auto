import Decimal from "decimal.js";
import { formatUsd, round2, toDecimal } from "./money";
import type {
  DiscountRequest,
  Lead,
  LeadStage,
  LegalDossier,
  LossReason,
  PaymentRecord,
  PdiChecklist,
  PricingPolicy,
  SaleOperation,
  UserRole,
  Vehicle,
  VehicleStatus,
} from "./types";

export const ALLOWED_VEHICLE_TRANSITIONS: Record<VehicleStatus, VehicleStatus[]> = {
  "En Tránsito": ["En preparación", "Disponible"],
  "En preparación": ["Disponible"],
  Disponible: ["Reservado", "En preparación"],
  Reservado: ["Disponible", "Vendido (En Trámite)"],
  "Vendido (En Trámite)": ["Entregado", "Disponible"],
  Entregado: [],
};

export function assertValidVehicleTransition(
  current: VehicleStatus,
  next: VehicleStatus
): void {
  if (current === next) return;
  const allowed = ALLOWED_VEHICLE_TRANSITIONS[current] ?? [];
  if (!allowed.includes(next)) {
    throw new Error(
      `Transición no permitida: una unidad en estado "${current}" no puede pasar directamente a "${next}".`
    );
  }
}

export function assertUniqueVin(
  vehicles: Vehicle[],
  vin: string,
  ignoreVehicleId?: string
): void {
  const normalized = vin.trim().toUpperCase();
  if (normalized.length < 6) {
    throw new Error(
      "El serial de carrocería (VIN) debe tener al menos 6 caracteres."
    );
  }
  const conflict = vehicles.find(
    (v) => v.id !== ignoreVehicleId && v.vin.trim().toUpperCase() === normalized
  );
  if (conflict) {
    throw new Error(
      `Este serial de carrocería (VIN) ya está registrado en ${conflict.stockCode} (${conflict.brand} ${conflict.model}). Verifica el número antes de guardarlo.`
    );
  }
}

export function getPatioAgeDays(vehicle: Vehicle, referenceNowIso: string): number {
  if (vehicle.status === "Entregado" || vehicle.status === "En Tránsito") return 0;
  const start = Date.parse(vehicle.enteredPatioAt);
  const end = Date.parse(referenceNowIso);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return 0;
  return Math.floor((end - start) / (1000 * 60 * 60 * 24));
}

export function getAgingAlertLevel(
  vehicle: Vehicle,
  patioAgeDays: number
): "none" | "yellow" | "red" {
  if (
    vehicle.status === "Entregado" ||
    vehicle.status === "Vendido (En Trámite)" ||
    vehicle.status === "En Tránsito"
  ) {
    return "none";
  }
  if (patioAgeDays > 60) return "red";
  if (patioAgeDays > 45) return "yellow";
  return "none";
}

export function getLeadInactivityHours(lead: Lead, referenceNowIso: string): number {
  if (lead.stage === "Cerrado Ganado" || lead.stage === "Perdido") return 0;
  const last = Date.parse(lead.lastInteractionAt);
  const now = Date.parse(referenceNowIso);
  if (!Number.isFinite(last) || !Number.isFinite(now) || now <= last) return 0;
  return Math.floor((now - last) / (1000 * 60 * 60));
}

export function assertCanReserveVehicle(vehicle: Vehicle): void {
  if (vehicle.status === "Reservado") {
    throw new Error(
      `No se puede apartar este carro: ya fue reservado por ${vehicle.reservedByName ?? "otro vendedor"} hasta el ${vehicle.reservedUntil?.slice(0, 16).replace("T", " ") ?? "vencer el plazo"}.`
    );
  }
  if (vehicle.status !== "Disponible") {
    throw new Error(
      `Este vehículo aún no se puede apartar porque está "${vehicle.status}". Solo se apartan carros disponibles.`
    );
  }
}

export function assertCanCloseSale(
  vehicle: Vehicle,
  actorRole: UserRole,
  actorAdvisorId?: string
): void {
  if (vehicle.status === "Disponible") return;
  if (vehicle.status === "Reservado") {
    const isManagerOrOwner = actorRole === "owner" || actorRole === "manager";
    if (!isManagerOrOwner && vehicle.reservedByAdvisorId !== actorAdvisorId) {
      throw new Error(
        `No se puede vender este carro: está apartado por ${vehicle.reservedByName ?? "otro vendedor"}.`
      );
    }
    return;
  }
  throw new Error(
    `Este vehículo está "${vehicle.status}" y no admite una venta nueva.`
  );
}

export function assertDiscountAuthorized(params: {
  discountPct: string | number;
  policy: PricingPolicy;
  role: UserRole;
  approvedRequest?: DiscountRequest | null;
}): void {
  const pct = toDecimal(params.discountPct);
  const maxAllowed = toDecimal(params.policy.maxDiscountPct);
  if (pct.lte(maxAllowed)) return;
  if (params.role === "owner" || params.role === "manager") return;
  if (
    params.approvedRequest &&
    params.approvedRequest.status === "Aprobada" &&
    toDecimal(params.approvedRequest.requestedPct).gte(pct)
  ) {
    return;
  }
  throw new Error(
    `El descuento del ${pct.toFixed(1)}% supera el máximo permitido (${maxAllowed.toFixed(1)}%). Envía la solicitud para aprobación de Gerencia.`
  );
}

export function assertLossReason(
  stage: LeadStage,
  reason: LossReason | null | undefined
): void {
  if (stage === "Perdido" && !reason) {
    throw new Error(
      "Para cerrar este cliente como Perdido, selecciona primero el motivo."
    );
  }
}

export interface DeliveryGateEvaluation {
  canDeliver: boolean;
  financeOk: boolean;
  pdiOk: boolean;
  legalOk: boolean;
  verifiedAmountUsd: string;
  requiredAmountUsd: string;
  verifiedClientUsd: string;
  verifiedBankUsd: string;
  pendingBankDisbursementUsd: string;
  pdiCompletedCount: number;
  legalCompletedCount: number;
  blockers: string[];
}

export function evaluateDeliveryGate(
  operation: SaleOperation,
  payments: PaymentRecord[],
  pdi: PdiChecklist | undefined,
  legal: LegalDossier | undefined
): DeliveryGateEvaluation {
  const opVerifiedPays = payments.filter(
    (p) => p.operationId === operation.id && p.status === "Verificado"
  );

  let verifiedClient = new Decimal(0);
  let verifiedBank = new Decimal(0);
  for (const p of opVerifiedPays) {
    if (p.kind === "desembolso_bancario") {
      verifiedBank = verifiedBank.plus(toDecimal(p.amountUsd));
    } else {
      verifiedClient = verifiedClient.plus(toDecimal(p.amountUsd));
    }
  }

  const verifiedTotal = verifiedClient.plus(verifiedBank);
  const required = toDecimal(operation.requiredInitialOrCashUsd);
  const pendingBankPay = payments.find(
    (p) =>
      p.operationId === operation.id &&
      p.kind === "desembolso_bancario" &&
      p.status === "Pendiente de Verificación"
  );

  const bankPending =
    operation.paymentMode === "Banco / Financiera" &&
    operation.bankDisbursementStatus === "Pendiente";
  const financeOk = verifiedTotal.gte(required) && !bankPending;

  const pdiItems = pdi
    ? [
        pdi.mechanicalInspection,
        pdi.detailingClean,
        pdi.gpsInstall,
        pdi.accessoriesCheck,
        pdi.roadTest,
      ]
    : [false, false, false, false, false];
  const pdiCompletedCount = pdiItems.filter(Boolean).length;
  const pdiOk = Boolean(pdi && pdiCompletedCount === 5 && pdi.approved);

  const legalMissingLabels: string[] = [];
  if (!legal?.factura) legalMissingLabels.push("Factura");
  if (!legal?.certificadoOrigen) legalMissingLabels.push("Certificado de Origen");
  if (!legal?.polizaSeguro) legalMissingLabels.push("Póliza / Seguro");
  if (!legal?.placas) legalMissingLabels.push("Placas");
  if (!legal?.tituloNotaria) legalMissingLabels.push("Título / Notaría");

  const legalCompletedCount = 5 - legalMissingLabels.length;
  const legalOk = legalMissingLabels.length === 0;

  const blockers: string[] = [];
  if (!financeOk) {
    if (operation.paymentMode === "Banco / Financiera") {
      const clientRequired = Decimal.max(
        0,
        required.minus(toDecimal(operation.bankDisbursementUsd))
      );
      if (verifiedClient.lt(clientRequired)) {
        blockers.push(
          `Falta confirmar la inicial del cliente en Administración (${formatUsd(verifiedClient.toString())} confirmado de ${formatUsd(clientRequired.toString())}).`
        );
      } else {
        blockers.push(
          `Falta confirmar el desembolso bancario de ${operation.bankEntityName || "la entidad financiera"} (${formatUsd(pendingBankPay?.amountUsd ?? operation.bankDisbursementUsd)}) en Administración.`
        );
      }
    } else {
      blockers.push(
        `Falta confirmar el pago completo ${operation.paymentMode === "Contado" ? "de contado" : "de la inicial"} en Administración (${formatUsd(verifiedTotal.toString())} confirmado de ${formatUsd(required.toString())}).`
      );
    }
  }
  if (!pdiOk) {
    blockers.push(
      pdiCompletedCount < 5
        ? `Falta completar la revisión de taller (${pdiCompletedCount} de 5 puntos listos) y aprobarla.`
        : "Los 5 puntos de taller están listos, pero falta que Taller apruebe la revisión."
    );
  }
  if (!legalOk) {
    blockers.push(
      `Faltan documentos legales por completar: ${legalMissingLabels.join(", ")}.`
    );
  }

  return {
    canDeliver:
      financeOk &&
      pdiOk &&
      legalOk &&
      !operation.deliveredAt &&
      !operation.cancelledAt,
    financeOk,
    pdiOk,
    legalOk,
    verifiedAmountUsd: round2(verifiedTotal),
    requiredAmountUsd: round2(required),
    verifiedClientUsd: round2(verifiedClient),
    verifiedBankUsd: round2(verifiedBank),
    pendingBankDisbursementUsd: bankPending ? operation.bankDisbursementUsd : "0.00",
    pdiCompletedCount,
    legalCompletedCount,
    blockers,
  };
}
