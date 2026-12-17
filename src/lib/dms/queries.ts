import { formatAuditEntityRef } from "./format";
import { canEditPdi, projectVehicleForRole } from "./rbac";
import { getLeadInactivityHours, getPatioAgeDays } from "./rules";
import type {
  AuditCategory,
  AuditEvent,
  BodyType,
  DmsState,
  Installment,
  Lead,
  LeadStage,
  PaymentRecord,
  RoleProjectedVehicle,
  SaleOperation,
  UserProfile,
  UserRole,
  VehicleStatus,
} from "./types";

/**
 * Contrato estándar preparado para conectarse a base de datos real (PostgreSQL/Supabase)
 * sin reescribir ningún componente de interfaz.
 */
export interface ConsultaPaginadaEntrada<TFiltros = Record<string, unknown>> {
  busqueda?: string;
  filtros?: TFiltros;
  pagina: number;
  limitePorPagina: number;
  ordenarPor?: string;
}

export interface ConsultaPaginadaSalida<T> {
  elementos: T[];
  totalRegistros: number;
  paginaActual: number;
  totalPaginas: number;
}

export function paginarLista<T>(
  lista: T[],
  pagina: number,
  limitePorPagina: number
): ConsultaPaginadaSalida<T> {
  const safeLimit = Math.max(1, Math.floor(limitePorPagina));
  const totalRegistros = lista.length;
  const totalPaginas = Math.max(1, Math.ceil(totalRegistros / safeLimit));
  const paginaActual = Math.min(Math.max(1, Math.floor(pagina)), totalPaginas);
  const startIdx = (paginaActual - 1) * safeLimit;
  const elementos = lista.slice(startIdx, startIdx + safeLimit);
  return {
    elementos,
    totalRegistros,
    paginaActual,
    totalPaginas,
  };
}

export interface FiltrosVehiculos {
  pestana: "activos" | "entregados";
  estado?: VehicleStatus | "Todos";
  carroceria?: BodyType | "Todas";
  soloEnvejecidos?: boolean;
}

export function filtrarVehiculos(
  state: DmsState,
  actor: UserProfile,
  entrada: Pick<
    ConsultaPaginadaEntrada<FiltrosVehiculos>,
    "busqueda" | "filtros" | "ordenarPor"
  >
): RoleProjectedVehicle[] {
  const { busqueda = "", filtros, ordenarPor } = entrada;
  const pestana = filtros?.pestana ?? "activos";
  const estado = filtros?.estado ?? "Todos";
  const carroceria = filtros?.carroceria ?? "Todas";
  const soloEnvejecidos = Boolean(filtros?.soloEnvejecidos);
  const q = busqueda.trim().toLowerCase();

  let projected = state.vehicles.map((v) =>
    projectVehicleForRole(v, state.expenses, actor.role, state.referenceNowIso)
  );

  projected = projected.filter((item) => {
    const isDelivered = item.vehicle.status === "Entregado";
    if (pestana === "activos" && isDelivered) return false;
    if (pestana === "entregados" && !isDelivered) return false;
    if (estado !== "Todos" && item.vehicle.status !== estado) return false;
    if (carroceria !== "Todas" && item.vehicle.bodyType !== carroceria) return false;
    if (soloEnvejecidos && item.agingAlert === "none") return false;
    if (!q) return true;
    return `${item.vehicle.stockCode} ${item.vehicle.brand} ${item.vehicle.model} ${item.vehicle.version} ${item.vehicle.vin} ${item.vehicle.plate}`
      .toLowerCase()
      .includes(q);
  });

  if (ordenarPor === "antiguedad_desc") {
    projected.sort((a, b) => b.patioAgeDays - a.patioAgeDays);
  } else if (ordenarPor === "precio_desc") {
    projected.sort(
      (a, b) =>
        Number(b.vehicle.listPriceUsd) - Number(a.vehicle.listPriceUsd)
    );
  } else if (ordenarPor === "reciente") {
    projected.sort((a, b) =>
      b.vehicle.enteredPatioAt.localeCompare(a.vehicle.enteredPatioAt)
    );
  } else if (pestana === "entregados") {
    projected.sort((a, b) =>
      b.vehicle.enteredPatioAt.localeCompare(a.vehicle.enteredPatioAt)
    );
  }

  return projected;
}

export function consultarVehiculos(
  state: DmsState,
  actor: UserProfile,
  entrada: ConsultaPaginadaEntrada<FiltrosVehiculos>
): ConsultaPaginadaSalida<RoleProjectedVehicle> {
  const projected = filtrarVehiculos(state, actor, entrada);
  return paginarLista(projected, entrada.pagina, entrada.limitePorPagina);
}

export interface FiltrosClientesLista {
  rapido?: "hoy" | "sin_respuesta" | "todos";
  asesorId?: string;
}

export function consultarClientesLista(
  state: DmsState,
  actor: UserProfile,
  entrada: ConsultaPaginadaEntrada<FiltrosClientesLista>
): ConsultaPaginadaSalida<Lead> {
  const { busqueda = "", filtros, pagina, limitePorPagina } = entrada;
  const rapido = filtros?.rapido ?? "todos";
  const asesorId = filtros?.asesorId ?? "Todos";
  const q = busqueda.trim().toLowerCase();

  let lista = state.leads.filter((lead) => {
    if (actor.role === "sales" && actor.advisorId) {
      if (lead.advisorId !== actor.advisorId) return false;
    } else if (asesorId !== "Todos" && lead.advisorId !== asesorId) {
      return false;
    }

    const inactiveH = getLeadInactivityHours(lead, state.referenceNowIso);
    const isClosed =
      lead.stage === "Cerrado Ganado" || lead.stage === "Perdido";

    if (rapido === "sin_respuesta") {
      if (isClosed || inactiveH <= 24) return false;
    } else if (rapido === "hoy") {
      if (isClosed) return false;
    }

    if (!q) return true;
    return `${lead.customerName} ${lead.phone} ${lead.email} ${lead.source} ${lead.stage}`
      .toLowerCase()
      .includes(q);
  });

  // Priorizar mayor urgencia (más horas sin contacto) primero en clientes activos
  lista = [...lista].sort((a, b) => {
    const aClosed = a.stage === "Cerrado Ganado" || a.stage === "Perdido";
    const bClosed = b.stage === "Cerrado Ganado" || b.stage === "Perdido";
    if (aClosed !== bClosed) return aClosed ? 1 : -1;
    const hA = getLeadInactivityHours(a, state.referenceNowIso);
    const hB = getLeadInactivityHours(b, state.referenceNowIso);
    if (hA !== hB) return hB - hA;
    return b.lastInteractionAt.localeCompare(a.lastInteractionAt);
  });

  return paginarLista(lista, pagina, limitePorPagina);
}

export interface FiltrosTableroEtapa {
  asesorId?: string;
  ultimosDias?: number;
}

export function consultarClientesTableroPorEtapa(
  state: DmsState,
  actor: UserProfile,
  etapa: LeadStage,
  entrada: ConsultaPaginadaEntrada<FiltrosTableroEtapa>
): ConsultaPaginadaSalida<Lead> {
  const { filtros, pagina, limitePorPagina } = entrada;
  const asesorId = filtros?.asesorId ?? "Todos";
  const isClosedStage = etapa === "Cerrado Ganado" || etapa === "Perdido";
  const cutoffDays = filtros?.ultimosDias ?? (isClosedStage ? 30 : 0);
  const nowMs = Date.parse(state.referenceNowIso);

  const lista = state.leads
    .filter((lead) => {
      if (lead.stage !== etapa) return false;
      if (actor.role === "sales" && actor.advisorId) {
        if (lead.advisorId !== actor.advisorId) return false;
      } else if (asesorId !== "Todos" && lead.advisorId !== asesorId) {
        return false;
      }
      if (cutoffDays > 0 && Number.isFinite(nowMs)) {
        const lastMs = Date.parse(lead.lastInteractionAt);
        if (Number.isFinite(lastMs)) {
          const diffDays = (nowMs - lastMs) / (1000 * 60 * 60 * 24);
          if (diffDays > cutoffDays) return false;
        }
      }
      return true;
    })
    .sort((a, b) => {
      const hA = getLeadInactivityHours(a, state.referenceNowIso);
      const hB = getLeadInactivityHours(b, state.referenceNowIso);
      if (hA !== hB) return hB - hA;
      return b.lastInteractionAt.localeCompare(a.lastInteractionAt);
    });

  return paginarLista(lista, pagina, limitePorPagina);
}

export interface FiltrosCuotas {
  pestana: "activas" | "pagadas";
  estado?: Installment["status"] | "all";
}

export function consultarCuotas(
  state: DmsState,
  entrada: ConsultaPaginadaEntrada<FiltrosCuotas>
): ConsultaPaginadaSalida<Installment> {
  const { busqueda = "", filtros, pagina, limitePorPagina } = entrada;
  const pestana = filtros?.pestana ?? "activas";
  const estado = filtros?.estado ?? "all";
  const q = busqueda.trim().toLowerCase();
  const opById = new Map(state.operations.map((o) => [o.id, o]));

  const urgencyRank: Record<Installment["status"], number> = {
    Vencida: 0,
    "Por vencer": 1,
    "Al día": 2,
    Pagada: 3,
  };

  const filtered = state.installments
    .filter((ins) => {
      const op = opById.get(ins.operationId);
      if (op?.cancelledAt) return false;
      if (pestana === "activas" && ins.status === "Pagada") return false;
      if (pestana === "pagadas" && ins.status !== "Pagada") return false;
      if (estado !== "all" && ins.status !== estado) return false;
      if (!q) return true;
      return `${ins.operationId} ${op?.customerName ?? ""} ${op?.customerPhone ?? ""}`
        .toLowerCase()
        .includes(q);
    })
    .sort((a, b) => {
      if (pestana === "activas") {
        if (urgencyRank[a.status] !== urgencyRank[b.status]) {
          return urgencyRank[a.status] - urgencyRank[b.status];
        }
        return a.dueDate.localeCompare(b.dueDate);
      }
      return b.dueDate.localeCompare(a.dueDate);
    });

  return paginarLista(filtered, pagina, limitePorPagina);
}

export type PeriodoPagos =
  | "hoy"
  | "semana"
  | "mes"
  | "personalizado"
  | "todos";

export interface FiltrosPagos {
  periodo: PeriodoPagos;
  desde?: string;
  hasta?: string;
}

export function filtrarPagos(
  state: DmsState,
  entrada: Pick<ConsultaPaginadaEntrada<FiltrosPagos>, "busqueda" | "filtros">
): PaymentRecord[] {
  const { busqueda = "", filtros } = entrada;
  const periodo = filtros?.periodo ?? "todos";
  const desde = filtros?.desde ?? "";
  const hasta = filtros?.hasta ?? "";
  const q = busqueda.trim().toLowerCase();
  const opById = new Map(state.operations.map((o) => [o.id, o]));

  const refDateStr = state.referenceNowIso.slice(0, 10);
  const refMs = Date.parse(`${refDateStr}T23:59:59.999Z`);

  return state.payments
    .filter((p) => {
      const pDate = p.createdAt.slice(0, 10);
      const pMs = Date.parse(p.createdAt);

      if (periodo === "hoy") {
        // Incluye fecha de referencia actual y pagos creados en tiempo real >= fecha de referencia
        if (pDate < refDateStr) return false;
      } else if (
        periodo === "semana" &&
        Number.isFinite(refMs) &&
        Number.isFinite(pMs)
      ) {
        const diffDays = (refMs - pMs) / (1000 * 60 * 60 * 24);
        if (diffDays > 7) return false;
      } else if (periodo === "mes") {
        if (pDate < refDateStr.slice(0, 8) + "01") return false;
      } else if (periodo === "personalizado") {
        if (desde && pDate < desde) return false;
        if (hasta && pDate > hasta) return false;
      }

      if (!q) return true;
      const op = opById.get(p.operationId);
      return `${p.id} ${p.concept} ${p.reference} ${p.method} ${p.bankEntityName ?? ""} ${op?.customerName ?? ""}`
        .toLowerCase()
        .includes(q);
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function consultarPagos(
  state: DmsState,
  entrada: ConsultaPaginadaEntrada<FiltrosPagos>
): ConsultaPaginadaSalida<PaymentRecord> {
  const filtered = filtrarPagos(state, entrada);
  return paginarLista(filtered, entrada.pagina, entrada.limitePorPagina);
}

export function consultarEntregasEntregadas(
  state: DmsState,
  entrada: ConsultaPaginadaEntrada<Record<string, never>>
): ConsultaPaginadaSalida<SaleOperation> {
  const { busqueda = "", pagina, limitePorPagina } = entrada;
  const q = busqueda.trim().toLowerCase();
  const vehById = new Map(state.vehicles.map((v) => [v.id, v]));

  const filtered = state.operations
    .filter((op) => {
      if (!op.deliveredAt || op.cancelledAt) return false;
      if (!q) return true;
      const veh = vehById.get(op.vehicleId);
      return `${op.id} ${op.customerName} ${op.customerDoc} ${veh?.brand ?? ""} ${veh?.model ?? ""} ${veh?.stockCode ?? ""} ${veh?.vin ?? ""}`
        .toLowerCase()
        .includes(q);
    })
    .sort((a, b) =>
      (b.deliveredAt ?? "").localeCompare(a.deliveredAt ?? "")
    );

  return paginarLista(filtered, pagina, limitePorPagina);
}

export type RangoHistorial = 7 | 30 | "todo";

export interface FiltrosHistorial {
  rangoDias: RangoHistorial;
  categoria?: "all" | AuditCategory;
  cargo?: "all" | UserRole;
}

export function consultarHistorialCambios(
  state: DmsState,
  entrada: ConsultaPaginadaEntrada<FiltrosHistorial>
): ConsultaPaginadaSalida<AuditEvent> {
  const { busqueda = "", filtros, pagina, limitePorPagina } = entrada;
  const rangoDias = filtros?.rangoDias ?? 7;
  const categoria = filtros?.categoria ?? "all";
  const cargo = filtros?.cargo ?? "all";
  const q = busqueda.trim().toLowerCase();
  const refMs = Date.parse(state.referenceNowIso);

  const filtered = state.auditLogs
    .filter((ev) => {
      if (categoria !== "all" && ev.category !== categoria) return false;
      if (cargo !== "all" && ev.actorRole !== cargo) return false;

      if (rangoDias !== "todo" && Number.isFinite(refMs)) {
        const evMs = Date.parse(ev.createdAt);
        if (Number.isFinite(evMs)) {
          const diffDays = (refMs - evMs) / (1000 * 60 * 60 * 24);
          // diffDays < 0 corresponde a acciones registradas en tiempo real por el usuario hoy: siempre incluir
          if (diffDays > rangoDias) return false;
        }
      }

      if (!q) return true;
      const refLabel = formatAuditEntityRef(ev, state);
      return `${ev.action} ${ev.actorName} ${ev.entityId} ${refLabel.primary} ${refLabel.secondary ?? ""} ${ev.previousValue} ${ev.newValue}`
        .toLowerCase()
        .includes(q);
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  return paginarLista(filtered, pagina, limitePorPagina);
}

export function esOperacionDePatioEnAlerta(
  state: DmsState,
  vehicleId: string
): number {
  const veh = state.vehicles.find((v) => v.id === vehicleId);
  if (!veh) return 0;
  return getPatioAgeDays(veh, state.referenceNowIso);
}

export function usuarioPuedeEditarTaller(role: UserRole): boolean {
  return canEditPdi(role);
}
