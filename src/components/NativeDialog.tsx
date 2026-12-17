"use client";

import { useEffect, useId, useRef } from "react";
import { X } from "lucide-react";

interface NativeDialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  maxWidthClass?: string;
  printable?: boolean;
  children: React.ReactNode;
}

export function NativeDialog({
  open,
  onClose,
  title,
  subtitle,
  maxWidthClass = "md:max-w-2xl",
  printable = false,
  children,
}: NativeDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const pressedOutsideRef = useRef(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open && !dialog.open) {
      dialog.returnValue = "";
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  const isOutsideDialog = (
    e: React.PointerEvent<HTMLDialogElement>,
    dialog: HTMLDialogElement
  ) => {
    const r = dialog.getBoundingClientRect();
    return (
      e.clientX < r.left ||
      e.clientX > r.right ||
      e.clientY < r.top ||
      e.clientY > r.bottom
    );
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClose={() => {
        const dialog = dialogRef.current;
        if (dialog) dialog.returnValue = "";
        if (open) onClose();
      }}
      onPointerDown={(e) => {
        const dialog = dialogRef.current;
        if (dialog) pressedOutsideRef.current = isOutsideDialog(e, dialog);
      }}
      onPointerUp={(e) => {
        const dialog = dialogRef.current;
        if (dialog && pressedOutsideRef.current && isOutsideDialog(e, dialog)) {
          pressedOutsideRef.current = false;
          onClose();
        }
      }}
      className={`auto-dialog ${printable ? "printable-dialog" : ""} m-0 mt-auto md:m-auto w-full md:w-[calc(100vw-2rem)] ${maxWidthClass} max-h-[92dvh] md:max-h-[88dvh] overflow-y-auto rounded-t-3xl md:rounded-2xl border border-slate-200 bg-white p-0 text-slate-900 shadow-xl`}
    >
      <div className="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-slate-200 bg-white/95 px-5 py-4 backdrop-blur print:static print:px-0">
        <div>
          <h2
            id={titleId}
            className="text-base font-bold tracking-tight text-slate-900"
          >
            {title}
          </h2>
          {subtitle && (
            <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Cerrar ventana"
          className="no-print inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="p-5 print:px-0">{children}</div>
    </dialog>
  );
}
