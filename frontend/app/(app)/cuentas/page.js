'use client';

import { useState } from 'react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useLoad } from '@/lib/useLoad';
import Modal from '@/components/Modal';

const EMPTY = { nombre: '', alias: '', cbu: '', active: true };

// Cuentas del negocio que reciben transferencias. Al cobrar con transferencia, el vendedor elige en cuál
// entró la plata. Una cuenta que ya no se usa se da de baja (no se borra, para no perder el historial).
export default function CuentasPage() {
  const { user } = useAuth();
  const cuentas = useLoad(() => api('/cuentas?all=1'), []);
  const [editing, setEditing] = useState(null);

  if (user.role !== 'admin') return <div className="alert error">Requiere rol administrador.</div>;

  return (
    <>
      <header className="page-header">
        <h1>Cuentas para transferencias</h1>
        <div className="form-actions">
          <button className="btn primary" onClick={() => setEditing(EMPTY)}>
            + Nueva cuenta
          </button>
        </div>
      </header>

      <section className="card">
        <p className="small muted" style={{ marginTop: 0 }}>
          Cuando un cliente paga con transferencia, el vendedor elige en cuál de estas cuentas recibió la plata. Así la
          caja muestra cuánto entró en cada una.
        </p>
        {cuentas.error && <div className="alert error">{cuentas.error.message}</div>}
        {cuentas.data?.length === 0 ? (
          <p className="muted">
            Todavía no cargaste ninguna cuenta. Mientras no haya, las transferencias se cobran sin indicar la cuenta.
          </p>
        ) : (
          <table className="hover">
            <thead>
              <tr>
                <th>Nombre</th>
                <th>Alias</th>
                <th>CBU / CVU</th>
                <th>Estado</th>
              </tr>
            </thead>
            <tbody>
              {(cuentas.data ?? []).map((c) => (
                <tr key={c.id} onClick={() => setEditing({ ...c, alias: c.alias ?? '', cbu: c.cbu ?? '', active: !!c.active })}>
                  <td>{c.nombre}</td>
                  <td>{c.alias ?? <span className="muted">—</span>}</td>
                  <td>{c.cbu ?? <span className="muted">—</span>}</td>
                  <td>
                    <span className={`badge ${c.active ? 'ok' : 'danger'}`}>{c.active ? 'activa' : 'de baja'}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {editing && (
        <CuentaForm
          initial={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            cuentas.reload();
          }}
        />
      )}
    </>
  );
}

function CuentaForm({ initial, onClose, onSaved }) {
  const isNew = !initial.id;
  const [form, setForm] = useState(initial);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });

  async function submit(e) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await api(isNew ? '/cuentas' : `/cuentas/${initial.id}`, { method: isNew ? 'POST' : 'PUT', body: form });
      onSaved();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={isNew ? 'Nueva cuenta' : `Editar: ${initial.nombre}`} onClose={onClose}>
      <form className="form-grid" onSubmit={submit}>
        <label className="span-2">
          Nombre
          <input value={form.nombre} onChange={set('nombre')} required maxLength={60} autoFocus={isNew} />
          <span className="small muted">Cómo la reconoce el vendedor (ej.: Mercado Pago, Banco Nación de Juan).</span>
        </label>
        <label>
          Alias
          <input value={form.alias} onChange={set('alias')} placeholder="mi.negocio.mp" />
        </label>
        <label>
          CBU / CVU
          <input value={form.cbu} onChange={set('cbu')} inputMode="numeric" placeholder="22 números" />
        </label>
        <p className="small muted span-2" style={{ margin: 0 }}>
          Cargá al menos el alias o el CBU/CVU.
        </p>
        {!isNew && (
          <label className="check span-2">
            <input type="checkbox" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} />{' '}
            Cuenta activa (las de baja no aparecen al cobrar)
          </label>
        )}
        {error && <div className="alert error span-2">{error}</div>}
        <div className="span-2 form-actions">
          <button type="button" className="btn ghost" onClick={onClose}>
            Cancelar
          </button>
          <button className="btn primary" disabled={busy}>
            Guardar
          </button>
        </div>
      </form>
    </Modal>
  );
}
