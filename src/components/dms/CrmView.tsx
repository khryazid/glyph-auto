"use client";

import { useMemo, useState } from "react";
import {
  Clock,
  Kanban,
  List,
  MessageCircle,
  Plus,
  Send,
} from "lucide-react";
import { canReassignLeads } from "@/lib/dms/rbac";
import { getLeadInactivityHours } from "@/lib/dms/rules";
import {
  addLeadInteractionService,
  createLeadService,
  moveLeadStageService,
  reassignLeadService,
} from "@/lib/dms/service";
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
import { NativeDialog } from "@/components/NativeDialog";

interface CrmViewProps {
  state: DmsState;
  currentUser: UserProfile;
  onGoToQuoter: (vehicleId: string | null, leadId: string) => void;
  onNotify: (msg: string, isErr?: boolean) => void;
}

const STAGE_STYLE: Record<LeadStage, string> = {
  "Nuevo Lead": "border-zinc-300 bg-zinc-50",
  Contactado: "border-sky-200 bg-sky-50/70",
  "Visita / Test Drive": "border-indigo-200 bg-indigo-50/70",
  Cotizado: "border-amber-200 bg-amber-50/70",
  Reservado: "border-emerald-300 bg-emerald-50/80",
  "Cerrado Ganado": "border-emerald-400 bg-emerald-100/70",
  Perdido: "border-red-200 bg-red-50/70",
};

export function CrmView({
  state,
  currentUser,
  onGoToQuoter,
  onNotify,
}: CrmViewProps) {
  const [viewMode, setViewMode] = useState<"kanban" | "lista">("kanban");
  const [advisorFilter, setAdvisorFilter] = useState<string>("Todos");
  const [selectedLeadId, setSelectedLeadId] = useState<string | null>(null);

  // Modal Motivo Obligatorio de Pérdida
  const [lossTargetLeadId, setLossTargetLeadId] = useState<string | null>(null);
  const [lossReason, setLossReason] = useState<LossReason>("Precio");

  // Modal Nuevo Lead
  const [createOpen, setCreateOpen] = useState(false);
  const [cName, setCName] = useState("");
  const [cPhone, setCPhone] = useState("");
  const [cEmail, setCEmail] = useState("");
  const [cSource, setCSource] = useState<"Showroom" | "Meta Ads" | "Referido" | "Web">(
    "Showroom"
  );
  const [cVehicleId, setCVehicleId] = useState<string>("VH-04");
  const [cNote, setCNote] = useState("");

  // Interacción en Detalle
  const [intChannel, setIntChannel] = useState<"WhatsApp" | "Llamada" | "Visita">(
    "WhatsApp"
  );
  const [intSummary, setIntSummary] = useState("");

  const scopedLeads = useMemo(() => {
    if (currentUser.role === "sales" && currentUser.advisorId) {
      return state.leads.filter((l) => l.advisorId === currentUser.advisorId);
    }
    if (advisorFilter !== "Todos") {
      return state.leads.filter((l) => l.advisorId === advisorFilter);
    }
    return state.leads;
  }, [state.leads, currentUser.role, currentUser.advisorId, advisorFilter]);

  const selectedLead = useMemo(
    () => scopedLeads.find((l) => l.id === selectedLeadId) ?? null,
    [scopedLeads, selectedLeadId]
  );

  const handleStageAttempt = (leadId: string, nextStage: LeadStage) => {
    if (nextStage === "Perdido") {
      setLossTargetLeadId(leadId);
      setLossReason("Precio");
      return;
    }
    try {
      moveLeadStageService(currentUser, leadId, nextStage);
      onNotify(`Lead movido a "${nextStage}".`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Error moviendo lead", true);
    }
  };

  const confirmLossStage = (e: React.FormEvent) => {
    e.preventDefault();
    if (!lossTargetLeadId) return;
    try {
      moveLeadStageService(currentUser, lossTargetLeadId, "Perdido", lossReason);
      onNotify(`Lead cerrado como Perdido (Motivo: ${lossReason}).`);
      setLossTargetLeadId(null);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Motivo requerido", true);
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
      onNotify("Nuevo lead registrado en el embudo comercial.");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Error creando lead", true);
    }
  };

  const handleAddInteraction = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedLead) return;
    try {
      addLeadInteractionService(currentUser, selectedLead.id, intChannel, intSummary);
      setIntSummary("");
      onNotify("Seguimiento registrado; contador 24h reiniciado.");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Error registrando seguimiento", true);
    }
  };

  const buildLeadWaUrl = (lead: Lead) => {
    const veh = state.vehicles.find((v) => v.id === lead.interestedVehicleId);
    const msg = `Hola ${lead.customerName}, te saluda ${currentUser.name} de ${state.dealershipName}. Seguimos atentos a tu consulta${veh ? ` sobre el ${veh.brand} ${veh.model} (${veh.year})` : ""}. ¿Te gustaría agendar una visita o recibir la cotización actualizada?`;
    const cleanPhone = lead.phone.replace(/\D/g, "");
    return `https://wa.me/${cleanPhone}?text=${encodeURIComponent(msg)}`;
  };

  return (
    <div className="space-y-5">
      <section className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-xs space-y-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h1 className="font-display text-lg font-bold text-zinc-900">
              CRM Comercial y Embudo de Ventas ({scopedLeads.length} leads)
            </h1>
            <p className="text-xs text-zinc-500">
              {currentUser.role === "sales"
                ? `Mostrando exclusivamente tus prospectos asignados (${currentUser.name}).`
                : "Supervisión completa de equipo, seguimiento >24h y reasignación."}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {currentUser.role !== "sales" && (
              <select
                aria-label="Filtrar leads por asesor"
                value={advisorFilter}
                onChange={(e) => setAdvisorFilter(e.target.value)}
                className="rounded-xl border border-zinc-200 bg-[#f4f3ef] px-3 py-2 text-xs font-semibold"
              >
                <option value="Todos">Todos los asesores</option>
                {ADVISORS.map((adv) => (
                  <option key={adv.id} value={adv.id}>
                    {adv.name}
                  </option>
                ))}
              </select>
            )}

            <div className="inline-flex rounded-xl border border-zinc-200 bg-[#f4f3ef] p-1">
              <button
                type="button"
                onClick={() => setViewMode("kanban")}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold ${
                  viewMode === "kanban" ? "bg-[#18181b] text-white" : "text-zinc-600"
                }`}
              >
                <Kanban className="h-3.5 w-3.5" />
                <span>Kanban</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode("lista")}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold ${
                  viewMode === "lista" ? "bg-[#18181b] text-white" : "text-zinc-600"
                }`}
              >
                <List className="h-3.5 w-3.5" />
                <span>Lista</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#ff8400] px-3.5 py-2 text-xs font-bold text-zinc-950 hover:bg-[#e97800]"
            >
              <Plus className="h-4 w-4" />
              <span>Nuevo Lead</span>
            </button>
          </div>
        </div>

        {/* Vista Kanban */}
        {viewMode === "kanban" ? (
          <div className="flex gap-3 overflow-x-auto pb-2">
            {LEAD_STAGES.map((stage) => {
              const colLeads = scopedLeads.filter((l) => l.stage === stage);
              return (
                <div
                  key={stage}
                  className={`w-64 shrink-0 rounded-2xl border p-3 space-y-2.5 ${STAGE_STYLE[stage]}`}
                >
                  <div className="flex items-center justify-between text-xs font-bold text-zinc-900">
                    <span>{stage}</span>
                    <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-bold">
                      {colLeads.length}
                    </span>
                  </div>

                  <div className="space-y-2">
                    {colLeads.map((lead) => {
                      const inactiveHours = getLeadInactivityHours(
                        lead,
                        state.referenceNowIso
                      );
                      const veh = state.vehicles.find(
                        (v) => v.id === lead.interestedVehicleId
                      );
                      const adv = ADVISORS.find((a) => a.id === lead.advisorId);

                      return (
                        <article
                          key={lead.id}
                          className="rounded-xl border border-zinc-200 bg-white p-3 shadow-2xs space-y-2 text-xs"
                        >
                          <div className="flex items-start justify-between gap-1.5">
                            <button
                              type="button"
                              onClick={() => setSelectedLeadId(lead.id)}
                              className="text-left font-bold text-zinc-900 hover:underline"
                            >
                              {lead.customerName}
                            </button>
                            {inactiveHours > 24 && (
                              <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-red-100 px-1.5 py-0.5 text-[10px] font-bold text-red-700">
                                <Clock className="h-2.5 w-2.5" />
                                {inactiveHours}h
                              </span>
                            )}
                          </div>

                          <div className="text-[11px] text-zinc-500">
                            {veh ? `${veh.stockCode} · ${veh.brand} ${veh.model}` : "Sin unidad asignada"}
                          </div>

                          <div className="flex items-center justify-between text-[10px] text-zinc-500">
                            <span>{lead.source}</span>
                            <span>{adv?.name.split(" ")[0]}</span>
                          </div>

                          {lead.stage === "Perdido" && lead.lossReason && (
                            <div className="rounded bg-red-50 px-2 py-1 text-[10px] font-semibold text-red-800">
                              Motivo: {lead.lossReason}
                            </div>
                          )}

                          <div className="flex items-center justify-between gap-1.5 border-t border-zinc-100 pt-2">
                            <select
                              aria-label={`Etapa de ${lead.customerName}`}
                              value={lead.stage}
                              onChange={(e) =>
                                handleStageAttempt(lead.id, e.target.value as LeadStage)
                              }
                              className="w-full rounded-lg border border-zinc-200 bg-[#fafafa] px-2 py-1 text-[10px] font-semibold"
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
                              aria-label={`WhatsApp a ${lead.customerName}`}
                              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                            >
                              <MessageCircle className="h-3.5 w-3.5" />
                            </a>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          /* Vista Lista */
          <div
            tabIndex={0}
            role="region"
            aria-labelledby="crm-table-caption"
            className="table-wrapper rounded-xl border border-zinc-200"
          >
            <table>
              <caption id="crm-table-caption" className="sr-only">
                Listado de prospectos en embudo comercial
              </caption>
              <thead>
                <tr className="border-b border-zinc-200 text-left text-[11px] font-semibold uppercase tracking-wide text-zinc-500">
                  <th className="px-3 py-3">Cliente</th>
                  <th className="px-3 py-3">Vehículo Interés</th>
                  <th className="px-3 py-3">Asesor</th>
                  <th className="px-3 py-3">Seguimiento</th>
                  <th className="px-3 py-3">Etapa</th>
                  <th className="px-3 py-3 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 text-xs">
                {scopedLeads.map((lead) => {
                  const inactiveHours = getLeadInactivityHours(
                    lead,
                    state.referenceNowIso
                  );
                  const veh = state.vehicles.find(
                    (v) => v.id === lead.interestedVehicleId
                  );
                  const adv = ADVISORS.find((a) => a.id === lead.advisorId);

                  return (
                    <tr key={lead.id} className="hover:bg-zinc-50/70">
                      <th className="px-3 py-3 text-left font-normal">
                        <div className="font-bold text-zinc-900">{lead.customerName}</div>
                        <div className="text-[11px] text-zinc-500">
                          {lead.phone} · {lead.source}
                        </div>
                      </th>
                      <td data-label="Vehículo Interés" className="px-3 py-3 text-zinc-700">
                        {veh ? `${veh.stockCode} · ${veh.brand} ${veh.model}` : "Por definir"}
                      </td>
                      <td data-label="Asesor" className="px-3 py-3 text-zinc-700">
                        {adv?.name}
                      </td>
                      <td data-label="Seguimiento" className="px-3 py-3">
                        {inactiveHours > 24 ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-bold text-red-700">
                            <Clock className="h-3 w-3" />
                            Sin contacto {inactiveHours}h
                          </span>
                        ) : (
                          <span className="text-[11px] text-emerald-700 font-medium">
                            Al día
                          </span>
                        )}
                      </td>
                      <td data-label="Etapa" className="px-3 py-3">
                        <select
                          aria-label={`Cambiar etapa de ${lead.customerName}`}
                          value={lead.stage}
                          onChange={(e) =>
                            handleStageAttempt(lead.id, e.target.value as LeadStage)
                          }
                          className="rounded-lg border border-zinc-300 bg-white px-2 py-1 text-[11px] font-semibold"
                        >
                          {LEAD_STAGES.map((st) => (
                            <option key={st} value={st}>
                              {st}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td data-label="Acciones" className="px-3 py-3 text-right">
                        <div className="inline-flex gap-1.5">
                          <button
                            type="button"
                            onClick={() => setSelectedLeadId(lead.id)}
                            className="rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold"
                          >
                            Historial
                          </button>
                          <a
                            href={buildLeadWaUrl(lead)}
                            target="_blank"
                            rel="noreferrer"
                            className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-800"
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
        )}
      </section>

      {/* Dialog Detalle de Lead e Interacciones */}
      <NativeDialog
        open={Boolean(selectedLead)}
        onClose={() => setSelectedLeadId(null)}
        title={selectedLead ? `${selectedLead.customerName} (${selectedLead.id})` : "Lead"}
        subtitle={
          selectedLead
            ? `${selectedLead.phone} · ${selectedLead.email || "Sin correo"} · Origen: ${selectedLead.source}`
            : undefined
        }
      >
        {selectedLead && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-[#f4f3ef] p-3.5">
              {canReassignLeads(currentUser.role) ? (
                <label className="text-xs">
                  <span className="block font-semibold text-zinc-600">
                    Reasignar Asesor (Gerencia / Dirección)
                  </span>
                  <select
                    value={selectedLead.advisorId}
                    onChange={(e) => {
                      try {
                        reassignLeadService(currentUser, selectedLead.id, e.target.value);
                        onNotify("Lead reasignado y registrado en Auditoría.");
                      } catch (err) {
                        onNotify(err instanceof Error ? err.message : "Error", true);
                      }
                    }}
                    className="mt-1 rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-xs font-semibold"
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
                  <span className="text-zinc-500">Etapa actual:</span>{" "}
                  <strong>{selectedLead.stage}</strong>
                </div>
              )}

              <div className="flex flex-wrap gap-2">
                <a
                  href={buildLeadWaUrl(selectedLead)}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800"
                >
                  <MessageCircle className="h-3.5 w-3.5" />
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
                  className="rounded-xl bg-[#ff8400] px-3.5 py-2 text-xs font-bold text-zinc-950"
                >
                  Cotizar Unidad
                </button>
              </div>
            </div>

            <form
              onSubmit={handleAddInteraction}
              className="rounded-xl border border-zinc-200 bg-[#fafafa] p-3.5 space-y-2.5"
            >
              <h3 className="text-xs font-bold text-zinc-900">
                Registrar Nuevo Seguimiento
              </h3>
              <div className="flex flex-col gap-2 sm:flex-row">
                <select
                  aria-label="Canal de interacción"
                  value={intChannel}
                  onChange={(e) =>
                    setIntChannel(e.target.value as "WhatsApp" | "Llamada" | "Visita")
                  }
                  className="rounded-xl border border-zinc-300 bg-white px-3 py-2 text-xs font-semibold"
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
                  placeholder="Resumen de conversación o próximo paso..."
                  className="field-control flex-1 rounded-xl border border-zinc-300 bg-white px-3 py-2 text-xs"
                />
                <button
                  type="submit"
                  className="inline-flex items-center justify-center gap-1 rounded-xl bg-[#18181b] px-4 py-2 text-xs font-semibold text-white"
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>Guardar</span>
                </button>
              </div>
            </form>

            <div className="space-y-2">
              <h3 className="text-xs font-bold uppercase tracking-wide text-zinc-500">
                Historial Cronológico ({selectedLead.interactions.length})
              </h3>
              {selectedLead.interactions.map((item) => (
                <div
                  key={item.id}
                  className="rounded-xl border border-zinc-200 bg-white p-3 text-xs"
                >
                  <div className="flex justify-between text-[11px] font-semibold text-zinc-500">
                    <span>
                      {item.channel} · {item.actorName}
                    </span>
                    <span className="font-mono">{item.createdAt.slice(0, 16).replace("T", " ")}</span>
                  </div>
                  <p className="mt-1 text-zinc-800">{item.summary}</p>
                </div>
              ))}
            </div>
          </div>
        )}
      </NativeDialog>

      {/* Dialog Motivo Obligatorio al mover a Perdido */}
      <NativeDialog
        open={Boolean(lossTargetLeadId)}
        onClose={() => setLossTargetLeadId(null)}
        title="Motivo Obligatorio de Cierre Perdido"
        subtitle="Regla anti-error: ningún lead puede pasar a Perdido sin registrar el motivo para analítica gerencial."
        maxWidthClass="max-w-md"
      >
        <form onSubmit={confirmLossStage} className="space-y-4">
          <label className="block text-xs">
            <span className="font-semibold text-zinc-700">Motivo de Pérdida *</span>
            <select
              required
              value={lossReason}
              onChange={(e) => setLossReason(e.target.value as LossReason)}
              className="mt-1 w-full rounded-xl border border-zinc-300 bg-white px-3 py-2 text-xs font-semibold"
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
              className="rounded-xl border border-zinc-300 px-4 py-2 text-xs font-semibold text-zinc-700"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="rounded-xl bg-red-600 px-4 py-2 text-xs font-bold text-white hover:bg-red-700"
            >
              Confirmar Cierre Perdido
            </button>
          </div>
        </form>
      </NativeDialog>

      {/* Dialog Nuevo Lead */}
      <NativeDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Registrar Nuevo Lead"
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={handleCreateLead} className="grid gap-3 sm:grid-cols-2">
          <label className="text-xs sm:col-span-2">
            <span className="font-semibold text-zinc-700">Nombre Completo *</span>
            <input
              required
              minLength={2}
              value={cName}
              onChange={(e) => setCName(e.target.value)}
              className="field-control mt-1 w-full rounded-xl border border-zinc-300 px-3 py-2 text-xs"
            />
          </label>
          <label className="text-xs">
            <span className="font-semibold text-zinc-700">Teléfono / WhatsApp *</span>
            <input
              required
              minLength={6}
              value={cPhone}
              onChange={(e) => setCPhone(e.target.value)}
              placeholder="+58 414-..."
              className="field-control mt-1 w-full rounded-xl border border-zinc-300 px-3 py-2 text-xs"
            />
          </label>
          <label className="text-xs">
            <span className="font-semibold text-zinc-700">Correo</span>
            <input
              type="email"
              value={cEmail}
              onChange={(e) => setCEmail(e.target.value)}
              className="mt-1 w-full rounded-xl border border-zinc-300 px-3 py-2 text-xs"
            />
          </label>
          <label className="text-xs">
            <span className="font-semibold text-zinc-700">Origen</span>
            <select
              value={cSource}
              onChange={(e) =>
                setCSource(
                  e.target.value as "Showroom" | "Meta Ads" | "Referido" | "Web"
                )
              }
              className="mt-1 w-full rounded-xl border border-zinc-300 bg-white px-3 py-2 text-xs"
            >
              <option value="Showroom">Showroom</option>
              <option value="Meta Ads">Meta Ads</option>
              <option value="Referido">Referido</option>
              <option value="Web">Web</option>
            </select>
          </label>
          <label className="text-xs">
            <span className="font-semibold text-zinc-700">Unidad de Interés</span>
            <select
              value={cVehicleId}
              onChange={(e) => setCVehicleId(e.target.value)}
              className="mt-1 w-full rounded-xl border border-zinc-300 bg-white px-3 py-2 text-xs"
            >
              {state.vehicles
                .filter((v) => v.status !== "Entregado")
                .map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.stockCode} · {v.brand} {v.model}
                  </option>
                ))}
            </select>
          </label>
          <label className="text-xs sm:col-span-2">
            <span className="font-semibold text-zinc-700">Nota inicial</span>
            <textarea
              rows={2}
              value={cNote}
              onChange={(e) => setCNote(e.target.value)}
              className="mt-1 w-full rounded-xl border border-zinc-300 p-2.5 text-xs"
            />
          </label>
          <div className="sm:col-span-2 flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="rounded-xl border border-zinc-300 px-4 py-2 text-xs font-semibold text-zinc-700"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="rounded-xl bg-[#ff8400] px-5 py-2 text-xs font-bold text-zinc-950"
            >
              Guardar Lead
            </button>
          </div>
        </form>
      </NativeDialog>
    </div>
  );
}
