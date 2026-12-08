'use client';

import { useState } from 'react';
import { moduleApi } from '@/lib/api';
import { PAYMENT_METHODS } from '@/lib/constants';
import { dateTime, paymentLabel } from '@/lib/format';

// Corrige el medio de pago de una venta ya registrada (solo admin; el backend lo valida igual).
// `cuentas` son las cuentas activas para transferencias del negocio.
export default function CambiarMedioPago({ module, sale, cuentas, onChanged }) {
  const [open, setOpen] = useState(false);
  const [payment, setPayment] = useState(sale.payment_method);
  const [cuentaId, setCuentaId] = useState(sale.cuenta_id ? String(sale.cuenta_id) : '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const pideCuenta = payment === 'transferencia' && cuentas.length > 0;
  const unicaCuenta = cuentas.length === 1 ? String(cuentas[0].id) : '';
  const cuentaElegida = pideCuenta ? cuentaId || unicaCuenta : '';
  const faltaCuenta = pideCuenta && !cuentaElegida;
  const sinCambios =
    payment === sale.payment_method && (cuentaElegida || null) === (sale.cuenta_id ? String(sale.cuenta_id) : null);

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const updated = await moduleApi(module, `/sales/${sale.id}/payment`, {
        method: 'PUT',
        body: { payment_method: payment, ...(cuentaElegida && { cuenta_id: Number(cuentaElegida) }) },
      });
      setOpen(false);
      onChanged(updated);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <div className="row-actions">
        <button className="btn outline" onClick={() => setOpen(true)}>
          Cambiar medio de pago
        </button>
      </div>
    );
  }

  return (
    <div className="medio-pago-edit">
      <h3>Cambiar medio de pago</h3>
      <div className="payment-methods">
        {Object.entries(PAYMENT_METHODS).map(([key, label]) => (
          <button
            key={key}
            className={`btn ${payment === key ? 'primary' : 'outline'} small`}
            onClick={() => setPayment(key)}
          >
            {label}
          </button>
        ))}
      </div>
      {pideCuenta && (
        <label className="cuenta-select">
          Cuenta que recibió la transferencia
          <select value={cuentaElegida} onChange={(e) => setCuentaId(e.target.value)}>
            {!unicaCuenta && <option value="">Elegí la cuenta…</option>}
            {cuentas.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nombre}
                {c.alias ? ` · ${c.alias}` : c.cbu ? ` · …${c.cbu.slice(-4)}` : ''}
              </option>
            ))}
          </select>
        </label>
      )}
      {error && (
        <div className="alert error" role="alert">
          {error}
        </div>
      )}
      <div className="row-actions">
        <button className="btn primary" disabled={busy || faltaCuenta || sinCambios} onClick={save}>
          {busy ? 'Guardando…' : 'Guardar'}
        </button>
        <button className="btn ghost" disabled={busy} onClick={() => setOpen(false)}>
          Cancelar
        </button>
      </div>
    </div>
  );
}

// Historial de cambios de medio de pago de una venta.
export function CambiosMedioPago({ changes }) {
  if (!changes?.length) return null;
  return (
    <ul className="small muted medio-pago-historial">
      {changes.map((c) => (
        <li key={c.id}>
          {dateTime(c.created_at)} · {c.user_name} cambió el medio de pago de{' '}
          <strong>{paymentLabel({ payment_method: c.from_method, cuenta_nombre: c.from_cuenta_nombre })}</strong> a{' '}
          <strong>{paymentLabel({ payment_method: c.to_method, cuenta_nombre: c.to_cuenta_nombre })}</strong>
        </li>
      ))}
    </ul>
  );
}
