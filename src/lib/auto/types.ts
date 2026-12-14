export type DealerMode = "autos" | "motos";

export type ActiveTab = "patio" | "ventas" | "taller" | "caja" | "config";

export type VehicleCondition = "Nuevo" | "Usado";

export type VehicleStatus = "En Patio" | "En Taller" | "Reservado" | "Vendido";

export type CostCategory =
  | "Repuestos"
  | "Latonería y Pintura"
  | "Mecánica y Alistamiento"
  | "Gestoría y Traspaso"
  | "Comisión"
  | "Otros";

export const COST_CATEGORIES: CostCategory[] = [
  "Repuestos",
  "Latonería y Pintura",
  "Mecánica y Alistamiento",
  "Gestoría y Traspaso",
  "Comisión",
  "Otros",
];

export const VEHICLE_STATUSES: VehicleStatus[] = [
  "En Patio",
  "En Taller",
  "Reservado",
  "Vendido",
];

export type PaymentMode = "Contado" | "Financiamiento" | "Parte de Pago";

export type CurrencyCode = "USD" | "VES" | "COP";

export type SaleStatus = "Pagada" | "En Cuotas" | "Anulada";

export type WorkshopStatus =
  | "Agendada"
  | "En Recepción"
  | "En Taller"
  | "Listo para Entrega"
  | "Entregada y Cobrada";

export const WORKSHOP_STATUSES: WorkshopStatus[] = [
  "Agendada",
  "En Recepción",
  "En Taller",
  "Listo para Entrega",
  "Entregada y Cobrada",
];

export type PartsStatus =
  | "Por Cotizar"
  | "Cotizado"
  | "Pedido Confirmado"
  | "Entregado";

export const PARTS_STATUSES: PartsStatus[] = [
  "Por Cotizar",
  "Cotizado",
  "Pedido Confirmado",
  "Entregado",
];

export type CashMovementType = "Ingreso" | "Egreso";

export interface DealershipConfig {
  name: string;
  rif: string;
  city: string;
  whatsappPhone: string;
  defaultMode: DealerMode;
  bcvRate: string;
  copRate: string;
}

export interface VehicleUnit {
  id: string;
  stockCode: string;
  mode: DealerMode;
  condition: VehicleCondition;
  brand: string;
  model: string;
  year: number;
  color: string;
  vin: string;
  plate: string;
  mileageKm: number;
  purchasePriceUsd: string;
  listPriceUsd: string;
  status: VehicleStatus;
  notes: string;
  createdAt: string;
}

export interface VehicleCostItem {
  id: string;
  vehicleId: string;
  category: CostCategory;
  description: string;
  amountUsd: string;
  incurredOn: string;
}

export interface DocumentChecklist {
  titulo: boolean;
  intt: boolean;
  notaria: boolean;
  entrega: boolean;
}

export interface InstallmentPayment {
  id: string;
  saleId: string;
  amountUsd: string;
  currency: CurrencyCode;
  amountOriginal: string;
  exchangeRate: string;
  paymentMethod: string;
  reference: string;
  paidAt: string;
}

export interface SaleRecord {
  id: string;
  vehicleId: string;
  vehicleLabel: string;
  mode: DealerMode;
  customerName: string;
  customerDoc: string;
  customerWhatsapp: string;
  paymentMode: PaymentMode;
  salePriceUsd: string;
  unitCostSnapshotUsd: string;
  tradeInDescription: string;
  tradeInValueUsd: string;
  downPaymentUsd: string;
  months: number;
  monthlyRatePct: string;
  monthlyInstallmentUsd: string;
  commissionPct: string;
  commissionUsd: string;
  netProfitUsd: string;
  paidTotalUsd: string;
  balanceUsd: string;
  checklist: DocumentChecklist;
  status: SaleStatus;
  soldAt: string;
  payments: InstallmentPayment[];
}

export interface WorkshopOrder {
  id: string;
  vehicleId: string | null;
  mode: DealerMode;
  isInternalPatio: boolean;
  ownerName: string;
  ownerPhone: string;
  vehicleLabel: string;
  plate: string;
  mileageKm: number;
  serviceType: string;
  technicianName: string;
  laborUsd: string;
  partsUsd: string;
  totalUsd: string;
  scheduledDate: string;
  scheduledTime: string;
  status: WorkshopStatus;
  postedToLedger: boolean;
}

export interface PartsRequest {
  id: string;
  mode: DealerMode;
  customerName: string;
  customerPhone: string;
  vehicleModel: string;
  year: number;
  vinOrSerial: string;
  partDescription: string;
  urgency: "Normal" | "Urgente (Vehículo varado)";
  estimatedUsd: string;
  status: PartsStatus;
  createdAt: string;
}

export interface CashMovement {
  id: string;
  movementType: CashMovementType;
  category: string;
  description: string;
  amountUsd: string;
  currency: CurrencyCode;
  amountOriginal: string;
  exchangeRate: string;
  relatedEntityType: "sale" | "payment" | "workshop" | "vehicle_cost" | "manual";
  relatedEntityId: string;
  occurredAt: string;
}

export interface AutoWorkspaceState {
  version: 1;
  config: DealershipConfig;
  vehicles: VehicleUnit[];
  vehicleCosts: VehicleCostItem[];
  sales: SaleRecord[];
  workshopOrders: WorkshopOrder[];
  partsRequests: PartsRequest[];
  cashMovements: CashMovement[];
  updatedAt: string;
}
