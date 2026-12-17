'use client';

import { useState } from 'react';
import { moduleApi } from '@/lib/api';
import { PAYMENT_METHODS } from '@/lib/constants';
import { dateTime, paymentLabel } from '@/lib/format';
import { Button } from '@/components/ui/button';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import Aviso from '@/components/Aviso';
import { Campo } from '@/components/Campo';
import { cn } from '@/lib/utils';

// Botón elegido de un ToggleGroup con el color del rubro (por defecto shadcn lo pinta en gris).
export const SEG_ON = 'data-[state=on]:border-primary data-[state=on]:bg-primary data-[state=on]:text-primary-foreground';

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

  const titulo = (t) => <h3 className="text-sm font-semibold">{t}</h3>;

  if (efectivoBloqueado) {
    return (
      <div className="mt-4 flex flex-col gap-2 border-t pt-3">
        {titulo('Cambiar medio de pago')}
        <p className="text-xs text-muted-foreground">
          Esta venta se cobró en efectivo y su caja ya se cerró. No se puede cambiar el medio de pago porque
          modificaría un arqueo que ya se hizo.
        </p>
        <div>
          <Button variant="ghost" onClick={onCancel}>
            Cerrar
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="mt-4 flex flex-col gap-3 border-t pt-3">
      {titulo(cobrar ? 'Registrar pago' : 'Cambiar medio de pago')}
      {cobrar && <p className="-mt-2 text-xs text-muted-foreground">El pago entra en la caja abierta de hoy.</p>}
      <ToggleGroup
        type="single"
        variant="outline"
        size="sm"
        spacing={1.5}
        aria-label="Medio de pago"
        className="grid w-full grid-cols-2 sm:grid-cols-4"
        value={payment}
        onValueChange={(key) => key && setPayment(key)}
      >
        {Object.entries(PAYMENT_METHODS).map(([key, label]) => (
          <ToggleGroupItem key={key} value={key} disabled={cajaCerrada && key === 'efectivo'} className={cn('w-full', SEG_ON)}>
            {label}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      {cajaCerrada && (
        <p className="text-xs text-muted-foreground">
          La caja de esta venta ya se cerró: no se puede pasar a efectivo porque cambiaría el arqueo.
        </p>
      )}
      {pideCuenta && (
        <Campo label="Cuenta que recibió la transferencia">
          <NativeSelect value={cuentaElegida} onChange={(e) => setCuentaId(e.target.value)}>
            {!unicaCuenta && <NativeSelectOption value="">Elegí la cuenta…</NativeSelectOption>}
            {cuentas.map((c) => (
              <NativeSelectOption key={c.id} value={c.id}>
                {c.nombre}
                {c.alias ? ` · ${c.alias}` : c.cbu ? ` · …${c.cbu.slice(-4)}` : ''}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Campo>
      )}
      {error && <Aviso tone="error">{error}</Aviso>}
      <div className="flex flex-wrap gap-2">
        <Button disabled={busy || faltaCuenta || sinCambios} onClick={save}>
          {busy ? 'Guardando…' : cobrar ? 'Registrar pago' : 'Guardar'}
        </Button>
        <Button variant="ghost" disabled={busy} onClick={onCancel}>
          Cancelar
        </Button>
      </div>
    </div>
  );
}

// Historial de cambios de medio de pago de una venta, como una línea de tiempo.
export function CambiosMedioPago({ changes }) {
  if (!changes?.length) return null;
  return (
    <div className="mb-3.5">
      <div className="mb-2 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
        Cambios de medio de pago
      </div>
      <ol className="grid gap-2.5 border-l-2 pl-3.5">
        {changes.map((c) => (
          <li
            key={c.id}
            className="relative before:absolute before:top-1 before:-left-[22px] before:size-3.5 before:rounded-full before:border-2 before:border-primary before:bg-background"
          >
            <div className="text-xs text-muted-foreground">
              {dateTime(c.created_at)} · {c.user_name}
            </div>
            <div className="mt-0.5 flex flex-wrap items-baseline gap-x-2 gap-y-1">
              <span className="text-muted-foreground line-through">
                {paymentLabel({ payment_method: c.from_method, cuenta_nombre: c.from_cuenta_nombre })}
              </span>
              <span className="font-bold text-primary" aria-label="cambió a">
                →
              </span>
              <strong>{paymentLabel({ payment_method: c.to_method, cuenta_nombre: c.to_cuenta_nombre })}</strong>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
