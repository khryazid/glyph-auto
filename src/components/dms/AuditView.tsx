"use client";

import { useMemo, useState } from "react";
import { History, Search, ShieldCheck } from "lucide-react";
import { AUDIT_CATEGORY_BADGE } from "@/lib/dms/statusStyles";
import type {
  AuditCategory,
  DmsState,
  UserRole,
} from "@/lib/dms/types";

interface AuditViewProps {
  state: DmsState;
}

const AUDIT_CATEGORIES: AuditCategory[] = [
  "Entrega",
  "Pago",
  "Descuento",
  "Precio",
  "Reserva",
  "Vehículo",
  "Clientes",
  "Taller",
  "Trámites",
  "Política",
];

const ROLE_LABEL: Record<UserRole, string> = {
  owner: "Dueño",
  manager: "Gerente",
  sales: "Vendedor",
  finance: "Administración",
  pdi: "Patio y Taller",
  legal: "Trámites",
};

export function AuditView({ state }: AuditViewProps) {
  const [categoryFilter, setCategoryFilter] = useState<"all" | AuditCategory>(
    "all"
  );
  const [roleFilter, setRoleFilter] = useState<"all" | UserRole>("all");
  const [query, setQuery] = useState("");

  const filteredLogs = useMemo(() => {
    const q = query.trim().toLowerCase();
    return state.auditLogs.filter((ev) => {
      if (categoryFilter !== "all" && ev.category !== categoryFilter) {
        return false;
      }
      if (roleFilter !== "all" && ev.actorRole !== roleFilter) {
        return false;
      }
      if (!q) return true;
      return (
        ev.action.toLowerCase().includes(q) ||
        ev.actorName.toLowerCase().includes(q) ||
        ev.entityId.toLowerCase().includes(q) ||
        ev.previousValue.toLowerCase().includes(q) ||
        ev.newValue.toLowerCase().includes(q)
      );
    });
  }, [categoryFilter, query, roleFilter, state.auditLogs]);

  const resetFilters = () => {
    setCategoryFilter("all");
    setRoleFilter("all");
    setQuery("");
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-xl font-bold tracking-tight text-slate-900">
          Historial de cambios y movimientos
        </h1>
        <p className="text-xs text-slate-500">
          Registro automático de cambios de precio, aprobaciones, apartados,
          pagos confirmados y entregas. No se puede editar ni borrar.
        </p>
      </div>

      {/* Buscador y Filtros */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-4 space-y-3">
        <div className="grid gap-3 md:grid-cols-3">
          <label className="relative block">
            <Search className="pointer-events-none absolute top-3.5 left-3 h-4 w-4 text-slate-400" />
            <input
              type="search"
              placeholder="Buscar por acción, persona o vehículo..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 pr-3 pl-9 text-xs text-slate-900 focus:border-slate-900 focus:bg-white focus:outline-none"
            />
          </label>

          <select
            aria-label="Filtrar por tipo de movimiento"
            value={categoryFilter}
            onChange={(e) =>
              setCategoryFilter(e.target.value as "all" | AuditCategory)
            }
            className="min-h-[44px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-slate-800"
          >
            <option value="all">Todos los movimientos</option>
            {AUDIT_CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>

          <select
            aria-label="Filtrar por cargo"
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value as "all" | UserRole)}
            className="min-h-[44px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-slate-800"
          >
            <option value="all">Todos los cargos</option>
            {(Object.keys(ROLE_LABEL) as UserRole[]).map((role) => (
              <option key={role} value={role}>
                {ROLE_LABEL[role]}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck className="h-4 w-4 text-emerald-600" />
            Solo lectura: cada movimiento queda guardado con fecha, hora y
            responsable.
          </span>
          <span className="font-mono font-semibold text-slate-800">
            {filteredLogs.length} de {state.auditLogs.length} registros
          </span>
        </div>
      </div>

      {filteredLogs.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-200 bg-white p-10 text-center space-y-3">
          <History className="mx-auto h-7 w-7 text-slate-400" />
          <div className="text-sm font-semibold text-slate-800">
            No encontramos movimientos con esa búsqueda
          </div>
          <button
            type="button"
            onClick={resetFilters}
            className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-800"
          >
            Limpiar filtros
          </button>
        </div>
      ) : (
        <>
          {/* Celular (<768px): Tarjetas limpias */}
          <div className="grid grid-cols-1 gap-3 md:hidden">
            {filteredLogs.map((ev) => (
              <article
                key={ev.id}
                className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 space-y-2 text-xs"
              >
                <div className="flex items-start justify-between gap-2">
                  <span
                    className={`rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${
                      AUDIT_CATEGORY_BADGE[ev.category] ??
                      "border-slate-300 bg-slate-100 text-slate-700"
                    }`}
                  >
                    {ev.category}
                  </span>
                  <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                    {ev.createdAt.slice(0, 10)} · {ev.createdAt.slice(11, 16)}
                  </span>
                </div>

                <div className="font-bold text-slate-900">{ev.action}</div>

                <div className="text-[11px] text-slate-600">
                  {ev.actorName} ({ROLE_LABEL[ev.actorRole]}) ·{" "}
                  <span className="font-mono font-semibold">{ev.entityId}</span>
                </div>

                <div className="rounded-xl bg-slate-50 px-3 py-2 text-[11px]">
                  <span className="text-slate-500">{ev.previousValue}</span>
                  <span className="mx-1.5 text-slate-400">→</span>
                  <span className="font-semibold text-slate-900">
                    {ev.newValue}
                  </span>
                </div>
              </article>
            ))}
          </div>

          {/* Tablet / PC (>=768px): Tabla legible */}
          <div className="hidden md:block overflow-x-auto rounded-2xl border border-slate-200 bg-white">
            <table className="w-full border-collapse text-left">
              <caption className="sr-only">
                Registro de movimientos y cambios del concesionario
              </caption>
              <thead className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3.5">Fecha y hora</th>
                  <th className="px-4 py-3.5">Área</th>
                  <th className="px-4 py-3.5">Responsable</th>
                  <th className="px-4 py-3.5">Movimiento</th>
                  <th className="px-4 py-3.5">Referencia</th>
                  <th className="px-4 py-3.5">Cambio realizado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filteredLogs.map((ev) => (
                  <tr key={ev.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3.5 font-mono text-[11px] text-slate-600 tabular-nums">
                      <div>{ev.createdAt.slice(0, 10)}</div>
                      <div className="text-slate-400">
                        {ev.createdAt.slice(11, 16)}
                      </div>
                    </td>
                    <td className="px-4 py-3.5">
                      <span
                        className={`inline-flex rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${
                          AUDIT_CATEGORY_BADGE[ev.category] ??
                          "border-slate-300 bg-slate-100 text-slate-700"
                        }`}
                      >
                        {ev.category}
                      </span>
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="font-semibold text-slate-900">
                        {ev.actorName}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {ROLE_LABEL[ev.actorRole]}
                      </div>
                    </td>
                    <td className="px-4 py-3.5 font-medium text-slate-900">
                      {ev.action}
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="text-[11px] text-slate-500">
                        {ev.entityType}
                      </div>
                      <div className="font-mono font-semibold text-slate-800">
                        {ev.entityId}
                      </div>
                    </td>
                    <td className="px-4 py-3.5">
                      <span className="text-slate-500">{ev.previousValue}</span>
                      <span className="mx-1.5 text-slate-400">→</span>
                      <span className="font-semibold text-slate-900">
                        {ev.newValue}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
