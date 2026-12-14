import type { AuditEvent, DmsState } from "./types";

export function pluralize(
  count: number,
  singular: string,
  plural: string
): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

export function formatAuditEntityRef(
  ev: AuditEvent,
  state: DmsState
): { primary: string; secondary?: string } {
  const raw = ev.entityId.trim();

  if (raw.startsWith("LD-")) {
    const num = raw.slice(3);
    const lead = state.leads.find((l) => l.id === raw);
    if (lead) {
      return { primary: lead.customerName, secondary: `Cliente #${num}` };
    }
    return { primary: `Cliente #${num}` };
  }

  if (raw.startsWith("PAY-")) {
    const num = raw.slice(4);
    const pay = state.payments.find((p) => p.id === raw);
    const op = pay
      ? state.operations.find((o) => o.id === pay.operationId)
      : undefined;
    return op
      ? { primary: `Pago #${num}`, secondary: op.customerName }
      : { primary: `Pago #${num}` };
  }

  if (raw.startsWith("DSC-")) {
    const num = raw.slice(4);
    const req = state.discountRequests.find((d) => d.id === raw);
    const veh = req
      ? state.vehicles.find((v) => v.id === req.vehicleId)
      : undefined;
    return veh
      ? {
          primary: `Descuento #${num}`,
          secondary: `${veh.brand} ${veh.model}`,
        }
      : { primary: `Descuento #${num}` };
  }

  if (raw.startsWith("VH-") || raw.startsWith("UND-")) {
    const veh = state.vehicles.find(
      (v) => v.id === raw || v.stockCode === raw
    );
    if (veh) {
      const unitNum = veh.stockCode.replace(/^UND-/, "");
      return {
        primary: `${veh.brand} ${veh.model} (${veh.year})`,
        secondary: `Unidad #${unitNum}`,
      };
    }
    const num = raw.replace(/^(VH-|UND-)/, "");
    return { primary: `Vehículo #${num}` };
  }

  if (raw.startsWith("OP-")) {
    const num = raw.slice(3);
    const op = state.operations.find((o) => o.id === raw);
    return op
      ? { primary: `Venta #${num}`, secondary: op.customerName }
      : { primary: `Venta #${num}` };
  }

  if (raw.startsWith("COM-")) {
    const comm = state.commissions.find((c) => c.id === raw);
    return comm
      ? { primary: "Comisión", secondary: comm.advisorName }
      : { primary: "Comisión" };
  }

  if (raw === "GLOBAL") {
    return { primary: "Reglas del concesionario" };
  }

  return { primary: raw };
}
