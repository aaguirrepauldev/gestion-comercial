'use client';

import { useState } from 'react';
import { useParams } from 'next/navigation';
import { moduleApi } from '@/lib/api';
import Modal from '@/components/Modal';
import Aviso from '@/components/Aviso';
import { Campo, FormActions, Opcion } from '@/components/Campo';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';

export const EMPTY_CLIENTE = { nombre: '', apellido: '', direccion: '', telefono: '', active: true };

// Alta o edición de un cliente del rubro actual. Se usa en la sección Clientes y, para dar de alta uno al vuelo, en Ventas.
export default function ClienteForm({ initial = EMPTY_CLIENTE, onClose, onSaved }) {
  const { module } = useParams();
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
      const body = {
        nombre: form.nombre,
        apellido: form.apellido,
        direccion: form.direccion ?? '',
        telefono: form.telefono ?? '',
        active: form.active,
      };
      const cliente = await moduleApi(module, isNew ? '/clientes' : `/clientes/${initial.id}`, { method: isNew ? 'POST' : 'PUT', body });
      onSaved(cliente);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <Modal title={isNew ? 'Nuevo cliente' : `Editar: ${initial.apellido}, ${initial.nombre}`} onClose={onClose}>
      <form className="grid grid-cols-1 gap-3 sm:grid-cols-2" onSubmit={submit}>
        <Campo label="Nombre">
          <Input value={form.nombre} onChange={set('nombre')} required maxLength={60} autoFocus={isNew} />
        </Campo>
        <Campo label="Apellido">
          <Input value={form.apellido} onChange={set('apellido')} required maxLength={60} />
        </Campo>
        <Campo label="Dirección" className="sm:col-span-2">
          <Input value={form.direccion ?? ''} onChange={set('direccion')} maxLength={120} placeholder="Calle, número, localidad" />
        </Campo>
        <Campo label="Teléfono" className="sm:col-span-2">
          <Input value={form.telefono ?? ''} onChange={set('telefono')} maxLength={30} inputMode="tel" type="tel" />
        </Campo>
        {!isNew && (
          <Opcion className="sm:col-span-2">
            <Checkbox checked={form.active} onCheckedChange={(v) => setForm({ ...form, active: v === true })} />
            Cliente activo (los dados de baja no aparecen al vender)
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
