"use client";

import { useRef, useState } from "react";
import {
  Check,
  CheckCircle2,
  Copy,
  Database,
  Download,
  RotateCcw,
  Upload,
} from "lucide-react";
import {
  exportWorkspaceJson,
  importWorkspaceJson,
  resetWorkspace,
  updateWorkspace,
} from "@/lib/auto/storage";
import type { AutoWorkspaceState, DealerMode } from "@/lib/auto/types";
import { NativeDialog } from "./NativeDialog";

interface ConfigViewProps {
  state: AutoWorkspaceState;
  demoMode: boolean;
  onModeChange: (mode: DealerMode) => void;
}

export function ConfigView({ state, demoMode, onModeChange }: ConfigViewProps) {
  const [name, setName] = useState(state.config.name);
  const [rif, setRif] = useState(state.config.rif);
  const [city, setCity] = useState(state.config.city);
  const [whatsappPhone, setWhatsappPhone] = useState(state.config.whatsappPhone);
  const [defaultMode, setDefaultMode] = useState<DealerMode>(state.config.defaultMode);
  const [bcvRate, setBcvRate] = useState(state.config.bcvRate);
  const [copRate, setCopRate] = useState(state.config.copRate);
  const [notice, setNotice] = useState<{ type: "ok" | "err"; text: string } | null>(
    null
  );

  // Generador de link personalizado
  const [prospectName, setProspectName] = useState("AutoMotors Los Andes");
  const [prospectMode, setProspectMode] = useState<DealerMode>("autos");
  const [copied, setCopied] = useState(false);

  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleSaveConfig = (e: React.FormEvent) => {
    e.preventDefault();
    const bcvNum = Number(bcvRate);
    const copNum = Number(copRate);
    if (!Number.isFinite(bcvNum) || bcvNum <= 0 || !Number.isFinite(copNum) || copNum <= 0) {
      setNotice({ type: "err", text: "Las tasas BCV y COP deben ser mayores a 0." });
      return;
    }

    updateWorkspace((prev) => ({
      ...prev,
      config: {
        name: name.trim() || prev.config.name,
        rif: rif.trim(),
        city: city.trim() || "San Cristóbal, Táchira",
        whatsappPhone: whatsappPhone.trim(),
        defaultMode,
        bcvRate: bcvNum.toFixed(2),
        copRate: String(Math.round(copNum)),
      },
    }));
    onModeChange(defaultMode);
    setNotice({
      type: "ok",
      text: "Configuración y tasas actualizadas en todo el sistema.",
    });
  };

  const generatedDemoUrl = `https://auto.glyphagency.tech/?modo=${prospectMode}&cliente=${encodeURIComponent(
    prospectName.trim() || "Concesionario"
  )}`;

  const handleCopyDemoLink = async () => {
    try {
      await navigator.clipboard.writeText(generatedDemoUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setNotice({
        type: "err",
        text: "No se pudo copiar automáticamente; copia el enlace manualmente.",
      });
    }
  };

  const handleExport = () => {
    const json = exportWorkspaceJson(state);
    const blob = new Blob([json], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `glyph-auto-respaldo-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const loaded = importWorkspaceJson(text);
      setName(loaded.config.name);
      setRif(loaded.config.rif);
      setCity(loaded.config.city);
      setWhatsappPhone(loaded.config.whatsappPhone);
      setDefaultMode(loaded.config.defaultMode);
      setBcvRate(loaded.config.bcvRate);
      setCopRate(loaded.config.copRate);
      setNotice({ type: "ok", text: "Respaldo JSON importado correctamente." });
    } catch (err) {
      setNotice({
        type: "err",
        text: err instanceof Error ? err.message : "No se pudo importar el respaldo.",
      });
    } finally {
      e.target.value = "";
    }
  };

  const confirmReset = () => {
    resetWorkspace();
    setConfirmResetOpen(false);
    setNotice({
      type: "ok",
      text: "Datos restaurados a la muestra inicial de San Cristóbal.",
    });
  };

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      {/* Formulario Concesionario y Tasas */}
      <section className="lg:col-span-7 rounded-2xl border border-zinc-200 bg-white p-5 shadow-xs space-y-4">
        <div>
          <h1 className="font-display text-base font-bold text-zinc-900">
            Configuración del Concesionario y Tasas
          </h1>
          <p className="text-xs text-zinc-500">
            Estos datos alimentan fichas WhatsApp, cotizaciones PDF y conversiones automáticas USD / Bs / COP.
          </p>
        </div>

        {notice && (
          <div
            role="status"
            className={`flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-semibold ${
              notice.type === "ok"
                ? "border-emerald-300 bg-emerald-50 text-emerald-900"
                : "border-red-300 bg-red-50 text-red-900"
            }`}
          >
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{notice.text}</span>
          </div>
        )}

        <form onSubmit={handleSaveConfig} className="grid gap-3.5 sm:grid-cols-2">
          <label className="text-xs sm:col-span-2">
            <span className="font-semibold text-zinc-700">Nombre Comercial *</span>
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="field-control mt-1 w-full rounded-xl border border-zinc-300 px-3 py-2 text-xs font-semibold"
            />
          </label>

          <label className="text-xs">
            <span className="font-semibold text-zinc-700">RIF</span>
            <input
              value={rif}
              onChange={(e) => setRif(e.target.value)}
              className="mt-1 w-full rounded-xl border border-zinc-300 px-3 py-2 font-mono text-xs"
            />
          </label>

          <label className="text-xs">
            <span className="font-semibold text-zinc-700">Ciudad</span>
            <input
              value={city}
              onChange={(e) => setCity(e.target.value)}
              className="mt-1 w-full rounded-xl border border-zinc-300 px-3 py-2 text-xs"
            />
          </label>

          <label className="text-xs">
            <span className="font-semibold text-zinc-700">WhatsApp Recepción / Ventas</span>
            <input
              value={whatsappPhone}
              onChange={(e) => setWhatsappPhone(e.target.value)}
              className="mt-1 w-full rounded-xl border border-zinc-300 px-3 py-2 text-xs"
            />
          </label>

          <label className="text-xs">
            <span className="font-semibold text-zinc-700">Modo por Defecto</span>
            <select
              value={defaultMode}
              onChange={(e) => setDefaultMode(e.target.value as DealerMode)}
              className="mt-1 w-full rounded-xl border border-zinc-300 bg-white px-3 py-2 text-xs font-semibold"
            >
              <option value="autos">Autos / Camionetas</option>
              <option value="motos">Motos</option>
            </select>
          </label>

          <label className="text-xs">
            <span className="font-semibold text-zinc-700">Tasa BCV (Bs por $1) *</span>
            <input
              required
              type="number"
              step="0.01"
              min="0.01"
              value={bcvRate}
              onChange={(e) => setBcvRate(e.target.value)}
              className="field-control mt-1 w-full rounded-xl border border-zinc-300 px-3 py-2 font-mono text-xs font-bold"
            />
          </label>

          <label className="text-xs">
            <span className="font-semibold text-zinc-700">Tasa COP (Pesos por $1) *</span>
            <input
              required
              type="number"
              step="1"
              min="1"
              value={copRate}
              onChange={(e) => setCopRate(e.target.value)}
              className="field-control mt-1 w-full rounded-xl border border-zinc-300 px-3 py-2 font-mono text-xs font-bold"
            />
          </label>

          <div className="sm:col-span-2 pt-2">
            <button
              type="submit"
              className="rounded-xl bg-[#ff8400] px-5 py-2.5 text-xs font-bold text-zinc-950 hover:bg-[#e97800]"
            >
              Guardar Configuración
            </button>
          </div>
        </form>
      </section>

      {/* Columna derecha: Generador Demo + Persistencia + Respaldos */}
      <section className="lg:col-span-5 space-y-5">
        {/* Generador Link Personalizado */}
        <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-xs space-y-3">
          <h2 className="font-display text-sm font-bold text-zinc-900">
            Generador de Link Demo Personalizado
          </h2>
          <p className="text-xs text-zinc-500">
            Crea un enlace con el nombre y rubro de tu prospecto para enviarlo por WhatsApp.
          </p>
          <div className="grid grid-cols-2 gap-2.5">
            <label className="text-xs">
              <span className="font-semibold text-zinc-700">Nombre Prospecto</span>
              <input
                value={prospectName}
                onChange={(e) => setProspectName(e.target.value)}
                placeholder="MotoAndes Express"
                className="mt-1 w-full rounded-xl border border-zinc-300 px-2.5 py-2 text-xs"
              />
            </label>
            <label className="text-xs">
              <span className="font-semibold text-zinc-700">Modo Inicial</span>
              <select
                value={prospectMode}
                onChange={(e) => setProspectMode(e.target.value as DealerMode)}
                className="mt-1 w-full rounded-xl border border-zinc-300 bg-white px-2.5 py-2 text-xs font-semibold"
              >
                <option value="autos">Autos</option>
                <option value="motos">Motos</option>
              </select>
            </label>
          </div>

          <div className="rounded-xl border border-zinc-200 bg-[#f4f3ef] p-2.5 font-mono text-[11px] break-all text-zinc-800">
            {generatedDemoUrl}
          </div>

          <button
            type="button"
            onClick={() => void handleCopyDemoLink()}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#18181b] px-4 py-2 text-xs font-semibold text-white hover:bg-zinc-800"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-[#ff8400]" /> : <Copy className="h-3.5 w-3.5" />}
            <span>{copied ? "Enlace Copiado" : "Copiar Link de Demo"}</span>
          </button>
        </div>

        {/* Estado de Persistencia y Supabase */}
        <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-xs space-y-3">
          <div className="flex items-center gap-2">
            <Database className="h-4 w-4 text-[#ff8400]" />
            <h2 className="font-display text-sm font-bold text-zinc-900">
              Base de Datos y Respaldo
            </h2>
          </div>

          <div className="rounded-xl border border-zinc-200 bg-[#fafafa] p-3 text-xs text-zinc-700 space-y-1.5">
            <div>
              Estado actual:{" "}
              <strong className="text-zinc-900">
                {demoMode ? "Modo Demo Local (localStorage)" : "Supabase Cloud Activo"}
              </strong>
            </div>
            <p className="text-[11px] text-zinc-500 leading-relaxed">
              Para pasar a producción multi-usuario con un cliente real: aplica{" "}
              <code className="rounded bg-zinc-200/70 px-1 py-0.5 font-mono text-[10px]">
                supabase/migrations/0001_initial_glyph_auto.sql
              </code>{" "}
              en su proyecto Supabase y configura{" "}
              <code className="rounded bg-zinc-200/70 px-1 py-0.5 font-mono text-[10px]">
                NEXT_PUBLIC_AUTO_DEMO_MODE=0
              </code>
              .
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleExport}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-zinc-300 bg-white px-3 py-2 text-xs font-semibold text-zinc-800 hover:bg-zinc-100"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Exportar JSON</span>
            </button>

            <input
              ref={fileInputRef}
              type="file"
              accept="application/json"
              onChange={(e) => void handleImportFile(e)}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-zinc-300 bg-white px-3 py-2 text-xs font-semibold text-zinc-800 hover:bg-zinc-100"
            >
              <Upload className="h-3.5 w-3.5" />
              <span>Importar JSON</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => setConfirmResetOpen(true)}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-100"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Restaurar Datos de Muestra</span>
          </button>
        </div>
      </section>

      <NativeDialog
        open={confirmResetOpen}
        onClose={() => setConfirmResetOpen(false)}
        title="¿Restaurar datos de muestra?"
        subtitle="Esta acción reemplazará los cambios locales actuales por los datos iniciales de demostración."
        maxWidthClass="max-w-md"
      >
        <div className="flex justify-end gap-2">
          <button
            type="button"
            autoFocus
            onClick={() => setConfirmResetOpen(false)}
            className="rounded-xl border border-zinc-300 px-4 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-100"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={confirmReset}
            className="rounded-xl bg-red-600 px-4 py-2 text-xs font-bold text-white hover:bg-red-700"
          >
            Sí, Restaurar Muestra
          </button>
        </div>
      </NativeDialog>
    </div>
  );
}
