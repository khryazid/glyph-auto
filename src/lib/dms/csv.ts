import { round2, usdToLocal } from "./money";
import { canViewFinancialCosts } from "./rbac";
import { paymentStatusLabel } from "./statusStyles";
import type {
  DmsState,
  PaymentRecord,
  RoleProjectedVehicle,
  UserRole,
} from "./types";

function escapeCsvCell(value: string | number | null | undefined): string {
  const raw = value === null || value === undefined ? "" : String(value);
  const safe =
    /^[=+\-@\t\r]/.test(raw) && !/^-\d+(\.\d+)?$/.test(raw)
      ? `'${raw}`
      : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function buildCsvContent(
  headers: string[],
  rows: Array<Array<string | number | null | undefined>>
): string {
  const headerLine = headers.map(escapeCsvCell).join(",");
  const bodyLines = rows.map((row) => row.map(escapeCsvCell).join(","));
  return `\uFEFF${[headerLine, ...bodyLines].join("\r\n")}`;
}

export function downloadCsvFile(
  filename: string,
  headers: string[],
  rows: Array<Array<string | number | null | undefined>>
): void {
  if (typeof window === "undefined") return;
  const csvContent = buildCsvContent(headers, rows);
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.setAttribute("download", filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportInventoryToCsv(
  items: RoleProjectedVehicle[],
  state: DmsState,
  role: UserRole
): void {
  const showFinancials = canViewFinancialCosts(role);
  const headers = [
    "Código",
    "Marca",
    "Modelo",
    "Versión",
    "Año",
    "Tipo",
    "Condición",
    "Propiedad",
    "Color",
    "Kilometraje",
    "Serial (VIN)",
    "Placa",
    "Ubicación",
    "Estado",
    "Días en patio",
    "Precio Venta (USD)",
    `Precio Venta (${state.policy.localCurrencyLabel})`,
    ...(showFinancials
      ? [
          "Propietario Consignación",
          "Costo / Liquidación Base (USD)",
          "Gastos Taller (USD)",
          "Gastos Trámites (USD)",
          "Costo Total Real (USD)",
          "Ganancia Proyectada (USD)",
          "Margen (%)",
        ]
      : []),
  ];

  const rows = items.map((item) => {
    const v = item.vehicle;
    const baseRow: Array<string | number | null> = [
      v.stockCode,
      v.brand,
      v.model,
      v.version,
      v.year,
      v.bodyType,
      v.condition,
      v.ownershipType,
      v.color,
      v.mileageKm,
      v.vin,
      v.plate,
      v.location,
      v.status,
      item.patioAgeDays,
      round2(v.listPriceUsd),
      usdToLocal(v.listPriceUsd, state.policy.exchangeRateLocalPerUsd),
    ];

    if (showFinancials && item.financials) {
      baseRow.push(
        v.ownershipType === "En consignación" ? v.consignorName ?? "Tercero" : "Propio",
        item.financials.acquisitionCostUsd,
        item.financials.pdiExpensesUsd,
        item.financials.legalAndOpsExpensesUsd,
        item.financials.totalRealCostUsd,
        item.financials.projectedProfitUsd,
        `${item.financials.marginPct}%`
      );
    }
    return baseRow;
  });

  const dateTag = state.referenceNowIso.slice(0, 10);
  downloadCsvFile(`inventario-vehiculos-${dateTag}.csv`, headers, rows);
}

export function exportPaymentsToCsv(
  payments: PaymentRecord[],
  state: DmsState
): void {
  const opById = new Map(state.operations.map((o) => [o.id, o]));
  const vehById = new Map(state.vehicles.map((v) => [v.id, v]));

  const headers = [
    "Fecha",
    "Recibo",
    "Operación",
    "Cliente",
    "Vehículo",
    "Concepto",
    "Método de pago",
    "Referencia",
    "Moneda",
    "Monto Original",
    "Tasa Aplicada",
    "Equivalente (USD)",
    "Estado",
    "Registrado por",
    "Confirmado por",
    "Observación",
  ];

  const rows = payments.map((p) => {
    const op = opById.get(p.operationId);
    const veh = op ? vehById.get(op.vehicleId) : undefined;
    return [
      p.createdAt.slice(0, 10),
      p.id,
      p.operationId,
      op?.customerName ?? p.operationId,
      veh ? `${veh.brand} ${veh.model} (${veh.stockCode})` : "",
      p.concept,
      p.method,
      p.reference,
      p.currency === "LOCAL" ? state.policy.localCurrencyLabel : "USD",
      round2(p.amountOriginal),
      p.currency === "LOCAL" ? p.exchangeRateApplied : "1.00",
      round2(p.amountUsd),
      paymentStatusLabel(p.status),
      p.recordedByName,
      p.verifiedByName ?? "",
      p.rejectionReason ?? "",
    ];
  });

  const dateTag = state.referenceNowIso.slice(0, 10);
  downloadCsvFile(`pagos-registrados-${dateTag}.csv`, headers, rows);
}
