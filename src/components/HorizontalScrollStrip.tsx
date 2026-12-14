"use client";

import { useEffect, useRef } from "react";

interface HorizontalScrollStripProps
  extends React.HTMLAttributes<HTMLDivElement> {
  children: React.ReactNode;
}

export function HorizontalScrollStrip({
  children,
  className = "",
  onScroll,
  ...rest
}: HorizontalScrollStripProps) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const updateEdges = () => {
      const canStart = el.scrollLeft > 2;
      const canEnd = el.scrollLeft + el.clientWidth < el.scrollWidth - 2;
      el.style.setProperty("--fade-start-alpha", canStart ? "0" : "1");
      el.style.setProperty("--fade-end-alpha", canEnd ? "0" : "1");
    };

    updateEdges();

    const ro = new ResizeObserver(updateEdges);
    ro.observe(el);
    return () => {
      ro.disconnect();
    };
  }, [children]);

  const handleScroll: React.UIEventHandler<HTMLDivElement> = (e) => {
    const el = e.currentTarget;
    const canStart = el.scrollLeft > 2;
    const canEnd = el.scrollLeft + el.clientWidth < el.scrollWidth - 2;
    el.style.setProperty("--fade-start-alpha", canStart ? "0" : "1");
    el.style.setProperty("--fade-end-alpha", canEnd ? "0" : "1");
    onScroll?.(e);
  };

  return (
    <div
      ref={ref}
      onScroll={handleScroll}
      className={`horizontal-scroll-fade ${className}`.trim()}
      {...rest}
    >
      {children}
    </div>
  );
}
