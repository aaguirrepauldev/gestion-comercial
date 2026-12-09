'use client';

import { useState } from 'react';
import { useParams } from 'next/navigation';
import { moduleApi } from '@/lib/api';
import { MODULES } from '@/lib/constants';
import { useLoad } from '@/lib/useLoad';
import { useDebounced } from '@/lib/useDebounced';
import ClienteForm, { EMPTY_CLIENTE } from '@/components/ClienteForm';
import ClientesAnaliticas from '@/components/ClientesAnaliticas';

// Clientes del rubro (los de la librería no son los de la avícola: piden cosas distintas). En Ventas se puede elegir uno para que su nombre
// y dirección salgan en el comprobante. Un cliente que ya no se usa se da de baja (no se borra).
// Se abre en el Listado, para ver enseguida los clientes cargados. La pestaña Analíticas muestra cada cuánto
// compra cada cliente, qué productos pide y cómo paga.
export default function ClientesPage() {
  const [tab, setTab] = useState('listado');
  const [search, setSearch] = useState('');
  const q = useDebounced(search.trim());
  const { module } = useParams();
  const clientes = useLoad(
    () => moduleApi(module, `/clientes?all=1${q ? `&q=${encodeURIComponent(q)}` : ''}`),
    [module, q],
  );
  const [editing, setEditing] = useState(null);

  return (
    <>
      <header className="page-header">
        <h1>Clientes de {MODULES[module].name}</h1>
        <div className="form-actions">
          <button className="btn primary" onClick={() => setEditing(EMPTY_CLIENTE)}>
            + Nuevo cliente
          </button>
        </div>
      </header>

      <div className="tabs" role="tablist">
        {[
          ['listado', '📇 Listado'],
          ['analiticas', '📊 Analíticas'],
        ].map(([key, label]) => (
          <button
            key={key}
            role="tab"
            aria-selected={tab === key}
            className={tab === key ? 'on' : ''}
            onClick={() => setTab(key)}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'analiticas' ? (
        <ClientesAnaliticas />
      ) : (
        <section className="card">
          <input
            className="search"
            placeholder="Buscar por nombre, apellido, teléfono o dirección…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {clientes.error && <div className="alert error">{clientes.error.message}</div>}
          {clientes.data?.length === 0 ? (
            <p className="muted">
              {q ? 'No hay clientes que coincidan con la búsqueda.' : 'Todavía no cargaste ningún cliente.'}
            </p>
          ) : (
            <table className="hover">
              <thead>
                <tr>
                  <th>Apellido y nombre</th>
                  <th>Dirección</th>
                  <th>Teléfono</th>
                  <th>Estado</th>
                </tr>
              </thead>
              <tbody>
                {(clientes.data ?? []).map((c) => (
                  <tr key={c.id} onClick={() => setEditing({ ...c, active: !!c.active })}>
                    <td>
                      {c.apellido}, {c.nombre}
                    </td>
                    <td>{c.direccion ?? <span className="muted">—</span>}</td>
                    <td>{c.telefono ?? <span className="muted">—</span>}</td>
                    <td>
                      <span className={`badge ${c.active ? 'ok' : 'danger'}`}>{c.active ? 'activo' : 'de baja'}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}

      {editing && (
        <ClienteForm
          initial={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            clientes.reload();
          }}
        />
      )}
    </>
  );
}
