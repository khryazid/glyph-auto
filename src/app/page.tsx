import { Suspense } from "react";
import { GlyphAutoWorkspace } from "@/components/GlyphAutoWorkspace";
import { isAutoDemoMode } from "@/lib/supabase/config";

export default function HomePage() {
  const demoMode = isAutoDemoMode();

  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#fafafa] p-8 text-center text-xs text-zinc-500">
          Cargando Glyph Auto...
        </div>
      }
    >
      <GlyphAutoWorkspace demoMode={demoMode} />
    </Suspense>
  );
}
