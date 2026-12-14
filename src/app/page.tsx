import { Suspense } from "react";
import { DmsApp } from "@/components/dms/DmsApp";

export default function HomePage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#fafafa] p-8 text-center text-xs text-zinc-500">
          Cargando sistema DMS de AutoMotors Los Andes...
        </div>
      }
    >
      <DmsApp />
    </Suspense>
  );
}
