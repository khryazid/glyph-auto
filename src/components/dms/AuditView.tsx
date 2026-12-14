"use client";

import { useMemo, useRef, useState } from "react";
import { Download, History, Search, ShieldCheck, Upload } from "lucide-react";
import { canManagePricingPolicy } from "@/lib/dms/rbac";
import { dmsRepository } from "@/lib/dms/repository";
import type {
  AuditCategory,
  DmsState,
  UserProfile,
  UserRole,
} from "@/lib/dms/types";

interface AuditViewProps {
  state: DmsState;
  currentUser: UserProfile;
  onNotify: (msg: string, isErr?: boolean) => void;
}

const AUDIT_CATEGORIES: AuditCategory[] = [
  "Entrega",
  "Pago",
  "Descuento",
  "Precio",
  "Reserva",
  "Estado Vehículo",
  "CRM",
  "PDI",
  "Gestoría",
  "Política",
];

const CATEGORY_BADGE: Record<AuditCategory, string> = {
  Entrega: "border-emerald-300 bg-emerald-100 text-emerald-800",
  Pago: "border-sky-300 bg-sky-100 text-sky-800",
  Descuento: "border-amber-300 bg-amber-100 text-amber-800",
  Precio: "border-indigo-300 bg-indigo-100 text-indigo-800",
  Reserva: "border-cyan-300 bg-cyan-100 text-cyan-800",
  "Estado Vehículo": "border-orange-300 bg-orange-100 text-orange-800",
  CRM: "border-violet-300 bg-violet-100 text-violet-800",
  PDI: "border-lime-300 bg-lime-100 text-lime-800",
  Gestoría: "border-teal-300 bg-teal-100 text-teal-800",
  Política: "border-zinc-300 bg-zinc-100 text-zinc-800",
};

const ROLE_LABEL: Record<UserRole, string> = {
  owner: "Dueño",
  manager: "Gerente",
  sales: "Ventas",
  finance: "Finanzas",
  pdi: "Patio / PDI",
  legal: "Gestoría",
};

export function AuditView({ state, currentUser, onNotify }: AuditViewProps) {
  const [categoryFilter, setCategoryFilter] = useState<"all" | AuditCategory>(
    "all"
  );
  const [roleFilter, setRoleFilter] = useState<"all" | UserRole>("all");
  const [query, setQuery] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);

  const canBackup = canManagePricingPolicy(currentUser.role);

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

  const handleExportJson = () => {
    const raw = dmsRepository.exportJson();
    const blob = new Blob([raw], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `glyph-auto-respaldo-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(url);
    onNotify("Respaldo JSON exportado correctamente.");
  };

  const handleImportJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      dmsRepository.importJson(text);
      onNotify("Respaldo JSON restaurado en la sesión local.");
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "Archivo JSON no válido.",
        true
      );
    } finally {
      e.target.value = "";
    }
  };

  return (
    <div className="space-y-6">
      {/* Cabecera */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-display text-xl font-bold tracking-tight text-zinc-900">
            Bitácora de Auditoría Inmutable y Trazabilidad
          </h2>
          <p className="text-sm text-zinc-500">
            Registro cronológico anti-fraude de precios, aprobaciones,
            reservas, pagos verificados y entregas autorizadas.
          </p>
        </div>

        {canBackup && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExportJson}
              className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3 py-2 text-xs font-semibold text-zinc-800 hover:bg-zinc-50"
            >
              <Download className="h-3.5 w-3.5" />
              Exportar JSON
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3 py-2 text-xs font-semibold text-zinc-800 hover:bg-zinc-50"
            >
              <Upload className="h-3.5 w-3.5" />
              Importar Respaldo
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              onChange={handleImportJson}
              className="sr-only"
            />
          </div>
        )}
      </div>

      {/* Filtros */}
      <div className="rounded-2xl border border-zinc-200 bg-white p-4 space-y-3">
        <div className="grid gap-3 md:grid-cols-3">
          <label className="relative block">
            <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-zinc-400" />
            <input
              type="search"
              placeholder="Buscar por acción, actor, entidad o valor..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="w-full rounded-xl border border-zinc-200 bg-zinc-50 py-2 pr-3 pl-9 text-xs text-zinc-900 focus:border-zinc-900 focus:bg-white focus:outline-none"
            />
          </label>

          <select
            aria-label="Filtrar por categoría"
            value={categoryFilter}
            onChange={(e) =>
              setCategoryFilter(e.target.value as "all" | AuditCategory)
            }
            className="rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs text-zinc-800"
          >
            <option value="all">Todas las categorías</option>
            {AUDIT_CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>

          <select
            aria-label="Filtrar por rol"
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value as "all" | UserRole)}
            className="rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs text-zinc-800"
          >
            <option value="all">Todos los roles</option>
            {(Object.keys(ROLE_LABEL) as UserRole[]).map((role) => (
              <option key={role} value={role}>
                {ROLE_LABEL[role]}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center justify-between text-xs text-zinc-500">
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
            Eventos de solo lectura: no pueden eliminarse ni editarse en
            operación.
          </span>
          <span className="font-mono font-semibold text-zinc-800">
            {filteredLogs.length} de {state.auditLogs.length} evento(s)
          </span>
        </div>
      </div>

      {/* Tabla de Bitácora */}
      <div className="table-wrapper rounded-2xl border border-zinc-200 bg-white">
        <table>
          <caption className="sr-only">
            Bitácora inmutable de eventos críticos del concesionario
          </caption>
          <thead>
            <tr>
              <th>Fecha / Hora</th>
              <th>Categoría</th>
              <th>Actor (Rol)</th>
              <th>Acción</th>
              <th>Entidad</th>
              <th>Valor Anterior → Nuevo</th>
            </tr>
          </thead>
          <tbody>
            {filteredLogs.map((ev) => (
              <tr key={ev.id}>
                <td
                  data-label="Fecha / Hora"
                  className="font-mono text-[11px] text-zinc-600 tabular-nums"
                >
                  <div>{ev.createdAt.slice(0, 10)}</div>
                  <div className="text-zinc-400">
                    {ev.createdAt.slice(11, 19)} UTC
                  </div>
                </td>
                <td data-label="Categoría">
                  <span
                    className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                      CATEGORY_BADGE[ev.category]
                    }`}
                  >
                    {ev.category}
                  </span>
                </td>
                <td data-label="Actor (Rol)">
                  <div className="text-xs font-semibold text-zinc-900">
                    {ev.actorName}
                  </div>
                  <div className="text-[11px] text-zinc-500">
                    {ROLE_LABEL[ev.actorRole]}
                  </div>
                </td>
                <td data-label="Acción" className="text-xs font-medium text-zinc-900">
                  {ev.action}
                </td>
                <td data-label="Entidad">
                  <div className="text-[11px] text-zinc-500">
                    {ev.entityType}
                  </div>
                  <div className="font-mono text-xs font-semibold text-zinc-800">
                    {ev.entityId}
                  </div>
                </td>
                <td data-label="Anterior → Nuevo" className="text-xs">
                  <span className="text-zinc-500">{ev.previousValue}</span>
                  <span className="mx-1.5 text-zinc-400">→</span>
                  <span className="font-semibold text-zinc-900">
                    {ev.newValue}
                  </span>
                </td>
              </tr>
            ))}
            {filteredLogs.length === 0 && (
              <tr>
                <td
                  colSpan={6}
                  className="py-10 text-center text-xs text-zinc-500"
                >
                  <History className="mx-auto mb-2 h-5 w-5 text-zinc-400" />
                  No hay eventos de auditoría que coincidan con la búsqueda.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
