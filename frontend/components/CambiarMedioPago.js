'use client';

import { useState } from 'react';
import { moduleApi } from '@/lib/api';
import { PAYMENT_METHODS } from '@/lib/constants';
import { dateTime, paymentLabel } from '@/lib/format';

// Corrige el medio de pago de una venta ya registrada (admin, o vendedor con permiso; el backend lo valida igual).
// `cuentas` son las cuentas activas para transferencias del negocio.
// El botón que lo abre está en la fila de acciones del detalle; este es el formulario.
// Con `cobrar` registra el pago de una venta pendiente: la plata entra en la caja abierta de hoy.
export default function CambiarMedioPago({ module, sale, cuentas, onChanged, onCancel, cobrar = false }) {
  const [payment, setPayment] = useState(cobrar ? 'efectivo' : sale.payment_method);
  const [cuentaId, setCuentaId] = useState(sale.cuenta_id ? String(sale.cuenta_id) : '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  // Una caja cerrada ya se contó: el servidor no deja mover la venta hacia o desde efectivo.
  const cajaCerrada = !cobrar && sale.pago_session_status === 'cerrada';
  const efectivoBloqueado = cajaCerrada && sale.payment_method === 'efectivo';

  const pideCuenta = payment === 'transferencia' && cuentas.length > 0;
  const unicaCuenta = cuentas.length === 1 ? String(cuentas[0].id) : '';
  const cuentaElegida = pideCuenta ? cuentaId || unicaCuenta : '';
  const faltaCuenta = pideCuenta && !cuentaElegida;
  const sinCambios =
    !cobrar &&
    payment === sale.payment_method && (cuentaElegida || null) === (sale.cuenta_id ? String(sale.cuenta_id) : null);

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const updated = await moduleApi(module, `/sales/${sale.id}/${cobrar ? 'pago' : 'payment'}`, {
        method: cobrar ? 'POST' : 'PUT',
        body: { payment_method: payment, ...(cuentaElegida && { cuenta_id: Number(cuentaElegida) }) },
      });
      onChanged(updated);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  if (efectivoBloqueado) {
    return (
      <div className="medio-pago-edit">
        <h3>Cambiar medio de pago</h3>
        <p className="muted small">
          Esta venta se cobró en efectivo y su caja ya se cerró. No se puede cambiar el medio de pago porque
          modificaría un arqueo que ya se hizo.
        </p>
        <div className="row-actions">
          <button className="btn ghost" onClick={onCancel}>
            Cerrar
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="medio-pago-edit">
      <h3>{cobrar ? 'Registrar pago' : 'Cambiar medio de pago'}</h3>
      {cobrar && <p className="muted small">El pago entra en la caja abierta de hoy.</p>}
      <div className="payment-methods">
        {Object.entries(PAYMENT_METHODS).map(([key, label]) => (
          <button
            key={key}
            className={`btn ${payment === key ? 'primary' : 'outline'} small`}
            disabled={cajaCerrada && key === 'efectivo'}
            onClick={() => setPayment(key)}
          >
            {label}
          </button>
        ))}
      </div>
      {cajaCerrada && (
        <p className="muted small">La caja de esta venta ya se cerró: no se puede pasar a efectivo porque cambiaría el arqueo.</p>
      )}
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
          {busy ? 'Guardando…' : cobrar ? 'Registrar pago' : 'Guardar'}
        </button>
        <button className="btn ghost" disabled={busy} onClick={onCancel}>
          Cancelar
        </button>
      </div>
    </div>
  );
}

// Historial de cambios de medio de pago de una venta, como una línea de tiempo.
export function CambiosMedioPago({ changes }) {
  if (!changes?.length) return null;
  return (
    <div className="medio-pago-historial">
      <div className="medio-pago-historial-titulo">Cambios de medio de pago</div>
      <ol>
        {changes.map((c) => (
          <li key={c.id}>
            <div className="small muted">
              {dateTime(c.created_at)} · {c.user_name}
            </div>
            <div className="medio-pago-cambio">
              <span className="tachado">
                {paymentLabel({ payment_method: c.from_method, cuenta_nombre: c.from_cuenta_nombre })}
              </span>
              <span className="flecha" aria-label="cambió a">→</span>
              <strong>{paymentLabel({ payment_method: c.to_method, cuenta_nombre: c.to_cuenta_nombre })}</strong>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
