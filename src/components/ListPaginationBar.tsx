"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";

interface ListPaginationBarProps {
  paginaActual: number;
  totalPaginas: number;
  totalRegistros: number;
  limitePorPagina: number;
  mostradosEnMovil: number;
  etiqueta: string;
  scrollTargetRef?: React.RefObject<HTMLElement | null>;
  onCambiarPagina: (nextPage: number) => void;
  onMostrarMasMovil?: () => void;
}

function getVisiblePages(current: number, total: number): Array<number | "ellipsis"> {
  if (total <= 7) {
    return Array.from({ length: total }, (_, idx) => idx + 1);
  }
  const pages: Array<number | "ellipsis"> = [1];
  const start = Math.max(2, current - 1);
  const end = Math.min(total - 1, current + 1);

  if (start > 2) pages.push("ellipsis");
  for (let p = start; p <= end; p += 1) pages.push(p);
  if (end < total - 1) pages.push("ellipsis");
  pages.push(total);
  return pages;
}

export function ListPaginationBar({
  paginaActual,
  totalPaginas,
  totalRegistros,
  limitePorPagina,
  mostradosEnMovil,
  etiqueta,
  scrollTargetRef,
  onCambiarPagina,
  onMostrarMasMovil,
}: ListPaginationBarProps) {
  if (totalRegistros === 0) return null;

  const inicio = (paginaActual - 1) * limitePorPagina + 1;
  const fin = Math.min(paginaActual * limitePorPagina, totalRegistros);
  const quedanMovil = Math.max(0, totalRegistros - mostradosEnMovil);
  const visiblePages = getVisiblePages(paginaActual, totalPaginas);

  const handleDesktopPageChange = (nextPage: number) => {
    if (nextPage < 1 || nextPage > totalPaginas || nextPage === paginaActual) {
      return;
    }
    onCambiarPagina(nextPage);
    if (scrollTargetRef?.current) {
      const reduced =
        typeof window !== "undefined" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      scrollTargetRef.current.scrollIntoView({
        behavior: reduced ? "auto" : "smooth",
        block: "start",
      });
    }
  };

  return (
    <div className="border-t border-slate-200/80 pt-3.5">
      {/* CELULAR (<768px): Botón ancho táctil sin barras apretadas */}
      <div className="block md:hidden space-y-2.5">
        <p className="text-center text-xs text-slate-500 tabular-nums">
          Mostrando {Math.min(mostradosEnMovil, totalRegistros)} de{" "}
          {totalRegistros} {etiqueta}
        </p>
        {quedanMovil > 0 && onMostrarMasMovil && (
          <button
            type="button"
            onClick={onMostrarMasMovil}
            className="flex min-h-[44px] w-full items-center justify-center rounded-xl border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-900 hover:bg-slate-50 active:bg-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400/60"
          >
            Mostrar más resultados (
            {quedanMovil === 1 ? "queda 1" : `quedan ${quedanMovil}`})
          </button>
        )}
      </div>

      {/* TABLET Y PC (>=768px): Pie de tabla humano con Anterior / Páginas / Siguiente */}
      <div className="hidden md:flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-slate-500 tabular-nums">
          Mostrando{" "}
          <strong className="font-semibold text-slate-800">
            {inicio}–{fin}
          </strong>{" "}
          de{" "}
          <strong className="font-semibold text-slate-800">
            {totalRegistros}
          </strong>{" "}
          {etiqueta}
        </p>

        {totalPaginas > 1 && (
          <div
            role="navigation"
            aria-label={`Páginas de ${etiqueta}`}
            className="inline-flex items-center gap-1"
          >
            <button
              type="button"
              disabled={paginaActual <= 1}
              onClick={() => handleDesktopPageChange(paginaActual - 1)}
              className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400/60"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              <span>Anterior</span>
            </button>

            {visiblePages.map((item, idx) =>
              item === "ellipsis" ? (
                <span
                  key={`dots-${idx}`}
                  className="px-1.5 text-xs text-slate-400"
                >
                  …
                </span>
              ) : (
                <button
                  key={item}
                  type="button"
                  aria-current={item === paginaActual ? "page" : undefined}
                  onClick={() => handleDesktopPageChange(item)}
                  className={`min-h-[38px] min-w-[38px] rounded-lg border px-2 text-xs font-semibold tabular-nums transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400/60 ${
                    item === paginaActual
                      ? "border-slate-900 bg-slate-900 text-white"
                      : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  {item}
                </button>
              )
            )}

            <button
              type="button"
              disabled={paginaActual >= totalPaginas}
              onClick={() => handleDesktopPageChange(paginaActual + 1)}
              className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400/60"
            >
              <span>Siguiente</span>
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
