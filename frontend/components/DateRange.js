'use client';

import { CalendarIcon, XIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';

// Rango de fechas (desde / hasta) en una sola caja. `onReset` muestra la ✕ para quitar el filtro.
export default function DateRange({ desde, hasta, minDesde, maxHasta, onChange, onReset, resetLabel = 'Quitar filtro de fechas' }) {
  const input =
    'w-full min-w-0 rounded-sm border-0 bg-transparent px-1 py-1 text-sm font-semibold text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring/50 sm:w-auto';
  return (
    <div
      role="group"
      aria-label="Rango de fechas"
      className="flex flex-wrap items-center gap-2.5 rounded-md border border-input bg-background px-3 py-1 shadow-xs focus-within:border-ring sm:inline-flex sm:flex-nowrap"
    >
      <CalendarIcon className="hidden size-4 shrink-0 text-muted-foreground sm:block" aria-hidden="true" />
      <label className="flex min-w-0 flex-1 items-center gap-1.5 text-xs text-muted-foreground max-sm:basis-full">
        <span className="w-10 sm:w-auto">Desde</span>
        <input type="date" className={input} value={desde} max={hasta || maxHasta || undefined} onChange={(e) => onChange({ desde: e.target.value })} />
      </label>
      <span className="hidden text-muted-foreground sm:inline" aria-hidden="true">
        →
      </span>
      <label className="flex min-w-0 flex-1 items-center gap-1.5 text-xs text-muted-foreground max-sm:basis-full">
        <span className="w-10 sm:w-auto">Hasta</span>
        <input type="date" className={input} value={hasta} min={desde || minDesde || undefined} onChange={(e) => onChange({ hasta: e.target.value })} />
      </label>
      {onReset && (
        <Button variant="ghost" size="icon-xs" className="rounded-full" onClick={onReset} title={resetLabel} aria-label={resetLabel}>
          <XIcon />
        </Button>
      )}
    </div>
  );
}
