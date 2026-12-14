import Decimal from "decimal.js";
import type { CurrencyCode, PaymentMode, VehicleCostItem, VehicleUnit } from "./types";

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
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(num);
}

export function formatVes(value: string | number | undefined | null): string {
  const num = Number(round2(toDecimal(value)));
  return `Bs. ${new Intl.NumberFormat("es-VE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(num)}`;
}

export function formatCop(value: string | number | undefined | null): string {
  const rounded = toDecimal(value).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber();
  return `COP $${new Intl.NumberFormat("es-CO", {
    maximumFractionDigits: 0,
  }).format(rounded)}`;
}

export function usdToVes(usd: string | number, bcvRate: string | number): string {
  const res = toDecimal(usd).times(toDecimal(bcvRate));
  return round2(res);
}

export function usdToCop(usd: string | number, copRate: string | number): string {
  const res = toDecimal(usd).times(toDecimal(copRate));
  return res.toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toString();
}

export function convertCurrencyToUsd(
  amountOriginal: string | number,
  currency: CurrencyCode,
  bcvRate: string | number,
  copRate: string | number
): { amountUsd: string; exchangeRateUsed: string } {
  const amt = toDecimal(amountOriginal);
  if (currency === "USD") {
    return { amountUsd: round2(amt), exchangeRateUsed: "1.0000" };
  }
  if (currency === "VES") {
    const rate = toDecimal(bcvRate);
    const safeRate = rate.gt(0) ? rate : new Decimal(1);
    return {
      amountUsd: round2(amt.div(safeRate)),
      exchangeRateUsed: safeRate.toFixed(4),
    };
  }
  const rate = toDecimal(copRate);
  const safeRate = rate.gt(0) ? rate : new Decimal(1);
  return {
    amountUsd: round2(amt.div(safeRate)),
    exchangeRateUsed: safeRate.toFixed(4),
  };
}

export function calcUnitCostsTotal(costs: VehicleCostItem[]): string {
  const total = costs.reduce(
    (acc, item) => acc.plus(toDecimal(item.amountUsd)),
    new Decimal(0)
  );
  return round2(total);
}

export function calcUnitRealCost(unit: VehicleUnit, costs: VehicleCostItem[]): string {
  const extra = toDecimal(calcUnitCostsTotal(costs));
  return round2(toDecimal(unit.purchasePriceUsd).plus(extra));
}

export function calcUnitMargin(unit: VehicleUnit, costs: VehicleCostItem[]) {
  const purchaseUsd = toDecimal(unit.purchasePriceUsd);
  const extraCostsUsd = toDecimal(calcUnitCostsTotal(costs));
  const realCostUsd = purchaseUsd.plus(extraCostsUsd);
  const listUsd = toDecimal(unit.listPriceUsd);
  const profitUsd = listUsd.minus(realCostUsd);

  const marginOnSalePct = listUsd.gt(0)
    ? profitUsd.div(listUsd).times(100).toDecimalPlaces(1, Decimal.ROUND_HALF_UP).toFixed(1)
    : "0.0";

  const roiOnCostPct = realCostUsd.gt(0)
    ? profitUsd.div(realCostUsd).times(100).toDecimalPlaces(1, Decimal.ROUND_HALF_UP).toFixed(1)
    : "0.0";

  return {
    extraCostsUsd: round2(extraCostsUsd),
    realCostUsd: round2(realCostUsd),
    profitUsd: round2(profitUsd),
    marginOnSalePct,
    roiOnCostPct,
  };
}

export function calcMonthlyInstallment(
  financedPrincipalUsd: string | number,
  months: number,
  monthlyRatePct: string | number
): string {
  const principal = toDecimal(financedPrincipalUsd);
  if (principal.lte(0) || months <= 0) return "0.00";

  const ratePct = toDecimal(monthlyRatePct);
  if (ratePct.lte(0)) {
    return round2(principal.div(months));
  }

  const r = ratePct.div(100);
  const denominator = new Decimal(1).minus(Decimal.pow(new Decimal(1).plus(r), -months));
  if (denominator.lte(0)) {
    return round2(principal.div(months));
  }
  return round2(principal.times(r).div(denominator));
}

export function calcSaleSummary(params: {
  salePriceUsd: string | number;
  realUnitCostUsd: string | number;
  paymentMode: PaymentMode;
  downPaymentUsd: string | number;
  tradeInValueUsd: string | number;
  commissionPct: string | number;
  months: number;
  monthlyRatePct: string | number;
}) {
  const salePrice = Decimal.max(0, toDecimal(params.salePriceUsd));
  const realCost = Decimal.max(0, toDecimal(params.realUnitCostUsd));
  const downInput = Decimal.max(0, toDecimal(params.downPaymentUsd));
  const tradeIn =
    params.paymentMode === "Parte de Pago"
      ? Decimal.min(salePrice, Decimal.max(0, toDecimal(params.tradeInValueUsd)))
      : new Decimal(0);

  const commissionPct = Decimal.min(100, Decimal.max(0, toDecimal(params.commissionPct)));
  const commissionUsd = salePrice.times(commissionPct).div(100);
  const netProfitUsd = salePrice.minus(realCost).minus(commissionUsd);

  let cashTodayUsd = new Decimal(0);
  let financedPrincipalUsd = new Decimal(0);
  let monthlyInstallmentUsd = "0.00";
  let effectiveMonths = 0;

  if (params.paymentMode === "Contado") {
    cashTodayUsd = salePrice;
    financedPrincipalUsd = new Decimal(0);
  } else if (params.paymentMode === "Financiamiento") {
    cashTodayUsd = Decimal.min(salePrice, downInput);
    financedPrincipalUsd = Decimal.max(0, salePrice.minus(cashTodayUsd));
    effectiveMonths = financedPrincipalUsd.gt(0) ? Math.max(1, params.months) : 0;
    monthlyInstallmentUsd = calcMonthlyInstallment(
      financedPrincipalUsd.toString(),
      effectiveMonths,
      params.monthlyRatePct
    );
  } else {
    // Parte de Pago: si se eligen meses > 0, financia el remanente; si meses === 0, liquida diferencia al contado hoy
    const afterTradeIn = Decimal.max(0, salePrice.minus(tradeIn));
    if (params.months > 0) {
      cashTodayUsd = Decimal.min(afterTradeIn, downInput);
      financedPrincipalUsd = Decimal.max(0, afterTradeIn.minus(cashTodayUsd));
      effectiveMonths = financedPrincipalUsd.gt(0) ? params.months : 0;
      monthlyInstallmentUsd = calcMonthlyInstallment(
        financedPrincipalUsd.toString(),
        effectiveMonths,
        params.monthlyRatePct
      );
    } else {
      cashTodayUsd = afterTradeIn;
      financedPrincipalUsd = new Decimal(0);
      effectiveMonths = 0;
    }
  }

  const paidTotalUsd = Decimal.min(salePrice, cashTodayUsd.plus(tradeIn));
  const balanceUsd = Decimal.max(0, salePrice.minus(paidTotalUsd));

  return {
    salePriceUsd: round2(salePrice),
    realUnitCostUsd: round2(realCost),
    tradeInValueUsd: round2(tradeIn),
    cashTodayUsd: round2(cashTodayUsd),
    financedPrincipalUsd: round2(financedPrincipalUsd),
    effectiveMonths,
    monthlyInstallmentUsd,
    commissionUsd: round2(commissionUsd),
    netProfitUsd: round2(netProfitUsd),
    paidTotalUsd: round2(paidTotalUsd),
    balanceUsd: round2(balanceUsd),
    belowCost: netProfitUsd.lt(0),
  };
}
