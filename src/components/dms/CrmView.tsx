"use client";

import { useMemo, useRef, useState } from "react";
import {
  Clock,
  LayoutGrid,
  List,
  MessageCircle,
  Plus,
  Search,
  Send,
  Users,
} from "lucide-react";
import { HorizontalScrollStrip } from "@/components/HorizontalScrollStrip";
import { ListPaginationBar } from "@/components/ListPaginationBar";
import { NativeDialog } from "@/components/NativeDialog";
import { SlideOverDrawer } from "@/components/SlideOverDrawer";
import {
  consultarClientesLista,
  consultarClientesTableroPorEtapa,
} from "@/lib/dms/queries";
import { canReassignLeads } from "@/lib/dms/rbac";
import { getLeadInactivityHours } from "@/lib/dms/rules";
import {
  addLeadInteractionService,
  createLeadService,
  moveLeadStageService,
  reassignLeadService,
  updateLeadInterestedVehicleService,
} from "@/lib/dms/service";
import {
  LEAD_STAGE_BADGE,
  LEAD_STAGE_CARD_STYLE,
} from "@/lib/dms/statusStyles";
import {
  ADVISORS,
  LEAD_STAGES,
  LOSS_REASONS,
  type DmsState,
  type Lead,
  type LeadStage,
  type LossReason,
  type UserProfile,
} from "@/lib/dms/types";
import type { ModulePreset } from "./DmsApp";

interface CrmViewProps {
  state: DmsState;
  currentUser: UserProfile;
  initialPreset?: ModulePreset | null;
  onGoToQuoter: (vehicleId: string | null, leadId: string) => void;
  onNotify: (msg: string, isErr?: boolean) => void;
}

const LISTA_PAGE_LIMIT = 20;
const BOARD_COL_LIMIT = 10;

const STAGE_SHORT_LABEL: Record<LeadStage, string> = {
  "Nuevo interesado": "Nuevos",
  Contactado: "Contactados",
  "Visita / Prueba de manejo": "Visita",
  Cotizado: "Cotizados",
  Reservado: "Apartados",
  "Cerrado Ganado": "Cerrados",
  Perdido: "Perdidos",
};

export function CrmView({
  state,
  currentUser,
  initialPreset,
  onGoToQuoter,
  onNotify,
}: CrmViewProps) {
  const [viewMode, setViewMode] = useState<"auto" | "tablero" | "lista">(
    initialPreset?.crmView ?? "auto"
  );
  const [mobileBoardStage, setMobileBoardStage] = useState<LeadStage | "Todas">(
    "Todas"
  );
  const [rapido, setRapido] = useState<"hoy" | "sin_respuesta" | "todos">(
    initialPreset?.crmQuick ?? "todos"
  );
  const [advisorFilter, setAdvisorFilter] = useState<string>("Todos");
  const [search, setSearch] = useState("");
  const [pagina, setPagina] = useState(1);
  const [mobileBatches, setMobileBatches] = useState(1);
  const [stageBatches, setStageBatches] = useState<Record<string, number>>({});
  const [selectedLeadId, setSelectedLeadId] = useState<string | null>(
    initialPreset?.focusLeadId ?? null
  );
  const listTopRef = useRef<HTMLElement>(null);

  const [lossTargetLeadId, setLossTargetLeadId] = useState<string | null>(null);
  const [lossReason, setLossReason] = useState<LossReason>("Precio");

  const [createOpen, setCreateOpen] = useState(false);
  const [cName, setCName] = useState("");
  const [cPhone, setCPhone] = useState("");
  const [cEmail, setCEmail] = useState("");
  const [cSource, setCSource] = useState<
    "Sala de ventas" | "Redes sociales" | "Referido" | "Web"
  >("Sala de ventas");
  const [cVehicleId, setCVehicleId] = useState<string>("VH-04");
  const [cNote, setCNote] = useState("");

  const [intChannel, setIntChannel] = useState<
    "WhatsApp" | "Llamada" | "Visita"
  >("WhatsApp");
  const [intSummary, setIntSummary] = useState("");

  // Consultas paginadas preparadas para BD real
  const desktopLista = useMemo(
    () =>
      consultarClientesLista(state, currentUser, {
        busqueda: search,
        filtros: {
          rapido,
          asesorId: advisorFilter,
        },
        pagina,
        limitePorPagina: LISTA_PAGE_LIMIT,
      }),
    [state, currentUser, search, rapido, advisorFilter, pagina]
  );

  const mobileLista = useMemo(
    () =>
      consultarClientesLista(state, currentUser, {
        busqueda: search,
        filtros: {
          rapido,
          asesorId: advisorFilter,
        },
        pagina: 1,
        limitePorPagina: LISTA_PAGE_LIMIT * mobileBatches,
      }),
    [state, currentUser, search, rapido, advisorFilter, mobileBatches]
  );

  const tableroPorEtapa = useMemo(() => {
    return Object.fromEntries(
      LEAD_STAGES.map((stage) => [
        stage,
        consultarClientesTableroPorEtapa(state, currentUser, stage, {
          filtros: {
            asesorId: advisorFilter,
            ultimosDias:
              stage === "Cerrado Ganado" || stage === "Perdido" ? 30 : 0,
          },
          pagina: 1,
          limitePorPagina: BOARD_COL_LIMIT * (stageBatches[stage] ?? 1),
        }),
      ])
    ) as Record<LeadStage, ReturnType<typeof consultarClientesTableroPorEtapa>>;
  }, [state, currentUser, advisorFilter, stageBatches]);

  const selectedLead = useMemo(
    () => state.leads.find((l) => l.id === selectedLeadId) ?? null,
    [state.leads, selectedLeadId]
  );

  const resetPaging = () => {
    setPagina(1);
    setMobileBatches(1);
  };

  const resetListaFilters = () => {
    setAdvisorFilter("Todos");
    setRapido("todos");
    setSearch("");
    resetPaging();
  };

  const handleStageAttempt = (leadId: string, nextStage: LeadStage) => {
    if (nextStage === "Perdido") {
      setLossTargetLeadId(leadId);
      setLossReason("Precio");
      return;
    }
    try {
      moveLeadStageService(currentUser, leadId, nextStage);
      onNotify(`Cliente actualizado a "${nextStage}".`);
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "No se pudo cambiar la etapa.",
        true
      );
    }
  };

  const confirmLossStage = (e: React.FormEvent) => {
    e.preventDefault();
    if (!lossTargetLeadId) return;
    try {
      moveLeadStageService(
        currentUser,
        lossTargetLeadId,
        "Perdido",
        lossReason
      );
      onNotify(`Cliente cerrado como Perdido (${lossReason}).`);
      setLossTargetLeadId(null);
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "Selecciona un motivo.",
        true
      );
    }
  };

  const handleCreateLead = (e: React.FormEvent) => {
    e.preventDefault();
    try {
      createLeadService(currentUser, {
        customerName: cName,
        phone: cPhone,
        email: cEmail,
        source: cSource,
        interestedVehicleId: cVehicleId || null,
        initialNote: cNote,
      });
      setCName("");
      setCPhone("");
      setCEmail("");
      setCNote("");
      setCreateOpen(false);
      onNotify("Nuevo cliente registrado en seguimiento.");
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "No se pudo registrar el cliente.",
        true
      );
    }
  };

  const handleAddInteraction = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedLead) return;
    try {
      addLeadInteractionService(
        currentUser,
        selectedLead.id,
        intChannel,
        intSummary
      );
      setIntSummary("");
      onNotify("Nota de seguimiento guardada.");
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "Error al guardar el seguimiento.",
        true
      );
    }
  };

  const buildLeadWaUrl = (lead: Lead) => {
    const veh = state.vehicles.find((v) => v.id === lead.interestedVehicleId);
    const msg = `Hola ${lead.customerName}, te saluda ${currentUser.name} de ${state.dealershipName}. Seguimos atentos a tu consulta${veh ? ` sobre el ${veh.brand} ${veh.model} (${veh.year})` : ""}. ¿Te gustaría agendar una visita o recibir tu cotización actualizada?`;
    const cleanPhone = lead.phone.replace(/\D/g, "");
    return `https://wa.me/${cleanPhone}?text=${encodeURIComponent(msg)}`;
  };

  return (
    <div className="space-y-5 min-w-0">
      <section
        ref={listTopRef}
        className="min-w-0 scroll-mt-20 rounded-2xl border border-slate-200/80 bg-white p-4 sm:p-5 space-y-4"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="font-display text-lg font-bold text-slate-900">
              Seguimiento de clientes ({desktopLista.totalRegistros})
            </h1>
            <p className="text-xs text-slate-500">
              {currentUser.role === "sales"
                ? `Mostrando solo tus clientes asignados (${currentUser.name}).`
                : "Organiza cada cliente desde el primer contacto hasta la entrega."}
            </p>
          </div>

          <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center">
            <div className="flex w-full rounded-xl border border-slate-200 bg-slate-100 p-1 sm:inline-flex sm:w-auto">
              <button
                type="button"
                onClick={() => setViewMode("tablero")}
                className={`inline-flex min-h-[38px] flex-[1.55] sm:flex-none items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 sm:px-3 text-xs font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400/60 ${
                  viewMode === "tablero"
                    ? "bg-white text-slate-900 shadow-2xs"
                    : viewMode === "auto"
                      ? "text-slate-600 md:bg-white md:text-slate-900 md:shadow-2xs"
                      : "text-slate-600"
                }`}
              >
                <LayoutGrid className="h-3.5 w-3.5 shrink-0" />
                <span>Tablero de ventas</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode("lista")}
                className={`inline-flex min-h-[38px] flex-1 sm:flex-none items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 sm:px-3 text-xs font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400/60 ${
                  viewMode === "lista"
                    ? "bg-white text-slate-900 shadow-2xs"
                    : viewMode === "auto"
                      ? "bg-white text-slate-900 shadow-2xs md:bg-transparent md:text-slate-600 md:shadow-none"
                      : "text-slate-600"
                }`}
              >
                <List className="h-3.5 w-3.5 shrink-0" />
                <span>Lista</span>
              </button>
            </div>

            <div className="flex w-full items-center gap-2 sm:w-auto">
              {currentUser.role !== "sales" && (
                <select
                  aria-label="Filtrar por vendedor"
                  value={advisorFilter}
                  onChange={(e) => {
                    setAdvisorFilter(e.target.value);
                    resetPaging();
                  }}
                  className="min-h-[44px] min-w-0 flex-1 sm:flex-none rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-slate-700"
                >
                  <option value="Todos">Todos los vendedores</option>
                  {ADVISORS.map((adv) => (
                    <option key={adv.id} value={adv.id}>
                      {adv.name}
                    </option>
                  ))}
                </select>
              )}

              <button
                type="button"
                onClick={() => setCreateOpen(true)}
                className={`inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-4 text-xs font-semibold text-white hover:bg-slate-800 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400/60 ${
                  currentUser.role === "sales" ? "w-full sm:w-auto" : ""
                }`}
              >
                <Plus className="h-4 w-4" />
                <span>Nuevo cliente</span>
              </button>
            </div>
          </div>
        </div>

        {/* Barra de búsqueda y filtros rápidos para Vista Lista (en móvil 'auto' muestra Lista por defecto) */}
        <div
          className={
            viewMode === "lista"
              ? "block"
              : viewMode === "auto"
                ? "block md:hidden"
                : "hidden"
          }
        >
          <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
            <div className="relative flex-1 lg:max-w-sm">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                aria-label="Buscar cliente por nombre, teléfono o etapa"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  resetPaging();
                }}
                placeholder="Buscar cliente, teléfono o etapa..."
                className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 text-xs focus:border-slate-900 focus:bg-white focus:outline-none"
              />
            </div>

            <HorizontalScrollStrip className="flex items-center gap-1.5 overflow-x-auto pr-8 pb-0.5 md:flex-wrap md:overflow-visible md:pr-0">
              {(
                [
                  { id: "hoy", label: "Para atender hoy" },
                  { id: "sin_respuesta", label: "Sin respuesta (+24h)" },
                  { id: "todos", label: "Todos" },
                ] as const
              ).map((pill) => (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => {
                    setRapido(pill.id);
                    resetPaging();
                  }}
                  className={`min-h-[38px] shrink-0 whitespace-nowrap rounded-xl px-3 text-xs font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400/60 ${
                    rapido === pill.id
                      ? "bg-slate-900 text-white"
                      : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                  }`}
                >
                  {pill.label}
                </button>
              ))}
            </HorizontalScrollStrip>
          </div>
        </div>

        {/* Vista Tablero de ventas (visible siempre en >=768px si es auto o tablero, y en móvil si elige Tablero) */}
        <div
          className={
            viewMode === "tablero"
              ? "block space-y-3"
              : viewMode === "auto"
                ? "hidden md:block space-y-3"
                : "hidden"
          }
        >
          {/* Pastillas horizontales de etapa en móvil cuando el usuario abre Tablero */}
          <HorizontalScrollStrip className="flex items-center gap-1.5 overflow-x-auto pr-8 pb-1 md:hidden">
            <button
              type="button"
              onClick={() => setMobileBoardStage("Todas")}
              className={`min-h-[38px] shrink-0 whitespace-nowrap rounded-xl px-3 text-xs font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400/60 ${
                mobileBoardStage === "Todas"
                  ? "bg-slate-900 text-white"
                  : "bg-slate-100 text-slate-700"
              }`}
            >
              Todas
            </button>
            {LEAD_STAGES.map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setMobileBoardStage(st)}
                className={`min-h-[38px] shrink-0 whitespace-nowrap rounded-xl px-3 text-xs font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400/60 ${
                  mobileBoardStage === st
                    ? "bg-slate-900 text-white"
                    : "bg-slate-100 text-slate-700"
                }`}
              >
                {STAGE_SHORT_LABEL[st]} ({tableroPorEtapa[st].totalRegistros})
              </button>
            ))}
          </HorizontalScrollStrip>

          <div className="flex flex-col gap-3 md:flex-row md:overflow-x-auto subtle-scrollbar pb-3">
            {LEAD_STAGES.map((stage) => {
              const colQuery = tableroPorEtapa[stage];
              const colLeads = colQuery.elementos;
              const quedanCol = Math.max(
                0,
                colQuery.totalRegistros - colLeads.length
              );
              const isClosed30d =
                stage === "Cerrado Ganado" || stage === "Perdido";
              const hiddenOnMobile =
                mobileBoardStage !== "Todas" && mobileBoardStage !== stage;

              return (
                <div
                  key={stage}
                  className={`${
                    hiddenOnMobile ? "hidden md:block" : "block"
                  } w-full md:w-[304px] shrink-0 rounded-2xl border p-3 space-y-2.5 ${LEAD_STAGE_CARD_STYLE[stage]}`}
                >
                  <div className="flex items-center justify-between gap-2 text-xs font-bold text-slate-900">
                    <div>
                      <span>{stage}</span>
                      {isClosed30d && (
                        <div className="text-[10px] font-normal text-slate-500">
                          Últimos 30 días
                        </div>
                      )}
                    </div>
                    <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-bold tabular-nums">
                      {colQuery.totalRegistros}
                    </span>
                  </div>

                  {colLeads.length === 0 ? (
                    <p className="rounded-xl border border-dashed border-slate-300/80 bg-white/50 p-3 text-center text-[11px] text-slate-500">
                      Sin clientes en esta etapa
                    </p>
                  ) : (
                    <div className="space-y-2.5">
                      {colLeads.map((lead) => {
                        const inactiveHours = getLeadInactivityHours(
                          lead,
                          state.referenceNowIso
                        );
                        const veh = state.vehicles.find(
                          (v) => v.id === lead.interestedVehicleId
                        );
                        const adv = ADVISORS.find(
                          (a) => a.id === lead.advisorId
                        );

                        return (
                          <article
                            key={lead.id}
                            className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-2xs space-y-2.5 text-xs"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <button
                                type="button"
                                onClick={() => setSelectedLeadId(lead.id)}
                                className="text-left font-bold text-slate-900 hover:underline"
                              >
                                {lead.customerName}
                              </button>
                              {inactiveHours > 24 && (
                                <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-semibold text-rose-700">
                                  <Clock className="h-2.5 w-2.5" />
                                  {inactiveHours}h sin respuesta
                                </span>
                              )}
                            </div>

                            <div className="text-[11px] text-slate-600">
                              {veh
                                ? `${veh.brand} ${veh.model} (${veh.stockCode})`
                                : "Por definir vehículo"}
                            </div>

                            <div className="flex items-center justify-between text-[11px] text-slate-500">
                              <span>{lead.source}</span>
                              <span>{adv?.name.split(" ")[0]}</span>
                            </div>

                            {lead.stage === "Perdido" && lead.lossReason && (
                              <div className="rounded-lg bg-rose-50 px-2.5 py-1.5 text-[11px] font-semibold text-rose-800">
                                Motivo: {lead.lossReason}
                              </div>
                            )}

                            <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-2">
                              <select
                                aria-label={`Etapa de ${lead.customerName}`}
                                value={lead.stage}
                                onChange={(e) =>
                                  handleStageAttempt(
                                    lead.id,
                                    e.target.value as LeadStage
                                  )
                                }
                                className="min-h-[40px] min-w-0 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-[11px] font-semibold text-slate-800"
                              >
                                {LEAD_STAGES.map((st) => (
                                  <option key={st} value={st}>
                                    {st}
                                  </option>
                                ))}
                              </select>

                              <a
                                href={buildLeadWaUrl(lead)}
                                target="_blank"
                                rel="noreferrer"
                                aria-label={`Escribir por WhatsApp a ${lead.customerName}`}
                                className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                              >
                                <MessageCircle className="h-4 w-4" />
                              </a>
                            </div>
                          </article>
                        );
                      })}

                      {quedanCol > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            setStageBatches((prev) => ({
                              ...prev,
                              [stage]: (prev[stage] ?? 1) + 1,
                            }))
                          }
                          className="min-h-[40px] w-full rounded-xl border border-slate-300 bg-white px-3 text-[11px] font-semibold text-slate-800 hover:bg-slate-50"
                        >
                          Mostrar más en esta etapa ({quedanCol})
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Vista Lista (visible siempre en <768px si es auto, o en ambas pantallas si elige Lista) */}
        <div
          className={
            viewMode === "lista"
              ? "block space-y-4"
              : viewMode === "auto"
                ? "block md:hidden space-y-4"
                : "hidden"
          }
        >
          {desktopLista.totalRegistros === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/70 p-8 text-center space-y-3">
            <Users className="mx-auto h-7 w-7 text-slate-400" />
            <div className="text-sm font-semibold text-slate-800">
              No hay clientes con ese filtro
            </div>
            <p className="text-xs text-slate-500">
              Limpia los filtros o registra un cliente interesado nuevo.
            </p>
            <div className="flex flex-wrap justify-center gap-2">
              <button
                type="button"
                onClick={resetListaFilters}
                className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-800"
              >
                Ver todos
              </button>
              <button
                type="button"
                onClick={() => setCreateOpen(true)}
                className="min-h-[44px] rounded-xl bg-slate-900 px-4 text-xs font-semibold text-white"
              >
                + Nuevo cliente
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* CELULAR (<768px): Tarjetas limpias */}
            <div className="grid grid-cols-1 gap-3 md:hidden">
              {mobileLista.elementos.map((lead) => {
                const inactiveHours = getLeadInactivityHours(
                  lead,
                  state.referenceNowIso
                );
                const veh = state.vehicles.find(
                  (v) => v.id === lead.interestedVehicleId
                );
                return (
                  <article
                    key={lead.id}
                    className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 space-y-2.5 text-xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate text-sm font-bold text-slate-900">
                          {lead.customerName}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {lead.phone} · {lead.source}
                        </div>
                      </div>
                      <span
                        className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${LEAD_STAGE_BADGE[lead.stage]}`}
                      >
                        {lead.stage}
                      </span>
                    </div>

                    <div className="text-slate-700">
                      {veh
                        ? `${veh.brand} ${veh.model} (${veh.stockCode})`
                        : "Por definir vehículo"}
                    </div>

                    {inactiveHours > 24 && (
                      <div className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2.5 py-1 text-[10px] font-semibold text-rose-700">
                        <Clock className="h-3 w-3" />
                        Sin contacto hace {inactiveHours} horas
                      </div>
                    )}

                    <div className="flex gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setSelectedLeadId(lead.id)}
                        className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-xl bg-slate-900 px-3 text-xs font-semibold text-white"
                      >
                        Ver ficha y seguimiento
                      </button>
                      <a
                        href={buildLeadWaUrl(lead)}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 text-xs font-semibold text-emerald-800"
                      >
                        <MessageCircle className="h-4 w-4" />
                        WhatsApp
                      </a>
                    </div>
                  </article>
                );
              })}
            </div>

            {/* TABLET Y PC (>=768px): 20 clientes por página */}
            <div className="hidden md:block overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full border-collapse text-left">
                <caption className="sr-only">
                  Lista de clientes interesados y su etapa de compra
                </caption>
                <thead className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-4 py-3.5">Cliente</th>
                    <th className="px-4 py-3.5">Vehículo de interés</th>
                    <th className="px-4 py-3.5">Vendedor</th>
                    <th className="px-4 py-3.5">Seguimiento</th>
                    <th className="px-4 py-3.5">Etapa</th>
                    <th className="px-4 py-3.5 text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs bg-white">
                  {desktopLista.elementos.map((lead) => {
                    const inactiveHours = getLeadInactivityHours(
                      lead,
                      state.referenceNowIso
                    );
                    const veh = state.vehicles.find(
                      (v) => v.id === lead.interestedVehicleId
                    );
                    const adv = ADVISORS.find((a) => a.id === lead.advisorId);

                    return (
                      <tr
                        key={lead.id}
                        className="hover:bg-slate-50/70 transition-colors"
                      >
                        <td className="px-4 py-3.5">
                          <button
                            type="button"
                            onClick={() => setSelectedLeadId(lead.id)}
                            className="text-left font-bold text-slate-900 hover:underline"
                          >
                            {lead.customerName}
                          </button>
                          <div className="text-[11px] text-slate-500">
                            {lead.phone} · {lead.source}
                          </div>
                        </td>
                        <td className="px-4 py-3.5 text-slate-700">
                          {veh
                            ? `${veh.brand} ${veh.model} (${veh.stockCode})`
                            : "Por definir"}
                        </td>
                        <td className="px-4 py-3.5 text-slate-700">
                          {adv?.name}
                        </td>
                        <td className="px-4 py-3.5">
                          {inactiveHours > 24 ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2.5 py-0.5 text-[10px] font-semibold text-rose-700">
                              <Clock className="h-3 w-3" />
                              Hace {inactiveHours}h
                            </span>
                          ) : (
                            <span className="text-[11px] text-emerald-700 font-semibold">
                              Al día
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3.5">
                          <select
                            aria-label={`Cambiar etapa de ${lead.customerName}`}
                            value={lead.stage}
                            onChange={(e) =>
                              handleStageAttempt(
                                lead.id,
                                e.target.value as LeadStage
                              )
                            }
                            className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-[11px] font-semibold"
                          >
                            {LEAD_STAGES.map((st) => (
                              <option key={st} value={st}>
                                {st}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="px-4 py-3.5 text-right">
                          <div className="inline-flex gap-1.5">
                            <button
                              type="button"
                              onClick={() => setSelectedLeadId(lead.id)}
                              className="min-h-[36px] rounded-lg border border-slate-200 bg-white px-3 text-[11px] font-semibold text-slate-800 hover:bg-slate-100"
                            >
                              Ver ficha
                            </button>
                            <a
                              href={buildLeadWaUrl(lead)}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex min-h-[36px] items-center rounded-lg border border-emerald-200 bg-emerald-50 px-3 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100"
                            >
                              WhatsApp
                            </a>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <ListPaginationBar
              paginaActual={desktopLista.paginaActual}
              totalPaginas={desktopLista.totalPaginas}
              totalRegistros={desktopLista.totalRegistros}
              limitePorPagina={LISTA_PAGE_LIMIT}
              mostradosEnMovil={mobileLista.elementos.length}
              etiqueta="clientes"
              scrollTargetRef={listTopRef}
              onCambiarPagina={setPagina}
              onMostrarMasMovil={() => setMobileBatches((prev) => prev + 1)}
            />
          </>
        )}
        </div>
      </section>

      {/* Panel lateral derecho / Hoja inferior: Ficha del cliente */}
      <SlideOverDrawer
        open={Boolean(selectedLead)}
        onClose={() => setSelectedLeadId(null)}
        title={selectedLead ? selectedLead.customerName : "Cliente"}
        subtitle={
          selectedLead
            ? `${selectedLead.phone} · ${selectedLead.email || "Sin correo"} · Llegó por ${selectedLead.source}`
            : undefined
        }
        footer={
          selectedLead ? (
            <div className="flex gap-2">
              <a
                href={buildLeadWaUrl(selectedLead)}
                target="_blank"
                rel="noreferrer"
                className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
              >
                <MessageCircle className="h-4 w-4" />
                <span>Abrir WhatsApp</span>
              </a>
              <button
                type="button"
                onClick={() => {
                  const vId = selectedLead.interestedVehicleId;
                  const lId = selectedLead.id;
                  setSelectedLeadId(null);
                  onGoToQuoter(vId, lId);
                }}
                className="min-h-[44px] flex-1 rounded-xl bg-slate-900 px-3.5 text-xs font-semibold text-white hover:bg-slate-800"
              >
                Cotizar vehículo
              </button>
            </div>
          ) : undefined
        }
      >
        {selectedLead && (
          <div className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                <label className="text-xs">
                  <span className="block font-semibold text-slate-600">
                    Etapa actual
                  </span>
                  <select
                    value={selectedLead.stage}
                    onChange={(e) =>
                      handleStageAttempt(
                        selectedLead.id,
                        e.target.value as LeadStage
                      )
                    }
                    className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold"
                  >
                    {LEAD_STAGES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="text-xs">
                  <span className="block font-semibold text-slate-600">
                    Vehículo de interés
                  </span>
                  <select
                    value={selectedLead.interestedVehicleId ?? ""}
                    onChange={(e) => {
                      try {
                        updateLeadInterestedVehicleService(
                          currentUser,
                          selectedLead.id,
                          e.target.value || null
                        );
                        onNotify("Vehículo de interés actualizado.");
                      } catch (err) {
                        onNotify(
                          err instanceof Error
                            ? err.message
                            : "No se pudo actualizar.",
                          true
                        );
                      }
                    }}
                    className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold"
                  >
                    <option value="">Por definir</option>
                    {state.vehicles
                      .filter((v) => v.status !== "Entregado")
                      .map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.brand} {v.model} ({v.stockCode})
                        </option>
                      ))}
                  </select>
                </label>
              </div>

              {selectedLead.stage === "Perdido" && selectedLead.lossReason && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-800">
                  Motivo de cierre perdido: {selectedLead.lossReason}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                {canReassignLeads(currentUser.role) ? (
                  <label className="text-xs w-full sm:w-auto">
                    <span className="block font-semibold text-slate-600">
                      Vendedor responsable
                    </span>
                    <select
                      value={selectedLead.advisorId}
                      onChange={(e) => {
                        try {
                          reassignLeadService(
                            currentUser,
                            selectedLead.id,
                            e.target.value
                          );
                          onNotify("Cliente reasignado a otro vendedor.");
                        } catch (err) {
                          onNotify(
                            err instanceof Error
                              ? err.message
                              : "Error al reasignar",
                            true
                          );
                        }
                      }}
                      className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold"
                    >
                      {ADVISORS.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <div className="text-xs">
                    <span className="text-slate-500">Vendedor asignado:</span>{" "}
                    <strong>
                      {ADVISORS.find((a) => a.id === selectedLead.advisorId)
                        ?.name ?? currentUser.name}
                    </strong>
                  </div>
                )}

                <span
                  className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold ${LEAD_STAGE_BADGE[selectedLead.stage]}`}
                >
                  {selectedLead.stage}
                </span>
              </div>

            <form
              onSubmit={handleAddInteraction}
              className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2.5"
            >
              <h3 className="text-xs font-bold text-slate-900">
                Anotar nuevo contacto con el cliente
              </h3>
              <div className="flex flex-col gap-2 sm:flex-row">
                <select
                  aria-label="Canal de contacto"
                  value={intChannel}
                  onChange={(e) =>
                    setIntChannel(
                      e.target.value as "WhatsApp" | "Llamada" | "Visita"
                    )
                  }
                  className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold"
                >
                  <option value="WhatsApp">WhatsApp</option>
                  <option value="Llamada">Llamada</option>
                  <option value="Visita">Visita</option>
                </select>
                <input
                  required
                  minLength={2}
                  value={intSummary}
                  onChange={(e) => setIntSummary(e.target.value)}
                  placeholder="¿Qué hablaron o cuál es el siguiente paso?"
                  className="field-control min-h-[44px] flex-1 rounded-xl border border-slate-300 bg-white px-3 text-xs"
                />
                <button
                  type="submit"
                  className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-4 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>Guardar</span>
                </button>
              </div>
            </form>

            <div className="space-y-2">
              <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">
                Conversaciones y visitas ({selectedLead.interactions.length})
              </h3>
              {selectedLead.interactions.map((item) => (
                <div
                  key={item.id}
                  className="rounded-xl border border-slate-200 bg-white p-3 text-xs"
                >
                  <div className="flex justify-between text-[11px] font-semibold text-slate-500">
                    <span>
                      {item.channel} · {item.actorName}
                    </span>
                    <span className="tabular-nums">
                      {item.createdAt.slice(0, 16).replace("T", " ")}
                    </span>
                  </div>
                  <p className="mt-1 text-slate-800">{item.summary}</p>
                </div>
              ))}
            </div>
          </div>
        )}
      </SlideOverDrawer>

      {/* Modal Motivo Obligatorio de Cierre Perdido */}
      <NativeDialog
        open={Boolean(lossTargetLeadId)}
        onClose={() => setLossTargetLeadId(null)}
        title="¿Por qué no se concretó esta venta?"
        subtitle="Indicar el motivo ayuda a mejorar precios y financiamiento del concesionario."
        maxWidthClass="md:max-w-md"
      >
        <form onSubmit={confirmLossStage} className="space-y-4">
          <label className="block text-xs">
            <span className="font-semibold text-slate-700">Motivo *</span>
            <select
              required
              value={lossReason}
              onChange={(e) => setLossReason(e.target.value as LossReason)}
              className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold"
            >
              {LOSS_REASONS.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </label>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setLossTargetLeadId(null)}
              className="min-h-[44px] rounded-xl border border-slate-300 px-4 text-xs font-semibold text-slate-700"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="min-h-[44px] rounded-xl bg-rose-600 px-4 text-xs font-semibold text-white hover:bg-rose-700"
            >
              Confirmar cierre
            </button>
          </div>
        </form>
      </NativeDialog>

      {/* Modal Nuevo Cliente */}
      <NativeDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Registrar cliente interesado"
        maxWidthClass="md:max-w-lg"
      >
        <form onSubmit={handleCreateLead} className="grid gap-3 sm:grid-cols-2">
          <label className="text-xs sm:col-span-2">
            <span className="font-semibold text-slate-700">
              Nombre completo *
            </span>
            <input
              required
              minLength={2}
              value={cName}
              onChange={(e) => setCName(e.target.value)}
              className="field-control mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 px-3 text-xs"
            />
          </label>
          <label className="text-xs">
            <span className="font-semibold text-slate-700">
              Teléfono / WhatsApp *
            </span>
            <input
              required
              minLength={6}
              value={cPhone}
              onChange={(e) => setCPhone(e.target.value)}
              placeholder="+58 414-..."
              className="field-control mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 px-3 text-xs"
            />
          </label>
          <label className="text-xs">
            <span className="font-semibold text-slate-700">Correo</span>
            <input
              type="email"
              value={cEmail}
              onChange={(e) => setCEmail(e.target.value)}
              className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 px-3 text-xs"
            />
          </label>
          <label className="text-xs">
            <span className="font-semibold text-slate-700">¿Cómo llegó?</span>
            <select
              value={cSource}
              onChange={(e) =>
                setCSource(
                  e.target.value as
                    | "Sala de ventas"
                    | "Redes sociales"
                    | "Referido"
                    | "Web"
                )
              }
              className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-xs"
            >
              <option value="Sala de ventas">Sala de ventas</option>
              <option value="Redes sociales">Redes sociales</option>
              <option value="Referido">Referido</option>
              <option value="Web">Web</option>
            </select>
          </label>
          <label className="text-xs">
            <span className="font-semibold text-slate-700">
              Vehículo de interés
            </span>
            <select
              value={cVehicleId}
              onChange={(e) => setCVehicleId(e.target.value)}
              className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-xs"
            >
              {state.vehicles
                .filter((v) => v.status !== "Entregado")
                .map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.brand} {v.model} ({v.stockCode})
                  </option>
                ))}
            </select>
          </label>
          <label className="text-xs sm:col-span-2">
            <span className="font-semibold text-slate-700">Nota inicial</span>
            <textarea
              rows={2}
              value={cNote}
              onChange={(e) => setCNote(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 p-2.5 text-xs"
            />
          </label>
          <div className="sm:col-span-2 flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="min-h-[44px] rounded-xl border border-slate-300 px-4 text-xs font-semibold text-slate-700"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="min-h-[44px] rounded-xl bg-slate-900 px-5 text-xs font-semibold text-white hover:bg-slate-800"
            >
              Guardar cliente
            </button>
          </div>
        </form>
      </NativeDialog>
    </div>
  );
}
