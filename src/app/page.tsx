import { Suspense } from "react";
import { DmsApp } from "@/components/dms/DmsApp";

export default function HomePage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-slate-50 p-8 text-center text-xs text-slate-500">
          Cargando panel de AutoMotors Los Andes...
        </div>
      }
    >
      <DmsApp />
    </Suspense>
  );
}
