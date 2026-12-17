'use client';

import { useState } from 'react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useLoad } from '@/lib/useLoad';
import Modal from '@/components/Modal';
import PageHeader from '@/components/PageHeader';
import Seccion from '@/components/Seccion';
import Aviso from '@/components/Aviso';
import { Campo, FormActions, Opcion } from '@/components/Campo';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

const EMPTY = { nombre: '', tipo: 'alias', dato: '', active: true };

// Cuentas del negocio que reciben transferencias. Al cobrar con transferencia, el vendedor elige en cuál
// entró la plata. Una cuenta que ya no se usa se da de baja (no se borra, para no perder el historial).
export default function CuentasPage() {
  const { user } = useAuth();
  const cuentas = useLoad(() => api('/cuentas?all=1'), []);
  const [editing, setEditing] = useState(null);

  if (user.role !== 'admin') return <Aviso tone="error">Requiere rol administrador.</Aviso>;

  return (
    <>
      <PageHeader title="Cuentas para transferencias">
        <Button onClick={() => setEditing(EMPTY)}>+ Nueva cuenta</Button>
      </PageHeader>

      <Seccion
        description="Cuando un cliente paga con transferencia, el vendedor elige en cuál de estas cuentas recibió la plata. Así la caja muestra cuánto entró en cada una."
      >
        {cuentas.error && <Aviso tone="error">{cuentas.error.message}</Aviso>}
        {cuentas.data?.length === 0 ? (
          <p className="text-muted-foreground">
            Todavía no cargaste ninguna cuenta. Mientras no haya, las transferencias se cobran sin indicar la cuenta.
          </p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Nombre</TableHead>
                <TableHead>Alias o CBU/CVU</TableHead>
                <TableHead>Estado</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(cuentas.data ?? []).map((c) => (
                <TableRow
                  key={c.id}
                  className="cursor-pointer"
                  onClick={() =>
                    setEditing({ id: c.id, nombre: c.nombre, tipo: c.alias ? 'alias' : 'cbu', dato: c.alias ?? c.cbu ?? '', active: !!c.active })
                  }
                >
                  <TableCell>{c.nombre}</TableCell>
                  <TableCell>
                    {c.alias ?? c.cbu} <span className="text-xs text-muted-foreground">{c.alias ? 'alias' : 'CBU/CVU'}</span>
                  </TableCell>
                  <TableCell>
                    <Badge variant="secondary" className={c.active ? 'bg-green-100 text-ok' : 'bg-red-100 text-destructive'}>
                      {c.active ? 'activa' : 'de baja'}
                    </Badge>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Seccion>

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
      // Se manda solo el dato elegido; el otro va vacío para que, al editar, se pueda pasar de alias a CBU.
      const body = {
        nombre: form.nombre,
        alias: form.tipo === 'alias' ? form.dato : '',
        cbu: form.tipo === 'cbu' ? form.dato : '',
        active: form.active,
      };
      await api(isNew ? '/cuentas' : `/cuentas/${initial.id}`, { method: isNew ? 'POST' : 'PUT', body });
      onSaved();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={isNew ? 'Nueva cuenta' : `Editar: ${initial.nombre}`} onClose={onClose}>
      <form className="grid grid-cols-1 gap-3 sm:grid-cols-2" onSubmit={submit}>
        <Campo
          label="Nombre"
          hint="Cómo la reconoce el vendedor (ej.: Mercado Pago, Banco Nación de Juan)."
          className="sm:col-span-2"
        >
          <Input value={form.nombre} onChange={set('nombre')} required maxLength={60} autoFocus={isNew} />
        </Campo>
        <Campo label="Se identifica por">
          <NativeSelect value={form.tipo} onChange={(e) => setForm({ ...form, tipo: e.target.value, dato: '' })}>
            <NativeSelectOption value="alias">Alias</NativeSelectOption>
            <NativeSelectOption value="cbu">CBU / CVU</NativeSelectOption>
          </NativeSelect>
        </Campo>
        {form.tipo === 'alias' ? (
          <Campo label="Alias">
            <Input value={form.dato} onChange={set('dato')} placeholder="mi.negocio.mp" required />
          </Campo>
        ) : (
          <Campo label="CBU / CVU">
            <Input value={form.dato} onChange={set('dato')} inputMode="numeric" placeholder="22 números" required />
          </Campo>
        )}
        {form.tipo === 'cbu' && (
          <p className="text-xs text-muted-foreground sm:col-span-2">
            Al cobrar, el vendedor ve los últimos 4 números del CBU/CVU.
          </p>
        )}
        {!isNew && (
          <Opcion className="sm:col-span-2">
            <Checkbox checked={form.active} onCheckedChange={(v) => setForm({ ...form, active: v === true })} />
            Cuenta activa (las de baja no aparecen al cobrar)
          </Opcion>
        )}
        {error && <Aviso tone="error" className="sm:col-span-2">{error}</Aviso>}
        <FormActions className="sm:col-span-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button disabled={busy}>Guardar</Button>
        </FormActions>
      </form>
    </Modal>
  );
}
