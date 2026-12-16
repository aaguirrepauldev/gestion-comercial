'use client';

import { Button } from '@/components/ui/button';

// Paginado: « ‹ Anterior · Página x de n · Siguiente › ». `page` arranca en 1.
export default function Pager({ page, pages, onPage, label, children }) {
  if (pages <= 1) return null;
  return (
    <nav className="mt-3.5 flex flex-wrap items-center justify-center gap-2" aria-label={label}>
      <Button variant="outline" size="sm" disabled={page === 1} onClick={() => onPage(1)} title="Primera página">
        «
      </Button>
      <Button variant="outline" size="sm" disabled={page === 1} onClick={() => onPage(page - 1)}>
        ‹ Anterior
      </Button>
      <span className="text-xs text-muted-foreground">{children}</span>
      <Button variant="outline" size="sm" disabled={page === pages} onClick={() => onPage(page + 1)}>
        Siguiente ›
      </Button>
      <Button variant="outline" size="sm" disabled={page === pages} onClick={() => onPage(pages)} title="Última página">
        »
      </Button>
    </nav>
  );
}
