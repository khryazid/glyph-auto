import Decimal from "decimal.js";
import type { PricingPolicy, Vehicle, VehicleExpense } from "./types";

export function toDecimal(value: string | number | undefined | null): Decimal {
  if (value === undefined || value === null || value === "") {
    return new Decimal(0);
  }
  const clean = typeof value === "string" ? value.replace(/,/g, "").trim() : value;
  try {
    const parsed = new Decimal(clean);
    return parsed.isFinite() ? parsed : new Decimal(0);
  } catch {
    return new Decimal(0);
  }
}

export function round2(value: Decimal.Value): string {
  return toDecimal(value.toString()).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
}

export function formatUsd(value: string | number | undefined | null): string {
  const num = Number(round2(toDecimal(value)));
  const hasCents = Math.round(num * 100) % 100 !== 0;
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: hasCents ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(num);
}

export function formatLocal(
  value: string | number | undefined | null,
  currencyLabel = "Bs"
): string {
  const num = Number(round2(toDecimal(value)));
  return `${currencyLabel}. ${new Intl.NumberFormat("es-VE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(num)}`;
}

export function usdToLocal(usd: string | number, rate: string | number): string {
  return round2(toDecimal(usd).times(toDecimal(rate)));
}

export function convertLocalToUsd(
  amountOriginal: string | number,
  currency: "USD" | "LOCAL",
  rate: string | number
): { amountUsd: string; rateApplied: string } {
  const amt = toDecimal(amountOriginal);
  if (currency === "USD") {
    return { amountUsd: round2(amt), rateApplied: "1.00" };
  }
  const r = toDecimal(rate);
  const safeRate = r.gt(0) ? r : new Decimal(1);
  return {
    amountUsd: round2(amt.div(safeRate)),
    rateApplied: safeRate.toFixed(2),
  };
}

export function calcVehicleFinancials(
  vehicle: Vehicle,
  expenses: VehicleExpense[]
) {
  const isConsignment = vehicle.ownershipType === "En consignación";
  const acquisition = isConsignment
    ? toDecimal(vehicle.consignorPayoutUsd ?? vehicle.acquisitionCostUsd)
    : toDecimal(vehicle.acquisitionCostUsd);
  let pdiSum = new Decimal(0);
  let legalOpsSum = new Decimal(0);

  for (const exp of expenses) {
    if (exp.vehicleId !== vehicle.id) continue;
    const amt = toDecimal(exp.amountUsd);
    if (exp.kind === "Preparación y taller") {
      pdiSum = pdiSum.plus(amt);
    } else {
      legalOpsSum = legalOpsSum.plus(amt);
    }
  }

  const totalRealCost = acquisition.plus(pdiSum).plus(legalOpsSum);
  const listPrice = toDecimal(vehicle.listPriceUsd);
  const projectedProfit = listPrice.minus(totalRealCost);

  const marginPct = listPrice.gt(0)
    ? projectedProfit.div(listPrice).times(100).toDecimalPlaces(1).toFixed(1)
    : "0.0";
  const roiPct = totalRealCost.gt(0)
    ? projectedProfit.div(totalRealCost).times(100).toDecimalPlaces(1).toFixed(1)
    : "0.0";

  return {
    acquisitionCostUsd: round2(acquisition),
    baseCostLabel: isConsignment
      ? ("Liquidación al propietario" as const)
      : ("Costo de compra" as const),
    isConsignment,
    pdiExpensesUsd: round2(pdiSum),
    legalAndOpsExpensesUsd: round2(legalOpsSum),
    totalRealCostUsd: round2(totalRealCost),
    projectedProfitUsd: round2(projectedProfit),
    marginPct,
    roiPct,
  };
}

export function calcMonthlyInstallment(
  financedAmountUsd: string | number,
  months: number,
  monthlyRatePct: string | number
): string {
  const principal = toDecimal(financedAmountUsd);
  if (principal.lte(0) || months <= 0) return "0.00";

  const ratePct = toDecimal(monthlyRatePct);
  if (ratePct.lte(0)) {
    return round2(principal.div(months));
  }

  const r = ratePct.div(100);
  const denom = new Decimal(1).minus(Decimal.pow(new Decimal(1).plus(r), -months));
  if (denom.lte(0)) {
    return round2(principal.div(months));
  }
  return round2(principal.times(r).div(denom));
}

export function calcCommissionAmount(
  finalPriceUsd: string | number,
  policy: PricingPolicy
): string {
  if (policy.commissionRuleType === "fixed") {
    return round2(policy.commissionFixedUsd);
  }
  return round2(
    toDecimal(finalPriceUsd).times(toDecimal(policy.commissionRatePct)).div(100)
  );
}
