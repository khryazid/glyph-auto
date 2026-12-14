import Link from "next/link";
import { Car, ShieldCheck, ArrowRight } from "lucide-react";
import { isAutoDemoMode, isSupabaseConfigured } from "@/lib/supabase/config";
import { LoginClientForm } from "@/components/LoginClientForm";

export default function LoginPage() {
  const demoActive = isAutoDemoMode();
  const supabaseReady = isSupabaseConfigured();

  return (
    <main className="min-h-screen bg-[#f4f3ef] px-4 py-10 flex items-center justify-center">
      <div className="w-full max-w-md rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm sm:p-8">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#18181b] text-white">
            <Car className="h-5 w-5 text-[#ff8400]" />
          </span>
          <div>
            <h1 className="text-lg font-bold tracking-tight text-zinc-900">
              Glyph Auto
            </h1>
            <p className="text-xs text-zinc-500">
              Sistema Operativo para Concesionarios
            </p>
          </div>
        </div>

        {demoActive || !supabaseReady ? (
          <div className="mt-6 space-y-4">
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
              <div className="flex items-center gap-2 font-semibold">
                <ShieldCheck className="h-4 w-4 text-amber-700" />
                <span>Modo Demo Local Activo</span>
              </div>
              <p className="mt-1.5 leading-relaxed text-amber-800">
                Esta instancia corre en modo demostrativo sin base de datos en la nube.
                Cuando conectes un proyecto Supabase con{" "}
                <code className="rounded bg-amber-100 px-1 py-0.5 font-mono text-[11px]">
                  NEXT_PUBLIC_AUTO_DEMO_MODE=0
                </code>
                , aquí aparecerá el acceso privado multi-concesionario.
              </p>
            </div>
            <Link
              href="/"
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#18181b] px-4 py-2.5 text-sm font-semibold text-white hover:bg-zinc-800 transition-colors"
            >
              <span>Entrar al Panel de Concesionario</span>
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
