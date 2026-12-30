'use client';

import { useState } from 'react';
import { useParams } from 'next/navigation';
import { moduleApi } from '@/lib/api';
import { PAYMENT_METHODS } from '@/lib/constants';
import { dateTime, money } from '@/lib/format';
import { useLoad } from '@/lib/useLoad';
import { useAuth } from '@/lib/auth';
import Modal from '@/components/Modal';
import { useDialog } from '@/components/ConfirmDialog';
import SalesTable from '@/components/SalesTable';
import PageHeader from '@/components/PageHeader';
import Seccion from '@/components/Seccion';
import Aviso from '@/components/Aviso';
import { Campo, FormActions, Subtitulo } from '@/components/Campo';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { cn } from '@/lib/utils';

export default function CajaPage() {
  const { module } = useParams();
  const current = useLoad(() => moduleApi(module, '/cash/current'), [module]);
  const history = useLoad(() => moduleApi(module, '/cash/history'), [module]);
  const [detail, setDetail] = useState(null);
  // Los totales de ventas solo los ve un administrador (el servidor no se los manda a un vendedor).
  const esAdmin = useAuth().user?.role === 'admin';

  const refresh = () => {
    current.reload();
    history.reload();
  };

  if (current.loading && !current.data) return <p className="text-muted-foreground">Cargando…</p>;

  return (
    <>
      <PageHeader title="Caja" />

      {current.error && <Aviso tone="error" className="mb-4">{current.error.message}</Aviso>}
      {current.data ? (
        <OpenSession module={module} session={current.data} onChange={refresh} />
      ) : (
        <OpenForm module={module} onOpened={refresh} />
      )}

      <Seccion title="Cierres anteriores">
        {history.data?.length === 0 ? (
          <p className="text-muted-foreground">Todavía no hay cajas cerradas.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>#</TableHead>
                <TableHead>Apertura</TableHead>
                <TableHead>Cierre</TableHead>
                <TableHead>Cerró</TableHead>
                {esAdmin && <TableHead className="text-right">Ventas</TableHead>}
                <TableHead className="text-right">Esperado</TableHead>
                <TableHead className="text-right">Contado</TableHead>
                <TableHead className="text-right">Diferencia</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(history.data ?? []).map((s) => (
                <TableRow
                  key={s.id}
                  className="cursor-pointer"
                  onClick={async () => setDetail(await moduleApi(module, `/cash/${s.id}`))}
                >
                  <TableCell>{s.numero}</TableCell>
                  <TableCell>{dateTime(s.opened_at)}</TableCell>
                  <TableCell>{dateTime(s.closed_at)}</TableCell>
                  <TableCell>{s.closed_by_name}</TableCell>
                  {esAdmin && <TableCell className="text-right tabular-nums">{money(s.sales_total)}</TableCell>}
                  <TableCell className="text-right tabular-nums">{money(s.expected_cash)}</TableCell>
                  <TableCell className="text-right tabular-nums">{money(s.counted_cash)}</TableCell>
                  <TableCell className={cn('text-right tabular-nums', diffClass(s.difference))}>
                    {money(s.difference)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Seccion>

      {detail && (
        <SessionDetail
          module={module}
          session={detail}
          esAdmin={esAdmin}
          onChanged={(updated) => {
            setDetail(updated);
            history.reload();
          }}
          onClose={() => setDetail(null)}
        />
      )}
    </>
  );
}

const diffClass = (d) => (d === 0 ? 'text-ok' : d < 0 ? 'text-destructive' : 'text-warn');

function OpenForm({ module, onOpened }) {
  const [amount, setAmount] = useState('');
  const [error, setError] = useState('');

  async function submit(e) {
    e.preventDefault();
    setError('');
    try {
      await moduleApi(module, '/cash/open', { method: 'POST', body: { opening_amount: amount || 0 } });
      onOpened();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <Seccion
      title="La caja está cerrada"
      description="Ingresá el efectivo con el que se inicia el turno (cambio)."
      className="max-w-[480px]"
    >
      <form className="flex gap-2" onSubmit={submit}>
        <Input
          type="number"
          step="0.01"
          min="0"
          placeholder="Monto inicial"
          aria-label="Monto inicial"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          autoFocus
        />
        <Button>Abrir caja</Button>
      </form>
      {error && <Aviso tone="error">{error}</Aviso>}
    </Seccion>
  );
}

// Fila del resumen de caja: concepto a la izquierda, importe a la derecha.
function Fila({ total = false, className, children, value }) {
  return (
    <div
      className={cn(
        'flex justify-between gap-3 py-1.5',
        total ? 'mt-1 border-t border-foreground font-bold' : 'border-b border-dashed',
        className
      )}
    >
      <span>{children}</span>
      <span className="tabular-nums">{value}</span>
    </div>
  );
}

function Summary({ session }) {
  return (
    <div>
      <Fila value={money(session.opening_amount)}>Monto inicial</Fila>
      <Fila value={money(session.cash_sales)}>+ Ventas en efectivo</Fila>
      <Fila value={money(session.ingresos)}>+ Ingresos manuales</Fila>
      <Fila value={money(session.egresos)}>− Egresos / retiros</Fila>
      <Fila total value={money(session.expected_cash)}>
        Efectivo esperado
      </Fila>

      {/* Lo cobrado por medio de pago y el total solo llegan para los administradores */}
      {session.sales_by_method ? (
        <>
          <Subtitulo>Cobrado por medio de pago</Subtitulo>
          {session.sales_by_method.length === 0 && <p className="text-xs text-muted-foreground">Sin ventas.</p>}
          {session.sales_by_method.map((m) => (
            <Fila key={m.payment_method} value={money(m.total)}>
              {PAYMENT_METHODS[m.payment_method]} <span className="text-xs text-muted-foreground">({m.count})</span>
            </Fila>
          ))}
          <Fila total value={money(session.sales_total)}>
            Total cobrado ({session.sales_count} ventas)
          </Fila>
        </>
      ) : (
        <p className="mt-3 text-xs text-muted-foreground">{session.sales_count} venta(s) cobrada(s) en esta caja.</p>
      )}
      <div className="mt-2 flex flex-col gap-1 text-xs">
        {session.cobros_anteriores?.count > 0 && (
          <p className="text-muted-foreground">
            Incluye {session.cobros_anteriores.count} cobro(s) de ventas pendientes de otras cajas
            {session.cobros_anteriores.total !== undefined && ` por ${money(session.cobros_anteriores.total)}`}.
          </p>
        )}
        {session.pendientes?.count > 0 && (
          <p className="text-warn">
            {session.pendientes.count} venta(s) quedaron pendientes de pago por {money(session.pendientes.total)} (no
            suman hasta que se cobren).
          </p>
        )}
        {session.cancelled_count > 0 && (
          <p className="text-muted-foreground">{session.cancelled_count} venta(s) anulada(s)</p>
        )}
      </div>
      {session.transfers_by_account?.length > 0 && (
        <>
          <Subtitulo>Transferencias por cuenta</Subtitulo>
          {session.transfers_by_account.map((t) => (
            <Fila key={`${t.cuenta_id}-${t.cuenta_nombre}`} value={money(t.total)}>
              {t.cuenta_nombre} <span className="text-xs text-muted-foreground">({t.count})</span>
            </Fila>
          ))}
        </>
      )}
    </div>
  );
}

function MovementsTable({ movements }) {
  if (movements.length === 0) return <p className="text-xs text-muted-foreground">Sin movimientos manuales.</p>;
  return (
    <Table>
      <TableBody>
        {movements.map((m) => (
          <TableRow key={m.id}>
            <TableCell>{dateTime(m.created_at)}</TableCell>
            <TableCell className="whitespace-normal">{m.description}</TableCell>
            <TableCell className="text-muted-foreground">{m.user_name}</TableCell>
            <TableCell className={cn('text-right tabular-nums', m.type === 'egreso' ? 'text-destructive' : 'text-ok')}>
              {m.type === 'egreso' ? '−' : '+'}
              {money(m.amount)}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function OpenSession({ module, session, onChange }) {
  const dialog = useDialog();
  const [mov, setMov] = useState({ type: 'egreso', amount: '', description: '' });
  const [close, setClose] = useState({ counted_cash: '', notes: '' });
  const [error, setError] = useState('');
  const counted = Number(close.counted_cash);
  const diff = close.counted_cash === '' ? null : counted - session.expected_cash;

  async function run(fn) {
    setError('');
    try {
      await fn();
      onChange();
    } catch (err) {
      setError(err.message);
    }
  }

  const addMovement = (e) => {
    e.preventDefault();
    run(async () => {
      await moduleApi(module, '/cash/movements', { method: 'POST', body: mov });
      setMov({ type: 'egreso', amount: '', description: '' });
    });
  };

  const closeSession = async (e) => {
    e.preventDefault();
    const ok = await dialog.confirm({
      title: '¿Cerrar la caja?',
      message: `Contado: ${money(counted)}\nDiferencia: ${money(diff)}`,
      confirmLabel: 'Cerrar caja',
    });
    if (!ok) return;
    run(() => moduleApi(module, '/cash/close', { method: 'POST', body: close }));
  };

  return (
    <section className="grid grid-cols-1 items-start gap-x-[18px] min-[1101px]:grid-cols-2">
      <Seccion
        title={
          <span className="flex items-center gap-2">
            Caja #{session.numero}
            <Badge variant="secondary" className="bg-green-100 text-ok">
              abierta
            </Badge>
          </span>
        }
        description={`Abierta por ${session.opened_by_name} el ${dateTime(session.opened_at)}`}
      >
        <Summary session={session} />
      </Seccion>

      <div>
        <Seccion title="Ingreso / retiro de efectivo">
          <form className="grid grid-cols-1 gap-3 sm:grid-cols-2" onSubmit={addMovement}>
            <Campo label="Tipo">
              <NativeSelect value={mov.type} onChange={(e) => setMov({ ...mov, type: e.target.value })}>
                <NativeSelectOption value="egreso">Egreso (pago, retiro)</NativeSelectOption>
                <NativeSelectOption value="ingreso">Ingreso (aporte de cambio)</NativeSelectOption>
              </NativeSelect>
            </Campo>
            <Campo label="Monto">
              <Input
                type="number"
                step="0.01"
                min="0.01"
                value={mov.amount}
                onChange={(e) => setMov({ ...mov, amount: e.target.value })}
                required
              />
            </Campo>
            <Campo label="Descripción" className="sm:col-span-2">
              <Input
                value={mov.description}
                onChange={(e) => setMov({ ...mov, description: e.target.value })}
                placeholder="Ej: pago a proveedor"
                required
              />
            </Campo>
            <FormActions className="sm:col-span-2">
              <Button variant="outline">Registrar</Button>
            </FormActions>
          </form>
          <MovementsTable movements={session.movements} />
        </Seccion>

        <Seccion title="Cerrar caja">
          <form className="grid grid-cols-1 gap-3 sm:grid-cols-2" onSubmit={closeSession}>
            <Campo label="Efectivo contado">
              <Input
                type="number"
                step="0.01"
                min="0"
                value={close.counted_cash}
                onChange={(e) => setClose({ ...close, counted_cash: e.target.value })}
                required
              />
            </Campo>
            <div className="flex flex-col justify-center gap-1">
              <span className="text-xs text-muted-foreground">Diferencia</span>
              <strong
                className={cn(
                  'text-xl tabular-nums',
                  diff === null ? 'text-muted-foreground' : diffClass(Math.round(diff * 100) / 100)
                )}
              >
                {diff === null ? '—' : money(diff)}
              </strong>
            </div>
            <Campo label="Observaciones" className="sm:col-span-2">
              <Input value={close.notes} onChange={(e) => setClose({ ...close, notes: e.target.value })} />
            </Campo>
            <FormActions className="sm:col-span-2">
              <Button variant="destructive">Cerrar caja</Button>
            </FormActions>
          </form>
        </Seccion>
        {error && <Aviso tone="error" className="mb-4">{error}</Aviso>}
      </div>
    </section>
  );
}

function SessionDetail({ module, session, esAdmin, onChanged, onClose }) {
  const sales = useLoad(() => moduleApi(module, `/sales?session_id=${session.id}`), [module, session.id]);
  const [editando, setEditando] = useState(false);
  return (
    <Modal
      title={`Caja #${session.numero}`}
      description={`Abierta por ${session.opened_by_name} (${dateTime(session.opened_at)}) · Cerrada por ${session.closed_by_name} (${dateTime(session.closed_at)})`}
      onClose={onClose}
      wide
    >
      <div className="grid grid-cols-1 items-start gap-[18px] min-[1101px]:grid-cols-2">
        <div>
          <Summary session={session} />
          <Fila value={money(session.counted_cash)}>Efectivo contado</Fila>
          <Fila total value={money(session.difference)} className={diffClass(session.difference)}>
            Diferencia
          </Fila>
          {session.notes && <p className="mt-2 text-xs">Obs.: {session.notes}</p>}
          {/* Solo un administrador corrige una caja cerrada (el servidor lo valida igual). */}
          {esAdmin &&
            (editando ? (
              <CorregirCaja
                module={module}
                session={session}
                onSaved={(updated) => {
                  setEditando(false);
                  onChanged(updated);
                }}
                onCancel={() => setEditando(false)}
              />
            ) : (
              <div className="mt-3">
                <Button variant="outline" size="sm" onClick={() => setEditando(true)}>
                  Corregir valores
                </Button>
              </div>
            ))}
          <CambiosCaja changes={session.changes} />
        </div>
        <div className="min-w-0">
          <Subtitulo className="mt-0">Movimientos de efectivo</Subtitulo>
          <MovementsTable movements={session.movements} />
          <Subtitulo>Ventas</Subtitulo>
          <SalesTable sales={sales.data ?? []} />
        </div>
      </div>
    </Modal>
  );
}

const CAMPOS_CAJA = { opening_amount: 'Monto inicial', counted_cash: 'Efectivo contado', notes: 'Observaciones' };

function valorCambio(field, value) {
  if (value === null || value === '') return '—';
  return field === 'notes' ? value : money(Number(value));
}

function CambiosCaja({ changes }) {
  if (!changes?.length) return null;
  return (
    <>
      <Subtitulo>Correcciones</Subtitulo>
      <ul className="flex flex-col gap-1 text-xs">
        {changes.map((c) => (
          <li key={c.id}>
            <span className="text-muted-foreground">{dateTime(c.created_at)} · {c.user_name}:</span>{' '}
            {CAMPOS_CAJA[c.field]} {valorCambio(c.field, c.from_value)} → {valorCambio(c.field, c.to_value)}
          </li>
        ))}
      </ul>
    </>
  );
}

function CorregirCaja({ module, session, onSaved, onCancel }) {
  const [form, setForm] = useState({
    opening_amount: String(session.opening_amount),
    counted_cash: String(session.counted_cash),
    notes: session.notes ?? '',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // Cambiar el monto inicial corre el efectivo esperado en la misma cantidad.
  const expected = session.expected_cash + (Number(form.opening_amount) - session.opening_amount);
  const diff = Math.round((Number(form.counted_cash) - expected) * 100) / 100;

  async function save(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      onSaved(await moduleApi(module, `/cash/${session.id}`, { method: 'PUT', body: form }));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="mt-4 grid grid-cols-1 gap-3 border-t pt-3 sm:grid-cols-2" onSubmit={save}>
      <h3 className="text-sm font-semibold sm:col-span-2">Corregir valores de la caja</h3>
      <Campo label="Monto inicial">
        <Input
          type="number"
          step="0.01"
          min="0"
          value={form.opening_amount}
          onChange={(e) => setForm({ ...form, opening_amount: e.target.value })}
          required
        />
      </Campo>
      <Campo label="Efectivo contado">
        <Input
          type="number"
          step="0.01"
          min="0"
          value={form.counted_cash}
          onChange={(e) => setForm({ ...form, counted_cash: e.target.value })}
          required
        />
      </Campo>
      <Campo label="Observaciones" className="sm:col-span-2">
        <Input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
      </Campo>
      <p className="text-xs text-muted-foreground sm:col-span-2">
        Esperado: {money(expected)} · Diferencia: <span className={diffClass(diff)}>{money(diff)}</span>
      </p>
      {error && <Aviso tone="error" className="sm:col-span-2">{error}</Aviso>}
      <FormActions className="sm:col-span-2">
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancelar
        </Button>
        <Button disabled={busy}>Guardar cambios</Button>
      </FormActions>
    </form>
  );
}
