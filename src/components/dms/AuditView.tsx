"use client";

import { useMemo, useRef, useState } from "react";
import { History, Search, ShieldCheck } from "lucide-react";
import { ListPaginationBar } from "@/components/ListPaginationBar";
import { formatAuditEntityRef, pluralize } from "@/lib/dms/format";
import {
  consultarHistorialCambios,
  type RangoHistorial,
} from "@/lib/dms/queries";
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

const AUDIT_PAGE_LIMIT = 25;

export function AuditView({ state }: AuditViewProps) {
  const [rangoDias, setRangoDias] = useState<RangoHistorial>(7);
  const [categoryFilter, setCategoryFilter] = useState<"all" | AuditCategory>(
    "all"
  );
  const [roleFilter, setRoleFilter] = useState<"all" | UserRole>("all");
  const [query, setQuery] = useState("");
  const [pagina, setPagina] = useState(1);
  const [mobileBatches, setMobileBatches] = useState(1);
  const topRef = useRef<HTMLDivElement>(null);

  const desktopPage = useMemo(
    () =>
      consultarHistorialCambios(state, {
        busqueda: query,
        filtros: {
          rangoDias,
          categoria: categoryFilter,
          cargo: roleFilter,
        },
        pagina,
        limitePorPagina: AUDIT_PAGE_LIMIT,
      }),
    [state, query, rangoDias, categoryFilter, roleFilter, pagina]
  );

  const mobileBatch = useMemo(
    () =>
      consultarHistorialCambios(state, {
        busqueda: query,
        filtros: {
          rangoDias,
          categoria: categoryFilter,
          cargo: roleFilter,
        },
        pagina: 1,
        limitePorPagina: AUDIT_PAGE_LIMIT * mobileBatches,
      }),
    [state, query, rangoDias, categoryFilter, roleFilter, mobileBatches]
  );

  const resetPaging = () => {
    setPagina(1);
    setMobileBatches(1);
  };

  const resetFilters = () => {
    setRangoDias("todo");
    setCategoryFilter("all");
    setRoleFilter("all");
    setQuery("");
    resetPaging();
  };

  return (
    <div ref={topRef} className="space-y-6 scroll-mt-20">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-xl font-bold tracking-tight text-slate-900">
            Historial de cambios y movimientos
          </h1>
          <p className="text-xs text-slate-500">
            Registro automático de cambios de precio, aprobaciones, apartados,
            pagos confirmados y entregas. No se puede editar ni borrar.
          </p>
        </div>

        <div className="flex items-center gap-1.5">
          {(
            [
              { id: 7, label: "Últimos 7 días" },
              { id: 30, label: "30 días" },
              { id: "todo", label: "Todo" },
            ] as const
          ).map((pill) => (
            <button
              key={String(pill.id)}
              type="button"
              onClick={() => {
                setRangoDias(pill.id);
                resetPaging();
              }}
              className={`min-h-[38px] rounded-xl px-3 text-xs font-semibold transition-colors ${
                rangoDias === pill.id
                  ? "bg-slate-900 text-white"
                  : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              {pill.label}
            </button>
          ))}
        </div>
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
              onChange={(e) => {
                setQuery(e.target.value);
                resetPaging();
              }}
              className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 pr-3 pl-9 text-xs text-slate-900 focus:border-slate-900 focus:bg-white focus:outline-none"
            />
          </label>

          <select
            aria-label="Filtrar por área"
            value={categoryFilter}
            onChange={(e) => {
              setCategoryFilter(e.target.value as "all" | AuditCategory);
              resetPaging();
            }}
            className="min-h-[44px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-slate-800"
          >
            <option value="all">Todas las áreas</option>
            {AUDIT_CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>

          <select
            aria-label="Filtrar por cargo"
            value={roleFilter}
            onChange={(e) => {
              setRoleFilter(e.target.value as "all" | UserRole);
              resetPaging();
            }}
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
          <span className="font-semibold text-slate-800 tabular-nums">
            {pluralize(
              desktopPage.totalRegistros,
              "movimiento encontrado",
              "movimientos encontrados"
            )}
          </span>
        </div>
      </div>

      {desktopPage.totalRegistros === 0 ? (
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
            Ver todo el historial
          </button>
        </div>
      ) : (
        <>
          {/* Celular (<768px): Tarjetas limpias */}
          <div className="grid grid-cols-1 gap-3 md:hidden">
            {mobileBatch.elementos.map((ev) => {
              const ref = formatAuditEntityRef(ev, state);
              return (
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
                    <span className="text-[11px] text-slate-500 tabular-nums">
                      {ev.createdAt.slice(0, 10)} ·{" "}
                      {ev.createdAt.slice(11, 16)}
                    </span>
                  </div>

                  <div className="font-bold text-slate-900">{ev.action}</div>

                  <div className="text-[11px] text-slate-600">
                    {ev.actorName} ({ROLE_LABEL[ev.actorRole]}) ·{" "}
                    <strong className="text-slate-800">{ref.primary}</strong>
                    {ref.secondary ? ` (${ref.secondary})` : ""}
                  </div>

                  <div className="rounded-xl bg-slate-50 px-3 py-2 text-[11px]">
                    <span className="text-slate-500">{ev.previousValue}</span>
                    <span className="mx-1.5 text-slate-400">→</span>
                    <span className="font-semibold text-slate-900">
                      {ev.newValue}
                    </span>
                  </div>
                </article>
              );
            })}
          </div>

          {/* Tablet / PC (>=768px): 25 movimientos por página */}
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
                {desktopPage.elementos.map((ev) => {
                  const ref = formatAuditEntityRef(ev, state);
                  return (
                    <tr key={ev.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3.5 text-[11px] text-slate-600 tabular-nums whitespace-nowrap">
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
                        <div className="font-semibold text-slate-900">
                          {ref.primary}
                        </div>
                        {ref.secondary && (
                          <div className="text-[11px] text-slate-500">
                            {ref.secondary}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3.5">
                        <span className="text-slate-500">
                          {ev.previousValue}
                        </span>
                        <span className="mx-1.5 text-slate-400">→</span>
                        <span className="font-semibold text-slate-900">
                          {ev.newValue}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <ListPaginationBar
            paginaActual={desktopPage.paginaActual}
            totalPaginas={desktopPage.totalPaginas}
            totalRegistros={desktopPage.totalRegistros}
            limitePorPagina={AUDIT_PAGE_LIMIT}
            mostradosEnMovil={mobileBatch.elementos.length}
            etiqueta="movimientos"
            scrollTargetRef={topRef}
            onCambiarPagina={setPagina}
            onMostrarMasMovil={() => setMobileBatches((prev) => prev + 1)}
          />
        </>
      )}
    </div>
  );
}
