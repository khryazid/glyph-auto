import type {
  AuditCategory,
  CommissionRecord,
  InstallmentStatus,
  LeadStage,
  PaymentRecord,
  VehicleStatus,
} from "./types";

export const VEHICLE_STATUS_BADGE: Record<VehicleStatus, string> = {
  "En Tránsito": "border-slate-300 bg-slate-100 text-slate-700",
  "En preparación": "border-amber-300 bg-amber-100 text-amber-800",
  Disponible: "border-emerald-300 bg-emerald-100 text-emerald-800",
  Reservado: "border-blue-300 bg-blue-100 text-blue-800",
  "Vendido (En Trámite)": "border-amber-300 bg-amber-100 text-amber-900",
  Entregado: "border-slate-300 bg-slate-200 text-slate-700",
};

export const INSTALLMENT_STATUS_BADGE: Record<InstallmentStatus, string> = {
  Pagada: "border-emerald-300 bg-emerald-100 text-emerald-800",
  "Al día": "border-blue-300 bg-blue-100 text-blue-800",
  "Por vencer": "border-amber-300 bg-amber-100 text-amber-800",
  Vencida: "border-rose-300 bg-rose-100 text-rose-800",
};

export const PAYMENT_STATUS_BADGE: Record<PaymentRecord["status"], string> = {
  "Pendiente de Verificación": "border-amber-300 bg-amber-100 text-amber-800",
  Verificado: "border-emerald-300 bg-emerald-100 text-emerald-800",
  Rechazado: "border-rose-300 bg-rose-100 text-rose-800",
  Devuelto: "border-slate-300 bg-slate-200 text-slate-700",
};

export const COMMISSION_STATUS_BADGE: Record<CommissionRecord["status"], string> = {
  Proyectada: "border-amber-300 bg-amber-100 text-amber-800",
  "Aprobada para pago": "border-blue-300 bg-blue-100 text-blue-800",
  Pagada: "border-emerald-300 bg-emerald-100 text-emerald-800",
  Cancelada: "border-slate-300 bg-slate-100 text-slate-500",
};

export const LEAD_STAGE_CARD_STYLE: Record<LeadStage, string> = {
  "Nuevo interesado": "border-slate-300 bg-slate-50",
  Contactado: "border-blue-200 bg-blue-50/60",
  "Visita / Prueba de manejo": "border-slate-300 bg-slate-100/70",
  Cotizado: "border-amber-200 bg-amber-50/70",
  Reservado: "border-emerald-300 bg-emerald-50/70",
  "Cerrado Ganado": "border-emerald-400 bg-emerald-100/70",
  Perdido: "border-rose-200 bg-rose-50/60",
};

export const LEAD_STAGE_BADGE: Record<LeadStage, string> = {
  "Nuevo interesado": "border-slate-300 bg-slate-100 text-slate-700",
  Contactado: "border-blue-300 bg-blue-100 text-blue-800",
  "Visita / Prueba de manejo": "border-slate-300 bg-slate-100 text-slate-800",
  Cotizado: "border-amber-300 bg-amber-100 text-amber-800",
  Reservado: "border-emerald-300 bg-emerald-100 text-emerald-800",
  "Cerrado Ganado": "border-emerald-400 bg-emerald-100 text-emerald-900",
  Perdido: "border-rose-300 bg-rose-100 text-rose-800",
};

export const AUDIT_CATEGORY_BADGE: Record<AuditCategory, string> = {
  Entrega: "border-emerald-300 bg-emerald-100 text-emerald-800",
  Pago: "border-blue-300 bg-blue-100 text-blue-800",
  Descuento: "border-amber-300 bg-amber-100 text-amber-800",
  Precio: "border-slate-300 bg-slate-100 text-slate-800",
  Reserva: "border-blue-300 bg-blue-100 text-blue-800",
  Vehículo: "border-amber-300 bg-amber-100 text-amber-900",
  Clientes: "border-slate-300 bg-slate-100 text-slate-700",
  Taller: "border-amber-300 bg-amber-100 text-amber-800",
  Trámites: "border-emerald-300 bg-emerald-100 text-emerald-800",
  Política: "border-slate-300 bg-slate-100 text-slate-800",
};

export function paymentStatusLabel(status: PaymentRecord["status"]): string {
  if (status === "Pendiente de Verificación") return "Pendiente por confirmar";
  if (status === "Verificado") return "Confirmado";
  if (status === "Devuelto") return "Devuelto al cliente";
  return "Rechazado";
}
