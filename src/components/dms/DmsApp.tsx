"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { AlertCircle, CheckCircle2, X } from "lucide-react";
import { NativeDialog } from "@/components/NativeDialog";
import { formatUsd } from "@/lib/dms/money";
import { visibleModulesForRole } from "@/lib/dms/rbac";
import { dmsRepository } from "@/lib/dms/repository";
import {
  evaluateDeliveryGate,
  getAgingAlertLevel,
  getLeadInactivityHours,
  getPatioAgeDays,
} from "@/lib/dms/rules";
import {
  resetDmsDemoService,
  updatePricingPolicyService,
} from "@/lib/dms/service";
import {
  ROLE_PROFILES,
  type DmsModule,
  type UserRole,
} from "@/lib/dms/types";
import { AuditView } from "./AuditView";
import { CrmView } from "./CrmView";
import { DashboardView } from "./DashboardView";
import { DeliveryGateView } from "./DeliveryGateView";
import { DmsShell } from "./DmsShell";
import { FinanceView } from "./FinanceView";
import { InventoryView } from "./InventoryView";
import { QuoterView } from "./QuoterView";

export interface ModulePreset {
  crmView?: "lista" | "tablero";
  crmQuick?: "hoy" | "sin_respuesta" | "todos";
  focusLeadId?: string;
  inventoryTab?: "activos" | "entregados";
  inventoryAgingOnly?: boolean;
  focusVehicleId?: string;
  financeTab?:
    | "installments"
    | "paid_installments"
    | "payments"
    | "commissions"
    | "policy";
  installmentStatus?: "all" | "Vencida" | "Por vencer" | "Al día";
  deliveryTab?: "activa" | "entregados";
  focusOperationId?: string;
  focusPrepVehicleId?: string;
}

export interface RoleAlertItem {
  id: string;
  severity: "high" | "medium" | "info";
  badge: string;
  title: string;
  subtitle: string;
  module: DmsModule;
  preset?: ModulePreset;
  quoterVehicleId?: string;
  quoterLeadId?: string | null;
}

interface ToastState {
  id: number;
  message: string;
  isErr: boolean;
}

export function DmsApp() {
  const state = useSyncExternalStore(
    dmsRepository.subscribe,
    dmsRepository.getSnapshot,
    dmsRepository.getServerSnapshot
  );

  const [role, setRole] = useState<UserRole>("owner");
  const [selectedModule, setSelectedModule] = useState<DmsModule>("dashboard");
  const [modulePreset, setModulePreset] = useState<ModulePreset | null>(null);
  const [presetVersion, setPresetVersion] = useState(0);

  const [preselectedVehicleId, setPreselectedVehicleId] = useState<
    string | null
  >(null);
  const [preselectedLeadId, setPreselectedLeadId] = useState<string | null>(
    null
  );
  const [toast, setToast] = useState<ToastState | null>(null);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);

  const currentUser = ROLE_PROFILES[role];
  const visibleModules = useMemo(() => visibleModulesForRole(role), [role]);
  const activeModule: DmsModule = visibleModules.includes(selectedModule)
    ? selectedModule
    : "dashboard";

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => {
      setToast((prev) => (prev?.id === toast.id ? null : prev));
    }, 4500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const notify = (message: string, isErr = false) => {
    setToast({ id: Date.now(), message, isErr });
  };

  const roleAlerts = useMemo<RoleAlertItem[]>(() => {
    const items: RoleAlertItem[] = [];
    const opById = new Map(state.operations.map((o) => [o.id, o]));
    const vehById = new Map(state.vehicles.map((v) => [v.id, v]));

    if (role === "owner" || role === "manager" || role === "sales") {
      for (const lead of state.leads) {
        if (lead.stage === "Cerrado Ganado" || lead.stage === "Perdido") {
          continue;
        }
        if (
          role === "sales" &&
          currentUser.advisorId &&
          lead.advisorId !== currentUser.advisorId
        ) {
          continue;
        }
        const hours = getLeadInactivityHours(lead, state.referenceNowIso);
        if (hours >= 24) {
          const veh = lead.interestedVehicleId
            ? vehById.get(lead.interestedVehicleId)
            : undefined;
          items.push({
            id: `al-lead-${lead.id}`,
            severity: hours >= 36 ? "high" : "medium",
            badge: `Hace ${hours}h`,
            title: `${lead.customerName} sin respuesta`,
            subtitle: veh ? `${veh.brand} ${veh.model} · ${lead.stage}` : lead.stage,
            module: "crm",
            preset: {
              crmView: "lista",
              crmQuick: "sin_respuesta",
              focusLeadId: lead.id,
            },
          });
        }
      }
    }

    if (role === "owner" || role === "manager") {
      for (const req of state.discountRequests) {
        if (req.status !== "Pendiente") continue;
        const veh = vehById.get(req.vehicleId);
        items.push({
          id: `al-dsc-${req.id}`,
          severity: "medium",
          badge: `-${req.requestedPct}%`,
          title: `Descuento solicitado por ${req.advisorName}`,
          subtitle: veh
            ? `${veh.brand} ${veh.model} (${veh.stockCode}) · ${formatUsd(req.requestedPriceUsd)}`
            : formatUsd(req.requestedPriceUsd),
          module: "dashboard",
        });
      }
    }

    if (role === "sales" && currentUser.advisorId) {
      for (const req of state.discountRequests) {
        if (
          req.status === "Aprobada" &&
          req.advisorId === currentUser.advisorId
        ) {
          const veh = vehById.get(req.vehicleId);
          if (
            veh &&
            (veh.status === "Disponible" || veh.status === "Reservado")
          ) {
            items.push({
              id: `al-dsc-ok-${req.id}`,
              severity: "info",
              badge: `-${req.requestedPct}% aprobado`,
              title: `Descuento aprobado para ${veh.brand} ${veh.model}`,
              subtitle: `Toca para aplicarlo directo en el cotizador`,
              module: "quoter",
              quoterVehicleId: veh.id,
              quoterLeadId: req.leadId,
            });
          }
        }
      }
    }

    if (role === "owner" || role === "manager" || role === "finance") {
      for (const pay of state.payments) {
        if (pay.status !== "Pendiente de Verificación") continue;
        const op = opById.get(pay.operationId);
        if (op?.cancelledAt) continue;
        const isBank = pay.kind === "desembolso_bancario";
        items.push({
          id: `al-pay-${pay.id}`,
          severity: isBank ? "medium" : "high",
          badge: isBank ? "Banco" : "Por confirmar",
          title: isBank
            ? `Desembolso ${pay.bankEntityName ?? "bancario"} pendiente`
            : `Pago por confirmar: ${op?.customerName ?? pay.operationId}`,
          subtitle: `${formatUsd(pay.amountUsd)} · ${pay.method}`,
          module: "finance",
          preset: { financeTab: "payments" },
        });
      }

      for (const ins of state.installments) {
        if (ins.status !== "Vencida") continue;
        const op = opById.get(ins.operationId);
        if (op?.cancelledAt) continue;
        items.push({
          id: `al-ins-${ins.id}`,
          severity: "high",
          badge: "Vencida",
          title: `Cuota #${ins.number} vencida — ${op?.customerName ?? ins.operationId}`,
          subtitle: `${formatUsd(ins.amountUsd)} · Venció ${ins.dueDate}`,
          module: "finance",
          preset: { financeTab: "installments", installmentStatus: "Vencida" },
        });
      }
    }

    if (role === "owner" || role === "manager" || role === "pdi") {
      for (const v of state.vehicles) {
        const age = getPatioAgeDays(v, state.referenceNowIso);
        const level = getAgingAlertLevel(v, age);
        if (level !== "none") {
          items.push({
            id: `al-age-${v.id}`,
            severity: level === "red" ? "high" : "medium",
            badge: `${age} días`,
            title: `${v.brand} ${v.model} (${v.stockCode})`,
            subtitle:
              level === "red"
                ? "Prioridad urgente: más de 60 días en patio"
                : "Atención comercial: más de 45 días en patio",
            module: "inventory",
            preset: {
              inventoryTab: "activos",
              inventoryAgingOnly: true,
              focusVehicleId: v.id,
            },
          });
        }
      }
    }

    if (role === "pdi") {
      for (const pdi of state.pdiChecklists) {
        if (pdi.approved) continue;
        const veh = vehById.get(pdi.vehicleId);
        if (!veh || veh.status === "Entregado" || veh.status === "Disponible") {
          continue;
        }
        items.push({
          id: `al-pdi-${veh.id}`,
          severity: "medium",
          badge: "Taller",
          title: `Revisión pendiente: ${veh.brand} ${veh.model}`,
          subtitle: `${veh.stockCode} · ${veh.location}`,
          module: "delivery",
          preset: pdi.operationId
            ? { deliveryTab: "activa", focusOperationId: pdi.operationId }
            : { deliveryTab: "activa", focusPrepVehicleId: veh.id },
        });
      }
    }

    if (role === "legal") {
      for (const op of state.operations) {
        if (op.deliveredAt || op.cancelledAt) continue;
        const veh = vehById.get(op.vehicleId);
        if (!veh || veh.status !== "Vendido (En Trámite)") continue;
        const pdi = state.pdiChecklists.find((p) => p.vehicleId === veh.id);
        const legal = state.legalDossiers.find((l) => l.operationId === op.id);
        const gate = evaluateDeliveryGate(op, state.payments, pdi, legal);
        items.push({
          id: `al-leg-${op.id}`,
          severity: gate.canDeliver ? "info" : "medium",
          badge: gate.canDeliver ? "Listo" : `${gate.legalCompletedCount}/5 docs`,
          title: `${op.customerName} · ${veh.brand} ${veh.model}`,
          subtitle: gate.canDeliver
            ? "Todo aprobado para emitir Acta de Entrega"
            : `Trámites pendientes (${op.id})`,
          module: "delivery",
          preset: { deliveryTab: "activa", focusOperationId: op.id },
        });
      }
    }

    return items;
  }, [
    currentUser.advisorId,
    role,
    state.discountRequests,
    state.installments,
    state.leads,
    state.legalDossiers,
    state.operations,
    state.payments,
    state.pdiChecklists,
    state.referenceNowIso,
    state.vehicles,
  ]);

  const alertCount = roleAlerts.length;

  const handleRoleChange = (nextRole: UserRole) => {
    setRole(nextRole);
    const nextAllowed = visibleModulesForRole(nextRole);
    if (!nextAllowed.includes(activeModule)) {
      setSelectedModule("dashboard");
    }
    notify(`Ahora ves el sistema como: ${ROLE_PROFILES[nextRole].title}.`);
  };

  const handleModuleChange = (mod: DmsModule, preset?: ModulePreset) => {
    if (mod !== "quoter") {
      setPreselectedVehicleId(null);
      setPreselectedLeadId(null);
    }
    if (preset) {
      setModulePreset(preset);
      setPresetVersion((v) => v + 1);
    } else {
      setModulePreset(null);
    }
    setSelectedModule(mod);
  };

  const handleSelectAlert = (item: RoleAlertItem) => {
    if (item.quoterVehicleId) {
      setPreselectedVehicleId(item.quoterVehicleId);
      setPreselectedLeadId(item.quoterLeadId ?? null);
      setModulePreset(null);
      setSelectedModule("quoter");
      return;
    }
    handleModuleChange(item.module, item.preset);
  };

  const handleGoToQuoterFromInventory = (vehicleId: string) => {
    setPreselectedVehicleId(vehicleId);
    setPreselectedLeadId(null);
    setModulePreset(null);
    setSelectedModule("quoter");
  };

  const handleGoToQuoterFromCrm = (
    vehicleId: string | null,
    leadId: string
  ) => {
    setPreselectedVehicleId(vehicleId);
    setPreselectedLeadId(leadId);
    setModulePreset(null);
    setSelectedModule("quoter");
  };

  const handleUpdateExchangeRate = (nextRate: string) => {
    try {
      updatePricingPolicyService(currentUser, {
        exchangeRateLocalPerUsd: nextRate,
      });
      notify(
        `Tasa del día actualizada a ${nextRate} ${state.policy.localCurrencyLabel}/USD.`
      );
    } catch (err) {
      notify(
        err instanceof Error ? err.message : "No se pudo cambiar la tasa.",
        true
      );
    }
  };

  const confirmResetExampleData = () => {
    resetDmsDemoService();
    setPreselectedVehicleId(null);
    setPreselectedLeadId(null);
    setModulePreset(null);
    setPresetVersion((v) => v + 1);
    setConfirmResetOpen(false);
    notify("Se restauraron los datos de ejemplo.");
  };

  return (
    <>
      <DmsShell
        dealershipName={state.dealershipName}
        city={state.city}
        exchangeRate={state.policy.exchangeRateLocalPerUsd}
        currencyLabel={state.policy.localCurrencyLabel}
        currentUser={currentUser}
        onRoleChange={handleRoleChange}
        activeModule={activeModule}
        onModuleChange={(m) => handleModuleChange(m)}
        alertCount={alertCount}
        alerts={roleAlerts}
        onSelectAlert={handleSelectAlert}
        onUpdateExchangeRate={handleUpdateExchangeRate}
        onResetExampleData={() => setConfirmResetOpen(true)}
      >
        {activeModule === "dashboard" && (
          <DashboardView
            state={state}
            currentUser={currentUser}
            onNavigate={handleModuleChange}
            onGoToQuoter={handleGoToQuoterFromInventory}
            onNotify={notify}
          />
        )}

        {activeModule === "inventory" && (
          <InventoryView
            key={`inv-${presetVersion}`}
            state={state}
            currentUser={currentUser}
            initialPreset={modulePreset}
            onGoToQuoter={handleGoToQuoterFromInventory}
            onNotify={notify}
          />
        )}

        {activeModule === "crm" && (
          <CrmView
            key={`crm-${presetVersion}`}
            state={state}
            currentUser={currentUser}
            initialPreset={modulePreset}
            onGoToQuoter={handleGoToQuoterFromCrm}
            onNotify={notify}
          />
        )}

        {activeModule === "quoter" && (
          <QuoterView
            key={`${preselectedVehicleId ?? "none"}-${preselectedLeadId ?? "none"}`}
            state={state}
            currentUser={currentUser}
            preselectedVehicleId={preselectedVehicleId}
            preselectedLeadId={preselectedLeadId}
            onNavigate={handleModuleChange}
            onNotify={notify}
          />
        )}

        {activeModule === "finance" && (
          <FinanceView
            key={`fin-${presetVersion}`}
            state={state}
            currentUser={currentUser}
            initialPreset={modulePreset}
            onNotify={notify}
            onRequestResetExampleData={() => setConfirmResetOpen(true)}
          />
        )}

        {activeModule === "delivery" && (
          <DeliveryGateView
            key={`del-${presetVersion}`}
            state={state}
            currentUser={currentUser}
            initialPreset={modulePreset}
            onNotify={notify}
          />
        )}

        {activeModule === "audit" && <AuditView state={state} />}
      </DmsShell>

      <NativeDialog
        open={confirmResetOpen}
        onClose={() => setConfirmResetOpen(false)}
        title="¿Restaurar los datos de ejemplo?"
        subtitle="Volverás a la información inicial con vehículos, clientes, pagos y movimientos de ejemplo."
        maxWidthClass="md:max-w-md"
      >
        <div className="flex justify-end gap-2">
          <button
            type="button"
            autoFocus
            onClick={() => setConfirmResetOpen(false)}
            className="min-h-[44px] rounded-xl border border-slate-300 px-4 text-xs font-semibold text-slate-700"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={confirmResetExampleData}
            className="min-h-[44px] rounded-xl bg-slate-900 px-4 text-xs font-semibold text-white hover:bg-slate-800"
          >
            Restaurar datos de ejemplo
          </button>
        </div>
      </NativeDialog>

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`print:hidden fixed right-4 z-50 flex max-w-md items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs font-semibold shadow-lg md:bottom-5 ${
            activeModule === "quoter" ? "bottom-36" : "bottom-20"
          } ${
            toast.isErr
              ? "border-rose-300 bg-rose-50 text-rose-900"
              : "border-slate-800 bg-slate-900 text-white"
          }`}
        >
          {toast.isErr ? (
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
          ) : (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
          )}
          <span className="flex-1">{toast.message}</span>
          <button
            type="button"
            aria-label="Cerrar aviso"
            onClick={() => setToast(null)}
            className="rounded p-1 opacity-75 hover:opacity-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </>
  );
}
