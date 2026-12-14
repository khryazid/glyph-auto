"use client";

import { useState, useSyncExternalStore } from "react";
import { useSearchParams } from "next/navigation";
import {
  getClientWorkspaceSnapshot,
  getServerWorkspaceSnapshot,
  subscribeWorkspace,
  updateWorkspace,
} from "@/lib/auto/storage";
import type { ActiveTab, DealerMode } from "@/lib/auto/types";
import { AutoShell } from "./AutoShell";
import { CajaView } from "./CajaView";
import { ConfigView } from "./ConfigView";
import { PatioView } from "./PatioView";
import { TallerView } from "./TallerView";
import { VentasView } from "./VentasView";

interface GlyphAutoWorkspaceProps {
  demoMode: boolean;
}

export function GlyphAutoWorkspace({ demoMode }: GlyphAutoWorkspaceProps) {
  const searchParams = useSearchParams();
  const modoParam = searchParams.get("modo");
  const clienteParam = searchParams.get("cliente")?.trim() ?? "";

  const state = useSyncExternalStore(
    subscribeWorkspace,
    getClientWorkspaceSnapshot,
    getServerWorkspaceSnapshot
  );

  const urlMode: DealerMode | null =
    modoParam === "motos" ? "motos" : modoParam === "autos" ? "autos" : null;

  const [modeOverride, setModeOverride] = useState<DealerMode | null>(null);
  const [activeTab, setActiveTab] = useState<ActiveTab>("patio");
  const [preselectedVehicleId, setPreselectedVehicleId] = useState<string | null>(null);

  const activeMode: DealerMode =
    modeOverride ?? urlMode ?? state.config.defaultMode;

  const dealerDisplayName =
    clienteParam && state.config.name === "Concesionario San Cristóbal"
      ? clienteParam
      : state.config.name;

  const handleGoToSale = (vehicleId: string) => {
    setPreselectedVehicleId(vehicleId);
    setActiveTab("ventas");
  };

  const handleUpdateBcvRate = (nextRate: string) => {
    updateWorkspace((prev) => ({
      ...prev,
      config: {
        ...prev.config,
        bcvRate: nextRate,
      },
    }));
  };

  return (
    <AutoShell
      config={state.config}
      dealerDisplayName={dealerDisplayName}
      activeMode={activeMode}
      onModeChange={setModeOverride}
      activeTab={activeTab}
      onTabChange={setActiveTab}
      onUpdateBcvRate={handleUpdateBcvRate}
      demoMode={demoMode}
    >
      {activeTab === "patio" && (
        <PatioView
          state={state}
          activeMode={activeMode}
          onGoToSale={handleGoToSale}
        />
      )}

      {activeTab === "ventas" && (
        <VentasView
          state={state}
          activeMode={activeMode}
          preselectedVehicleId={preselectedVehicleId}
          onClearPreselected={() => setPreselectedVehicleId(null)}
        />
      )}

      {activeTab === "taller" && (
        <TallerView state={state} activeMode={activeMode} />
      )}

      {activeTab === "caja" && <CajaView state={state} />}

      {activeTab === "config" && (
        <ConfigView
          state={state}
          demoMode={demoMode}
          onModeChange={setModeOverride}
        />
      )}
    </AutoShell>
  );
}
