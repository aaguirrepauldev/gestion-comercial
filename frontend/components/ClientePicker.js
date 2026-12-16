'use client';

import { useMemo, useState } from 'react';
import { PlusIcon, XIcon } from 'lucide-react';
import ClienteForm from '@/components/ClienteForm';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

// Sin acentos ni mayúsculas, para que "perez" encuentre a Pérez.
const plain = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

// Cliente del ticket en Ventas (opcional) o de un presupuesto (obligatorio): se busca entre los clientes activos
// o se da de alta uno nuevo.
export default function ClientePicker({ clientes, value, onChange, onCreated, disabled, required = false }) {
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState(false);
  const [creating, setCreating] = useState(false);

  const matches = useMemo(() => {
    const words = plain(search).split(/\s+/).filter(Boolean);
    if (words.length === 0) return [];
    return clientes
      .filter((c) => {
        const text = plain(`${c.nombre} ${c.apellido} ${c.telefono ?? ''} ${c.direccion ?? ''}`);
        return words.every((w) => text.includes(w));
      })
      .slice(0, 6);
  }, [clientes, search]);

  function pick(cliente) {
    onChange(cliente);
    setSearch('');
    setOpen(false);
  }

  if (value) {
    return (
      <div className="flex flex-col gap-1">
        <span className="text-xs text-muted-foreground">Cliente</span>
        <div className="flex items-center justify-between gap-2 rounded-md border px-2.5 py-1.5">
          <div>
            <strong>
              {value.apellido}, {value.nombre}
            </strong>
            {value.direccion && <div className="text-xs text-muted-foreground">{value.direccion}</div>}
          </div>
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={() => onChange(null)}
            title="Quitar el cliente"
            aria-label="Quitar el cliente"
            disabled={disabled}
          >
            <XIcon />
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-1">
      <span className="text-xs text-muted-foreground">{required ? 'Cliente' : 'Cliente (opcional)'}</span>
      <div className="relative flex gap-1.5">
        <Input
          placeholder="Buscar cliente…"
          aria-label="Buscar cliente"
          value={search}
          disabled={disabled}
          onChange={(e) => {
            setSearch(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          // Se cierra después del clic en una opción.
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && matches[0]) {
              e.preventDefault();
              pick(matches[0]);
            }
            if (e.key === 'Escape' && open) {
              // Escape cierra la lista, no el diálogo en el que esté el buscador.
              e.stopPropagation();
              setOpen(false);
            }
          }}
        />
        <Button variant="outline" onClick={() => setCreating(true)} disabled={disabled} title="Nuevo cliente">
          <PlusIcon /> Nuevo
        </Button>
        {open && search.trim() && (
          <ul className="absolute top-[calc(100%+4px)] right-0 left-0 z-20 max-h-[260px] overflow-y-auto rounded-md border bg-popover p-1 text-popover-foreground shadow-md">
            {matches.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  className="block w-full rounded-sm px-2 py-1.5 text-left hover:bg-accent focus-visible:bg-accent focus-visible:outline-none"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => pick(c)}
                >
                  {c.apellido}, {c.nombre}
                  {c.direccion && <span className="text-xs text-muted-foreground"> · {c.direccion}</span>}
                </button>
              </li>
            ))}
            {matches.length === 0 && <li className="px-2 py-1.5 text-xs text-muted-foreground">Sin resultados.</li>}
          </ul>
        )}
      </div>
      {creating && (
        <ClienteForm
          onClose={() => setCreating(false)}
          onSaved={(cliente) => {
            setCreating(false);
            onCreated?.();
            pick(cliente);
          }}
        />
      )}
    </div>
  );
}
