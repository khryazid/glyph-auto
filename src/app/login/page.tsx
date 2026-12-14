import Link from "next/link";
import { Car, ShieldCheck, ArrowRight } from "lucide-react";
import { isAutoDemoMode, isSupabaseConfigured } from "@/lib/supabase/config";
import { LoginClientForm } from "@/components/LoginClientForm";

export default function LoginPage() {
  const demoActive = isAutoDemoMode();
  const supabaseReady = isSupabaseConfigured();

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-10 flex items-center justify-center">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xs sm:p-8">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-900 text-white">
            <Car className="h-5 w-5 text-white" />
          </span>
          <div>
            <h1 className="text-lg font-bold tracking-tight text-slate-900">
              AutoMotors Los Andes
            </h1>
            <p className="text-xs text-slate-500">
              Sistema de Gestión para Concesionarios
            </p>
          </div>
        </div>

        {demoActive || !supabaseReady ? (
          <div className="mt-6 space-y-4">
            <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-4 text-xs text-slate-800">
              <div className="flex items-center gap-2 font-semibold text-blue-950">
                <ShieldCheck className="h-4 w-4 text-blue-800" />
                <span>Acceso de prueba activo</span>
              </div>
              <p className="mt-1.5 leading-relaxed text-slate-600">
                Esta vista funciona con datos de ejemplo guardados en este equipo
                para revisar todas las áreas del concesionario sin necesidad de
                iniciar sesión.
              </p>
            </div>
            <Link
              href="/"
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 transition-colors"
            >
              <span>Entrar al panel del concesionario</span>
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        ) : (
          <LoginClientForm />
        )}
      </div>
    </main>
  );
}
