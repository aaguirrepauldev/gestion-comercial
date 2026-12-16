'use client';

import { useMemo, useState } from 'react';
import ClienteForm from '@/components/ClienteForm';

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
      <div className="cliente-picker">
        <span className="small muted">Cliente</span>
        <div className="cliente-elegido">
          <div>
            <strong>
              {value.apellido}, {value.nombre}
            </strong>
            {value.direccion && <div className="small muted">{value.direccion}</div>}
          </div>
          <button className="btn ghost small" onClick={() => onChange(null)} title="Quitar el cliente" disabled={disabled}>
            ✕
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="cliente-picker">
      <span className="small muted">{required ? 'Cliente' : 'Cliente (opcional)'}</span>
      <div className="cliente-buscar">
        <input
          placeholder="Buscar cliente…"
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
            if (e.key === 'Enter' && matches[0]) pick(matches[0]);
            if (e.key === 'Escape') setOpen(false);
          }}
        />
        <button className="btn outline small" onClick={() => setCreating(true)} disabled={disabled} title="Nuevo cliente">
          + Nuevo
        </button>
        {open && search.trim() && (
          <ul className="cliente-opciones">
            {matches.map((c) => (
              <li key={c.id}>
                <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => pick(c)}>
                  {c.apellido}, {c.nombre}
                  {c.direccion && <span className="small muted"> · {c.direccion}</span>}
                </button>
              </li>
            ))}
            {matches.length === 0 && <li className="small muted">Sin resultados.</li>}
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
