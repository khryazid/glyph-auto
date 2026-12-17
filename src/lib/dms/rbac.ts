import { calcVehicleFinancials } from "./money";
import { getAgingAlertLevel, getPatioAgeDays } from "./rules";
import type {
  DmsModule,
  RoleProjectedVehicle,
  UserRole,
  Vehicle,
  VehicleExpense,
} from "./types";

export function canViewFinancialCosts(role: UserRole): boolean {
  return role === "owner" || role === "manager" || role === "finance";
}

export function canApproveDiscounts(role: UserRole): boolean {
  return role === "owner" || role === "manager";
}

export function canManagePricingPolicy(role: UserRole): boolean {
  return role === "owner" || role === "manager";
}

export function canEditVehiclePrice(role: UserRole): boolean {
  return role === "owner" || role === "manager";
}

export function canEditVehicleDetails(role: UserRole): boolean {
  return (
    role === "owner" ||
    role === "manager" ||
    role === "pdi" ||
    role === "legal"
  );
}

export function canCancelOperations(role: UserRole): boolean {
  return role === "owner" || role === "manager";
}

export function canReleaseReservation(
  role: UserRole,
  vehicle: Pick<Vehicle, "reservedByAdvisorId">,
  advisorId?: string
): boolean {
  if (role === "owner" || role === "manager") return true;
  if (role === "sales" && advisorId) {
    return vehicle.reservedByAdvisorId === advisorId;
  }
  return false;
}

export function canReassignLeads(role: UserRole): boolean {
  return role === "owner" || role === "manager";
}

export function canCreateVehicle(role: UserRole): boolean {
  return role === "owner" || role === "manager" || role === "pdi";
}

export function canEditPdi(role: UserRole): boolean {
  return role === "owner" || role === "manager" || role === "pdi";
}

export function canAddVehicleExpense(role: UserRole): boolean {
  return (
    role === "owner" ||
    role === "manager" ||
    role === "finance" ||
    role === "pdi"
  );
}

export function canVerifyPayments(role: UserRole): boolean {
  return role === "owner" || role === "finance";
}

export function canRecordPayments(role: UserRole): boolean {
  return role === "owner" || role === "finance";
}

export function canEditLegalAndDeliver(role: UserRole): boolean {
  return role === "owner" || role === "manager" || role === "legal";
}

export function canViewAudit(role: UserRole): boolean {
  return role === "owner" || role === "manager" || role === "finance";
}

export function canUseQuoter(role: UserRole): boolean {
  return role === "owner" || role === "manager" || role === "sales";
}

export function visibleModulesForRole(role: UserRole): DmsModule[] {
  switch (role) {
    case "owner":
    case "manager":
      return [
        "dashboard",
        "inventory",
        "crm",
        "quoter",
        "finance",
        "delivery",
        "audit",
      ];
    case "sales":
      return ["dashboard", "inventory", "crm", "quoter"];
    case "finance":
      return ["dashboard", "inventory", "finance", "delivery", "audit"];
    case "pdi":
      return ["dashboard", "inventory", "delivery"];
    case "legal":
      return ["dashboard", "inventory", "delivery"];
  }
}

/**
 * Proyecta un vehículo según el rol activo (blindaje de márgenes a nivel de servicio).
 * Vendedor, Patio y Taller y Trámites nunca reciben costos internos, liquidación ni gastos en dinero.
 */
export function projectVehicleForRole(
  vehicle: Vehicle,
  allExpenses: VehicleExpense[],
  role: UserRole,
  referenceNowIso: string
): RoleProjectedVehicle {
  const vehicleExpenses = allExpenses.filter((e) => e.vehicleId === vehicle.id);
  const patioAgeDays = getPatioAgeDays(vehicle, referenceNowIso);
  const agingAlert = getAgingAlertLevel(vehicle, patioAgeDays);
  const canSeeFinancials = canViewFinancialCosts(role);

  if (!canSeeFinancials) {
    const {
      acquisitionCostUsd: _hiddenAcq,
      consignorPayoutUsd: _hiddenPayout,
      consignorName: _hiddenOwner,
      ...rest
    } = vehicle;
    void _hiddenAcq;
    void _hiddenPayout;
    void _hiddenOwner;
    return {
      vehicle: {
        ...rest,
        acquisitionCostUsd: null,
        consignorPayoutUsd: null,
        consignorName: null,
      },
      expenses: [],
      financials: null,
      patioAgeDays,
      agingAlert,
    };
  }

  return {
    vehicle: {
      ...vehicle,
    },
    expenses: vehicleExpenses,
    financials: calcVehicleFinancials(vehicle, vehicleExpenses),
    patioAgeDays,
    agingAlert,
  };
}
