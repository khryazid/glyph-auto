import { formatCop, formatUsd, formatVes, usdToCop, usdToVes } from "./money";
import type {
  DealershipConfig,
  PartsRequest,
  PaymentMode,
  VehicleUnit,
  WorkshopOrder,
} from "./types";

function toWaNumber(phone: string): string {
  return phone.replace(/\D/g, "");
}

function waUrl(phone: string, text: string): string {
  const clean = toWaNumber(phone);
  const encoded = encodeURIComponent(text);
  return clean ? `https://wa.me/${clean}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
}

/**
 * Genera una ficha comercial limpia para el cliente por WhatsApp.
 * Nunca incluye precio de compra ni costos o márgenes internos.
 */
export function buildVehicleShareWhatsApp(
  unit: VehicleUnit,
  config: DealershipConfig
): string {
  const bcvEquiv = usdToVes(unit.listPriceUsd, config.bcvRate);
  const copEquiv = usdToCop(unit.listPriceUsd, config.copRate);

  const lines = [
    `*${config.name}* — Ficha Disponible`,
    `${unit.brand} ${unit.model} (${unit.year}) · ${unit.condition}`,
    `Color: ${unit.color || "Consultar"} · Recorrido: ${unit.mileageKm.toLocaleString("es-VE")} km`,
    `Precio: *${formatUsd(unit.listPriceUsd)}*`,
    `Referencia BCV (${config.bcvRate}): ${formatVes(bcvEquiv)} | ${formatCop(copEquiv)}`,
    unit.notes ? `Nota: ${unit.notes}` : "",
    `¿Te gustaría coordinar una visita o cotizar inicial y cuotas?`,
  ]
    .filter(Boolean)
    .join("\n");

  return waUrl(config.whatsappPhone, lines);
}

/**
 * Genera mensaje de cotización formal (Contado / Financiamiento / Parte de Pago).
 * Nunca expone costo real ni ganancia neta del concesionario.
 */
export function buildQuoteWhatsApp(
  unit: VehicleUnit,
  quote: {
    customerName: string;
    customerWhatsapp: string;
    paymentMode: PaymentMode;
    salePriceUsd: string;
    downPaymentUsd: string;
    tradeInDescription: string;
    tradeInValueUsd: string;
    months: number;
    monthlyInstallmentUsd: string;
  },
  config: DealershipConfig
): string {
  const bcvTotal = usdToVes(quote.salePriceUsd, config.bcvRate);
  const lines = [
    `Hola${quote.customerName ? ` ${quote.customerName}` : ""}, te compartimos tu cotización de *${config.name}*:`,
    `Unidad: *${unit.brand} ${unit.model} (${unit.year})*`,
    `Modalidad: ${quote.paymentMode}`,
    `Precio acordado: *${formatUsd(quote.salePriceUsd)}* (${formatVes(bcvTotal)} a tasa BCV ${config.bcvRate})`,
  ];

  if (quote.paymentMode === "Parte de Pago" && Number(quote.tradeInValueUsd) > 0) {
    lines.push(
      `Vehículo en parte de pago${quote.tradeInDescription ? ` (${quote.tradeInDescription})` : ""}: ${formatUsd(quote.tradeInValueUsd)}`
    );
  }

  if (quote.months > 0 && Number(quote.monthlyInstallmentUsd) > 0) {
    const quotaVes = usdToVes(quote.monthlyInstallmentUsd, config.bcvRate);
    lines.push(`Inicial acordada: ${formatUsd(quote.downPaymentUsd)}`);
    lines.push(
      `Plan: *${quote.months} cuotas de ${formatUsd(quote.monthlyInstallmentUsd)}/mes* (${formatVes(quotaVes)})`
    );
  }

  lines.push("Quedamos atentos para apartar la unidad o agendar tu visita.");

  return waUrl(quote.customerWhatsapp || config.whatsappPhone, lines.join("\n"));
}

export function buildWorkshopReadyWhatsApp(
  order: WorkshopOrder,
  config: DealershipConfig
): string {
  const bcvTotal = usdToVes(order.totalUsd, config.bcvRate);
  const text = [
    `Hola ${order.ownerName}, te escribimos de *${config.name}* (Postventa).`,
    `Tu unidad *${order.vehicleLabel}*${order.plate ? ` (Placa ${order.plate})` : ""} ya está en estado: *${order.status}*.`,
    `Servicio: ${order.serviceType}`,
    `Total servicio: *${formatUsd(order.totalUsd)}* (${formatVes(bcvTotal)} a tasa BCV ${config.bcvRate})`,
    `¿A qué hora deseas pasar a retirar?`,
  ].join("\n");

  return waUrl(order.ownerPhone, text);
}

export function buildPartsQuoteWhatsApp(
  part: PartsRequest,
  config: DealershipConfig
): string {
  const bcvEst = usdToVes(part.estimatedUsd, config.bcvRate);
  const hasPrice = Number(part.estimatedUsd) > 0;
  const text = [
    `Hola ${part.customerName}, te saludamos de Repuestos *${config.name}*.`,
    `Revisamos tu solicitud para *${part.vehicleModel} (${part.year})* · VIN/Serial: ${part.vinOrSerial}.`,
    `Repuesto: ${part.partDescription}`,
    hasPrice
      ? `Precio estimado: *${formatUsd(part.estimatedUsd)}* (${formatVes(bcvEst)} a tasa BCV ${config.bcvRate}).`
      : `Estamos confirmando disponibilidad en almacén para enviarte el monto exacto.`,
    `¿Deseas confirmar el pedido?`,
  ].join("\n");

  return waUrl(part.customerPhone, text);
}
