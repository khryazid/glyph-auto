export type UserRole =
  | "owner"
  | "manager"
  | "sales"
  | "finance"
  | "pdi"
  | "legal";

export type DmsModule =
  | "dashboard"
  | "inventory"
  | "crm"
  | "quoter"
  | "finance"
  | "delivery"
  | "audit";

export interface UserProfile {
  id: string;
  role: UserRole;
  name: string;
  title: string;
  shortLabel: string;
  description: string;
  advisorId?: string;
}

export interface Advisor {
  id: string;
  name: string;
  phone: string;
}

export const ADVISORS: Advisor[] = [
  { id: "adv-1", name: "Sofía Morales", phone: "+58 414-7102201" },
  { id: "adv-2", name: "Andrés Rincón", phone: "+58 424-7203302" },
  { id: "adv-3", name: "Camila Vega", phone: "+58 412-7304403" },
];

export const ROLE_PROFILES: Record<UserRole, UserProfile> = {
  owner: {
    id: "usr-owner",
    role: "owner",
    name: "Ricardo Mendoza",
    title: "Dueño / Dirección",
    shortLabel: "Dueño",
    description:
      "Resumen general, ganancias reales, aprobaciones y registro de movimientos.",
  },
  manager: {
    id: "usr-manager",
    role: "manager",
    name: "Valeria Duarte",
    title: "Gerente Comercial",
    shortLabel: "Gerente",
    description:
      "Precios, financiamiento, aprobación de descuentos y seguimiento del equipo.",
  },
  sales: {
    id: "usr-sales-1",
    role: "sales",
    name: "Sofía Morales",
    title: "Vendedor",
    shortLabel: "Vendedor",
    description:
      "Tus clientes interesados, vehículos disponibles y cotizador en vivo.",
    advisorId: "adv-1",
  },
  finance: {
    id: "usr-finance",
    role: "finance",
    name: "Carolina Peñaloza",
    title: "Administración y Cobranzas",
    shortLabel: "Administración",
    description:
      "Pagos en dólares y moneda local, cuotas por cobrar, gastos y comisiones.",
  },
  pdi: {
    id: "usr-pdi",
    role: "pdi",
    name: "Marcos Villamizar",
    title: "Patio y Taller",
    shortLabel: "Patio y Taller",
    description:
      "Ingreso por serial de carrocería, revisión de taller y gastos de preparación.",
  },
  legal: {
    id: "usr-legal",
    role: "legal",
    name: "Elena Zambrano",
    title: "Trámites y Entregas",
    shortLabel: "Trámites",
    description:
      "Documentos de venta, placas, notaría y acta de entrega al cliente.",
  },
};

export type BodyType = "SUV" | "Sedán" | "Pickup" | "Compacto";

export type VehicleCondition = "Nuevo" | "Usado (Retoma)";

export type VehicleStatus =
  | "En Tránsito"
  | "En preparación"
  | "Disponible"
  | "Reservado"
  | "Vendido (En Trámite)"
  | "Entregado";

export const VEHICLE_STATUS_ORDER: VehicleStatus[] = [
  "En Tránsito",
  "En preparación",
  "Disponible",
  "Reservado",
  "Vendido (En Trámite)",
  "Entregado",
];

export type ExpenseKind = "Preparación y taller" | "Legal" | "Operativo";

export type VehicleOwnership = "Propio" | "En consignación";

export interface VehicleExpense {
  id: string;
  vehicleId: string;
  kind: ExpenseKind;
  category: string;
  description: string;
  amountUsd: string;
  expenseDate?: string;
  addedByName: string;
  addedByRole: UserRole;
  createdAt: string;
}

export interface Vehicle {
  id: string;
  stockCode: string;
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
  status: VehicleStatus;
  ownershipType: VehicleOwnership;
  consignorName: string | null;
  consignorPayoutUsd: string | null;
  enteredPatioAt: string;
  acquisitionCostUsd: string;
  listPriceUsd: string;
  reservedByAdvisorId: string | null;
  reservedByName: string | null;
  reservedForLeadId: string | null;
  reservedUntil: string | null;
  soldOperationId: string | null;
  notes: string;
}

export interface RoleProjectedVehicle {
  vehicle: Omit<
    Vehicle,
    "acquisitionCostUsd" | "consignorPayoutUsd" | "consignorName"
  > & {
    acquisitionCostUsd: string | null;
    consignorPayoutUsd: string | null;
    consignorName: string | null;
  };
  expenses: VehicleExpense[];
  financials: {
    acquisitionCostUsd: string;
    baseCostLabel: "Costo de compra" | "Liquidación al propietario";
    isConsignment: boolean;
    pdiExpensesUsd: string;
    legalAndOpsExpensesUsd: string;
    totalRealCostUsd: string;
    projectedProfitUsd: string;
    marginPct: string;
    roiPct: string;
  } | null;
  patioAgeDays: number;
  agingAlert: "none" | "yellow" | "red";
}

export type LeadStage =
  | "Nuevo interesado"
  | "Contactado"
  | "Visita / Prueba de manejo"
  | "Cotizado"
  | "Reservado"
  | "Cerrado Ganado"
  | "Perdido";

export const LEAD_STAGES: LeadStage[] = [
  "Nuevo interesado",
  "Contactado",
  "Visita / Prueba de manejo",
  "Cotizado",
  "Reservado",
  "Cerrado Ganado",
  "Perdido",
];

export type LossReason =
  | "Precio"
  | "Financiamiento rechazado"
  | "Compró en competencia"
  | "Sin respuesta";

export const LOSS_REASONS: LossReason[] = [
  "Precio",
  "Financiamiento rechazado",
  "Compró en competencia",
  "Sin respuesta",
];

export interface LeadInteraction {
  id: string;
  channel: "WhatsApp" | "Llamada" | "Visita" | "Sistema";
  summary: string;
  actorName: string;
  createdAt: string;
}

export interface Lead {
  id: string;
  customerName: string;
  phone: string;
  email: string;
  source: "Sala de ventas" | "Redes sociales" | "Referido" | "Web";
  interestedVehicleId: string | null;
  stage: LeadStage;
  lossReason: LossReason | null;
  advisorId: string;
  lastInteractionAt: string;
  createdAt: string;
  interactions: LeadInteraction[];
}

export interface DiscountRequest {
  id: string;
  vehicleId: string;
  leadId: string | null;
  advisorId: string;
  advisorName: string;
  requestedPct: string;
  basePriceUsd: string;
  requestedPriceUsd: string;
  reason: string;
  status: "Pendiente" | "Aprobada" | "Rechazada";
  reviewedByName: string | null;
  reviewedAt: string | null;
  createdAt: string;
}

export interface PricingPolicy {
  exchangeRateLocalPerUsd: string;
  localCurrencyLabel: string;
  minDownPaymentPct: string;
  defaultMonths: number;
  allowedMonths: number[];
  monthlyInterestRatePct: string;
  adminFeeUsd: string;
  maxDiscountPct: string;
  commissionRuleType: "percent" | "fixed";
  commissionRatePct: string;
  commissionFixedUsd: string;
  reservationHours: number;
}

export type PaymentMode = "Contado" | "Crédito directo" | "Banco / Financiera";

export interface SaleExtraItem {
  id: string;
  label: string;
  amountUsd: string;
}

export interface TradeInInfo {
  brand: string;
  model: string;
  year: number;
  vin: string;
  plate: string;
  mileageKm: number;
  agreedValueUsd: string;
  createdVehicleId?: string;
  createdStockCode?: string;
}

export type CancellationReason =
  | "Crédito bancario rechazado"
  | "Cliente desistió"
  | "Cambio por otro modelo"
  | "Incumplimiento de pago";

export const CANCELLATION_REASONS: CancellationReason[] = [
  "Crédito bancario rechazado",
  "Cliente desistió",
  "Cambio por otro modelo",
  "Incumplimiento de pago",
];

export type CancellationFundsAction =
  | "Sin pagos"
  | "Devolver dinero al cliente"
  | "Dejar como saldo a favor";

export interface SaleOperation {
  id: string;
  vehicleId: string;
  leadId: string | null;
  advisorId: string;
  advisorName: string;
  customerName: string;
  customerDoc: string;
  customerPhone: string;
  paymentMode: PaymentMode;
  basePriceUsd: string;
  discountPct: string;
  discountUsd: string;
  extras: SaleExtraItem[];
  extrasTotalUsd: string;
  adminFeeUsd: string;
  finalPriceUsd: string;
  tradeIn: TradeInInfo | null;
  tradeInValueUsd: string;
  downPaymentTotalUsd: string;
  requiredInitialOrCashUsd: string;
  financedAmountUsd: string;
  months: number;
  monthlyRatePct: string;
  monthlyInstallmentUsd: string;
  bankEntityName: string | null;
  bankDisbursementUsd: string;
  bankDisbursementStatus: "No aplica" | "Pendiente" | "Confirmado";
  totalCostSnapshotUsd: string;
  netProfitSnapshotUsd: string;
  createdAt: string;
  deliveredAt: string | null;
  cancelledAt: string | null;
  cancellationReason: CancellationReason | null;
  cancellationFundsAction: CancellationFundsAction | null;
}

export interface PaymentRecord {
  id: string;
  operationId: string;
  installmentId: string | null;
  kind?: "cliente" | "desembolso_bancario";
  bankEntityName?: string | null;
  concept: string;
  amountUsd: string;
  currency: "USD" | "LOCAL";
  amountOriginal: string;
  exchangeRateApplied: string;
  method: string;
  reference: string;
  status: "Pendiente de Verificación" | "Verificado" | "Rechazado" | "Devuelto";
  rejectionReason?: string | null;
  recordedByName: string;
  verifiedByName: string | null;
  createdAt: string;
  verifiedAt: string | null;
}

export type InstallmentStatus = "Pagada" | "Al día" | "Por vencer" | "Vencida";

export interface Installment {
  id: string;
  operationId: string;
  number: number;
  dueDate: string;
  amountUsd: string;
  paidUsd: string;
  status: InstallmentStatus;
}

export interface CommissionRecord {
  id: string;
  operationId: string;
  vehicleId: string;
  advisorId: string;
  advisorName: string;
  salePriceUsd: string;
  amountUsd: string;
  status: "Proyectada" | "Aprobada para pago" | "Pagada" | "Cancelada";
  paidAt?: string | null;
  paymentReference?: string | null;
  paidByName?: string | null;
  updatedAt: string;
}

export interface PdiChecklist {
  vehicleId: string;
  operationId: string | null;
  mechanicalInspection: boolean;
  detailingClean: boolean;
  gpsInstall: boolean;
  accessoriesCheck: boolean;
  roadTest: boolean;
  notes: string;
  approved: boolean;
  approvedByName: string | null;
  approvedAt: string | null;
}

export interface LegalDossier {
  operationId: string;
  vehicleId: string;
  factura: boolean;
  certificadoOrigen: boolean;
  polizaSeguro: boolean;
  placas: boolean;
  tituloNotaria: boolean;
  notes: string;
  updatedAt: string;
}

export type AuditCategory =
  | "Precio"
  | "Descuento"
  | "Vehículo"
  | "Reserva"
  | "Clientes"
  | "Pago"
  | "Entrega"
  | "Política"
  | "Taller"
  | "Trámites";

export interface AuditEvent {
  id: string;
  category: AuditCategory;
  action: string;
  actorName: string;
  actorRole: UserRole;
  entityType: string;
  entityId: string;
  previousValue: string;
  newValue: string;
  createdAt: string;
}

export interface DmsState {
  version: 1;
  dealershipName: string;
  dealershipRif: string;
  city: string;
  referenceNowIso: string;
  policy: PricingPolicy;
  vehicles: Vehicle[];
  expenses: VehicleExpense[];
  leads: Lead[];
  discountRequests: DiscountRequest[];
  operations: SaleOperation[];
  payments: PaymentRecord[];
  installments: Installment[];
  commissions: CommissionRecord[];
  pdiChecklists: PdiChecklist[];
  legalDossiers: LegalDossier[];
  auditLogs: AuditEvent[];
  updatedAt: string;
}
