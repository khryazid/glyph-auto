"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { AlertCircle, CheckCircle2, X } from "lucide-react";
import { NativeDialog } from "@/components/NativeDialog";
import { visibleModulesForRole } from "@/lib/dms/rbac";
import { dmsRepository } from "@/lib/dms/repository";
import {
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
  inventoryTab?: "activos" | "entregados";
  inventoryAgingOnly?: boolean;
  financeTab?:
    | "installments"
    | "paid_installments"
    | "payments"
    | "commissions"
    | "policy";
  deliveryTab?: "activa" | "entregados";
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

  const alertCount = useMemo(() => {
    let count = 0;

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
      if (
        (role === "owner" || role === "manager" || role === "sales") &&
        getLeadInactivityHours(lead, state.referenceNowIso) >= 24
      ) {
        count += 1;
      }
    }

    if (role === "owner" || role === "manager" || role === "pdi") {
      for (const v of state.vehicles) {
        const age = getPatioAgeDays(v, state.referenceNowIso);
        if (getAgingAlertLevel(v, age) !== "none") {
          count += 1;
        }
      }
    }

    if (role === "owner" || role === "manager") {
      count += state.discountRequests.filter(
        (d) => d.status === "Pendiente"
      ).length;
    }

    if (role === "owner" || role === "manager" || role === "finance") {
      count += state.installments.filter((i) => i.status === "Vencida").length;
      count += state.payments.filter(
        (p) => p.status === "Pendiente de Verificación"
      ).length;
    }

    if (role === "legal") {
      count += state.vehicles.filter(
        (v) => v.status === "Vendido (En Trámite)"
      ).length;
    }

    return count;
  }, [
    currentUser.advisorId,
    role,
    state.discountRequests,
    state.installments,
    state.leads,
    state.payments,
    state.referenceNowIso,
    state.vehicles,
  ]);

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
        onUpdateExchangeRate={handleUpdateExchangeRate}
        onResetExampleData={() => setConfirmResetOpen(true)}
      >
        {activeModule === "dashboard" && (
          <DashboardView
            state={state}
            currentUser={currentUser}
            onNavigate={handleModuleChange}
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
